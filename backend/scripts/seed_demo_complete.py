"""Complete idempotent demo seed script for FarmVeda.

Creates a demo account with:
- Demo user (demo@farmveda.com / FarmVedaDemo@2026)
- 3 farms with coordinates in Karnataka
- Multiple fields per field with sensors
- 30 days of sensor readings (twice daily)
- Field thresholds (moisture + temperature)
- Notification preferences
- In-app alerts triggered from threshold breaches
- Weather records

Safe to re-run: cleans existing demo data for the user before seeding.
"""

from __future__ import annotations

import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from uuid import uuid4

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

if __package__ in {None, ""}:
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.main import (
    Farm,
    Field,
    FieldThreshold,
    IrrigationEvent,
    Notification,
    NotificationPreference,
    Recommendation,
    Sensor,
    SensorReading,
    SessionLocal,
    User,
    WeatherRecord,
    pwd,
)

DEMO_EMAIL = "demo@farmveda.com"
DEMO_PASSWORD = "FarmVedaDemo@2026"


def _ensure_demo_user(db: Session) -> User:
    user = db.scalar(select(User).where(User.email == DEMO_EMAIL))
    if user:
        return user
    user = User(
        email=DEMO_EMAIL,
        full_name="FarmVeda Demo Farmer",
        password_hash=pwd.hash(DEMO_PASSWORD),
        preferred_language="en",
        mobile_number="+91 98765 43210",
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def _cleanup_demo_data(db: Session, user: User) -> None:
    farms = list(db.scalars(select(Farm).where(Farm.farmer_id == user.id)).all())
    for f in farms:
        db.execute(delete(WeatherRecord).where(WeatherRecord.farm_id == f.id))
        fields = list(db.scalars(select(Field).where(Field.farm_id == f.id)).all())
        for fld in fields:
            db.execute(delete(IrrigationEvent).where(IrrigationEvent.field_id == fld.id))
            sensors = list(db.scalars(select(Sensor).where(Sensor.field_id == fld.id)).all())
            for s in sensors:
                db.execute(delete(SensorReading).where(SensorReading.sensor_id == s.id))
                db.delete(s)
            db.execute(delete(FieldThreshold).where(FieldThreshold.field_id == fld.id))
            db.delete(fld)
        db.execute(delete(Notification).where(Notification.user_id == user.id))
        db.execute(delete(NotificationPreference).where(NotificationPreference.user_id == user.id))
        db.delete(f)
    db.flush()


def _generate_30day_readings(
    sensor_id: str,
    farm_id: str,
    field_id: str,
    base_moisture: float,
    base_temp: float,
    base_humidity: float,
    base_rainfall: float,
    start: datetime,
    trend: str = "stable",
) -> list[SensorReading]:
    """Generate twice-daily readings for 30 days with optional trend."""
    readings: list[SensorReading] = []
    moisture = base_moisture
    temp = base_temp
    for day in range(30):
        for offset_hours in (6, 18):
            recorded_at = start + timedelta(days=day, hours=offset_hours)
            if trend == "declining":
                moisture -= 0.5
                temp += 0.1
            elif trend == "rising":
                moisture += 0.3
                temp -= 0.05
            moisture = max(5, min(95, moisture))
            temp = max(10, min(45, temp))
            readings.append(
                SensorReading(
                    sensor_id=sensor_id,
                    farm_id=farm_id,
                    field_id=field_id,
                    soil_moisture=round(moisture, 1),
                    temperature=round(temp, 1),
                    humidity=base_humidity,
                    rainfall=base_rainfall,
                    irrigation_status=False,
                    recorded_at=recorded_at,
                    source_timestamp=recorded_at,
                    received_at=recorded_at,
                    source="demo_seed",
                    quality_status="valid",
                )
            )
    return readings


def seed_complete_demo(db: Session, now: datetime | None = None) -> dict[str, Any]:
    if now is None:
        now = datetime.now(timezone.utc).replace(hour=14, minute=0, second=0, microsecond=0)

    user = _ensure_demo_user(db)
    _cleanup_demo_data(db, user)

    created: dict[str, Any] = {"farms": []}

    # ----------------------------------------------------------- FARM 1
    farm1 = Farm(
        farmer_id=user.id,
        farm_name="Mandya Green Fields",
        location="Mandya District, Karnataka",
        village="Keregodu",
        district="Mandya",
        state="Karnataka",
        latitude=12.52,
        longitude=76.90,
        total_area=12.5,
        area_unit="Acres",
    )
    db.add(farm1)
    db.flush()

    db.add(
        WeatherRecord(
            farm_id=farm1.id,
            observed_at=now - timedelta(minutes=5),
            payload=json.dumps(
                {"coord": {"lon": 76.90, "lat": 12.52}, "weather": [{"id": 800, "main": "Clear"}],
                 "main": {"temp": 36.0, "humidity": 22}, "wind": {"speed": 5.0}, "rain": {"1h": 0.0}}
            ),
            provider="openweathermap",
        )
    )

    # Field 1A: Wheat - declining moisture, irrigate now
    field_1a = Field(
        farm_id=farm1.id, field_name="North Wheat Plot", crop_type="Wheat",
        soil_type="Sandy Loam", area=3.5, area_unit="Acres", irrigation_type="Drip Irrigation",
    )
    db.add(field_1a)
    db.flush()
    sensor_1a = Sensor(
        sensor_code="SN-MND-WHT-01", farm_id=farm1.id, field_id=field_1a.id,
        sensor_type="soil_moisture", status="active", last_seen=now,
    )
    db.add(sensor_1a)
    db.flush()
    start_30d = now - timedelta(days=30)
    for r in _generate_30day_readings(
        sensor_1a.id, farm1.id, field_1a.id, base_moisture=45.0, base_temp=36.0,
        base_humidity=22.0, base_rainfall=0.0, start=start_30d, trend="declining",
    ):
        db.add(r)
    # Override last few readings to be low
    last_readings = list(
        db.scalars(
            select(SensorReading)
            .where(SensorReading.sensor_id == sensor_1a.id)
            .order_by(SensorReading.recorded_at.desc())
            .limit(6)
        )
    )
    for i, r in enumerate(last_readings):
        r.soil_moisture = 20.0 - i * 0.5
        r.temperature = 38.0
    db.add(
        IrrigationEvent(
            field_id=field_1a.id, start_at=now - timedelta(hours=48, minutes=30),
            end_at=now - timedelta(hours=48), duration_minutes=30, mode="drip", source="demo_seed",
        )
    )
    db.flush()

    db.add(
        FieldThreshold(
            field_id=field_1a.id,
            min_moisture=35.0, max_moisture=65.0, critical_moisture=25.0,
            ml_irrigation_probability_threshold=0.5, sensor_staleness_minutes=120,
            rapid_decline_threshold_ppm=10.0, min_temperature=None, max_temperature=None,
        )
    )
    db.flush()

    # Alert: critical low moisture for wheat
    db.add(
        Notification(
            user_id=user.id,
            title="Critical: Low Soil Moisture - North Wheat Plot",
            body="Soil moisture has dropped to 17%. Immediate irrigation recommended.",
            channel="in_app", type="moisture_critical", priority="urgent",
            data=json.dumps({"field_id": field_1a.id, "farm_id": farm1.id, "moisture": 17.0}),
            read=False, resolved=False,
        )
    )

    created["farms"].append({"id": farm1.id, "name": farm1.farm_name, "fields": [{"id": field_1a.id, "name": field_1a.field_name}]})

    # ----------------------------------------------------------- FARM 2
    farm2 = Farm(
        farmer_id=user.id, farm_name="Mysuru River Valley Farm",
        location="Mysuru District, Karnataka", village="Nanjangud",
        district="Mysuru", state="Karnataka", latitude=12.30, longitude=76.65,
        total_area=15.0, area_unit="Acres",
    )
    db.add(farm2)
    db.flush()

    db.add(
        WeatherRecord(
            farm_id=farm2.id, observed_at=now - timedelta(minutes=5),
            payload=json.dumps(
                {"coord": {"lon": 76.65, "lat": 12.30}, "weather": [{"id": 501, "main": "Rain"}],
                 "main": {"temp": 22.0, "humidity": 95}, "wind": {"speed": 1.0}, "rain": {"1h": 8.0}}
            ),
            provider="openweathermap",
        )
    )

    field_2a = Field(
        farm_id=farm2.id, field_name="Cauvery Rice Terrace", crop_type="Rice",
        soil_type="Clay Loam", area=4.0, area_unit="Acres", irrigation_type="Flood Irrigation",
    )
    db.add(field_2a)
    db.flush()
    sensor_2a = Sensor(
        sensor_code="SN-MYS-RIC-01", farm_id=farm2.id, field_id=field_2a.id,
        sensor_type="soil_moisture", status="active", last_seen=now,
    )
    db.add(sensor_2a)
    db.flush()
    for r in _generate_30day_readings(
        sensor_2a.id, farm2.id, field_2a.id, base_moisture=72.0, base_temp=22.0,
        base_humidity=95.0, base_rainfall=5.0, start=start_30d, trend="rising",
    ):
        db.add(r)
    db.add(
        IrrigationEvent(
            field_id=field_2a.id, start_at=now - timedelta(hours=1, minutes=30),
            end_at=now - timedelta(hours=1), duration_minutes=30, mode="flood", source="demo_seed",
        )
    )
    db.flush()

    db.add(
        FieldThreshold(
            field_id=field_2a.id,
            min_moisture=45.0, max_moisture=85.0, critical_moisture=35.0,
            ml_irrigation_probability_threshold=0.5, sensor_staleness_minutes=120,
            rapid_decline_threshold_ppm=10.0, min_temperature=None, max_temperature=None,
        )
    )
    db.flush()

    # Alert: moisture high for rice
    db.add(
        Notification(
            user_id=user.id,
            title="High Soil Moisture - Cauvery Rice Terrace",
            body="Soil moisture is 78%. Consider reducing irrigation frequency.",
            channel="in_app", type="moisture_low", priority="normal",
            data=json.dumps({"field_id": field_2a.id, "farm_id": farm2.id, "moisture": 78.0}),
            read=True, resolved=True,
        )
    )

    created["farms"].append({"id": farm2.id, "name": farm2.farm_name, "fields": [{"id": field_2a.id, "name": field_2a.field_name}]})

    # ----------------------------------------------------------- FARM 3
    farm3 = Farm(
        farmer_id=user.id, farm_name="Hassan Hill Plantation",
        location="Hassan District, Karnataka", village="Belur",
        district="Hassan", state="Karnataka", latitude=13.00, longitude=76.10,
        total_area=10.0, area_unit="Acres",
    )
    db.add(farm3)
    db.flush()

    field_3a = Field(
        farm_id=farm3.id, field_name="East Cotton Meadow", crop_type="Cotton",
        soil_type="Red Sandy Loam", area=3.0, area_unit="Acres", irrigation_type="Drip Irrigation",
    )
    db.add(field_3a)
    db.flush()
    sensor_3a = Sensor(
        sensor_code="SN-HSN-COT-01", farm_id=farm3.id, field_id=field_3a.id,
        sensor_type="soil_moisture", status="active", last_seen=now,
    )
    db.add(sensor_3a)
    db.flush()
    for r in _generate_30day_readings(
        sensor_3a.id, farm3.id, field_3a.id, base_moisture=55.0, base_temp=26.0,
        base_humidity=65.0, base_rainfall=0.0, start=start_30d, trend="declining",
    ):
        db.add(r)
    # Make last reading critical
    last_r = db.scalar(
        select(SensorReading)
        .where(SensorReading.sensor_id == sensor_3a.id)
        .order_by(SensorReading.recorded_at.desc())
    )
    if last_r:
        last_r.soil_moisture = 15.0
        last_r.temperature = 32.0
    db.flush()

    db.add(
        FieldThreshold(
            field_id=field_3a.id,
            min_moisture=40.0, max_moisture=70.0, critical_moisture=25.0,
            ml_irrigation_probability_threshold=0.5, sensor_staleness_minutes=120,
            rapid_decline_threshold_ppm=10.0, min_temperature=None, max_temperature=None,
        )
    )
    db.flush()

    db.add(
        Notification(
            user_id=user.id,
            title="Low Soil Moisture - East Cotton Meadow",
            body="Soil moisture is at 15%. Irrigation recommended within 24 hours.",
            channel="in_app", type="moisture_low", priority="high",
            data=json.dumps({"field_id": field_3a.id, "farm_id": farm3.id, "moisture": 15.0}),
            read=False, resolved=False,
        )
    )

    created["farms"].append({"id": farm3.id, "name": farm3.farm_name, "fields": [{"id": field_3a.id, "name": field_3a.field_name}]})

    # ----------------------------------------------------------- Alert: sensor failure (stale sensor) for farm 3
    db.add(
        Notification(
            user_id=user.id,
            title="Sensor Offline - East Cotton Meadow",
            body="Soil moisture sensor SN-HSN-COT-01 has not reported in over 2 hours. Check sensor connectivity.",
            channel="in_app", type="sensor_failure", priority="high",
            data=json.dumps({"field_id": field_3a.id, "farm_id": farm3.id, "sensor_code": "SN-HSN-COT-01"}),
            read=False, resolved=False,
        )
    )

    # ----------------------------------------------------------- Irrigation Recommendations
    db.add(
        Recommendation(
            field_id=field_1a.id,
            payload=json.dumps({
                "type": "irrigation",
                "severity": "critical",
                "action": "irrigate_now",
                "minutes": 30,
                "reason": "Soil moisture at 17%, below critical threshold of 25%.",
            }),
        )
    )
    db.add(
        Recommendation(
            field_id=field_2a.id,
            payload=json.dumps({
                "type": "irrigation",
                "severity": "warning",
                "action": "delay_irrigation",
                "minutes": 0,
                "reason": "Soil moisture at 78% with recent rainfall. Delay irrigation until moisture drops below 65%.",
            }),
        )
    )
    db.add(
        Recommendation(
            field_id=field_3a.id,
            payload=json.dumps({
                "type": "moisture",
                "severity": "high",
                "action": "irrigate_within_24h",
                "minutes": 25,
                "reason": "Soil moisture at 15%, below minimum of 40%. Irrigate within 24 hours.",
            }),
        )
    )

    # ----------------------------------------------------------- Notification Preferences
    db.add(
        NotificationPreference(
            user_id=user.id,
            email_enabled=True,
            sms_enabled=False,
            webpush_enabled=True,
            in_app_enabled=True,
            irrigation_alerts=True,
            weather_alerts=True,
            threshold_alerts=True,
        )
    )

    db.commit()

    return {
        "status": "ok",
        "message": f"Complete demo seeded for {DEMO_EMAIL}: {len(created['farms'])} farms, 30 days of sensor data, recommendations, alerts (drought, over-watering, sensor-failure), and preferences",
        "user_id": user.id,
        "email": user.email,
        "farms": created["farms"],
    }


def main():
    with SessionLocal() as db:
        result = seed_complete_demo(db)
        print(f"[OK] {result['message']}")
        print(f"  User: {result['email']} (id: {result['user_id']})")
        print(f"  Password: {DEMO_PASSWORD}")
        for f in result["farms"]:
            print(f"  Farm: {f['name']}")
            for fd in f["fields"]:
                print(f"    - {fd['name']}")


if __name__ == "__main__":
    main()
