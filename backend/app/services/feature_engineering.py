"""Production feature engineering service for FarmVeda ML irrigation models.

Converts real FarmVeda database records into the exact 15 features expected by the
trained HistGradientBoosting classifier and regressor.

Training pipeline reference: backend/ml/irrigation/build_dataset.py
Model metadata: backend/ml/models/irrigation_metadata.json
Feature specification: docs/ml/feature-engineering-specification.md
"""
from __future__ import annotations

import json
import math
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any, Optional
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import numpy as np
import pandas as pd
from sqlalchemy import select, func, and_
from sqlalchemy.orm import Session

from app.main import (
    SensorReading,
    IrrigationEvent,
    WeatherRecord,
    Farm,
    Field,
    Sensor,
    ML_FEATURES,
)

# Constants
MODEL_FEATURE_VERSION = "1.0.0"
ML_READING_MAX_AGE = timedelta(hours=24)
WEATHER_MAX_AGE = timedelta(hours=3)

# Tolerance windows for nearest-valid moisture lookup (matching training)
MOISTURE_WINDOWS = {
    "1h": {"nominal_bins": 6, "min_bins": 4, "max_bins": 8},
    "6h": {"nominal_bins": 36, "min_bins": 30, "max_bins": 42},
    "24h": {"nominal_bins": 144, "min_bins": 132, "max_bins": 156},
}

BIN_MINUTES = 10

# Crop growth stage encoding (numeric for ML consumption)
GROWTH_STAGE_ENCODING = {
    "planting": 0.0,
    "sowing": 0.0,
    "emergence": 1.0,
    "seedling": 1.0,
    "vegetative": 2.0,
    "tillering": 2.0,
    "flowering": 3.0,
    "reproductive": 3.0,
    "fruiting": 4.0,
    "grain_fill": 4.0,
    "maturity": 5.0,
    "ripening": 5.0,
    "harvest": 6.0,
    "senescence": 6.0,
}


# Data Classes
@dataclass
class FeatureQuality:
    sensor_reading_age_minutes: float
    weather_age_minutes: float
    irrigation_history_span_hours: float
    readings_in_1h_window: int
    readings_in_6h_window: int
    readings_in_24h_window: int

    def to_dict(self) -> dict[str, Any]:
        return {
            "sensor_reading_age_minutes": self.sensor_reading_age_minutes,
            "weather_age_minutes": self.weather_age_minutes,
            "irrigation_history_span_hours": self.irrigation_history_span_hours,
            "readings_in_1h_window": self.readings_in_1h_window,
            "readings_in_6h_window": self.readings_in_6h_window,
            "readings_in_24h_window": self.readings_in_24h_window,
        }


@dataclass
class UnavailableFeature:
    feature: str
    reason: str

    def to_dict(self) -> dict[str, str]:
        return {"feature": self.feature, "reason": self.reason}


@dataclass
class FeatureResult:
    field_id: str
    generated_at: datetime
    model_feature_version: str
    features: list[float]
    feature_order: list[str]
    data_quality: FeatureQuality
    is_complete: bool
    unavailable_features: list[UnavailableFeature] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "field_id": self.field_id,
            "generated_at": self.generated_at.isoformat(),
            "model_feature_version": self.model_feature_version,
            "features": self.features,
            "feature_order": self.feature_order,
            "data_quality": self.data_quality.to_dict(),
            "is_complete": self.is_complete,
            "unavailable_features": [u.to_dict() for u in self.unavailable_features],
            "warnings": self.warnings,
        }


# Helper Functions
def _as_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _validate_iana_timezone(tz_str: str) -> bool:
    try:
        ZoneInfo(tz_str)
        return True
    except ZoneInfoNotFoundError:
        return False


def _get_farm_timezone(db: Session, farm_id: str) -> Optional[ZoneInfo]:
    farm = db.get(Farm, farm_id)
    if not farm or not farm.timezone:
        return None
    if not _validate_iana_timezone(farm.timezone):
        return None
    return ZoneInfo(farm.timezone)


def _clean_soil_moisture(value: Optional[float]) -> Optional[float]:
    if value is None:
        return None
    try:
        v = float(value)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(v):
        return None
    if v < 0 or v > 115:
        return None
    return min(v, 100.0)


def _nearest_valid_in_window(
    readings: list[tuple[datetime, float]],
    reference_time: datetime,
    nominal_bins: int,
    min_bins: int,
    max_bins: int,
) -> Optional[float]:
    if not readings:
        return None

    nominal_offset = timedelta(minutes=nominal_bins * BIN_MINUTES)
    min_offset = timedelta(minutes=min_bins * BIN_MINUTES)
    max_offset = timedelta(minutes=max_bins * BIN_MINUTES)

    target_time = reference_time - nominal_offset
    window_start = reference_time - max_offset
    window_end = reference_time - min_offset

    candidates = [
        (ts, val) for ts, val in readings
        if window_start <= ts <= window_end
    ]

    if not candidates:
        return None

    nearest = min(candidates, key=lambda x: abs(x[0] - target_time))
    return nearest[1]


def _compute_moisture_changes(
    current_moisture: float,
    history_readings: list[tuple[datetime, float]],
    reference_time: datetime,
) -> dict[str, Optional[float]]:
    changes = {}
    for key, window in MOISTURE_WINDOWS.items():
        past_moisture = _nearest_valid_in_window(
            history_readings,
            reference_time,
            window["nominal_bins"],
            window["min_bins"],
            window["max_bins"],
        )
        if past_moisture is not None:
            changes[f"moisture_change_{key}"] = current_moisture - past_moisture
        else:
            changes[f"moisture_change_{key}"] = None
    return changes


def _compute_cyclical_time_features(
    reference_time: datetime,
    farm_tz: Optional[ZoneInfo],
) -> dict[str, Optional[float]]:
    if farm_tz is None:
        return {
            "hour_sin": None,
            "hour_cos": None,
            "weekday_sin": None,
            "weekday_cos": None,
        }

    local_time = reference_time.astimezone(farm_tz)
    hour_float = local_time.hour + local_time.minute / 60.0
    weekday = local_time.weekday()

    return {
        "hour_sin": math.sin(2 * math.pi * hour_float / 24.0),
        "hour_cos": math.cos(2 * math.pi * hour_float / 24.0),
        "weekday_sin": math.sin(2 * math.pi * weekday / 7.0),
        "weekday_cos": math.cos(2 * math.pi * weekday / 7.0),
    }


def _compute_irrigation_features(
    db: Session,
    field_id: str,
    reference_time: datetime,
) -> dict[str, Optional[float]]:
    events = db.scalars(
        select(IrrigationEvent)
        .where(
            IrrigationEvent.field_id == field_id,
            IrrigationEvent.start_at < reference_time,
        )
        .order_by(IrrigationEvent.start_at.desc())
    ).all()

    hours_since = None
    if events:
        last_event = events[0]
        delta = reference_time - _as_utc(last_event.start_at)
        hours_since = min(delta.total_seconds() / 3600.0, 168.0)
    else:
        hours_since = 168.0

    window_start = reference_time - timedelta(hours=24)
    recent_events = [
        e for e in events
        if _as_utc(e.start_at) >= window_start
    ]
    minutes_past_24h = sum(
        (e.duration_minutes or 0) for e in recent_events
    )

    return {
        "hours_since_last_irrigation": hours_since,
        "irrigation_minutes_past_24h": float(minutes_past_24h),
    }


def _compute_growth_stage(
    field: Field,
    reference_time: datetime,
) -> Optional[float]:
    """Compute crop growth stage as a numeric encoding.

    Uses the field's growth_stage column if set. Otherwise derives an estimate
    from planting_date (days since planting mapped to a stage). Returns None
    if neither is available.
    """
    # Use explicit growth_stage if set
    if field.growth_stage:
        stage_key = field.growth_stage.strip().lower()
        if stage_key in GROWTH_STAGE_ENCODING:
            return GROWTH_STAGE_ENCODING[stage_key]
        # Unknown stage label — return None rather than inventing a value
        return None

    # Derive from planting_date if available
    if field.planting_date:
        planting = field.planting_date
        if hasattr(planting, "tzinfo") and planting.tzinfo is not None:
            planting_utc = planting.astimezone(timezone.utc)
        else:
            planting_utc = planting.replace(tzinfo=timezone.utc)
        days_since = (reference_time - planting_utc).days
        if days_since < 0:
            return 0.0  # Not yet planted
        # Rough stage progression: 0-7d planting, 7-14d emergence,
        # 14-30d vegetative, 30-45d flowering, 45-60d fruiting,
        # 60-75d maturity, 75d+ harvest
        if days_since < 7:
            return 0.0
        elif days_since < 14:
            return 1.0
        elif days_since < 30:
            return 2.0
        elif days_since < 45:
            return 3.0
        elif days_since < 60:
            return 4.0
        elif days_since < 75:
            return 5.0
        else:
            return 6.0

    return None


def _extract_weather_features(
    db: Session,
    farm_id: str,
    reference_time: datetime,
) -> tuple[dict[str, Optional[float]], float]:
    record = db.scalar(
        select(WeatherRecord)
        .where(WeatherRecord.farm_id == farm_id)
        .order_by(WeatherRecord.observed_at.desc())
    )

    features = {
        "weather_temp": None,
        "weather_humidity": None,
        "weather_pressure": None,
        "weather_wind_speed": None,
        "weather_rain": None,
    }

    weather_age_minutes = float("inf")

    if record:
        observed_at = _as_utc(record.observed_at)
        weather_age_minutes = (reference_time - observed_at).total_seconds() / 60.0

        if weather_age_minutes <= WEATHER_MAX_AGE.total_seconds() / 60:
            try:
                payload = json.loads(record.payload)
                if "main" in payload:
                    main = payload["main"]
                    features["weather_temp"] = main.get("temp")
                    features["weather_humidity"] = main.get("humidity")
                    features["weather_pressure"] = main.get("pressure")
                if "wind" in payload:
                    features["weather_wind_speed"] = payload["wind"].get("speed")
                # Derive 10-min precipitation rate from 1h or 3h accumulation
                if "rain" in payload:
                    rain = payload["rain"]
                    rain_1h = rain.get("1h")
                    rain_3h = rain.get("3h")
                    if rain_1h is not None:
                        # 1h accumulation = 6 ten-minute bins
                        features["weather_rain"] = float(rain_1h) / 6.0
                    elif rain_3h is not None:
                        # 3h accumulation = 18 ten-minute bins
                        features["weather_rain"] = float(rain_3h) / 18.0
            except (json.JSONDecodeError, KeyError, TypeError, ValueError):
                pass

    return features, weather_age_minutes


# Main Service Function
def generate_features(
    db: Session,
    field_id: str,
    reference_time: Optional[datetime] = None,
) -> FeatureResult:
    if reference_time is None:
        reference_time = datetime.now(timezone.utc)
    else:
        reference_time = _as_utc(reference_time)

    generated_at = datetime.now(timezone.utc)
    unavailable: list[UnavailableFeature] = []
    warnings: list[str] = []

    field = db.get(Field, field_id)
    if not field:
        raise ValueError(f"Field {field_id} not found")

    farm = db.get(Farm, field.farm_id)
    if not farm:
        raise ValueError(f"Farm {field.farm_id} not found for field {field_id}")

    farm_tz = _get_farm_timezone(db, farm.id)
    if farm_tz is None:
        unavailable.append(UnavailableFeature(
            feature="hour_sin/hour_cos/weekday_sin/weekday_cos",
            reason="Farm IANA timezone not configured",
        ))
        warnings.append("Cyclical time features unavailable: farm timezone missing")

    latest_reading = db.scalar(
        select(SensorReading)
        .where(
            SensorReading.field_id == field_id,
            SensorReading.soil_moisture.is_not(None),
            SensorReading.quality_status == "valid",
        )
        .order_by(SensorReading.recorded_at.desc())
    )

    current_moisture: Optional[float] = None
    sensor_reading_age_minutes = float("inf")

    if latest_reading:
        sensor_reading_age_minutes = (
            reference_time - _as_utc(latest_reading.recorded_at)
        ).total_seconds() / 60.0

        if sensor_reading_age_minutes <= ML_READING_MAX_AGE.total_seconds() / 60:
            current_moisture = _clean_soil_moisture(latest_reading.soil_moisture)
            if current_moisture is None:
                unavailable.append(UnavailableFeature(
                    feature="soil_moisture",
                    reason="Latest reading failed cleaning (out of range [0, 115])",
                ))
        else:
            unavailable.append(UnavailableFeature(
                feature="soil_moisture",
                reason=f"Latest valid reading is {sensor_reading_age_minutes:.0f} minutes old (>24h)",
            ))
            warnings.append("Soil moisture reading is stale")

    if current_moisture is None:
        unavailable.append(UnavailableFeature(
            feature="soil_moisture",
            reason="No valid recent soil moisture reading",
        ))

    history_start = reference_time - timedelta(hours=26)
    history_end = reference_time - timedelta(minutes=40)

    history_readings_raw = db.execute(
        select(SensorReading.recorded_at, SensorReading.soil_moisture)
        .where(
            SensorReading.field_id == field_id,
            SensorReading.soil_moisture.is_not(None),
            SensorReading.quality_status == "valid",
            SensorReading.recorded_at >= history_start,
            SensorReading.recorded_at <= history_end,
        )
        .order_by(SensorReading.recorded_at.asc())
    ).all()

    history_readings: list[tuple[datetime, float]] = []
    for ts, val in history_readings_raw:
        cleaned = _clean_soil_moisture(val)
        if cleaned is not None:
            history_readings.append((_as_utc(ts), cleaned))

    t_1h_start = reference_time - timedelta(hours=1, minutes=20)
    t_1h_end = reference_time - timedelta(minutes=40)
    t_6h_start = reference_time - timedelta(hours=7)
    t_6h_end = reference_time - timedelta(hours=5)
    t_24h_start = reference_time - timedelta(hours=26)
    t_24h_end = reference_time - timedelta(hours=22)

    readings_1h = sum(1 for ts, _ in history_readings if t_1h_start <= ts <= t_1h_end)
    readings_6h = sum(1 for ts, _ in history_readings if t_6h_start <= ts <= t_6h_end)
    readings_24h = sum(1 for ts, _ in history_readings if t_24h_start <= ts <= t_24h_end)

    moisture_changes = {}
    if current_moisture is not None:
        moisture_changes = _compute_moisture_changes(
            current_moisture, history_readings, reference_time
        )
        for key in ["moisture_change_1h", "moisture_change_6h", "moisture_change_24h"]:
            if moisture_changes.get(key) is None:
                unavailable.append(UnavailableFeature(
                    feature=key,
                    reason=f"No valid reading in tolerance window for {key}",
                ))
    else:
        moisture_changes = {
            "moisture_change_1h": None,
            "moisture_change_6h": None,
            "moisture_change_24h": None,
        }
        for key in ["moisture_change_1h", "moisture_change_6h", "moisture_change_24h"]:
            unavailable.append(UnavailableFeature(
                feature=key,
                reason="No valid recent soil moisture reading",
            ))

    cyclical_features = _compute_cyclical_time_features(reference_time, farm_tz)
    if farm_tz is None:
        for key in ["hour_sin", "hour_cos", "weekday_sin", "weekday_cos"]:
            unavailable.append(UnavailableFeature(
                feature=key,
                reason="Farm IANA timezone not configured",
            ))

    irrigation_features = _compute_irrigation_features(db, field_id, reference_time)

    weather_features, weather_age_minutes = _extract_weather_features(
        db, farm.id, reference_time
    )

    for key in ["weather_temp", "weather_humidity", "weather_pressure", "weather_wind_speed"]:
        if weather_features[key] is None:
            unavailable.append(UnavailableFeature(
                feature=key,
                reason="No cached weather data within 3 hours",
            ))

    if weather_features["weather_rain"] is None:
        unavailable.append(UnavailableFeature(
            feature="weather_rain",
            reason="No precipitation data in cached weather record",
        ))

    # Compute crop growth stage
    growth_stage_value = _compute_growth_stage(field, reference_time)
    if growth_stage_value is None:
        unavailable.append(UnavailableFeature(
            feature="crop_growth_stage",
            reason="No growth_stage set on field and no planting_date available",
        ))

    feature_values: list[float] = []
    for feat_name in ML_FEATURES:
        value: Optional[float] = None

        if feat_name == "soil_moisture":
            value = current_moisture
        elif feat_name in moisture_changes:
            value = moisture_changes[feat_name]
        elif feat_name in cyclical_features:
            value = cyclical_features[feat_name]
        elif feat_name in irrigation_features:
            value = irrigation_features[feat_name]
        elif feat_name in weather_features:
            value = weather_features[feat_name]
        elif feat_name == "crop_growth_stage":
            value = growth_stage_value

        if value is None:
            feature_values.append(float("nan"))
        else:
            feature_values.append(float(value))

    is_complete = len(unavailable) == 0

    earliest_event = db.scalar(
        select(IrrigationEvent.start_at)
        .where(IrrigationEvent.field_id == field_id)
        .order_by(IrrigationEvent.start_at.asc())
    )
    irrigation_span_hours = 0.0
    if earliest_event:
        irrigation_span_hours = (
            reference_time - _as_utc(earliest_event)
        ).total_seconds() / 3600.0

    quality = FeatureQuality(
        sensor_reading_age_minutes=sensor_reading_age_minutes
        if sensor_reading_age_minutes != float("inf") else -1.0,
        weather_age_minutes=weather_age_minutes
        if weather_age_minutes != float("inf") else -1.0,
        irrigation_history_span_hours=irrigation_span_hours,
        readings_in_1h_window=readings_1h,
        readings_in_6h_window=readings_6h,
        readings_in_24h_window=readings_24h,
    )

    return FeatureResult(
        field_id=field_id,
        generated_at=generated_at,
        model_feature_version=MODEL_FEATURE_VERSION,
        features=feature_values,
        feature_order=ML_FEATURES.copy(),
        data_quality=quality,
        is_complete=is_complete,
        unavailable_features=unavailable,
        warnings=warnings,
    )
