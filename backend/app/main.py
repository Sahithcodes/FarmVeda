"""FarmVeda modular monolith API. Database creation is migration-driven in deployments."""
from __future__ import annotations

import json
import logging
import math
import os
import re
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Optional
from uuid import uuid4

import httpx
import joblib
from fastapi import Body, Depends, FastAPI, HTTPException, Query
from fastapi.responses import StreamingResponse, FileResponse
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jose import JWTError, jwt
from passlib.context import CryptContext
from pydantic import BaseModel, ConfigDict, EmailStr, Field as PydField, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from app.ml_config import ML_FEATURES, MODEL_FEATURE_VERSION
from sqlalchemy import (Boolean, Date, DateTime, Float, ForeignKey, Index, Integer,
                        String, Text, UniqueConstraint, create_engine, func, select)
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, relationship, sessionmaker


_BACKEND_ENV_FILE = Path(__file__).resolve().parent.parent / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=_BACKEND_ENV_FILE, extra="ignore")
    database_url: Optional[str] = None
    jwt_secret_key: str
    jwt_access_token_expire_minutes: int = 30
    jwt_refresh_token_expire_days: int = 14
    weather_provider: str = "disabled"
    openweather_api_key: Optional[str] = None
    tomorrow_api_key: Optional[str] = None
    sarvam_api_key: Optional[str] = None
    frontend_origin: str = "http://localhost:3000"
    temperature_min_c: float = -50
    temperature_max_c: float = 70
    moisture_thresholds: str = '{"default":35,"rice":45,"wheat":30,"cotton":30,"maize":35,"sugarcane":40,"tomato":40,"groundnut":30}'
    vapid_public_key: Optional[str] = None
    vapid_private_key: Optional[str] = None
    vapid_subject: Optional[str] = None
    twilio_account_sid: Optional[str] = None
    twilio_auth_token: Optional[str] = None
    twilio_from_number: Optional[str] = None
    email_provider: str = "sendgrid"
    sendgrid_api_key: Optional[str] = None
    sendgrid_from_email: Optional[str] = None
    sendgrid_from_name: Optional[str] = None
    smtp_host: Optional[str] = None
    smtp_port: int = 587
    smtp_user: Optional[str] = None
    smtp_password: Optional[str] = None
    smtp_from: Optional[str] = None
    smtp_from_name: Optional[str] = None
    def thresholds(self) -> dict[str, float]:
        try:
            values = json.loads(self.moisture_thresholds)
            if not isinstance(values, dict):
                return {"default": 35}
            normalized = {
                str(crop).lower(): float(value)
                for crop, value in values.items()
                if isinstance(value, (int, float)) and math.isfinite(value) and 0 <= value <= 100
            }
            return normalized or {"default": 35}
        except (TypeError, ValueError):
            return {"default": 35}

settings = Settings()
logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO"), format="%(asctime)s %(levelname)s %(name)s %(message)s")
log = logging.getLogger("farmveda")
engine = create_engine(settings.database_url, pool_pre_ping=True)
SessionLocal = sessionmaker(engine, expire_on_commit=False)

class Base(DeclarativeBase): pass

class User(Base):
    __tablename__ = "users"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
    full_name: Mapped[str] = mapped_column(String(160))
    email: Mapped[str] = mapped_column(String(254), unique=True, index=True)
    mobile_number: Mapped[str] = mapped_column(String(32), default="")
    password_hash: Mapped[str] = mapped_column(String(255))
    preferred_language: Mapped[str] = mapped_column(String(8), default="en")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    farms: Mapped[list[Farm]] = relationship(back_populates="owner", cascade="all, delete-orphan")
    notifications: Mapped[list[Notification]] = relationship(back_populates="user", cascade="all, delete-orphan")
    notification_preferences: Mapped[Optional[NotificationPreference]] = relationship(back_populates="user", uselist=False, cascade="all, delete-orphan")
    push_subscriptions: Mapped[list[PushSubscription]] = relationship(back_populates="user", cascade="all, delete-orphan")

class Farm(Base):
    __tablename__ = "farms"
    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=lambda: str(uuid4()))
    farmer_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    farm_name: Mapped[str] = mapped_column(String(160))
    location: Mapped[str] = mapped_column(String(255), default="")
    village: Mapped[str] = mapped_column(String(120), default="")
    district: Mapped[str] = mapped_column(String(120), default="")
    state: Mapped[str] = mapped_column(String(120), default="")
    latitude: Mapped[Optional[float]] = mapped_column(Float)
    longitude: Mapped[Optional[float]] = mapped_column(Float)
    timezone: Mapped[str] = mapped_column(String(64), default="UTC")
    total_area: Mapped[float] = mapped_column(Float)
    area_unit: Mapped[str] = mapped_column(String(24), default="Acres")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))
    owner: Mapped[User] = relationship(back_populates="farms")
    fields: Mapped[list[Field]] = relationship(back_populates="farm", cascade="all, delete-orphan")

class Field(Base):
    __tablename__ = "fields"
    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=lambda: str(uuid4()))
    farm_id: Mapped[str] = mapped_column(ForeignKey("farms.id", ondelete="CASCADE"), index=True)
    field_name: Mapped[str] = mapped_column(String(160))
    crop_type: Mapped[str] = mapped_column(String(80))
    soil_type: Mapped[str] = mapped_column(String(80))
    area: Mapped[float] = mapped_column(Float)
    area_unit: Mapped[str] = mapped_column(String(24), default="Acres")
    planting_date: Mapped[Optional[date]] = mapped_column(Date)
    growth_stage: Mapped[Optional[str]] = mapped_column(String(40))
    flow_rate_lph: Mapped[Optional[float]] = mapped_column(Float)
    irrigation_type: Mapped[str] = mapped_column(String(80), default="Manual Irrigation")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    farm: Mapped[Farm] = relationship(back_populates="fields")
    sensors: Mapped[list[Sensor]] = relationship(back_populates="field", cascade="all, delete-orphan")
    thresholds: Mapped[list[FieldThreshold]] = relationship(back_populates="field", cascade="all, delete-orphan")

class Sensor(Base):
    __tablename__ = "sensors"
    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=lambda: str(uuid4()))
    sensor_code: Mapped[str] = mapped_column(String(100), unique=True, index=True)
    farm_id: Mapped[str] = mapped_column(ForeignKey("farms.id", ondelete="CASCADE"), index=True)
    field_id: Mapped[str] = mapped_column(ForeignKey("fields.id", ondelete="CASCADE"), index=True)
    sensor_name: Mapped[str] = mapped_column(String(120), default="Sensor")
    sensor_type: Mapped[str] = mapped_column(String(80), default="Multi-Parameter")
    installation_date: Mapped[Optional[date]] = mapped_column(Date)
    installation_location: Mapped[str] = mapped_column(String(255), default="")
    status: Mapped[str] = mapped_column(String(24), default="active", index=True)
    last_seen: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    field: Mapped[Field] = relationship(back_populates="sensors")
    readings: Mapped[list[SensorReading]] = relationship(back_populates="sensor", cascade="all, delete-orphan")

class SensorReading(Base):
    __tablename__ = "sensor_readings"
    __table_args__ = (UniqueConstraint("sensor_id", "recorded_at", name="uq_reading_sensor_time"),
                      Index("ix_reading_farm_field_time", "farm_id", "field_id", "recorded_at"))
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    sensor_id: Mapped[str] = mapped_column(ForeignKey("sensors.id", ondelete="CASCADE"), index=True)
    farm_id: Mapped[str] = mapped_column(ForeignKey("farms.id", ondelete="CASCADE"), index=True)
    field_id: Mapped[str] = mapped_column(ForeignKey("fields.id", ondelete="CASCADE"), index=True)
    soil_moisture: Mapped[Optional[float]] = mapped_column(Float)
    temperature: Mapped[Optional[float]] = mapped_column(Float)
    humidity: Mapped[Optional[float]] = mapped_column(Float)
    rainfall: Mapped[Optional[float]] = mapped_column(Float)
    irrigation_status: Mapped[Optional[bool]] = mapped_column(Boolean)
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    source_timestamp: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    source: Mapped[str] = mapped_column(String(64), default="sensor")
    quality_status: Mapped[str] = mapped_column(String(32), default="valid")
    sensor: Mapped[Sensor] = relationship(back_populates="readings")

class WeatherRecord(Base):
    __tablename__ = "weather_records"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    farm_id: Mapped[str] = mapped_column(ForeignKey("farms.id", ondelete="CASCADE"), index=True)
    observed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    payload: Mapped[str] = mapped_column(Text)
    provider: Mapped[str] = mapped_column(String(40))

class IrrigationSchedule(Base):
    __tablename__ = "irrigation_schedules"
    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=lambda: str(uuid4()))
    field_id: Mapped[str] = mapped_column(ForeignKey("fields.id", ondelete="CASCADE"), index=True)
    mode: Mapped[str] = mapped_column(String(24), default="manual")
    start_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    duration_minutes: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(24), default="scheduled")

class IrrigationEvent(Base):
    __tablename__ = "irrigation_events"
    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=lambda: str(uuid4()))
    field_id: Mapped[str] = mapped_column(ForeignKey("fields.id", ondelete="CASCADE"), index=True)
    mode: Mapped[str] = mapped_column(String(24), default="manual")
    start_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    end_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
    duration_minutes: Mapped[Optional[int]] = mapped_column(Integer)
    water_usage_liters: Mapped[Optional[float]] = mapped_column(Float)
    status: Mapped[str] = mapped_column(String(24), default="recorded")
    source: Mapped[str] = mapped_column(String(40), default="manual")


# --- Field sharing model ---

class FieldShare(Base):
    __tablename__ = "field_shares"
    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=lambda: str(uuid4()))
    field_id: Mapped[str] = mapped_column(ForeignKey("fields.id", ondelete="CASCADE"), index=True)
    shared_with_user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    shared_by_user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    role: Mapped[str] = mapped_column(String(16), default="view")  # "view" or "manage"
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    __table_args__ = (UniqueConstraint("field_id", "shared_with_user_id", name="uq_field_share_user"),)


# --- Sensor validation log ---

class SensorValidationLog(Base):
    __tablename__ = "sensor_validation_logs"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    sensor_id: Mapped[str] = mapped_column(ForeignKey("sensors.id", ondelete="CASCADE"), index=True)
    farm_id: Mapped[str] = mapped_column(ForeignKey("farms.id", ondelete="CASCADE"), index=True)
    field_id: Mapped[str] = mapped_column(ForeignKey("fields.id", ondelete="CASCADE"), index=True)
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    soil_moisture: Mapped[Optional[float]] = mapped_column(Float)
    temperature: Mapped[Optional[float]] = mapped_column(Float)
    humidity: Mapped[Optional[float]] = mapped_column(Float)
    rainfall: Mapped[Optional[float]] = mapped_column(Float)
    quality_status: Mapped[str] = mapped_column(String(16), default="accepted")  # accepted / flagged / rejected
    rejection_reason: Mapped[Optional[str]] = mapped_column(String(200))
    validation_rules: Mapped[Optional[str]] = mapped_column(String(200))  # comma-separated rule names triggered
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


# --- Notification models ---

class Notification(Base):
    __tablename__ = "notifications"
    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=lambda: str(uuid4()))
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(200))
    body: Mapped[str] = mapped_column(Text)
    channel: Mapped[str] = mapped_column(String(24), default="in_app")
    type: Mapped[str] = mapped_column(String(40), default="irrigation")
    priority: Mapped[str] = mapped_column(String(16), default="normal")
    data: Mapped[Optional[str]] = mapped_column(Text, default="{}")
    read: Mapped[bool] = mapped_column(Boolean, default=False)
    resolved: Mapped[bool] = mapped_column(Boolean, default=False)
    resolved_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    user: Mapped[User] = relationship(back_populates="notifications")


class NotificationPreference(Base):
    __tablename__ = "notification_preferences"
    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=lambda: str(uuid4()))
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), unique=True, index=True)
    email_enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    sms_enabled: Mapped[bool] = mapped_column(Boolean, default=False)
    webpush_enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    in_app_enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    irrigation_alerts: Mapped[bool] = mapped_column(Boolean, default=True)
    weather_alerts: Mapped[bool] = mapped_column(Boolean, default=True)
    threshold_alerts: Mapped[bool] = mapped_column(Boolean, default=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))
    user: Mapped[User] = relationship(back_populates="notification_preferences")


class FieldThreshold(Base):
    __tablename__ = "field_thresholds"
    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=lambda: str(uuid4()))
    field_id: Mapped[str] = mapped_column(ForeignKey("fields.id", ondelete="CASCADE"), unique=True, index=True)
    min_moisture: Mapped[Optional[float]] = mapped_column(Float)
    max_moisture: Mapped[Optional[float]] = mapped_column(Float)
    critical_moisture: Mapped[Optional[float]] = mapped_column(Float)
    ml_irrigation_probability_threshold: Mapped[Optional[float]] = mapped_column(Float)
    sensor_staleness_minutes: Mapped[Optional[int]] = mapped_column(Integer)
    rapid_decline_threshold_ppm: Mapped[Optional[float]] = mapped_column(Float)
    min_temperature: Mapped[Optional[float]] = mapped_column(Float)
    max_temperature: Mapped[Optional[float]] = mapped_column(Float)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))
    field: Mapped[Field] = relationship(back_populates="thresholds")


class PushSubscription(Base):
    __tablename__ = "push_subscriptions"
    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=lambda: str(uuid4()))
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    endpoint: Mapped[str] = mapped_column(Text, unique=True)
    p256dh: Mapped[str] = mapped_column(String(200))
    auth: Mapped[str] = mapped_column(String(200))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    user: Mapped[User] = relationship(back_populates="push_subscriptions")


class NotificationDelivery(Base):
    __tablename__ = "notification_deliveries"
    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=lambda: str(uuid4()))
    notification_id: Mapped[str] = mapped_column(ForeignKey("notifications.id", ondelete="CASCADE"), index=True)
    channel: Mapped[str] = mapped_column(String(24))
    status: Mapped[str] = mapped_column(String(24), default="pending")
    provider_message_id: Mapped[Optional[str]] = mapped_column(String(200))
    error: Mapped[Optional[str]] = mapped_column(Text)
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))


class Recommendation(Base):
    __tablename__ = "recommendations"
    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=lambda: str(uuid4()))
    field_id: Mapped[str] = mapped_column(ForeignKey("fields.id", ondelete="CASCADE"), index=True)
    generated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    payload: Mapped[str] = mapped_column(Text)

def normalize_mobile_number(value: str) -> str:
    """Normalise a phone number to international (+...) format for SMS providers.

    Accepts a 10-digit Indian number (normalised to +91...), an 11-digit
    number with a leading 0, a 12-digit number starting with 91, or an
    already-international +number. Empty input returns "" (no number on
    file). Anything else raises ValueError with a user-facing message.
    Placeholder numbers made of a single repeated digit are rejected.
    """
    raw = (value or "").strip()
    if not raw:
        return ""
    digits = re.sub(r"\D", "", raw)
    message = (
        "Enter a valid mobile number: a 10-digit Indian number "
        "(e.g. 9876543210) or international format (+91XXXXXXXXXX)."
    )
    if raw.startswith("+"):
        if 7 <= len(digits) <= 15 and len(set(digits)) > 1:
            return f"+{digits}"
        raise ValueError(message)
    if len(digits) == 10 and len(set(digits)) > 1:
        return f"+91{digits}"
    if len(digits) == 11 and digits.startswith("0") and len(set(digits[1:])) > 1:
        return f"+91{digits[1:]}"
    if len(digits) == 12 and digits.startswith("91") and len(set(digits[2:])) > 1:
        return f"+{digits}"
    raise ValueError(message)


class RegisterIn(BaseModel):
    full_name: str = PydField(min_length=1, max_length=160)
    email: EmailStr
    mobile_number: str = PydField(default="", max_length=32)
    password: str = PydField(min_length=8, max_length=256)
    preferred_language: str = PydField(default="en", min_length=2, max_length=8)

    @field_validator("mobile_number", mode="after")
    @classmethod
    def _normalize_mobile(cls, v: str) -> str:
        return normalize_mobile_number(v or "")

class LoginIn(BaseModel): email: EmailStr; password: str = PydField(min_length=1, max_length=256)
class RefreshIn(BaseModel): refresh_token: str = PydField(min_length=1)
class PublicUser(BaseModel): id: str; full_name: str; email: EmailStr; preferred_language: str; mobile_number: str = ""
class AuthResponse(BaseModel): user: PublicUser; access_token: str; refresh_token: str; token_type: str = "bearer"
class TokenResponse(BaseModel): access_token: str; refresh_token: str; token_type: str = "bearer"
class LogoutResponse(BaseModel): detail: str
class CurrentUserResponse(PublicUser): pass
class ProfileUpdateIn(BaseModel):
    full_name: Optional[str] = PydField(default=None, min_length=1, max_length=160)
    mobile_number: Optional[str] = PydField(default=None, max_length=32)
    preferred_language: Optional[str] = PydField(default=None, min_length=2, max_length=8)

    @field_validator("mobile_number", mode="after")
    @classmethod
    def _normalize_mobile(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        return normalize_mobile_number(v)
class FarmIn(BaseModel):
    farm_name: str = PydField(min_length=1, max_length=160)
    location: str = PydField(default="", max_length=255)
    village: str = PydField(default="", max_length=120)
    district: str = PydField(default="", max_length=120)
    state: str = PydField(default="", max_length=120)
    latitude: Optional[float] = PydField(default=None, ge=-90, le=90)
    longitude: Optional[float] = PydField(default=None, ge=-180, le=180)
    total_area: float = PydField(gt=0, allow_inf_nan=False)
    area_unit: str = PydField(default="Acres", min_length=1, max_length=24)
class FieldIn(BaseModel):
    field_name: str = PydField(min_length=1, max_length=160)
    crop_type: str = PydField(min_length=1, max_length=80)
    soil_type: str = PydField(min_length=1, max_length=80)
    area: float = PydField(gt=0, allow_inf_nan=False)
    area_unit: str = PydField(default="Acres", min_length=1, max_length=24)
    planting_date: Optional[date] = None
    irrigation_type: str = PydField(default="Manual Irrigation", max_length=80)
    flow_rate_lph: Optional[float] = PydField(default=None, ge=0, description="Measured flow rate in litres per hour")
class SensorIn(BaseModel):
    sensor_code: str = PydField(min_length=1, max_length=100); farm_id: str; field_id: str
    sensor_name: str = PydField(default="Sensor", max_length=120)
    sensor_type: str = PydField(default="Multi-Parameter", max_length=80)
    installation_date: Optional[date] = None
    installation_location: str = PydField(default="", max_length=255)
    status: str = PydField(default="active", min_length=1, max_length=24)
class ReadingIn(BaseModel):
    sensor_code: str = PydField(min_length=1, max_length=100)
    sensor_id: Optional[str] = None
    farm_id: Optional[str] = None
    field_id: Optional[str] = None
    soil_moisture: Optional[float] = None; temperature: Optional[float] = None
    humidity: Optional[float] = None; rainfall: Optional[float] = None
    irrigation_status: Optional[bool] = None; timestamp: datetime
    source: str = PydField(default="sensor", min_length=1, max_length=64); moisture_unit: Optional[str] = None
    temperature_unit: str = "C"; rainfall_unit: str = "mm"
    @field_validator("timestamp")
    @classmethod
    def require_aware(cls, value: datetime) -> datetime:
        if value.tzinfo is None: raise ValueError("timestamp must include a timezone (ISO 8601)")
        return value.astimezone(timezone.utc)
    @field_validator("moisture_unit")
    @classmethod
    def valid_moisture_unit(cls, value: Optional[str]) -> Optional[str]:
        if value is not None and value not in {"percent", "fraction"}: raise ValueError("moisture_unit must be percent or fraction")
        return value
    @field_validator("temperature_unit")
    @classmethod
    def valid_temperature_unit(cls, value: str) -> str:
        if value.upper() not in {"C", "CELSIUS", "F", "FAHRENHEIT"}: raise ValueError("temperature_unit must be C or F")
        return value
    @field_validator("rainfall_unit")
    @classmethod
    def valid_rainfall_unit(cls, value: str) -> str:
        if value.lower() not in {"mm", "millimetre", "millimeter", "in", "inch", "inches"}: raise ValueError("rainfall_unit must be mm or inches")
        return value
def require_utc_datetime(value: datetime) -> datetime:
    if value.tzinfo is None or value.utcoffset() is None:
        raise ValueError("timestamp must include a timezone (ISO 8601)")
    return value.astimezone(timezone.utc)

def query_utc_datetime(value: datetime) -> datetime:
    try:
        return require_utc_datetime(value)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc

class ScheduleIn(BaseModel):
    mode: str = PydField(default="manual", min_length=1, max_length=24)
    start_at: datetime
    duration_minutes: int = PydField(gt=0, le=1440)
    @field_validator("start_at")
    @classmethod
    def validate_start_at(cls, value: datetime) -> datetime:
        return require_utc_datetime(value)

class EventIn(BaseModel):
    mode: str = PydField(default="manual", min_length=1, max_length=24); start_at: Optional[datetime] = None; end_at: Optional[datetime] = None
    duration_minutes: Optional[int] = PydField(default=None, gt=0); water_usage_liters: Optional[float] = PydField(default=None, ge=0)
    status: str = PydField(default="recorded", min_length=1, max_length=24)
    source: str = PydField(default="manual", min_length=1, max_length=40)
    @field_validator("start_at", "end_at")
    @classmethod
    def validate_event_times(cls, value: Optional[datetime]) -> Optional[datetime]:
        return require_utc_datetime(value) if value is not None else None
    @field_validator("end_at")
    @classmethod
    def validate_event_range(cls, value: Optional[datetime], info) -> Optional[datetime]:
        start = info.data.get("start_at")
        if value is not None and start is not None and value < start:
            raise ValueError("end_at must be at or after start_at")
        return value


class ScheduleOptimizeBody(BaseModel):
    constraints: Optional[dict[str, Any]] = None
class ORM(BaseModel): model_config = ConfigDict(from_attributes=True)
class FarmOut(ORM): id: str; farmer_id: str; farm_name: str; location: str; village: str; district: str; state: str; latitude: Optional[float]; longitude: Optional[float]; total_area: float; area_unit: str; created_at: datetime; updated_at: datetime
class FieldOut(ORM): id: str; farm_id: str; field_name: str; crop_type: str; soil_type: str; area: float; area_unit: str; planting_date: Optional[date]; growth_stage: Optional[str]; flow_rate_lph: Optional[float]; irrigation_type: str; created_at: datetime


class FieldThresholdIn(BaseModel):
    min_moisture: Optional[float] = PydField(default=None, ge=0, le=100)
    max_moisture: Optional[float] = PydField(default=None, ge=0, le=100)
    critical_moisture: Optional[float] = PydField(default=None, ge=0, le=100)
    ml_irrigation_probability_threshold: Optional[float] = PydField(default=None, ge=0, le=1)
    sensor_staleness_minutes: Optional[int] = PydField(default=None, gt=0)
    rapid_decline_threshold_ppm: Optional[float] = PydField(default=None, gt=0)
    min_temperature: Optional[float] = PydField(default=None)
    max_temperature: Optional[float] = PydField(default=None)

    @field_validator("max_moisture")
    @classmethod
    def validate_moisture_range(cls, v, info):
        if v is not None:
            min_m = info.data.get("min_moisture")
            if min_m is not None and v <= min_m:
                raise ValueError("max_moisture must be greater than min_moisture")
        return v

    @field_validator("critical_moisture")
    @classmethod
    def validate_critical_moisture(cls, v, info):
        if v is not None:
            min_m = info.data.get("min_moisture")
            if min_m is not None and v > min_m:
                raise ValueError("critical_moisture must be at or below min_moisture")
        return v

    @field_validator("max_temperature")
    @classmethod
    def validate_temperature_range(cls, v, info):
        if v is not None:
            min_t = info.data.get("min_temperature")
            if min_t is not None and v <= min_t:
                raise ValueError("max_temperature must be greater than min_temperature")
        return v


class FieldThresholdOut(ORM):
    id: str
    field_id: str
    min_moisture: Optional[float]
    max_moisture: Optional[float]
    critical_moisture: Optional[float]
    ml_irrigation_probability_threshold: Optional[float]
    sensor_staleness_minutes: Optional[int]
    rapid_decline_threshold_ppm: Optional[float]
    min_temperature: Optional[float]
    max_temperature: Optional[float]
    created_at: datetime
    updated_at: datetime


# --- Suggested Irrigation Method ---

class IrrigationMethodSuggestionIn(BaseModel):
    crop_type: str = PydField(min_length=1, max_length=80)
    growth_stage: Optional[str] = PydField(default=None, max_length=40)
    soil_type: str = PydField(min_length=1, max_length=80)
    area_acres: Optional[float] = PydField(default=None, gt=0)
    water_availability: Optional[str] = PydField(default="adequate", pattern="^(scarce|adequate|abundant)$")
    terrain: Optional[str] = PydField(default="flat", pattern="^(flat|undulating|hilly)$")


class IrrigationMethodSuggestionOut(BaseModel):
    suggested_method: str
    confidence: str  # high | medium | low
    reasons: list[str]
    limitations: list[str]
    rule_based: bool = True


def _suggest_irrigation_method(crop_type: str, growth_stage: Optional[str], soil_type: str, area_acres: Optional[float], water_availability: str, terrain: str) -> IrrigationMethodSuggestionOut:
    crop = crop_type.strip().lower()
    soil = soil_type.strip().lower()
    stage = (growth_stage or "").strip().lower()
    area = area_acres or 0.0

    reasons: list[str] = []
    limitations: list[str] = []
    method = "Drip Irrigation"
    confidence = "medium"

    # --- Crop-based logic ---
    rice_crops = {"rice", "paddy"}
    if crop in rice_crops:
        if water_availability == "abundant" and terrain == "flat" and soil in {"clay", "black soil", "silt"}:
            method = "Flood Irrigation"
            confidence = "high"
            reasons.append("Rice/paddy thrives under flooded conditions on flat, clay-rich terrain with abundant water.")
            limitations.append("High water consumption; not suitable for water-scarce regions.")
            limitations.append("Requires levelled fields and bunds to retain water.")
        else:
            method = "Drip Irrigation"
            confidence = "high"
            reasons.append("Drip delivers water directly to the root zone, ideal for rice when water is limited or fields are not levelled.")
            limitations.append("Higher initial investment than flood; emitter clogging risk with sediment-rich water.")
    elif crop in {"wheat", "maize", "groundnut"}:
        if soil in {"sandy", "red soil"} or water_availability == "scarce":
            method = "Drip Irrigation"
            confidence = "high"
            reasons.append(f"{crop_type} benefits from precise, frequent watering on sandy/free-draining soils.")
            limitations.append("Drip laterals need careful placement for uniform coverage across the field.")
        else:
            method = "Sprinkler Irrigation"
            confidence = "medium"
            reasons.append(f"Sprinkler provides even coverage for {crop_type} on loamy or clay soils with adequate water.")
            limitations.append("Wind drift can reduce uniformity; evaporation losses higher than drip.")
    elif crop in {"cotton", "tomato"}:
        method = "Drip Irrigation"
        confidence = "high"
        reasons.append(f"{crop_type} is a high-value row crop where drip minimizes foliar disease and water waste.")
        limitations.append("Requires filtration and pressure-compensating emitters for long runs.")
    elif crop == "sugarcane":
        if water_availability == "abundant" and terrain == "flat":
            method = "Flood Irrigation"
            confidence = "medium"
            reasons.append("Sugarcane has high water demand; flood irrigation is economical on flat land with abundant water.")
            limitations.append("Waterlogging risk; poor water-use efficiency compared to drip.")
        else:
            method = "Drip Irrigation"
            confidence = "high"
            reasons.append("Drip fertigation improves sugarcane yield and water-use efficiency.")
            limitations.append("Higher capital cost; lateral lines must withstand machinery movement.")
    else:
        # Other / unknown crop
        if area < 1.0:
            method = "Manual Irrigation"
            confidence = "medium"
            reasons.append("Small plots are best served by manual watering with low cost and simplicity.")
            limitations.append("Labour-intensive; inconsistent water application.")
        elif soil == "sandy" or water_availability == "scarce":
            method = "Drip Irrigation"
            confidence = "medium"
            reasons.append("Drip suits free-draining soils and water-scarce conditions.")
            limitations.append("Requires technical setup and maintenance.")
        else:
            method = "Sprinkler Irrigation"
            confidence = "low"
            reasons.append("Sprinkler is a general-purpose choice for mixed crops on level terrain.")
            limitations.append("Lower precision than drip; wind and evaporation losses apply.")

    # --- Soil adjustments ---
    if soil == "sandy" and method != "Drip Irrigation":
        reasons.append("Sandy soil drains quickly — drip would reduce percolation losses, but current method is retained per crop choice.")
        limitations.append("Sandy soil requires frequent, small irrigations regardless of method.")
    if soil in {"clay", "black soil"} and method == "Drip Irrigation":
        reasons.append("Clay/black soil retains moisture well; drip prevents waterlogging and runoff.")
        limitations.append("Slow infiltration on clay may require very low emitter flow rates.")

    # --- Stage adjustments ---
    if stage in {"planting", "sowing", "emergence", "seedling"}:
        reasons.append("Early growth stage needs gentle, frequent irrigation — drip or sprinkler preferred over flood.")
    if stage in {"maturity", "harvest", "senescence"}:
        reasons.append("Late stage reduces water demand — avoid over-irrigation to prevent quality loss.")

    # --- Area adjustments ---
    if area > 0:
        if area < 1.0 and method in {"Flood Irrigation", "Sprinkler Irrigation"}:
            reasons.append("Small area (<1 acre) — manual or drip is more economical than large-scale systems.")
        elif area > 5.0 and method == "Drip Irrigation":
            reasons.append("Large area (>5 acres) — drip has higher upfront cost but best long-term water efficiency.")

    # --- Water availability override ---
    if water_availability == "scarce" and method != "Drip Irrigation":
        method = "Drip Irrigation"
        confidence = "high"
        reasons = ["Water scarcity makes drip irrigation the most water-efficient choice."] + reasons
        limitations.append("Drip requires reliable filtration and power for pumps.")

    return IrrigationMethodSuggestionOut(
        suggested_method=method,
        confidence=confidence,
        reasons=reasons,
        limitations=limitations,
        rule_based=True,
    )



class NotificationOut(ORM):
    id: str
    user_id: str
    title: str
    body: str
    channel: str
    type: str
    priority: str
    data: Optional[str]
    read: bool
    resolved: bool
    resolved_at: Optional[datetime]
    created_at: datetime


# --- Notification delivery / preference models ---

class PushSubscriptionIn(BaseModel):
    endpoint: str = PydField(min_length=1)
    p256dh: str = PydField(min_length=1)
    auth: str = PydField(min_length=1)


class PushSubscriptionOut(ORM):
    id: str
    user_id: str
    endpoint: str
    p256dh: str
    auth: str
    created_at: datetime


class NotificationPreferenceIn(BaseModel):
    email_enabled: Optional[bool] = None
    sms_enabled: Optional[bool] = None
    webpush_enabled: Optional[bool] = None
    in_app_enabled: Optional[bool] = None
    irrigation_alerts: Optional[bool] = None
    weather_alerts: Optional[bool] = None
    threshold_alerts: Optional[bool] = None


class NotificationPreferenceOut(ORM):
    id: str
    user_id: str
    email_enabled: bool
    sms_enabled: bool
    webpush_enabled: bool
    in_app_enabled: bool
    irrigation_alerts: bool
    weather_alerts: bool
    threshold_alerts: bool
    updated_at: datetime


class NotificationDeliveryOut(ORM):
    id: str
    notification_id: str
    channel: str
    status: str
    provider_message_id: Optional[str]
    error: Optional[str]
    attempts: int
    created_at: datetime
    updated_at: datetime


class TestNotificationIn(BaseModel):
    channels: Optional[list[str]] = None
    title: str = PydField(default="FarmVeda test alert")
    body: str = PydField(default="This is a test notification from FarmVeda.")


class FieldReportRequest(BaseModel):
    field_id: str
    format: str = PydField(default="csv", pattern="^(csv|pdf)$")
    from_date: Optional[date] = None
    to_date: Optional[date] = None


class SensorOut(ORM): id: str; sensor_code: str; farm_id: str; field_id: str; sensor_name: str; sensor_type: str; installation_date: Optional[date]; installation_location: str; status: str; last_seen: Optional[datetime]; created_at: datetime


# --- Field sharing schemas ---

class FieldShareIn(BaseModel):
    shared_with_user_id: str = PydField(min_length=1, max_length=36)
    role: str = PydField(default="view", min_length=1, max_length=16)  # "view" or "manage"


class FieldShareOut(ORM):
    id: str
    field_id: str
    shared_with_user_id: str
    shared_by_user_id: str
    role: str
    created_at: datetime


# --- Sensor validation schemas ---

class SensorValidationLogOut(ORM):
    id: int
    sensor_id: str
    farm_id: str
    field_id: str
    recorded_at: datetime
    soil_moisture: Optional[float]
    temperature: Optional[float]
    humidity: Optional[float]
    rainfall: Optional[float]
    quality_status: str
    rejection_reason: Optional[str]
    validation_rules: Optional[str]
    created_at: datetime


class TestReadingInjectIn(BaseModel):
    sensor_code: str = PydField(min_length=1, max_length=100)
    soil_moisture: Optional[float] = None
    temperature: Optional[float] = None
    humidity: Optional[float] = None
    rainfall: Optional[float] = None
    irrigation_status: Optional[bool] = None
    recorded_at: datetime
    source: str = PydField(default="test_injector", min_length=1, max_length=64)


pwd = CryptContext(schemes=["argon2"], deprecated="auto")
bearer = HTTPBearer(
    auto_error=False,
    scheme_name="BearerAuth",
    bearerFormat="JWT",
    description="Paste the access_token returned by login. Do not include the 'Bearer ' prefix.",
)
def get_db():
    with SessionLocal() as db: yield db
def token_for(user: User, kind: str = "access") -> str:
    ttl = timedelta(minutes=settings.jwt_access_token_expire_minutes) if kind == "access" else timedelta(days=settings.jwt_refresh_token_expire_days)
    return jwt.encode({"sub": user.id, "type": kind, "exp": datetime.now(timezone.utc)+ttl}, settings.jwt_secret_key, algorithm="HS256")
def current_user(creds: HTTPAuthorizationCredentials | None = Depends(bearer), db: Session = Depends(get_db)) -> User:
    if not creds: raise HTTPException(401, "Bearer access token required")
    try:
        data = jwt.decode(creds.credentials, settings.jwt_secret_key, algorithms=["HS256"])
        if data.get("type") != "access": raise ValueError("wrong token type")
        user = db.get(User, data.get("sub"))
    except (JWTError, ValueError): user = None
    if not user: raise HTTPException(401, "Invalid or expired access token")
    return user
def owned_farm(db: Session, farm_id: str, user: User) -> Farm:
    obj = db.scalar(select(Farm).where(Farm.id == farm_id, Farm.farmer_id == user.id))
    if not obj: raise HTTPException(404, "Farm not found")
    return obj
def owned_field(db: Session, field_id: str, user: User) -> Field:
    obj = db.scalar(select(Field).join(Farm).where(Field.id == field_id, Farm.farmer_id == user.id))
    if not obj: raise HTTPException(404, "Field not found")
    return obj
def commit(db: Session):
    try: db.commit()
    except Exception:
        db.rollback(); raise

app = FastAPI(title="FarmVeda API", version="1.0.0", description="Farm, sensor, weather and advisory APIs")
app.add_middleware(CORSMiddleware, allow_origins=[settings.frontend_origin], allow_credentials=True, allow_methods=["*"], allow_headers=["Authorization", "Content-Type", "Idempotency-Key"])

# Serve built frontend (SPA) from dist folder - static assets only
DIST_DIR = Path(__file__).resolve().parents[2] / "dist"
if DIST_DIR.exists():
    app.mount("/assets", StaticFiles(directory=DIST_DIR / "assets"), name="assets")
    app.mount("/previews", StaticFiles(directory=DIST_DIR / "previews"), name="previews")
    # Serve root-level static files
    @app.get("/manifest.json", include_in_schema=False)
    async def serve_manifest():
        return FileResponse(DIST_DIR / "manifest.json")
    @app.get("/sw.js", include_in_schema=False)
    async def serve_sw():
        return FileResponse(DIST_DIR / "sw.js")
    @app.get("/farmveda-hero.png", include_in_schema=False)
    async def serve_hero():
        return FileResponse(DIST_DIR / "farmveda-hero.png")
    @app.get("/icon-192.svg", include_in_schema=False)
    async def serve_icon192():
        return FileResponse(DIST_DIR / "icon-192.svg")
    @app.get("/icon-512.svg", include_in_schema=False)
    async def serve_icon512():
        return FileResponse(DIST_DIR / "icon-512.svg")

@app.get("/health")
def health(): return {"status":"ok"}

@app.post("/api/v1/auth/register", status_code=201, response_model=AuthResponse)
def register(data: RegisterIn, db: Session = Depends(get_db)):
    email=data.email.lower()
    if db.scalar(select(User).where(User.email==email)): raise HTTPException(409,"Email is already registered")
    user=User(full_name=data.full_name.strip(),email=email,mobile_number=data.mobile_number,password_hash=pwd.hash(data.password),preferred_language=data.preferred_language)
    db.add(user)
    try:
        commit(db)
    except IntegrityError:
        raise HTTPException(409, "Email is already registered")
    return {"user":{"id":user.id,"full_name":user.full_name,"email":user.email,"preferred_language":user.preferred_language,"mobile_number":user.mobile_number or ""},"access_token":token_for(user),"refresh_token":token_for(user,"refresh"),"token_type":"bearer"}

@app.post("/api/v1/auth/login", response_model=AuthResponse)
def login(data: LoginIn, db: Session=Depends(get_db)):
    user=db.scalar(select(User).where(User.email==data.email.lower()))
    try:
        password_matches = bool(user and pwd.verify(data.password, user.password_hash))
    except (ValueError, TypeError):
        password_matches = False
    if not password_matches: raise HTTPException(401,"Incorrect email or password")
    return {"user":{"id":user.id,"full_name":user.full_name,"email":user.email,"preferred_language":user.preferred_language},"access_token":token_for(user),"refresh_token":token_for(user,"refresh"),"token_type":"bearer"}

@app.get("/api/v1/auth/me", response_model=CurrentUserResponse)
def me(user: User=Depends(current_user)): return {"id":user.id,"full_name":user.full_name,"email":user.email,"preferred_language":user.preferred_language,"mobile_number":user.mobile_number or ""}
@app.patch("/api/v1/auth/me", response_model=CurrentUserResponse)
def update_me(data: ProfileUpdateIn, db: Session=Depends(get_db), user: User=Depends(current_user)):
    for k, v in data.model_dump(exclude_unset=True).items():
        setattr(user, k, v)
    commit(db)
    return {"id":user.id,"full_name":user.full_name,"email":user.email,"preferred_language":user.preferred_language,"mobile_number":user.mobile_number or ""}
@app.post("/api/v1/auth/refresh", response_model=TokenResponse)
def refresh(data: RefreshIn, db: Session=Depends(get_db)):
    try:
        claims=jwt.decode(data.refresh_token,settings.jwt_secret_key,algorithms=["HS256"])
    except JWTError:
        raise HTTPException(401,"Invalid or expired refresh token")
    if claims.get("type")!="refresh" or not isinstance(claims.get("sub"), str):
        raise HTTPException(401,"Invalid or expired refresh token")
    user=db.get(User,claims["sub"])
    if not user: raise HTTPException(401,"Invalid or expired refresh token")
    return {"access_token":token_for(user),"refresh_token":token_for(user,"refresh"),"token_type":"bearer"}
@app.post("/api/v1/auth/logout", response_model=LogoutResponse)
def logout(user: User=Depends(current_user)): return {"detail":"Logged out. Discard the client tokens."}

@app.post("/api/v1/farms",response_model=FarmOut,status_code=201)
def create_farm(data: FarmIn,db:Session=Depends(get_db),user:User=Depends(current_user)):
    obj=Farm(**data.model_dump(),farmer_id=user.id); db.add(obj);commit(db);return obj
@app.get("/api/v1/farms",response_model=list[FarmOut])
def list_farms(db:Session=Depends(get_db),user:User=Depends(current_user),limit:int=Query(100,ge=1,le=500),offset:int=Query(0,ge=0)):
    return list(db.scalars(select(Farm).where(Farm.farmer_id==user.id).order_by(Farm.created_at.desc()).offset(offset).limit(limit)))
@app.get("/api/v1/farms/{farm_id}",response_model=FarmOut)
def get_farm(farm_id:str,db:Session=Depends(get_db),user:User=Depends(current_user)):return owned_farm(db,farm_id,user)
@app.put("/api/v1/farms/{farm_id}",response_model=FarmOut)
def update_farm(farm_id:str,data:FarmIn,db:Session=Depends(get_db),user:User=Depends(current_user)):
    obj=owned_farm(db,farm_id,user)
    used=db.scalar(select(func.coalesce(func.sum(Field.area),0)).where(Field.farm_id==farm_id)) or 0
    if used and data.area_unit!=obj.area_unit: raise HTTPException(409,"Cannot change farm area unit while fields are registered")
    if used>data.total_area: raise HTTPException(409,"Farm area cannot be less than registered field area")
    for k,v in data.model_dump().items():setattr(obj,k,v)
    commit(db);return obj
@app.delete("/api/v1/farms/{farm_id}",status_code=204)
def delete_farm(farm_id:str,db:Session=Depends(get_db),user:User=Depends(current_user)):db.delete(owned_farm(db,farm_id,user));commit(db)

@app.post("/api/v1/farms/{farm_id}/fields",response_model=FieldOut,status_code=201)
def create_field(farm_id:str,data:FieldIn,db:Session=Depends(get_db),user:User=Depends(current_user)):
    farm=owned_farm(db,farm_id,user)
    if data.area_unit!=farm.area_unit: raise HTTPException(422,"Field and farm area units must match")
    used=db.scalar(select(func.coalesce(func.sum(Field.area),0)).where(Field.farm_id==farm_id)) or 0
    if used+data.area>farm.total_area: raise HTTPException(422,"Registered field area would exceed farm area")
    obj=Field(**data.model_dump(),farm_id=farm_id);db.add(obj);commit(db);return obj
@app.get("/api/v1/farms/{farm_id}/fields",response_model=list[FieldOut])
def list_fields(farm_id:str,db:Session=Depends(get_db),user:User=Depends(current_user)):
    owned_farm(db,farm_id,user);return list(db.scalars(select(Field).where(Field.farm_id==farm_id)))
@app.get("/api/v1/fields/{field_id}",response_model=FieldOut)
def get_field(field_id:str,db:Session=Depends(get_db),user:User=Depends(current_user)):return owned_field(db,field_id,user)
@app.put("/api/v1/fields/{field_id}",response_model=FieldOut)
def update_field(field_id:str,data:FieldIn,db:Session=Depends(get_db),user:User=Depends(current_user)):
    obj=owned_field(db,field_id,user);farm=db.get(Farm,obj.farm_id)
    if data.area_unit!=farm.area_unit:raise HTTPException(422,"Field and farm area units must match")
    used=db.scalar(select(func.coalesce(func.sum(Field.area),0)).where(Field.farm_id==farm.id,Field.id!=field_id)) or 0
    if used+data.area>farm.total_area:raise HTTPException(422,"Registered field area would exceed farm area")
    for k,v in data.model_dump().items():setattr(obj,k,v)
    commit(db);return obj
@app.delete("/api/v1/fields/{field_id}",status_code=204)
def delete_field(field_id:str,db:Session=Depends(get_db),user:User=Depends(current_user)):db.delete(owned_field(db,field_id,user));commit(db)


# --- Field Threshold Endpoints ---

def _default_thresholds(crop_type: str) -> dict:
    thresholds = settings.thresholds()
    min_moist = thresholds.get(crop_type.lower(), thresholds.get("default", 35))
    return {
        "min_moisture": min_moist,
        "max_moisture": min(min_moist + 30.0, 100.0),
        "critical_moisture": max(min_moist - 10.0, 0.0),
        "ml_irrigation_probability_threshold": 0.5,
        "sensor_staleness_minutes": 120,
        "rapid_decline_threshold_ppm": 10.0,
        "min_temperature": None,
        "max_temperature": None,
    }


@app.get("/api/v1/farms/{farm_id}/fields/{field_id}/thresholds",response_model=FieldThresholdOut)
def get_field_thresholds(farm_id:str,field_id:str,db:Session=Depends(get_db),user:User=Depends(current_user)):
    """Retrieve alert thresholds for a specific field."""
    owned_farm(db,farm_id,user)
    field=owned_field(db,field_id,user)
    thr=db.scalar(select(FieldThreshold).where(FieldThreshold.field_id==field_id))
    if not thr: raise HTTPException(404,"Thresholds not found for this field")
    return thr


@app.post("/api/v1/farms/{farm_id}/fields/{field_id}/thresholds",response_model=FieldThresholdOut,status_code=201)
def create_field_thresholds(farm_id:str,field_id:str,data:FieldThresholdIn,db:Session=Depends(get_db),user:User=Depends(current_user)):
    """Create alert thresholds for a field. Prevents duplicate threshold records."""
    owned_farm(db,farm_id,user)
    field=owned_field(db,field_id,user)
    existing=db.scalar(select(FieldThreshold).where(FieldThreshold.field_id==field_id))
    if existing: raise HTTPException(409,"Thresholds already exist for this field")
    values=data.model_dump(exclude_unset=True)
    defaults=_default_thresholds(field.crop_type)
    for k,v in defaults.items():
        values.setdefault(k,v)
    obj=FieldThreshold(field_id=field_id,**values)
    db.add(obj);commit(db)
    return obj


@app.put("/api/v1/farms/{farm_id}/fields/{field_id}/thresholds",response_model=FieldThresholdOut)
def update_field_thresholds(farm_id:str,field_id:str,data:FieldThresholdIn,db:Session=Depends(get_db),user:User=Depends(current_user)):
    """Update alert thresholds for a field."""
    owned_farm(db,farm_id,user)
    field=owned_field(db,field_id,user)
    thr=db.scalar(select(FieldThreshold).where(FieldThreshold.field_id==field_id))
    if not thr: raise HTTPException(404,"Thresholds not found for this field")
    values=data.model_dump(exclude_unset=True)
    for k,v in values.items():setattr(thr,k,v)
    commit(db)
    return thr


@app.delete("/api/v1/farms/{farm_id}/fields/{field_id}/thresholds",status_code=204)
def reset_field_thresholds(farm_id:str,field_id:str,db:Session=Depends(get_db),user:User=Depends(current_user)):
    """Reset thresholds to defaults for a field."""
    owned_farm(db,farm_id,user)
    field=owned_field(db,field_id,user)
    thr=db.scalar(select(FieldThreshold).where(FieldThreshold.field_id==field_id))
    if not thr: raise HTTPException(404,"Thresholds not found for this field")
    defaults=_default_thresholds(field.crop_type)
    for k,v in defaults.items():setattr(thr,k,v)
    commit(db)


@app.get("/api/v1/farms/{farm_id}/fields/thresholds",response_model=list[FieldThresholdOut])
def list_farm_field_thresholds(farm_id:str,db:Session=Depends(get_db),user:User=Depends(current_user)):
    """Retrieve thresholds for all fields in a farm."""
    owned_farm(db,farm_id,user)
    return list(db.scalars(select(FieldThreshold).join(Field).where(Field.farm_id==farm_id).order_by(FieldThreshold.created_at)))


# --- Alert Retrieval Endpoints ---

@app.get("/api/v1/farms/{farm_id}/fields/{field_id}/alerts",response_model=list[NotificationOut])
def list_field_alerts(
    farm_id:str,
    field_id:str,
    db:Session=Depends(get_db),
    user:User=Depends(current_user),
    include_resolved:bool=False,
    limit:int=Query(100,ge=1,le=500),
    offset:int=Query(0,ge=0),
):
    """Retrieve alerts for a specific field. Requires farm and field ownership."""
    owned_farm(db,farm_id,user)
    field=owned_field(db,field_id,user)
    if field.farm_id != farm_id:
        raise HTTPException(404,"Field not found in this farm")
    q=select(Notification).where(Notification.user_id==user.id)
    if not include_resolved:
        q=q.where(Notification.resolved==False)  # noqa: E712
    q=q.order_by(Notification.created_at.desc()).offset(offset).limit(limit)
    all_alerts=list(db.scalars(q))
    # Filter by field_id stored in the JSON data column
    import json as _json
    filtered=[]
    for n in all_alerts:
        try:
            data=_json.loads(n.data or "{}")
        except Exception:
            data={}
        if data.get("field_id")==field_id:
            filtered.append(n)
    return filtered


@app.get("/api/v1/farms/{farm_id}/alerts",response_model=list[NotificationOut])
def list_farm_alerts(
    farm_id:str,
    db:Session=Depends(get_db),
    user:User=Depends(current_user),
    include_resolved:bool=False,
    limit:int=Query(100,ge=1,le=500),
    offset:int=Query(0,ge=0),
):
    """Retrieve alerts for all fields in a farm. Requires farm ownership."""
    owned_farm(db,farm_id,user)
    q=select(Notification).where(Notification.user_id==user.id)
    if not include_resolved:
        q=q.where(Notification.resolved==False)  # noqa: E712
    q=q.order_by(Notification.created_at.desc()).offset(offset).limit(limit)
    return list(db.scalars(q))


@app.patch("/api/v1/notifications/{notification_id}/read",response_model=NotificationOut)
def mark_notification_read(
    notification_id:str,
    db:Session=Depends(get_db),
    user:User=Depends(current_user),
):
    """Mark a notification as read. Requires ownership."""
    n=db.scalar(select(Notification).where(Notification.id==notification_id,Notification.user_id==user.id))
    if not n:raise HTTPException(404,"Notification not found")
    n.read=True
    commit(db)
    return n


@app.patch("/api/v1/notifications/{notification_id}/resolve",response_model=NotificationOut)
def mark_notification_resolved(
    notification_id:str,
    db:Session=Depends(get_db),
    user:User=Depends(current_user),
):
    """Mark a notification as resolved. Requires ownership."""
    from datetime import datetime, timezone
    n=db.scalar(select(Notification).where(Notification.id==notification_id,Notification.user_id==user.id))
    if not n:raise HTTPException(404,"Notification not found")
    n.resolved=True
    n.resolved_at=datetime.now(timezone.utc)
    commit(db)
    return n


@app.get("/api/v1/notifications/unread-count")
def get_unread_alert_count(
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    """Retrieve the count of unread, unresolved alerts for the current user."""
    count = db.scalar(
        select(func.count(Notification.id)).where(
            Notification.user_id == user.id,
            Notification.read == False,  # noqa: E712
            Notification.resolved == False,  # noqa: E712
        )
    ) or 0
    return {"unread_count": count}


@app.get("/api/v1/alerts", response_model=list[NotificationOut])
def list_user_alerts(
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
    include_resolved: bool = False,
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
):
    """Retrieve all alerts for the current user across all farms."""
    q = select(Notification).where(Notification.user_id == user.id)
    if not include_resolved:
        q = q.where(Notification.resolved == False)  # noqa: E712
    q = q.order_by(Notification.created_at.desc()).offset(offset).limit(limit)
    return list(db.scalars(q))


@app.get("/api/v1/farms/{farm_id}/alerts/summary")
def get_farm_alerts_summary(
    farm_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    """Get alert summary statistics for a farm."""
    from app.main import Field, select
    
    farm = owned_farm(db, farm_id, user)
    fields = list(db.scalars(select(Field).where(Field.farm_id == farm_id)))
    
    summary = {
        "farm_id": farm_id,
        "farm_name": farm.farm_name,
        "total_fields": len(fields),
        "fields_with_alerts": 0,
        "alerts_by_type": {},
        "alerts_by_priority": {"low": 0, "normal": 0, "high": 0, "urgent": 0},
        "unread_count": 0,
        "resolved_count": 0,
    }
    
    for field in fields:
        # Get alerts for this field
        q = select(Notification).where(Notification.user_id == user.id)
        alerts = list(db.scalars(q))
        import json as _json
        field_alerts = []
        for n in alerts:
            try:
                data = _json.loads(n.data or "{}")
            except Exception:
                data = {}
            if data.get("field_id") == field.id:
                field_alerts.append(n)
        
        if field_alerts:
            summary["fields_with_alerts"] += 1
            for alert in field_alerts:
                # By type
                alert_type = alert.type
                summary["alerts_by_type"][alert_type] = summary["alerts_by_type"].get(alert_type, 0) + 1
                
                # By priority
                priority = alert.priority
                if priority in summary["alerts_by_priority"]:
                    summary["alerts_by_priority"][priority] += 1
                
                # Unread/resolved counts
                if not alert.read and not alert.resolved:
                    summary["unread_count"] += 1
                if alert.resolved:
                    summary["resolved_count"] += 1
    
    return summary


@app.get("/api/v1/farms/{farm_id}/alerts/unread-count")
def get_farm_unread_alert_count(
    farm_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    """Get unread alert count for a specific farm."""
    from app.main import Field, select
    
    farm = owned_farm(db, farm_id, user)
    fields = list(db.scalars(select(Field).where(Field.farm_id == farm_id)))
    field_ids = [f.id for f in fields]
    
    if not field_ids:
        return {"farm_id": farm_id, "unread_count": 0}
    
    # Get all user alerts and filter by field_id in data
    q = select(Notification).where(
        Notification.user_id == user.id,
        Notification.read == False,  # noqa: E712
        Notification.resolved == False,  # noqa: E712
    )
    alerts = list(db.scalars(q))
    
    import json as _json
    count = 0
    for n in alerts:
        try:
            data = _json.loads(n.data or "{}")
        except Exception:
            data = {}
        if data.get("field_id") in field_ids:
            count += 1
    
    return {"farm_id": farm_id, "unread_count": count}


# --- Notification Delivery & Preference Endpoints ---


@app.post("/api/v1/notifications/push-subscriptions", response_model=PushSubscriptionOut, status_code=201)
def subscribe_push(data: PushSubscriptionIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Register a browser Push subscription (VAPID) for the current user."""
    existing = db.scalar(select(PushSubscription).where(PushSubscription.endpoint == data.endpoint))
    if existing:
        existing.p256dh = data.p256dh
        existing.auth = data.auth
        commit(db)
        return existing
    sub = PushSubscription(user_id=user.id, endpoint=data.endpoint, p256dh=data.p256dh, auth=data.auth)
    db.add(sub)
    commit(db)
    return sub


@app.delete("/api/v1/notifications/push-subscriptions/{endpoint}", status_code=204)
def unsubscribe_push(endpoint: str, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Remove a push subscription for the current user."""
    sub = db.scalar(select(PushSubscription).where(PushSubscription.user_id == user.id, PushSubscription.endpoint == endpoint))
    if not sub:
        raise HTTPException(404, "Push subscription not found")
    db.delete(sub)
    commit(db)


@app.get("/api/v1/notifications/push-subscriptions", response_model=list[PushSubscriptionOut])
def list_push_subscriptions(db: Session = Depends(get_db), user: User = Depends(current_user)):
    return list(db.scalars(select(PushSubscription).where(PushSubscription.user_id == user.id)))


@app.get("/api/v1/notifications/vapid-public-key")
def get_vapid_public_key():
    """Return the VAPID public key used to subscribe the browser to push notifications."""
    return {"public_key": settings.vapid_public_key}


@app.get("/api/v1/notifications/preferences", response_model=NotificationPreferenceOut)
def get_notification_preferences(db: Session = Depends(get_db), user: User = Depends(current_user)):
    prefs = db.scalar(select(NotificationPreference).where(NotificationPreference.user_id == user.id))
    if not prefs:
        prefs = NotificationPreference(user_id=user.id)
        db.add(prefs)
        commit(db)
    return prefs


@app.patch("/api/v1/notifications/preferences", response_model=NotificationPreferenceOut)
def update_notification_preferences(data: NotificationPreferenceIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    if data.sms_enabled:
        try:
            normalize_mobile_number(user.mobile_number or "")
            if not (user.mobile_number or "").strip():
                raise ValueError
        except ValueError:
            raise HTTPException(400, "SMS alerts are on, but no valid mobile number is on your profile. Add a valid mobile number (e.g. +91XXXXXXXXXX) before enabling SMS.")
    prefs = db.scalar(select(NotificationPreference).where(NotificationPreference.user_id == user.id))
    if not prefs:
        prefs = NotificationPreference(user_id=user.id)
        db.add(prefs)
    for k, v in data.model_dump(exclude_unset=True).items():
        setattr(prefs, k, v)
    commit(db)
    return prefs


@app.post("/api/v1/notifications/test", response_model=list[NotificationDeliveryOut])
def send_test_notification(data: TestNotificationIn, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Send a test notification across the requested channels."""
    from app.services.notification.delivery import (
        CHANNEL_EMAIL,
        CHANNEL_IN_APP,
        CHANNEL_SMS,
        CHANNEL_WEB_PUSH,
        deliver_notification,
    )
    channels = data.channels or [CHANNEL_IN_APP, CHANNEL_WEB_PUSH]
    notification = Notification(
        id=str(uuid4()),
        user_id=user.id,
        title=data.title,
        body=data.body,
        channel=CHANNEL_IN_APP,
        type="test",
        priority="normal",
        data=json.dumps({}),
        read=False,
        resolved=False,
    )
    db.add(notification)
    db.flush()
    results = deliver_notification(db, notification, user, channels)
    deliveries = []
    for res in results:
        row = db.scalar(
            select(NotificationDelivery)
            .where(
                NotificationDelivery.notification_id == notification.id,
                NotificationDelivery.channel == res.channel,
            )
            .order_by(NotificationDelivery.created_at.desc())
        )
        if row:
            deliveries.append(row)
    return deliveries


@app.get("/api/v1/notifications/{notification_id}/deliveries", response_model=list[NotificationDeliveryOut])
def list_notification_deliveries(notification_id: str, db: Session = Depends(get_db), user: User = Depends(current_user)):
    n = db.scalar(select(Notification).where(Notification.id == notification_id, Notification.user_id == user.id))
    if not n:
        raise HTTPException(404, "Notification not found")
    return list(db.scalars(select(NotificationDelivery).where(NotificationDelivery.notification_id == notification_id).order_by(NotificationDelivery.created_at.desc())))


@app.get("/api/v1/notifications/deliveries/{delivery_id}/sms-status")
def check_sms_delivery_status(delivery_id: str, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Check the current Twilio status for an SMS delivery."""
    delivery = db.scalar(select(NotificationDelivery).where(
        NotificationDelivery.id == delivery_id,
        NotificationDelivery.channel == "sms"
    ))
    if not delivery:
        raise HTTPException(404, "SMS delivery not found")
    # Verify user owns the notification
    notification = db.scalar(select(Notification).where(
        Notification.id == delivery.notification_id,
        Notification.user_id == user.id
    ))
    if not notification:
        raise HTTPException(404, "Notification not found")

    if not delivery.provider_message_id:
        return {"delivery_id": delivery_id, "status": delivery.status, "provider_message_id": None, "message": "No Twilio message ID recorded"}

    # Query Twilio for current status
    try:
        from twilio.base.exceptions import TwilioRestException  # type: ignore
        from twilio.rest import Client  # type: ignore
    except Exception as exc:
        return {"delivery_id": delivery_id, "status": delivery.status, "provider_message_id": delivery.provider_message_id, "error": f"twilio not installed: {exc}"}

    if not (settings.twilio_account_sid and settings.twilio_auth_token):
        return {"delivery_id": delivery_id, "status": delivery.status, "provider_message_id": delivery.provider_message_id, "error": "Twilio credentials not configured"}

    try:
        client = Client(settings.twilio_account_sid, settings.twilio_auth_token)
        message = client.messages(delivery.provider_message_id).fetch()
        return {
            "delivery_id": delivery_id,
            "status": delivery.status,
            "provider_message_id": delivery.provider_message_id,
            "twilio_status": message.status,
            "twilio_error_code": getattr(message, "error_code", None),
            "twilio_error_message": getattr(message, "error_message", None),
            "date_sent": getattr(message, "date_sent", None),
            "date_updated": getattr(message, "date_updated", None),
        }
    except TwilioRestException as exc:
        return {"delivery_id": delivery_id, "status": delivery.status, "provider_message_id": delivery.provider_message_id, "error": f"Twilio error {exc.code}: {exc.msg}"}
    except Exception as exc:
        return {"delivery_id": delivery_id, "status": delivery.status, "provider_message_id": delivery.provider_message_id, "error": str(exc)}


@app.post("/api/v1/farms/{farm_id}/fields/{field_id}/alerts/evaluate", response_model=dict[str, Any])
def evaluate_field_alerts_endpoint(farm_id: str, field_id: str, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Manually trigger rule-based + ML alert evaluation for a field."""
    from app.services.alert_engine import evaluate_from_latest_ml_inference

    owned_farm(db, farm_id, user)
    field = owned_field(db, field_id, user)
    result = evaluate_from_latest_ml_inference(db, field_id, user.id, field.farm_id)
    commit(db)
    return {
        "field_id": result.field_id,
        "alerts_triggered": [c.alert_type for c in result.alerts_triggered],
        "conditions_checked": result.conditions_checked,
        "errors": result.errors,
    }


@app.post("/api/v1/farms/{farm_id}/alerts/evaluate-all", response_model=dict[str, Any])
def evaluate_farm_alerts_endpoint(farm_id: str, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Manually trigger rule-based + ML alert evaluation for all fields in a farm."""
    from app.services.alert_engine import evaluate_from_latest_ml_inference
    from app.main import Field, select

    farm = owned_farm(db, farm_id, user)
    fields = list(db.scalars(select(Field).where(Field.farm_id == farm_id)))
    
    results = []
    for field in fields:
        result = evaluate_from_latest_ml_inference(db, field.id, user.id, farm_id)
        results.append({
            "field_id": field.id,
            "field_name": field.field_name,
            "alerts_triggered": [c.alert_type for c in result.alerts_triggered],
            "conditions_checked": result.conditions_checked,
            "errors": result.errors,
        })
    
    commit(db)
    return {
        "farm_id": farm_id,
        "fields_evaluated": len(results),
        "results": results,
    }


@app.post("/api/v1/admin/alerts/evaluate-all", response_model=dict[str, Any])
def evaluate_all_alerts_endpoint(db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Admin endpoint: trigger alert evaluation for all fields across all farms.
    
    Intended for background workers / cron jobs to periodically evaluate
    alert conditions that may change without new sensor data (e.g., staleness).
    """
    from app.services.alert_engine import evaluate_field_alerts
    from app.main import Field, Farm, User as UserModel, select

    # Admin check - in production, add proper role-based access control
    # For now, allow any authenticated user to trigger (but they only see their own farms)
    farms = list(db.scalars(select(Farm).where(Farm.farmer_id == user.id)))
    
    all_results = []
    for farm in farms:
        fields = list(db.scalars(select(Field).where(Field.farm_id == farm.id)))
        for field in fields:
            # Use evaluate_field_alerts directly (without ML inference) for periodic checks
            result = evaluate_field_alerts(
                db=db,
                field_id=field.id,
                user_id=user.id,
                farm_id=farm.id,
                reference_time=datetime.now(timezone.utc),
                ml_probability=None,
            )
            all_results.append({
                "farm_id": farm.id,
                "farm_name": farm.farm_name,
                "field_id": field.id,
                "field_name": field.field_name,
                "alerts_triggered": [c.alert_type for c in result.alerts_triggered],
                "conditions_checked": result.conditions_checked,
                "errors": result.errors,
            })
    
    commit(db)
    return {
        "farms_evaluated": len(farms),
        "total_fields_evaluated": len(all_results),
        "results": all_results,
    }


# --- Field Report Endpoints ---


@app.post("/api/v1/farms/{farm_id}/fields/{field_id}/reports")
def generate_field_report(farm_id: str, field_id: str, data: FieldReportRequest, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Generate a downloadable field report (CSV or PDF)."""
    owned_farm(db, farm_id, user)
    field = owned_field(db, field_id, user)

    q = select(SensorReading).where(SensorReading.field_id == field_id)
    if data.from_date:
        q = q.where(SensorReading.recorded_at >= data.from_date)
    if data.to_date:
        q = q.where(SensorReading.recorded_at <= data.to_date)
    readings = list(db.scalars(q.order_by(SensorReading.recorded_at.desc()).limit(500)))

    filename = f"field_report_{field_id}"

    if data.format == "csv":
        import csv as _csv
        import io as _io
        buf = _io.StringIO()
        writer = _csv.writer(buf)
        writer.writerow(["recorded_at", "sensor_id", "soil_moisture", "temperature", "humidity", "rainfall", "irrigation_status", "quality_status"])
        for r in readings:
            writer.writerow([r.recorded_at.isoformat(), r.sensor_id, r.soil_moisture, r.temperature, r.humidity, r.rainfall, r.irrigation_status, r.quality_status])
        content = buf.getvalue().encode("utf-8")
        return StreamingResponse(
            _io.BytesIO(content),
            media_type="text/csv",
            headers={"Content-Disposition": f'attachment; filename="{filename}.csv"'},
        )

    # PDF via reportlab (graceful 500 if unavailable)
    try:
        from reportlab.lib import colors  # type: ignore
        from reportlab.lib.pagesizes import letter  # type: ignore
        from reportlab.lib.styles import getSampleStyleSheet  # type: ignore
        from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle  # type: ignore
    except Exception as exc:
        raise HTTPException(500, f"PDF generation not available: {exc}")
    import io as _io
    buf = _io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=letter)
    styles = getSampleStyleSheet()
    elements = []
    elements.append(Paragraph(f"Field Report: {field.field_name}", styles["Title"]))
    elements.append(Spacer(1, 12))
    elements.append(Paragraph(f"Farm: {field.farm.farm_name if field.farm else ''}", styles["Normal"]))
    elements.append(Paragraph(f"Crop: {field.crop_type} | Area: {field.area} {field.area_unit}", styles["Normal"]))
    elements.append(Paragraph(f"Generated: {datetime.now(timezone.utc).isoformat()}", styles["Normal"]))
    elements.append(Spacer(1, 18))
    elements.append(Paragraph("Recent Sensor Readings", styles["Heading2"]))
    table_data = [["Recorded At", "Soil Moisture %", "Temp C", "Humidity %", "Rainfall mm", "Quality"]]
    for r in readings[:50]:
        table_data.append([
            r.recorded_at.isoformat(),
            f"{r.soil_moisture:.1f}" if r.soil_moisture is not None else "-",
            f"{r.temperature:.1f}" if r.temperature is not None else "-",
            f"{r.humidity:.1f}" if r.humidity is not None else "-",
            f"{r.rainfall:.1f}" if r.rainfall is not None else "-",
            r.quality_status or "valid",
        ])
    table = Table(table_data, repeatRows=1)
    table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#2E8B57")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("GRID", (0, 0), (-1, -1), 0.5, colors.grey),
        ("FONTSIZE", (0, 0), (-1, -1), 8),
    ]))
    elements.append(table)
    doc.build(elements)
    content = buf.getvalue()
    return StreamingResponse(
        _io.BytesIO(content),
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}.pdf"'},
    )


@app.post("/api/v1/sensors",response_model=SensorOut,status_code=201)
def create_sensor(data:SensorIn,db:Session=Depends(get_db),user:User=Depends(current_user)):
    farm=owned_farm(db,data.farm_id,user);field=owned_field(db,data.field_id,user)
    if field.farm_id!=farm.id:raise HTTPException(422,"Sensor field must belong to its farm")
    if db.scalar(select(Sensor).where(Sensor.sensor_code==data.sensor_code)):raise HTTPException(409,"Sensor code is already registered")
    obj=Sensor(**data.model_dump());db.add(obj);commit(db);return obj
@app.get("/api/v1/sensors",response_model=list[SensorOut])
def list_sensors(db:Session=Depends(get_db),user:User=Depends(current_user),limit:int=Query(100,ge=1,le=500),offset:int=Query(0,ge=0)):
    return list(db.scalars(select(Sensor).join(Farm).where(Farm.farmer_id==user.id).offset(offset).limit(limit)))
@app.get("/api/v1/fields/{field_id}/sensors",response_model=list[SensorOut])
def field_sensors(field_id:str,db:Session=Depends(get_db),user:User=Depends(current_user)):
    owned_field(db,field_id,user);return list(db.scalars(select(Sensor).where(Sensor.field_id==field_id)))
@app.get("/api/v1/sensors/{sensor_id}",response_model=SensorOut)
def get_sensor(sensor_id:str,db:Session=Depends(get_db),user:User=Depends(current_user)):
    s=db.scalar(select(Sensor).join(Farm).where(Sensor.id==sensor_id,Farm.farmer_id==user.id))
    if not s:raise HTTPException(404,"Sensor not found")
    return s
@app.put("/api/v1/sensors/{sensor_id}",response_model=SensorOut)
def update_sensor(sensor_id:str,data:SensorIn,db:Session=Depends(get_db),user:User=Depends(current_user)):
    obj=get_sensor(sensor_id,db,user);owned_farm(db,data.farm_id,user);field=owned_field(db,data.field_id,user)
    if field.farm_id!=data.farm_id:raise HTTPException(422,"Sensor field must belong to its farm")
    for k,v in data.model_dump().items():setattr(obj,k,v)
    commit(db);return obj
@app.delete("/api/v1/sensors/{sensor_id}",status_code=204)
def delete_sensor(sensor_id:str,db:Session=Depends(get_db),user:User=Depends(current_user)):db.delete(get_sensor(sensor_id,db,user));commit(db)

def normalize_reading(data:ReadingIn) -> dict[str,Any]:
    vals=data.model_dump(); m=vals["soil_moisture"]
    if m is not None and vals["moisture_unit"]=="fraction":m*=100
    t=vals["temperature"]
    if t is not None and vals["temperature_unit"].upper() in {"F","FAHRENHEIT"}:t=(t-32)*5/9
    rain=vals["rainfall"]
    if rain is not None and vals["rainfall_unit"].lower() in {"in","inch","inches"}:rain*=25.4
    checks=[("soil_moisture",m,0,100),("humidity",vals["humidity"],0,100),("temperature",t,settings.temperature_min_c,settings.temperature_max_c)]
    for name,value,low,high in checks:
        if value is not None and (not math.isfinite(value) or not low<=value<=high):raise ValueError(f"{name} must be between {low} and {high} after unit conversion")
    if rain is not None and (not math.isfinite(rain) or rain<0):raise ValueError("rainfall must be a finite non-negative value")
    stamp=vals["timestamp"].astimezone(timezone.utc)
    if stamp>datetime.now(timezone.utc)+timedelta(minutes=5):raise ValueError("timestamp is too far in the future")
    if not any(vals[k] is not None for k in ("soil_moisture","temperature","humidity","rainfall")):raise ValueError("at least one measurement is required")
    return {"soil_moisture":m,"temperature":t,"humidity":vals["humidity"],"rainfall":rain,"irrigation_status":vals["irrigation_status"],"recorded_at":stamp,"source_timestamp":stamp,"source":vals["source"]}


def _validate_reading_rules(normalized:dict[str,Any], sensor:Sensor, db:Session) -> tuple[str, list[str]]:
    """Apply sensor validation rules: sudden jump, flatline.
    Out-of-range is handled by normalize_reading (raises ValueError).
    Returns (quality_status, rules_triggered)."""
    rules: list[str] = []
    moisture = normalized.get("soil_moisture")

    # Rule 1: Sudden jump → flagged (moisture change > 20 from previous reading)
    if moisture is not None:
        prev = db.scalar(
            select(SensorReading.soil_moisture)
            .where(SensorReading.sensor_id == sensor.id)
            .order_by(SensorReading.recorded_at.desc())
            .offset(1)
        )
        if prev is not None and abs(moisture - prev) > 20:
            rules.append("sudden_jump:soil_moisture")

    # Rule 2: Flatline → flagged (same moisture for last 5 readings including this one)
    if moisture is not None:
        recent = db.scalars(
            select(SensorReading.soil_moisture)
            .where(SensorReading.sensor_id == sensor.id)
            .order_by(SensorReading.recorded_at.desc())
            .limit(5)
        ).all()
        if len(recent) >= 5 and all(r == moisture for r in recent):
            rules.append("flatline:soil_moisture")

    if rules:
        return "flagged", rules
    return "accepted", []


def ingest_one(data:ReadingIn,db:Session,user:User)->dict[str,Any]:
    sensor_query=select(Sensor).join(Farm).where(Farm.farmer_id==user.id)
    sensor_query=sensor_query.where(Sensor.id==data.sensor_id) if data.sensor_id else sensor_query.where(Sensor.sensor_code==data.sensor_code)
    sensor=db.scalar(sensor_query)
    if not sensor:raise ValueError("sensor_code is not registered to this account")
    if sensor.sensor_code!=data.sensor_code or (data.farm_id is not None and sensor.farm_id!=data.farm_id) or (data.field_id is not None and sensor.field_id!=data.field_id):
        raise ValueError("submitted sensor, farm and field do not match the registered sensor")
    if sensor.status.lower() in {"inactive","disabled"}:raise ValueError("sensor is inactive")
    normalized=normalize_reading(data)
    if db.scalar(select(SensorReading.id).where(SensorReading.sensor_id==sensor.id,SensorReading.recorded_at==normalized["recorded_at"])):raise ValueError("duplicate reading for sensor and timestamp")

    quality_status, rules = _validate_reading_rules(normalized, sensor, db)

    reading = SensorReading(
        sensor_id=sensor.id, farm_id=sensor.farm_id, field_id=sensor.field_id,
        quality_status="valid" if quality_status == "accepted" else quality_status, **normalized,
    )
    db.add(reading)
    if quality_status == "flagged":
        log_entry = SensorValidationLog(
            sensor_id=sensor.id, farm_id=sensor.farm_id, field_id=sensor.field_id,
            recorded_at=normalized["recorded_at"],
            soil_moisture=normalized["soil_moisture"], temperature=normalized["temperature"],
            humidity=normalized["humidity"], rainfall=normalized["rainfall"],
            quality_status="flagged", rejection_reason=None,
            validation_rules=",".join(rules),
        )
        db.add(log_entry)
    sensor.last_seen = datetime.now(timezone.utc)
    db.flush()
    return {"accepted": True, "quality_status": quality_status, "validation_rules": rules,
            "reading_id": reading.id, "sensor_id": sensor.id, "sensor_code": sensor.sensor_code,
            "farm_id": sensor.farm_id, "field_id": sensor.field_id, "recorded_at": reading.recorded_at}


def _log_rejected_reading(sensor: Sensor, data: ReadingIn, db: Session, reason: str) -> None:
    """Log an out-of-range reading as rejected without storing it as a SensorReading."""
    try:
        stamp = data.timestamp.astimezone(timezone.utc)
    except Exception:
        stamp = datetime.now(timezone.utc)
    log_entry = SensorValidationLog(
        sensor_id=sensor.id, farm_id=sensor.farm_id, field_id=sensor.field_id,
        recorded_at=stamp,
        soil_moisture=data.soil_moisture, temperature=data.temperature,
        humidity=data.humidity, rainfall=data.rainfall,
        quality_status="rejected", rejection_reason=reason,
        validation_rules="out_of_range",
    )
    db.add(log_entry)
    db.flush()


@app.post("/api/v1/ingestion/readings",status_code=201)
def ingest(data:ReadingIn,db:Session=Depends(get_db),user:User=Depends(current_user)):
    try:
        result=ingest_one(data,db,user);commit(db)
        # --- Alert integration: evaluate thresholds after sensor ingestion ---
        try:
            from app.services.alert_engine import evaluate_field_alerts
            sensor=db.scalar(select(Sensor).where(Sensor.id==result["sensor_id"]))
            if sensor:
                evaluate_field_alerts(
                    db=db,
                    field_id=result["field_id"],
                    user_id=user.id,
                    farm_id=result["farm_id"],
                    reference_time=result["recorded_at"],
                )
                commit(db)
        except Exception as exc:
            log.warning(f"Alert evaluation after ingestion failed for field {result.get('field_id')}: {exc}")
        return result
    except ValueError as e:
        db.rollback()
        msg = str(e)
        # Log out-of-range rejections in the validation log
        if "must be between" in msg or "rainfall must be" in msg:
            try:
                sensor = db.scalar(select(Sensor).where(Sensor.sensor_code == data.sensor_code))
                if sensor:
                    _log_rejected_reading(sensor, data, db, msg)
                    commit(db)
            except Exception:
                pass
        log.warning("Rejected reading %s: %s", data.sensor_code, e)
        raise HTTPException(422, str(e))
    except IntegrityError as e:
        db.rollback()
        constraint = getattr(getattr(e.orig, "diag", None), "constraint_name", None)
        message = str(e.orig).lower()
        if constraint == "uq_reading_sensor_time" or ("sensor_readings.sensor_id" in message and "recorded_at" in message):
            raise HTTPException(409,"duplicate reading for sensor and timestamp")
        raise
    except Exception as e:
        db.rollback()
        if "uq_reading_sensor_time" in str(e):raise HTTPException(409,"duplicate reading for sensor and timestamp")
        raise
@app.post("/api/v1/ingestion/readings/batch")
def ingest_batch(items:list[ReadingIn]=Body(min_length=1,max_length=500),db:Session=Depends(get_db),user:User=Depends(current_user)):
    accepted=[];rejected=[]
    for i,item in enumerate(items):
        try:
            result=ingest_one(item,db,user);db.commit();accepted.append(result)
        except Exception as e:
            db.rollback();message=str(e.detail if isinstance(e,HTTPException) else e)
            log.warning("Rejected batch reading index=%d sensor=%s: %s",i,item.sensor_code,message)
            rejected.append({"index":i,"sensor_code":item.sensor_code,"error":message})
    return {"accepted":accepted,"rejected":rejected,"accepted_count":len(accepted),"rejected_count":len(rejected),"ingested_at":datetime.now(timezone.utc)}


# ============================================================
# Phase 7: Technical View (demo-only) — sensor validation
# ============================================================

def _is_demo_user(user: User) -> bool:
    return user.email in {"demo@farmveda.com", "farmveda@demo.com"}


@app.get("/api/v1/technical/sensor-validation", response_model=list[SensorValidationLogOut])
def list_sensor_validation_logs(
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
    sensor_id: Optional[str] = Query(None),
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
):
    """Demo-only: list sensor validation logs (accepted / flagged / rejected)."""
    if not _is_demo_user(user):
        raise HTTPException(403, "Technical view is only available for demo accounts")
    q = select(SensorValidationLog).join(Sensor).join(Farm).where(Farm.farmer_id == user.id)
    if sensor_id:
        q = q.where(SensorValidationLog.sensor_id == sensor_id)
    q = q.order_by(SensorValidationLog.created_at.desc()).offset(offset).limit(limit)
    return list(db.scalars(q))


@app.post("/api/v1/technical/inject-reading", status_code=201)
def inject_test_reading(
    data: TestReadingInjectIn,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    """Demo-only: inject a test sensor reading. Writes only to demo-account sensors."""
    if not _is_demo_user(user):
        raise HTTPException(403, "Test reading injector is only available for demo accounts")
    from pydantic import TypeAdapter

    reading_in = TypeAdapter(ReadingIn).validate_python({
        "sensor_code": data.sensor_code,
        "soil_moisture": data.soil_moisture,
        "temperature": data.temperature,
        "humidity": data.humidity,
        "rainfall": data.rainfall,
        "irrigation_status": data.irrigation_status,
        "timestamp": data.recorded_at,
        "source": data.source,
    })
    try:
        result = ingest_one(reading_in, db, user)
        commit(db)
        return result
    except ValueError as e:
        db.rollback()
        raise HTTPException(422, str(e))


# ============================================================
# Phase 7: Field Sharing — view and manage roles
# ============================================================

def _check_field_access(db: Session, field_id: str, user: User, require_manage: bool = False) -> Field:
    """Check if user has access to a field (owner, or share with view/manage role)."""
    field = db.scalar(select(Field).join(Farm).where(Field.id == field_id, Farm.farmer_id == user.id))
    if field:
        return field
    share = db.scalar(select(FieldShare).where(FieldShare.field_id == field_id, FieldShare.shared_with_user_id == user.id))
    if not share:
        raise HTTPException(404, "Field not found or not shared with you")
    if require_manage and share.role != "manage":
        raise HTTPException(403, "Manage role required for this action")
    return db.scalar(select(Field).where(Field.id == field_id))


@app.get("/api/v1/fields/{field_id}/shares", response_model=list[FieldShareOut])
def list_field_shares(
    field_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    """List shares for a field (owner only)."""
    field = _check_field_access(db, field_id, user, require_manage=True)
    return list(db.scalars(select(FieldShare).where(FieldShare.field_id == field_id)))


@app.post("/api/v1/fields/{field_id}/shares", response_model=FieldShareOut, status_code=201)
def create_field_share(
    field_id: str,
    data: FieldShareIn,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    """Share a field with another user (owner only)."""
    field = _check_field_access(db, field_id, user, require_manage=True)
    if data.role not in {"view", "manage"}:
        raise HTTPException(400, "role must be 'view' or 'manage'")
    target = db.get(User, data.shared_with_user_id)
    if not target:
        raise HTTPException(404, "Target user not found")
    existing = db.scalar(select(FieldShare).where(FieldShare.field_id == field_id, FieldShare.shared_with_user_id == data.shared_with_user_id))
    if existing:
        existing.role = data.role
        commit(db)
        return existing
    share = FieldShare(field_id=field_id, shared_with_user_id=data.shared_with_user_id,
                       shared_by_user_id=user.id, role=data.role)
    db.add(share)
    commit(db)
    return share


@app.delete("/api/v1/fields/{field_id}/shares/{share_id}", status_code=204)
def delete_field_share(
    field_id: str,
    share_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    """Revoke a field share (owner only)."""
    field = _check_field_access(db, field_id, user, require_manage=True)
    share = db.scalar(select(FieldShare).where(FieldShare.id == share_id, FieldShare.field_id == field_id))
    if not share:
        raise HTTPException(404, "Share not found")
    db.delete(share)
    commit(db)


@app.get("/api/v1/fields/{field_id}/access")
def check_field_access(
    field_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    """Check current user's access level to a field."""
    field = db.scalar(select(Field).join(Farm).where(Field.id == field_id, Farm.farmer_id == user.id))
    if field:
        return {"field_id": field_id, "access": "owner", "role": "manage"}
    share = db.scalar(select(FieldShare).where(FieldShare.field_id == field_id, FieldShare.shared_with_user_id == user.id))
    if share:
        return {"field_id": field_id, "access": "shared", "role": share.role}
    raise HTTPException(404, "Field not found or not shared with you")

def field_readings(db:Session,field_id:str,from_at:Optional[datetime],to_at:Optional[datetime],limit:int=1000):
    q=select(SensorReading).where(SensorReading.field_id==field_id)
    if from_at:q=q.where(SensorReading.recorded_at>=from_at)
    if to_at:q=q.where(SensorReading.recorded_at<=to_at)
    return list(db.scalars(q.order_by(SensorReading.recorded_at.desc()).limit(limit)))
def range_args(period:str,from_at:Optional[datetime],to_at:Optional[datetime]):
    now=datetime.now(timezone.utc)
    if from_at or to_at:
        start = query_utc_datetime(from_at) if from_at else datetime.min.replace(tzinfo=timezone.utc)
        end = query_utc_datetime(to_at) if to_at else now
        if end < start: raise HTTPException(422, "to_at must be at or after from_at")
        return start, end
    days={"24h":1,"7d":7,"30d":30}.get(period)
    if not days:raise HTTPException(422,"period must be 24h, 7d, or 30d")
    return now-timedelta(days=days),now

def project_moisture_six_hours(readings: list[SensorReading]) -> Optional[float]:
    """Explainable linear trend projection for the demo; not trained ML."""
    if len(readings) < 2:
        return None
    first_time = readings[0].recorded_at
    xs = [(r.recorded_at - first_time).total_seconds() / 3600 for r in readings]
    ys = [float(r.soil_moisture) for r in readings if r.soil_moisture is not None]
    if len(ys) != len(xs):
        return None
    x_mean = sum(xs) / len(xs)
    y_mean = sum(ys) / len(ys)
    denominator = sum((x - x_mean) ** 2 for x in xs)
    slope = sum((x - x_mean) * (y - y_mean) for x, y in zip(xs, ys)) / denominator if denominator else 0.0
    return max(0.0, min(100.0, ys[-1] + slope * 6))

def as_utc(value: datetime) -> datetime:
    """Normalize DB datetimes; SQLite test rows may come back naive."""
    if value.tzinfo is None or value.utcoffset() is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)
@app.get("/api/v1/analytics/{metric}/{field_id}")
def analytics_metric(metric:str,field_id:str,period:str="7d",from_at:Optional[datetime]=None,to_at:Optional[datetime]=None,db:Session=Depends(get_db),user:User=Depends(current_user)):
    owned_field(db,field_id,user)
    col={"moisture":SensorReading.soil_moisture,"temperature":SensorReading.temperature,"humidity":SensorReading.humidity}.get(metric)
    if col is None:raise HTTPException(404,"Unknown analytics metric")
    start,end=range_args(period,from_at,to_at)
    rows=db.execute(select(func.avg(col),func.min(col),func.max(col),func.count(col)).where(SensorReading.field_id==field_id,SensorReading.recorded_at>=start,SensorReading.recorded_at<=end)).one()
    points=list(db.execute(select(SensorReading.recorded_at,col).where(SensorReading.field_id==field_id,SensorReading.recorded_at>=start,SensorReading.recorded_at<=end).order_by(SensorReading.recorded_at).limit(2000)))
    return {"field_id":field_id,"metric":metric,"average":rows[0],"minimum":rows[1],"maximum":rows[2],"count":rows[3],"data":[{"timestamp":p[0],"value":p[1]} for p in points]}
@app.get("/api/v1/analytics/sensors/{sensor_id}/history")
def sensor_history(sensor_id:str,from_at:Optional[datetime]=None,to_at:Optional[datetime]=None,limit:int=Query(500,ge=1,le=5000),db:Session=Depends(get_db),user:User=Depends(current_user)):
    sensor=get_sensor(sensor_id,db,user);q=select(SensorReading).where(SensorReading.sensor_id==sensor.id)
    start = query_utc_datetime(from_at) if from_at else None
    end = query_utc_datetime(to_at) if to_at else None
    if start and end and end < start: raise HTTPException(422,"to_at must be at or after from_at")
    if start:q=q.where(SensorReading.recorded_at>=start)
    if end:q=q.where(SensorReading.recorded_at<=end)
    return list(db.scalars(q.order_by(SensorReading.recorded_at.desc()).limit(limit)))
@app.get("/api/v1/analytics/field/{field_id}/summary")
def field_summary(field_id:str,period:str="7d",db:Session=Depends(get_db),user:User=Depends(current_user)):
    owned_field(db,field_id,user);start,end=range_args(period,None,None)
    row=db.execute(select(func.avg(SensorReading.soil_moisture),func.min(SensorReading.soil_moisture),func.max(SensorReading.soil_moisture),func.avg(SensorReading.temperature),func.avg(SensorReading.humidity),func.sum(SensorReading.rainfall),func.count(SensorReading.id),func.max(SensorReading.recorded_at)).where(SensorReading.field_id==field_id,SensorReading.recorded_at>=start,SensorReading.recorded_at<=end)).one()
    return dict(zip(["average_moisture","minimum_moisture","maximum_moisture","average_temperature","average_humidity","total_rainfall","number_of_readings","last_updated"],row))

async def weather_call(farm:Farm,forecast:bool,days:int=5,override_lat:Optional[float]=None,override_lon:Optional[float]=None)->dict[str,Any]:
    provider=settings.weather_provider.lower()
    if provider=="enabled":
        # Auto-select based on configured API keys
        if settings.openweather_api_key:
            provider="openweathermap"
        elif settings.tomorrow_api_key:
            provider="tomorrow"
        else:
            return {"provider": "none", "data_status": "no_provider", "hint": "No weather API key configured. Set OPENWEATHER_API_KEY or TOMORROW_API_KEY."}
    lat=override_lat if override_lat is not None else farm.latitude
    lon=override_lon if override_lon is not None else farm.longitude
    if lat is None or lon is None: return {"provider": "none", "data_status": "no_coordinates", "hint": "Add coordinates for accurate weather or pass latitude/longitude query params"}
    if provider=="openweathermap":
        if not settings.openweather_api_key:raise HTTPException(503,"OpenWeatherMap API key is not configured")
        endpoint="https://api.openweathermap.org/data/2.5/forecast" if forecast else "https://api.openweathermap.org/data/2.5/weather"
        params={"lat":lat,"lon":lon,"appid":settings.openweather_api_key,"units":"metric"}
        if forecast:params["cnt"]=str(min(days*8,40))
    elif provider=="tomorrow":
        if not settings.tomorrow_api_key:raise HTTPException(503,"Tomorrow.io API key is not configured")
        endpoint="https://api.tomorrow.io/v4/weather/forecast" if forecast else "https://api.tomorrow.io/v4/weather/realtime"
        params={"location":f"{lat},{lon}","apikey":settings.tomorrow_api_key,"timesteps":"1d" if forecast else "current"}
    else:raise HTTPException(503,"Configured weather provider is unsupported")
    try:
        async with httpx.AsyncClient(timeout=8) as client:
            response=await client.get(endpoint,params=params);response.raise_for_status();payload=response.json()
    except httpx.HTTPStatusError as e:
        code=503 if e.response.status_code==429 else 502
        raise HTTPException(code,"Weather provider rate limit or service error")
    except httpx.HTTPError:raise HTTPException(502,"Weather provider is unavailable")
    except (ValueError, json.JSONDecodeError):raise HTTPException(502,"Weather provider returned an invalid response")
    with SessionLocal() as db:
        db.add(WeatherRecord(farm_id=farm.id,observed_at=datetime.now(timezone.utc),payload=json.dumps(payload),provider=provider));db.commit()
    return {"provider":provider,"data_status":"live","data":payload}
async def cached_weather(farm:Farm,db:Session):
    record=db.scalar(select(WeatherRecord).where(WeatherRecord.farm_id==farm.id).order_by(WeatherRecord.observed_at.desc()))
    if record and record.observed_at>=datetime.now(timezone.utc)-timedelta(hours=3):return {"provider":record.provider,"data_status":"cached","observed_at":record.observed_at,"data":json.loads(record.payload)}
    raise HTTPException(503,"Weather is currently unavailable and no recent cached snapshot exists")
@app.get("/api/v1/weather/current")
async def weather_current(farm_id:str,latitude:Optional[float]=Query(None,ge=-90,le=90),longitude:Optional[float]=Query(None,ge=-180,le=180),db:Session=Depends(get_db),user:User=Depends(current_user)):
    farm=owned_farm(db,farm_id,user)
    try:return await weather_call(farm,False,override_lat=latitude,override_lon=longitude)
    except HTTPException as e:
        if e.status_code==422:raise
        return await cached_weather(farm,db)
@app.get("/api/v1/weather/forecast")
async def weather_forecast(farm_id:str,days:int=Query(5,ge=1,le=5),latitude:Optional[float]=Query(None,ge=-90,le=90),longitude:Optional[float]=Query(None,ge=-180,le=180),db:Session=Depends(get_db),user:User=Depends(current_user)):
    farm=owned_farm(db,farm_id,user)
    try:return await weather_call(farm,True,days,override_lat=latitude,override_lon=longitude)
    except HTTPException as e:
        if e.status_code==422:raise
        return await cached_weather(farm,db)
@app.get("/api/v1/weather/history")
def weather_history(farm_id:str,db:Session=Depends(get_db),user:User=Depends(current_user),limit:int=Query(100,ge=1,le=1000)):
    owned_farm(db,farm_id,user)
    return [{"observed_at":r.observed_at,"provider":r.provider,"data":json.loads(r.payload)} for r in db.scalars(select(WeatherRecord).where(WeatherRecord.farm_id==farm_id).order_by(WeatherRecord.observed_at.desc()).limit(limit))]


# --- AI Chat (Sarvam) ---
class AIChatRequest(BaseModel):
    message: str
    farm_id: Optional[str] = None
    field_id: Optional[str] = None

class AIChatResponse(BaseModel):
    response: str
    source: str  # "sarvam" or "rule-based-fallback"
    warning: Optional[str] = None

def _build_farm_context(db: Session, user: User, farm_id: Optional[str], field_id: Optional[str]) -> dict[str, Any]:
    """Gather real farm context for the AI system prompt. Only the logged-in user's data."""
    context: dict[str, Any] = {
        "farm": None,
        "field": None,
        "crop": None,
        "stage": None,
        "soil": None,
        "latest_moisture": None,
        "moisture_timestamp": None,
        "weather_forecast": None,
        "irrigation_recommendation": None,
        "data_stale": False,
        "data_missing": [],
    }
    now = datetime.now(timezone.utc)

    # Resolve farm
    farm = None
    if farm_id:
        farm = owned_farm(db, farm_id, user)
    else:
        # Use the user's first farm
        farms = list(db.scalars(select(Farm).where(Farm.farmer_id == user.id).limit(1)))
        farm = farms[0] if farms else None
    if farm:
        context["farm"] = {"id": farm.id, "name": farm.farm_name, "location": farm.location, "total_area": farm.total_area, "area_unit": farm.area_unit}

    # Resolve field
    field = None
    if field_id:
        field = owned_field(db, field_id, user)
    elif farm:
        fields = list(db.scalars(select(Field).where(Field.farm_id == farm.id).limit(1)))
        field = fields[0] if fields else None
    if field:
        context["field"] = {"id": field.id, "name": field.field_name, "crop_type": field.crop_type, "soil_type": field.soil_type, "area_acres": field.area}
        context["crop"] = field.crop_type
        context["soil"] = field.soil_type

    # Latest moisture reading
    if field:
        latest = db.scalar(select(SensorReading).where(SensorReading.field_id == field.id).order_by(SensorReading.recorded_at.desc()))
        if latest:
            latest_at = as_utc(latest.recorded_at)
            context["latest_moisture"] = latest.soil_moisture
            context["moisture_timestamp"] = latest_at.isoformat() if latest_at else None
            if latest.recorded_at and now - latest_at > timedelta(hours=24):
                context["data_stale"] = True
                context["data_missing"].append("recent soil moisture reading")
        else:
            context["data_missing"].append("soil moisture reading")

    # Weather forecast (from cached weather records)
    if farm:
        weather_records = list(db.scalars(select(WeatherRecord).where(WeatherRecord.farm_id == farm.id).order_by(WeatherRecord.observed_at.desc()).limit(3)))
        if weather_records:
            context["weather_forecast"] = [json.loads(r.payload) for r in weather_records]
        else:
            context["data_missing"].append("weather forecast")

    # Current irrigation recommendation
    if field:
        try:
            rec = recommendation(field_id=field.id, db=db, user=user)
            context["irrigation_recommendation"] = rec
        except Exception:
            context["data_missing"].append("irrigation recommendation")

    return context

async def _call_sarvam_api(messages: list[dict[str, str]], max_tokens: int = 1000) -> str:
    """Call Sarvam AI chat API. Raises on error."""
    if not settings.sarvam_api_key:
        raise RuntimeError("SARVAM_API_KEY not configured")
    payload = {
        "model": "sarvam-105b",
        "messages": messages,
        "max_tokens": max_tokens,
    }
    async with httpx.AsyncClient(timeout=30) as client:
        response = await client.post(
            "https://api.sarvam.ai/v2/chat/completions",
            headers={"Authorization": f"Bearer {settings.sarvam_api_key}", "Content-Type": "application/json"},
            json=payload,
        )
        if response.status_code == 429:
            raise RuntimeError("rate_limit")
        response.raise_for_status()
        data = response.json()
        return data["choices"][0]["message"]["content"]

@app.post("/api/v1/ai/chat", response_model=AIChatResponse)
async def ai_chat(body: AIChatRequest, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Chat with FarmVeda AI assistant using Sarvam AI backend. Only the logged-in user's farm data is used."""
    if not body.message or not body.message.strip():
        raise HTTPException(400, "Message is required")

    context = _build_farm_context(db, user, body.farm_id, body.field_id)

    # Build system prompt with real farm context
    missing = context.get("data_missing", [])
    stale = context.get("data_stale", False)
    context_lines = []
    if context["farm"]:
        context_lines.append(f"Farm: {context['farm']['name']} ({context['farm']['location']}), {context['farm']['total_area']} {context['farm']['area_unit']}")
    if context["field"]:
        context_lines.append(f"Field: {context['field']['name']}, Crop: {context['field']['crop_type']}, Soil: {context['field']['soil_type']}")
    if context["latest_moisture"] is not None:
        context_lines.append(f"Latest soil moisture: {context['latest_moisture']}% (recorded {context['moisture_timestamp'] or 'unknown time'})")
    else:
        context_lines.append("Latest soil moisture: not available")
    if context["weather_forecast"]:
        context_lines.append(f"Weather forecast: available ({len(context['weather_forecast'])} records)")
    else:
        context_lines.append("Weather forecast: not available")
    if context["irrigation_recommendation"]:
        context_lines.append(f"Irrigation recommendation: {context['irrigation_recommendation'].get('reason', 'N/A')}")
    else:
        context_lines.append("Irrigation recommendation: not available")

    system_prompt = (
        "You are FarmVeda AI, a farming assistant for Indian farmers. "
        "Answer in the same language as the user's message. "
        "Use ONLY the real farm context provided below. "
        "Do NOT invent sensor readings, weather values, or pesticide doses. "
        "If data is missing or stale, say so clearly. "
        "Never give pesticide dosages without telling the farmer to consult a local agricultural expert. "
        "Irrigation advice is advisory only - nothing starts or stops a real pump. "
        "Keep responses short, practical, and farmer-friendly.\n\n"
        + "\n".join(context_lines)
    )

    warnings: list[str] = []
    if missing:
        warnings.append("Missing data: " + ", ".join(missing))
    if stale:
        warnings.append("Some data is stale (older than 24 hours)")

    # Try Sarvam AI API
    try:
        ai_text = await _call_sarvam_api([
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": body.message},
        ])
        return AIChatResponse(response=ai_text, source="sarvam", warning="; ".join(warnings) if warnings else None)
    except RuntimeError as e:
        if str(e) == "rate_limit":
            return AIChatResponse(
                response="The AI service is rate-limited. Please try again in a moment.",
                source="error",
                warning="; ".join(warnings) if warnings else None,
            )
        # Missing API key or other runtime error -> rule-based fallback labelled as such
        fallback = (
            "I'm running in local fallback mode (Sarvam AI key not configured). "
            "I can only give general guidance based on your farm data, not detailed AI answers. "
            "Please set SARVAM_API_KEY in the backend .env for full assistant features."
        )
        return AIChatResponse(response=fallback, source="rule-based-fallback", warning="; ".join(warnings) if warnings else None)
    except httpx.HTTPStatusError as e:
        if e.response.status_code == 429:
            return AIChatResponse(
                response="The AI service is rate-limited. Please try again in a moment.",
                source="error",
                warning="; ".join(warnings) if warnings else None,
            )
        return AIChatResponse(
            response="The AI service is temporarily unavailable. Please try again later.",
            source="error",
            warning="; ".join(warnings) if warnings else None,
        )
    except httpx.TimeoutException:
        return AIChatResponse(
            response="The AI request timed out. Please try again.",
            source="error",
            warning="; ".join(warnings) if warnings else None,
        )
    except httpx.HTTPError:
        return AIChatResponse(
            response="Cannot reach the AI service. Please check your connection and try again.",
            source="error",
            warning="; ".join(warnings) if warnings else None,
        )

@app.get("/api/v1/irrigation/recommendation/{field_id}")
def recommendation(field_id:str,db:Session=Depends(get_db),user:User=Depends(current_user)):
    field=owned_field(db,field_id,user);now=datetime.now(timezone.utc)
    latest=db.scalar(select(SensorReading).where(SensorReading.field_id==field_id).order_by(SensorReading.recorded_at.desc()))
    recent=list(db.scalars(select(SensorReading).where(SensorReading.field_id==field_id,SensorReading.soil_moisture.is_not(None),SensorReading.recorded_at>=now-timedelta(hours=48)).order_by(SensorReading.recorded_at.asc()).limit(500)))
    projected=project_moisture_six_hours(recent)
    sources={r.source for r in recent}
    data_label=("synthetic_demo_data" if sources and all(s.startswith("synthetic") for s in sources)
                else "mixed_synthetic_and_user_data" if any(s.startswith("synthetic") for s in sources)
                else "user_sensor_data")
    base={"field_id":field_id,"generated_at":now,"method":"crop_threshold_and_6h_moisture_trend","advisory_only":True,"prediction_horizon_hours":6,"predicted_moisture_percent":round(projected,2) if projected is not None else None,"data_label":data_label,"model_disclaimer":"Experimental trend projection for demonstration only; not a trained model or real-world validated prediction."}
    latest_at = as_utc(latest.recorded_at) if latest else None
    if not latest or now-latest_at>timedelta(hours=24) or latest.soil_moisture is None:
        result={**base,"irrigation_recommended":None,"priority":"unknown","current_soil_moisture":latest.soil_moisture if latest else None,"reason":"Recent soil moisture data is insufficient or stale.","weather_consideration":"No reliable current weather assessment.","recommended_action":"Check the sensor and soil moisture before deciding."}
    else:
        thresholds=settings.thresholds();threshold=thresholds.get(field.crop_type.lower(),thresholds.get("default",35))
        rain_recent=db.scalar(select(func.coalesce(func.sum(SensorReading.rainfall),0)).where(SensorReading.field_id==field_id,SensorReading.recorded_at>=now-timedelta(hours=24))) or 0
        current_dry=latest.soil_moisture<threshold
        predicted_dry=projected is not None and projected<threshold
        dry=current_dry or predicted_dry
        delay=dry and rain_recent>=8
        high_temp=latest.temperature is not None and latest.temperature>=35
        result={**base,"irrigation_recommended":bool(dry and not delay),"priority":"high" if dry and not delay else "normal","current_soil_moisture":latest.soil_moisture,"threshold":threshold,"reason":f"{'Current or projected' if predicted_dry and not current_dry else 'Current'} soil moisture is below the configured {field.crop_type} threshold ({threshold}%)." if dry else f"Current and projected moisture are at or above the configured {field.crop_type} threshold ({threshold}%).","weather_consideration":"Recent rainfall suggests delaying irrigation." if delay else "No significant recent rainfall recorded; live forecast is not configured.","recommended_action":"Delay irrigation and monitor soil moisture." if delay else "Consider irrigating the field and review again after watering." if dry else "Irrigation is not currently required.","high_temperature_warning":high_temp,"water_management_note":"Crop-specific moisture thresholds are configurable; recommendation is advisory only."}
    return result
# --- Missing Irrigation Recommendation Endpoints ---

class SimulateIn(BaseModel):
    # Critical features required for ML inference (matching ML_FEATURES)
    soil_moisture: float = PydField(ge=0, le=100)
    moisture_change_1h: float = PydField(ge=-100, le=100)
    moisture_change_6h: float = PydField(ge=-100, le=100)
    moisture_change_24h: float = PydField(ge=-100, le=100)
    # Weather features (optional - ML handles NaN natively)
    weather_temp: Optional[float] = PydField(default=None, ge=-50, le=70)
    weather_humidity: Optional[float] = PydField(default=None, ge=0, le=100)
    weather_pressure: Optional[float] = PydField(default=None, ge=800, le=1200)
    weather_wind_speed: Optional[float] = PydField(default=None, ge=0, le=200)
    weather_rain: Optional[float] = PydField(default=None, ge=0, le=500)
    # Irrigation history features (optional)
    hours_since_last_irrigation: Optional[float] = PydField(default=None, ge=0, le=168)
    irrigation_minutes_past_24h: Optional[float] = PydField(default=None, ge=0, le=1440)
    # Cyclical time features (optional - computed from hour/day if provided)
    hour_of_day: Optional[int] = PydField(default=None, ge=0, le=23)
    day_of_week: Optional[int] = PydField(default=None, ge=0, le=6)
    crop_type: Optional[str] = PydField(default=None, min_length=1, max_length=80)
    crop_growth_stage: Optional[str] = PydField(default=None, min_length=1, max_length=40)

@app.post("/api/v1/irrigation-recommendation/simulate")
def simulate_recommendation(data: SimulateIn, db: Session = Depends(get_db)):
    """Stateless ML simulation endpoint - no database writes."""
    import math
    from app.main import settings
    import pandas as pd
    from app.services.ml_inference import _load_models, get_model_info, _validate_feature_vector, _run_classifier_inference, _run_regressor_inference
    # Build feature vector in ML_FEATURES order
    features = []
    for fname in ML_FEATURES:
        if fname == "soil_moisture":
            features.append(data.soil_moisture)
        elif fname == "moisture_change_1h":
            features.append(data.moisture_change_1h)
        elif fname == "moisture_change_6h":
            features.append(data.moisture_change_6h)
        elif fname == "moisture_change_24h":
            features.append(data.moisture_change_24h)
        elif fname == "weather_temp":
            features.append(data.weather_temp)
        elif fname == "weather_humidity":
            features.append(data.weather_humidity)
        elif fname == "weather_pressure":
            features.append(data.weather_pressure)
        elif fname == "weather_wind_speed":
            features.append(data.weather_wind_speed)
        elif fname == "weather_rain":
            features.append(data.weather_rain)
        elif fname == "hour_sin":
            if data.hour_of_day is not None:
                features.append(math.sin(2 * math.pi * data.hour_of_day / 24.0))
            else:
                features.append(float('nan'))
        elif fname == "hour_cos":
            if data.hour_of_day is not None:
                features.append(math.cos(2 * math.pi * data.hour_of_day / 24.0))
            else:
                features.append(float('nan'))
        elif fname == "weekday_sin":
            if data.day_of_week is not None:
                features.append(math.sin(2 * math.pi * data.day_of_week / 7.0))
            else:
                features.append(float('nan'))
        elif fname == "weekday_cos":
            if data.day_of_week is not None:
                features.append(math.cos(2 * math.pi * data.day_of_week / 7.0))
            else:
                features.append(float('nan'))
        elif fname == "hours_since_last_irrigation":
            features.append(data.hours_since_last_irrigation)
        elif fname == "irrigation_minutes_past_24h":
            features.append(data.irrigation_minutes_past_24h)
        elif fname == "crop_growth_stage":
            if data.crop_growth_stage:
                stage_key = data.crop_growth_stage.strip().lower()
                stage_map = {
                    "planting": 0.0, "sowing": 0.0,
                    "emergence": 1.0, "seedling": 1.0,
                    "vegetative": 2.0, "tillering": 2.0,
                    "flowering": 3.0, "reproductive": 3.0,
                    "fruiting": 4.0, "grain_fill": 4.0,
                    "maturity": 5.0, "ripening": 5.0,
                    "harvest": 6.0, "senescence": 6.0,
                }
                features.append(stage_map.get(stage_key, float('nan')))
            else:
                features.append(float('nan'))
        else:
            features.append(float('nan'))
    # Check if we have all critical features
    critical = ["soil_moisture", "moisture_change_1h", "moisture_change_6h", "moisture_change_24h"]
    critical_idx = [ML_FEATURES.index(f) for f in critical]
    if any(isinstance(features[i], float) and features[i] != features[i] for i in critical_idx):
        return {
            "simulated": True,
            "status": "limited_data",
            "recommendation": None,
            "probability": None,
            "suggested_minutes": None,
            "reasons": ["Missing critical sensor features for ML inference"],
        }
    # Lazy load models
    _load_models()
    model_info = get_model_info()
    if not model_info.classifier_loaded or not model_info.regressor_loaded:
        threshold = 35
        if data.crop_type:
            from app.main import settings
            threshold = settings.thresholds().get(data.crop_type.lower(), threshold)
        dry = data.soil_moisture is not None and data.soil_moisture < threshold
        return {
            "simulated": True,
            "status": "ok",
            "recommendation": "irrigate_now" if dry else "not_needed",
            "probability": 0.8 if dry else 0.2,
            "suggested_minutes": max(15, min(120, int((threshold - data.soil_moisture) * 2))) if dry else 0,
            "reasons": ["Rule-based threshold logic (ML models not loaded)"],
            "model_version": "rule_based_v1",
        }
    feature_df = pd.DataFrame([features], columns=ML_FEATURES)
    valid, errors = _validate_feature_vector(features, ML_FEATURES)
    if not valid:
        return {
            "simulated": True,
            "status": "error",
            "recommendation": None,
            "probability": None,
            "suggested_minutes": None,
            "reasons": errors,
        }
    prob, pred = None, False
    try:
        prob, pred = _run_classifier_inference(feature_df)
    except Exception as exc:
        log.warning(f"ML classifier inference failed: {exc}; falling back to rule-based")
    try:
        predicted_minutes = _run_regressor_inference(feature_df)
    except Exception as exc:
        log.warning(f"ML regressor inference failed: {exc}; falling back to rule-based")
        predicted_minutes = 0
    
    # Rule-based fallback when ML inference is unavailable (e.g., model feature mismatch)
    ml_available = prob is not None
    reasons = []
    if not ml_available:
        threshold = 35
        if data.crop_type:
            threshold = settings.thresholds().get(data.crop_type.lower(), threshold)
        dry = data.soil_moisture is not None and data.soil_moisture < threshold
        irrigation_required = dry
        prob = 0.8 if dry else 0.2
        if dry:
            predicted_minutes = max(15, min(120, int((threshold - data.soil_moisture) * 2)))
            reasons.append(f"Rule-based threshold: soil_moisture {data.soil_moisture:.1f}% < threshold {threshold}%")
        else:
            predicted_minutes = 0
            reasons.append(f"Rule-based threshold: soil_moisture {data.soil_moisture:.1f}% >= threshold {threshold}%")
    else:
        irrigation_required = bool(pred)
    if prob is not None and prob >= 0.5:
        reasons.append(f"ML classifier probability {prob:.2f} >= 0.5")
    else:
        reasons.append(f"ML classifier probability {prob if prob is not None else 'N/A'} < 0.5 or unavailable")
    if data.soil_moisture is not None:
        reasons.append(f"Soil moisture {data.soil_moisture:.1f}%")
    if data.moisture_change_1h is not None:
        reasons.append(f"1h moisture change {data.moisture_change_1h:+.1f}%")
    if data.moisture_change_24h is not None:
        reasons.append(f"24h moisture change {data.moisture_change_24h:+.1f}%")
    if data.weather_temp is not None and data.weather_temp >= 35:
        reasons.append(f"High temperature {data.weather_temp:.1f}°C")
    if data.hours_since_last_irrigation is not None and data.hours_since_last_irrigation > 48:
        reasons.append(f"No irrigation for {data.hours_since_last_irrigation:.1f} hours")
    if data.irrigation_minutes_past_24h is not None and data.irrigation_minutes_past_24h > 0:
        reasons.append(f"Recent irrigation {data.irrigation_minutes_past_24h:.0f} min in 24h")
    if data.weather_rain is not None and data.weather_rain > 5:
        reasons.append(f"Recent rainfall {data.weather_rain:.1f}mm")
    return {
        "simulated": True,
        "status": "ok",
        "recommendation": "irrigate_now" if irrigation_required else "not_needed",
        "probability": round(prob, 4) if prob is not None else None,
        "suggested_minutes": predicted_minutes if irrigation_required else 0,
        "reasons": reasons,
        "model_version": model_info.model_version,
    }


@app.post("/farms/{farm_id}/fields/{field_id}/irrigation-recommendation")
def field_irrigation_recommendation_alias(farm_id: str, field_id: str, db: Session = Depends(get_db), user: User = Depends(current_user)):
    return field_irrigation_recommendation(farm_id, field_id, db, user)


@app.get("/farms/{farm_id}/fields/{field_id}/irrigation-recommendation")
def field_irrigation_recommendation_get_alias(farm_id: str, field_id: str, db: Session = Depends(get_db), user: User = Depends(current_user)):
    return field_irrigation_recommendation(farm_id, field_id, db, user)


@app.get("/farms/{farm_id}/irrigation-recommendations")
def farm_irrigation_recommendations_alias(farm_id: str, db: Session = Depends(get_db), user: User = Depends(current_user)):
    return farm_irrigation_recommendations(farm_id, db, user)


# --- Soil moisture characteristics by soil type (volumetric %, typical) ---
SOIL_MOISTURE_PROPS = {
    "sandy": {"wilting_point": 10.0, "field_capacity": 25.0},
    "clay": {"wilting_point": 20.0, "field_capacity": 45.0},
    "loamy": {"wilting_point": 15.0, "field_capacity": 35.0},
    "silt": {"wilting_point": 12.0, "field_capacity": 30.0},
    "black soil": {"wilting_point": 18.0, "field_capacity": 40.0},
    "red soil": {"wilting_point": 12.0, "field_capacity": 28.0},
}

ACRE_TO_M2 = 4046.86


def _soil_props(soil_type: str) -> dict[str, float]:
    return SOIL_MOISTURE_PROPS.get(soil_type.strip().lower(), {"wilting_point": 15.0, "field_capacity": 35.0})


def _calculate_water_depth_and_volume(
    current_moisture: Optional[float],
    soil_type: str,
    area_acres: Optional[float],
    flow_rate_lph: Optional[float],
) -> dict[str, Any]:
    """Calculate water depth (mm), volume (L), and pump runtime (min)."""
    props = _soil_props(soil_type)
    wilting_point = props["wilting_point"]
    field_capacity = props["field_capacity"]

    result: dict[str, Any] = {
        "wilting_point": wilting_point,
        "field_capacity": field_capacity,
        "current_moisture_pct": current_moisture,
        "water_depth_mm": None,
        "water_volume_liters": None,
        "pump_runtime_minutes": None,
        "available_water_pct": None,
    }

    if current_moisture is None:
        return result

    # Available water percentage: (current - WP) / (FC - WP) * 100, clamped 0-100
    fc_wp_diff = field_capacity - wilting_point
    if fc_wp_diff > 0:
        aw = (current_moisture - wilting_point) / fc_wp_diff * 100.0
        result["available_water_pct"] = max(0.0, min(100.0, round(aw, 1)))

    # Water depth needed to bring moisture up to field capacity
    if current_moisture < field_capacity:
        depth_mm = round(field_capacity - current_moisture, 1)
        result["water_depth_mm"] = depth_mm

        # Volume: 1 mm over 1 m² = 1 liter
        if area_acres and area_acres > 0:
            area_m2 = area_acres * ACRE_TO_M2
            volume_liters = round(depth_mm * area_m2, 2)
            result["water_volume_liters"] = volume_liters

            # Pump runtime: minutes = liters / (LPH / 60)
            if flow_rate_lph and flow_rate_lph > 0:
                runtime_min = round(volume_liters / (flow_rate_lph / 60.0), 1)
                result["pump_runtime_minutes"] = runtime_min

    return result


@app.get("/api/v1/farms/{farm_id}/fields/{field_id}/irrigation-recommendation")
def field_irrigation_recommendation(farm_id: str, field_id: str, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Field-scoped irrigation recommendation with safety override."""
    from app.services.ml_inference import run_ml_inference
    from app.main import SensorReading, select, func, timedelta, as_utc
    owned_farm(db, farm_id, user)
    field = owned_field(db, field_id, user)
    now = datetime.now(timezone.utc)
    latest = db.scalar(select(SensorReading).where(SensorReading.field_id == field_id).order_by(SensorReading.recorded_at.desc()))
    ml_result = run_ml_inference(db, field_id, now)
    safety_override = False
    if latest and latest.soil_moisture is not None:
        from app.main import settings
        thresholds = settings.thresholds()
        threshold = thresholds.get(field.crop_type.lower(), thresholds.get("default", 35))
        if latest.soil_moisture < threshold:
            safety_override = True
            ml_result.irrigation_required_within_6h = True
            ml_result.recommendation_source = "ml" if ml_result.recommendation_source == "ml" else "rule_based"
            if ml_result.predicted_irrigation_minutes == 0 or ml_result.predicted_irrigation_minutes is None:
                ml_result.predicted_irrigation_minutes = max(15, min(120, int((threshold - latest.soil_moisture) * 2)))
    latest_at = as_utc(latest.recorded_at) if latest else None
    readings_24h = db.scalar(select(func.count(SensorReading.id)).where(
        SensorReading.field_id == field_id,
        SensorReading.soil_moisture.is_not(None),
        SensorReading.recorded_at >= now - timedelta(hours=24)
    )) or 0
    if not latest or now - latest_at > timedelta(hours=24) or latest.soil_moisture is None:
        status = "no_recent_data"
    elif readings_24h < 10:
        status = "limited_data"
    else:
        status = "ok"
    
    # When no recent data, don't return stale values
    if status == "no_recent_data":
        current_moisture_val = None
        rec = None
        prob = None
        minutes = None
        reasons = ["No recent soil moisture data (older than 24 hours)"]
    else:
        current_moisture_val = latest.soil_moisture if latest else None
        rec = "irrigate_now" if ml_result.irrigation_required_within_6h else "not_needed"
        if ml_result.recommendation_source == "rule_based" and not safety_override and ml_result.irrigation_required_within_6h:
            rec = "delay_irrigation"
        prob = ml_result.irrigation_probability
        minutes = ml_result.predicted_irrigation_minutes
        reasons = ml_result.warnings or []

    # Water depth, volume, pump runtime, available-water bar
    water_calc = _calculate_water_depth_and_volume(
        current_moisture=current_moisture_val,
        soil_type=field.soil_type,
        area_acres=field.area,
        flow_rate_lph=field.flow_rate_lph,
    )
    # Prefer ML predicted minutes over water calc runtime when both exist
    pump_runtime = minutes if minutes is not None else water_calc.get("pump_runtime_minutes")

    # --- Alert integration: evaluate threshold/ML alerts after inference ---
    try:
        from app.services.alert_engine import evaluate_field_alerts
        evaluate_field_alerts(
            db=db,
            field_id=field_id,
            user_id=user.id,
            farm_id=farm_id,
            reference_time=now,
            ml_probability=ml_result.irrigation_probability,
        )
        commit(db)
    except Exception as exc:
        log.warning(f"Alert evaluation after ML inference failed for field {field_id}: {exc}")
    return {
        "field_id": field_id,
        "field_name": field.field_name,
        "crop_type": field.crop_type,
        "status": status,
        "recommendation": rec,
        "probability": prob,
        "suggested_minutes": minutes,
        "current_moisture": current_moisture_val,
        "safety_override": safety_override,
        "fallback_method": ml_result.fallback_reason if ml_result.recommendation_source == "rule_based" else None,
        "recommendation_source": ml_result.recommendation_source,
        "last_reading_at": latest_at.isoformat() if latest_at else None,
        "last_reading_age_hours": round((now - latest_at).total_seconds() / 3600, 1) if latest_at else None,
        "data_source": latest.source if latest else None,
        "stale": status == "no_recent_data",
        "reasons": reasons,
        "model_version": ml_result.model_version,
        # Phase 4: Water depth, volume, pump runtime, available-water bar
        "water_depth_mm": water_calc["water_depth_mm"],
        "water_volume_liters": water_calc["water_volume_liters"],
        "pump_runtime_minutes": pump_runtime,
        "wilting_point": water_calc["wilting_point"],
        "field_capacity": water_calc["field_capacity"],
        "available_water_pct": water_calc["available_water_pct"],
    }


@app.get("/api/v1/farms/{farm_id}/irrigation-recommendations")
def farm_irrigation_recommendations(farm_id: str, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Farm-scoped multi-field irrigation recommendations."""
    from app.main import Field, select
    from app.services.ml_inference import run_ml_inference
    from app.main import SensorReading, func, timedelta, as_utc
    farm = owned_farm(db, farm_id, user)
    fields = list(db.scalars(select(Field).where(Field.farm_id == farm_id)))
    has_coords = farm.latitude is not None and farm.longitude is not None
    field_results = []
    irrigate_now_count = 0
    no_recent_data_count = 0
    for field in fields:
        now = datetime.now(timezone.utc)
        latest = db.scalar(select(SensorReading).where(SensorReading.field_id == field.id).order_by(SensorReading.recorded_at.desc()))
        ml_result = run_ml_inference(db, field.id, now)
        safety_override = False
        if latest and latest.soil_moisture is not None:
            from app.main import settings
            thresholds = settings.thresholds()
            threshold = thresholds.get(field.crop_type.lower(), thresholds.get("default", 35))
            if latest.soil_moisture < threshold:
                safety_override = True
                ml_result.irrigation_required_within_6h = True
                if ml_result.predicted_irrigation_minutes == 0 or ml_result.predicted_irrigation_minutes is None:
                    ml_result.predicted_irrigation_minutes = max(15, min(120, int((threshold - latest.soil_moisture) * 2)))
        latest_at = as_utc(latest.recorded_at) if latest else None
        readings_24h = db.scalar(select(func.count(SensorReading.id)).where(
            SensorReading.field_id == field.id,
            SensorReading.soil_moisture.is_not(None),
            SensorReading.recorded_at >= now - timedelta(hours=24)
        )) or 0
        if not latest or now - latest_at > timedelta(hours=24) or latest.soil_moisture is None:
            status = "no_recent_data"
            no_recent_data_count += 1
        elif readings_24h < 10:
            status = "limited_data"
        else:
            status = "ok"
        
        # When no recent data, don't return stale values
        if status == "no_recent_data":
            current_moisture_val = None
            rec = None
            prob = None
            minutes = None
        else:
            current_moisture_val = latest.soil_moisture if latest else None
            rec = "irrigate_now" if ml_result.irrigation_required_within_6h else "not_needed"
            if ml_result.recommendation_source == "rule_based" and not safety_override and ml_result.irrigation_required_within_6h:
                rec = "delay_irrigation"
            prob = ml_result.irrigation_probability
            minutes = ml_result.predicted_irrigation_minutes
        if rec == "irrigate_now":
            irrigate_now_count += 1
        field_results.append({
            "field_id": field.id,
            "field_name": field.field_name,
            "crop_type": field.crop_type,
            "status": status,
            "recommendation": rec,
            "probability": prob,
            "suggested_minutes": minutes,
            "current_moisture": current_moisture_val,
            "safety_override": safety_override,
            "fallback_method": ml_result.fallback_reason if ml_result.recommendation_source == "rule_based" else None,
        })
    if irrigate_now_count > 0:
        headline = f"{irrigate_now_count} field(s) need water today"
    elif no_recent_data_count == len(fields):
        headline = "No recent sensor data for any field"
    else:
        headline = "All fields have adequate moisture"
    return {
        "farm_id": farm_id,
        "farm_name": farm.farm_name,
        "has_coordinates": has_coords,
        "coordinates_hint": "Add coordinates for accurate weather" if not has_coords else None,
        "fields": field_results,
        "summary": {
            "total_fields": len(fields),
            "irrigate_now_count": irrigate_now_count,
            "no_recent_data_count": no_recent_data_count,
            "headline": headline,
        },
    }


class MLModelInfo(BaseModel):
    name: str
    path: str
    type: str
    model_version: Optional[str] = None
    feature_names: Optional[list[str]] = None
    trained_at: Optional[str] = None
    validation_mae: Optional[float] = None
    size_bytes: Optional[int] = None


class MLCandidateResult(BaseModel):
    name: str
    validation_mae: Optional[float] = None
    status: str
    error: Optional[str] = None


class MLTrainResponse(BaseModel):
    trained_models: list[MLCandidateResult]
    best_model: Optional[str] = None
    saved_artifact: Optional[str] = None
    config: Optional[dict[str, Any]] = None


@app.get("/api/v1/ml/models", response_model=list[MLModelInfo])
def list_ml_models():
    """List available ML model artifacts with metadata."""
    models_dir = Path(__file__).resolve().parents[1] / "ml" / "models"
    results = []
    if not models_dir.exists():
        return results
    for p in sorted(models_dir.glob("*.joblib")):
        info = MLModelInfo(
            name=p.stem,
            path=str(p),
            type="joblib",
            size_bytes=p.stat().st_size if p.exists() else None,
        )
        meta_path = models_dir / f"{p.stem}_metadata.json"
        if meta_path.exists():
            try:
                import json as _json
                meta = _json.loads(meta_path.read_text(encoding="utf-8"))
                info.model_version = meta.get("model_version")
                info.feature_names = meta.get("feature_names")
                info.trained_at = meta.get("trained_at")
            except Exception:
                pass
        results.append(info)
    return results


@app.get("/api/v1/ml/comparison", response_model=dict[str, Any])
def ml_model_comparison():
    """Compare trained candidate models from the last training run."""
    state_path = Path(__file__).resolve().parents[2] / "ml" / "data" / "processed" / ".training_candidates.joblib"
    config_path = Path(__file__).resolve().parents[2] / "ml" / "data" / "processed" / ".training_config.json"
    if not state_path.exists() or not config_path.exists():
        return {"status": "no_training_data", "models": [], "best_model": None}
    import json as _json
    try:
        candidates = joblib.load(state_path)
        config = _json.loads(config_path.read_text(encoding="utf-8"))
    except Exception as e:
        return {"status": "error", "error": str(e), "models": [], "best_model": None}
    models = []
    best_name = None
    best_mae = None
    val_mae = config.get("validation_mae", {})
    for name in candidates:
        mae = val_mae.get(name)
        models.append({"name": name, "validation_mae": mae, "status": "trained"})
        if mae is not None and (best_mae is None or mae < best_mae):
            best_mae = mae
            best_name = name
    return {"status": "ok", "models": models, "best_model": best_name, "config": config}


class MLPredictBody(BaseModel):
    field_id: str


@app.post("/api/v1/ml/predict")
def ml_predict(body: MLPredictBody, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Run ML inference for a single field and return the result."""
    owned_field(db, body.field_id, user)
    from app.services.ml_inference import run_ml_inference
    result = run_ml_inference(db, body.field_id)
    return result.to_dict()


@app.post("/api/v1/ml/train", response_model=MLTrainResponse)
def train_ml_models():
    """Train candidate ML models and export the best as the production artifact."""
    train_path = Path(__file__).resolve().parents[2] / "ml" / "training" / "train.py"
    if not train_path.exists():
        raise HTTPException(404, "Training script not found")
    import subprocess, sys, json as _json
    try:
        proc = subprocess.run([sys.executable, str(train_path)], capture_output=True, text=True, cwd=str(train_path.parent.parent), timeout=600)
    except subprocess.TimeoutExpired:
        raise HTTPException(504, "Training timed out")
    except Exception as e:
        raise HTTPException(500, f"Training failed: {e}")
    state_path = Path(__file__).resolve().parents[2] / "ml" / "data" / "processed" / ".training_candidates.joblib"
    config_path = Path(__file__).resolve().parents[2] / "ml" / "data" / "processed" / ".training_config.json"
    if not state_path.exists() or not config_path.exists():
        return MLTrainResponse(
            trained_models=[MLCandidateResult(name="unknown", status="failed", error="No output produced")],
            best_model=None,
            saved_artifact=None,
            config=None,
        )
    import joblib as _joblib
    candidates = _joblib.load(state_path)
    config = _json.loads(config_path.read_text(encoding="utf-8"))
    val_mae = config.get("validation_mae", {})
    trained = []
    best_name = None
    best_mae = None
    for name, model in candidates.items():
        mae = val_mae.get(name)
        trained.append(MLCandidateResult(name=name, validation_mae=mae, status="trained"))
        if mae is not None and (best_mae is None or mae < best_mae):
            best_mae = mae
            best_name = name
    saved_artifact = None
    if best_name:
        models_dir = Path(__file__).resolve().parents[2] / "ml" / "models"
        models_dir.mkdir(parents=True, exist_ok=True)
        dest = models_dir / "irrigation_regressor.joblib"
        _joblib.dump(candidates[best_name], dest, compress=3)
        saved_artifact = str(dest)
        meta = {
            "model_version": "2.0.0",
            "feature_names": config.get("features", ML_FEATURES),
            "trained_at": datetime.now(timezone.utc).isoformat(),
            "best_model": best_name,
            "validation_mae": best_mae,
        }
        (models_dir / "irrigation_metadata.json").write_text(_json.dumps(meta, indent=2), encoding="utf-8")
    return MLTrainResponse(
        trained_models=trained,
        best_model=best_name,
        saved_artifact=saved_artifact,
        config=config,
    )


@app.post("/api/v1/demo/reset-scenarios")
def reset_demo_scenarios(db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Reset demo scenarios for demo user only."""
    if user.email not in ["demo@farmveda.com", "farmveda@demo.com"]:
        raise HTTPException(403, "This endpoint is only available for demo accounts")
    from scripts.seed_demo_scenarios import seed_scenarios_for_user
    result = seed_scenarios_for_user(db, user)
    return result

@app.get("/api/v1/irrigation/{field_id}/status")
def irrigation_status(field_id:str,db:Session=Depends(get_db),user:User=Depends(current_user)):
    owned_field(db,field_id,user);latest=db.scalar(select(IrrigationEvent).where(IrrigationEvent.field_id==field_id).order_by(IrrigationEvent.start_at.desc()))
    return {"field_id":field_id,"status":latest.status if latest else "unknown","mode":latest.mode if latest else None,"last_event":latest.start_at if latest else None,"hardware_control":False}
@app.get("/api/v1/irrigation/{field_id}/schedules")
def schedules(field_id:str,db:Session=Depends(get_db),user:User=Depends(current_user)):
    owned_field(db,field_id,user);return list(db.scalars(select(IrrigationSchedule).where(IrrigationSchedule.field_id==field_id).order_by(IrrigationSchedule.start_at)))
@app.post("/api/v1/irrigation/{field_id}/schedules",status_code=201)
def create_schedule(field_id:str,data:ScheduleIn,db:Session=Depends(get_db),user:User=Depends(current_user)):
    owned_field(db,field_id,user);obj=IrrigationSchedule(field_id=field_id,**data.model_dump());db.add(obj);commit(db);return obj
@app.put("/api/v1/irrigation/schedules/{schedule_id}")
def update_schedule(schedule_id:str,data:ScheduleIn,db:Session=Depends(get_db),user:User=Depends(current_user)):
    obj=db.scalar(select(IrrigationSchedule).join(Field).join(Farm).where(IrrigationSchedule.id==schedule_id,Farm.farmer_id==user.id))
    if not obj:raise HTTPException(404,"Schedule not found")
    for k,v in data.model_dump().items():setattr(obj,k,v)
    commit(db);return obj
@app.delete("/api/v1/irrigation/schedules/{schedule_id}",status_code=204)
def delete_schedule(schedule_id:str,db:Session=Depends(get_db),user:User=Depends(current_user)):
    obj=db.scalar(select(IrrigationSchedule).join(Field).join(Farm).where(IrrigationSchedule.id==schedule_id,Farm.farmer_id==user.id))
    if not obj:raise HTTPException(404,"Schedule not found")
    db.delete(obj);commit(db)
@app.get("/api/v1/irrigation/{field_id}/history")
def irrigation_history(field_id:str,db:Session=Depends(get_db),user:User=Depends(current_user)):
    owned_field(db,field_id,user);return list(db.scalars(select(IrrigationEvent).where(IrrigationEvent.field_id==field_id).order_by(IrrigationEvent.start_at.desc()).limit(500)))
@app.post("/api/v1/irrigation/{field_id}/events",status_code=201)
def irrigation_event(field_id:str,data:EventIn,db:Session=Depends(get_db),user:User=Depends(current_user)):
    owned_field(db,field_id,user);obj=IrrigationEvent(field_id=field_id,**data.model_dump(exclude_none=True));db.add(obj);commit(db);return {"event":obj,"hardware_control":False}

# --- Irrigation Schedule Endpoints ---

@app.get("/api/v1/farms/{farm_id}/fields/{field_id}/irrigation-schedule")
def get_field_irrigation_schedule(farm_id: str, field_id: str, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Get irrigation schedule recommendation for a field."""
    owned_farm(db, farm_id, user)
    owned_field(db, field_id, user)
    from app.services.scheduling import generate_irrigation_schedule
    result = generate_irrigation_schedule(db, field_id)
    return result.to_dict()


@app.get("/api/v1/farms/{farm_id}/fields/{field_id}/irrigation-schedules")
def get_field_irrigation_schedules(farm_id: str, field_id: str, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """List persisted irrigation schedules for a field."""
    owned_farm(db, farm_id, user)
    owned_field(db, field_id, user)
    from app.main import IrrigationSchedule, select
    schedules = list(db.scalars(select(IrrigationSchedule).where(IrrigationSchedule.field_id == field_id).order_by(IrrigationSchedule.start_at)))
    return [
        {
            "id": s.id,
            "field_id": s.field_id,
            "mode": s.mode,
            "start_at": s.start_at.isoformat(),
            "duration_minutes": s.duration_minutes,
            "status": s.status,
        }
        for s in schedules
    ]


@app.post("/api/v1/farms/{farm_id}/fields/{field_id}/irrigation-schedule/confirm")
def confirm_field_irrigation_schedule(farm_id: str, field_id: str, schedule_id: str = Query(...), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Confirm an irrigation schedule (farmer confirmation required)."""
    owned_farm(db, farm_id, user)
    owned_field(db, field_id, user)
    from app.services.scheduling import confirm_schedule
    try:
        schedule = confirm_schedule(db, schedule_id, user.id)
    except ValueError as e:
        raise HTTPException(404, str(e))
    return {"id": schedule.id, "status": schedule.status}


@app.post("/api/v1/farms/{farm_id}/fields/{field_id}/irrigation-schedule/cancel")
def cancel_field_irrigation_schedule(farm_id: str, field_id: str, schedule_id: str = Query(...), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Cancel an irrigation schedule."""
    owned_farm(db, farm_id, user)
    owned_field(db, field_id, user)
    from app.services.scheduling import cancel_schedule
    try:
        schedule = cancel_schedule(db, schedule_id, user.id)
    except ValueError as e:
        raise HTTPException(404, str(e))
    return {"id": schedule.id, "status": schedule.status}


@app.post("/api/v1/farms/{farm_id}/fields/{field_id}/irrigation-schedule/complete")
def complete_field_irrigation_schedule(
    farm_id: str,
    field_id: str,
    schedule_id: str = Query(...),
    actual_duration_minutes: Optional[int] = Query(None),
    water_usage_liters: Optional[float] = Query(None),
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    """Mark an irrigation schedule as completed."""
    owned_farm(db, farm_id, user)
    owned_field(db, field_id, user)
    from app.services.scheduling import complete_schedule
    try:
        event = complete_schedule(db, schedule_id, user.id, actual_duration_minutes, water_usage_liters)
    except ValueError as e:
        raise HTTPException(404, str(e))
    return {
        "event_id": event.id,
        "schedule_id": schedule_id,
        "status": event.status,
        "duration_minutes": event.duration_minutes,
        "water_usage_liters": event.water_usage_liters,
    }


@app.post("/api/v1/farms/{farm_id}/fields/{field_id}/irrigation-schedule/optimize")
def optimize_field_irrigation_schedule(
    farm_id: str,
    field_id: str,
    body: ScheduleOptimizeBody,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    """Generate an optimized, time-slotted irrigation plan for a field.

    Accepts optional field-level constraints (allowed windows, max session
    duration, buffer, water budget, lookahead horizon) and returns candidate
    plans plus the selected best plan.
    """
    owned_farm(db, farm_id, user)
    owned_field(db, field_id, user)
    from app.services.scheduling import optimize_schedule, SchedulingConstraints

    constraints = None
    if body.constraints:
        try:
            windows = body.constraints.get("allowed_windows")
            aw = None
            if windows:
                aw = [(time.fromisoformat(w[0]), time.fromisoformat(w[1])) for w in windows]
            constraints = SchedulingConstraints(
                allowed_windows=aw,
                max_session_minutes=int(body.constraints.get("max_session_minutes", 120)),
                buffer_minutes=int(body.constraints.get("buffer_minutes", 30)),
                daily_water_budget_liters=body.constraints.get("daily_water_budget_liters"),
                max_lookahead_hours=int(body.constraints.get("max_lookahead_hours", 24)),
                prefer_early_windows=bool(body.constraints.get("prefer_early_windows", True)),
            )
        except Exception as e:
            raise HTTPException(400, f"Invalid constraints: {e}")

    result = optimize_schedule(db, field_id, constraints=constraints)
    return result.to_dict()


# --- MLflow Model Versioning & Performance Tracking ---
# Exposes experiments, runs, metrics, params, and model versions so that model
# performance can be versioned and compared as new seasonal data arrives.


@app.get("/api/v1/mlflow/experiments", response_model=list[dict[str, Any]])
def mlflow_list_experiments():
    """List all MLflow experiments with run counts and latest run."""
    from app.services.mlflow_tracking import list_experiments
    try:
        return list_experiments()
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc))


@app.get("/api/v1/mlflow/experiments/{experiment_id}/runs", response_model=list[dict[str, Any]])
def mlflow_list_runs(experiment_id: str, max_results: int = 100):
    """List runs within an MLflow experiment, newest first."""
    from app.services.mlflow_tracking import list_runs
    try:
        return list_runs(experiment_id, max_results=max_results)
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc))


@app.get("/api/v1/mlflow/runs/{run_id}", response_model=dict[str, Any])
def mlflow_get_run(run_id: str):
    """Get full detail for a single MLflow run (metrics, params, tags, artifacts)."""
    from app.services.mlflow_tracking import get_run
    try:
        run = get_run(run_id)
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc))
    if run is None:
        raise HTTPException(404, f"Run {run_id} not found")
    return run


@app.get("/api/v1/mlflow/model-versions", response_model=list[dict[str, Any]])
def mlflow_list_model_versions():
    """List registered MLflow model versions (name, version, stage, run_id)."""
    from app.services.mlflow_tracking import list_model_versions
    try:
        return list_model_versions()
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc))


@app.get("/api/v1/mlflow/compare-runs", response_model=list[dict[str, Any]])
def mlflow_compare_runs(run_ids: str = ""):
    """Compare selected runs side by side for iterative improvement.

    Pass a comma-separated list of run_ids, e.g. ?run_ids=abc,def
    """
    from app.services.mlflow_tracking import compare_runs
    ids = [rid.strip() for rid in run_ids.split(",") if rid.strip()] if run_ids else []
    if not ids:
        raise HTTPException(400, "Provide at least one run_id via ?run_ids=...")
    try:
        return compare_runs(ids)
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc))


# Alias for demo reset (non-API path)
@app.post("/demo/reset-scenarios")
def reset_demo_scenarios_alias(db: Session = Depends(get_db), user: User = Depends(current_user)):
    return reset_demo_scenarios(db, user)


# Alias for simulate endpoint (non-API path)
@app.post("/irrigation-recommendation/simulate")
def simulate_recommendation_alias(data: SimulateIn, db: Session = Depends(get_db)):
    return simulate_recommendation(data, db)


@app.on_event("startup")
def startup():
    if settings.jwt_secret_key=="change_this_secret":log.warning("JWT_SECRET_KEY is using the development default; set it in production")

# SPA fallback - must be last to not intercept API routes
if DIST_DIR.exists():
    @app.get("/{full_path:path}")
    async def spa_fallback(full_path: str):
        # Skip API routes and known static files
        if full_path.startswith("api/") or full_path in {"health", "favicon.ico", "manifest.json", "sw.js", "icon-192.svg", "icon-512.svg", "farmveda-hero.png"}:
            raise HTTPException(404, "Not found")
        index_file = DIST_DIR / "index.html"
        if index_file.exists():
            return FileResponse(index_file)
        raise HTTPException(404, "Frontend not built. Run 'npm run build' first.")
