"""Seed 3 realistic demo farms in Karnataka with 2 fields each (6 scenarios total).

Scenarios relative to now = datetime.now(timezone.utc):
1. Farm 1 (Mandya - Hot/Dry):
   - Field A: Wheat, ~18% moisture falling ~9 pts/24h, last irr ~48h ago -> Irrigate now (safety override).
   - Field B: Tomato, ~34% moisture falling ~4 pts/24h, last irr ~20h ago -> Irrigate soon (borderline/override).
2. Farm 2 (Mysuru - Mild/Wet):
   - Field C: Rice, ~78% moisture rising, irr 30m ~1.5h ago -> Not needed.
   - Field D: Sugarcane, ~62% moisture, 18mm rain in 24h, 92% RH -> Not needed.
3. Farm 3 (Hassan - Guard States):
   - Field E: Cotton, only 1 recent reading (no 24h history) -> Limited data (rule fallback).
   - Field F: Paddy, sensor offline, last reading ~3 days old -> No recent data.

Idempotent: Replaces demo farms and telemetry for demo accounts.
"""
from __future__ import annotations

import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

if __package__ in {None, ""}:
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.main import (
    Farm,
    Field,
    IrrigationEvent,
    Sensor,
    SensorReading,
    SessionLocal,
    User,
    WeatherRecord,
)

DEMO_EMAILS = ["demo@farmveda.com", "farmveda@demo.com"]


def seed_scenarios_for_user(db: Session, user: User, now: datetime | None = None) -> dict[str, Any]:
    # Use current time for demo scenarios
    if now is None:
        now = datetime.now(timezone.utc).replace(second=0, microsecond=0)

    # 1. Clean existing demo farms & all associated telemetry for this user
    existing_farms = list(db.scalars(select(Farm).where(Farm.farmer_id == user.id)).all())
    for f in existing_farms:
        db.execute(delete(WeatherRecord).where(WeatherRecord.farm_id == f.id))
        fields = list(db.scalars(select(Field).where(Field.farm_id == f.id)).all())
        for fld in fields:
            db.execute(delete(IrrigationEvent).where(IrrigationEvent.field_id == fld.id))
            sensors = list(db.scalars(select(Sensor).where(Sensor.field_id == fld.id)).all())
            for s in sensors:
                db.execute(delete(SensorReading).where(SensorReading.sensor_id == s.id))
                db.delete(s)
            db.delete(fld)
        db.delete(f)
    db.flush()

    # 2. FARM 1: Mandya Green Fields (Hot & Dry District)
    farm1 = Farm(
        farmer_id=user.id,
        farm_name="Mandya Green Fields",
        location="Mandya District, Karnataka",
        village="Keregodu",
        district="Mandya",
        state="Karnataka",
        latitude=12.52,
        longitude=76.90,
        total_area=5.5,
        area_unit="Acres",
    )
    db.add(farm1)
    db.flush()

    # Weather 1: Hot & Dry (~36°C, 22% RH, 18 km/h wind, no rain)
    weather1_payload = {
        "coord": {"lon": 76.90, "lat": 12.52},
        "weather": [{"id": 800, "main": "Clear", "description": "hot and clear", "icon": "01d"}],
        "main": {"temp": 36.0, "feels_like": 37.5, "humidity": 22, "pressure": 1008},
        "wind": {"speed": 5.0, "deg": 280},  # 5 m/s = 18 km/h
        "rain": {"1h": 0.0},
    }
    db.add(
        WeatherRecord(
            farm_id=farm1.id,
            observed_at=now - timedelta(minutes=5),
            payload=json.dumps(weather1_payload),
            provider="openweathermap",
        )
    )

    # Field A: Wheat, ~18% moisture falling ~9 pts/24h, last irr ~48h ago -> Irrigate now (safety override)
    field_a = Field(
        farm_id=farm1.id,
        field_name="North Wheat Plot",
        crop_type="Wheat",
        soil_type="Sandy Loam",
        area=3.5,
        area_unit="Acres",
        irrigation_type="Drip Irrigation",
    )
    db.add(field_a)
    db.flush()

    sensor_a = Sensor(
        sensor_code="SN-MND-WHT-01",
        farm_id=farm1.id,
        field_id=field_a.id,
        sensor_type="soil_moisture",
        status="active",
        last_seen=now,
    )
    db.add(sensor_a)
    db.flush()

    # Historical readings for Field A: 24h change = -9.0%
    # Need 10+ readings to avoid 'limited_data' status in recommendation logic
    readings_a = [
        (now - timedelta(hours=24), 27.0),
        (now - timedelta(hours=22), 26.2),
        (now - timedelta(hours=20), 25.4),
        (now - timedelta(hours=18), 24.6),
        (now - timedelta(hours=16), 23.8),
        (now - timedelta(hours=14), 23.0),
        (now - timedelta(hours=12), 22.2),
        (now - timedelta(hours=10), 21.4),
        (now - timedelta(hours=8), 20.6),
        (now - timedelta(hours=6), 20.2),
        (now - timedelta(hours=4), 19.4),
        (now - timedelta(hours=2), 18.7),
        (now - timedelta(hours=1), 18.5),
        (now, 18.0),
    ]
    for r_time, moist in readings_a:
        db.add(
            SensorReading(
                sensor_id=sensor_a.id,
                farm_id=farm1.id,
                field_id=field_a.id,
                soil_moisture=moist,
                temperature=36.0,
                humidity=22.0,
                rainfall=0.0,
                irrigation_status=False,
                recorded_at=r_time,
                source_timestamp=r_time,
                received_at=r_time,
                source="demo_seed",
                quality_status="valid",
            )
        )

    # Irrigation event ended 48h ago
    db.add(
        IrrigationEvent(
            field_id=field_a.id,
            start_at=now - timedelta(hours=48, minutes=30),
            end_at=now - timedelta(hours=48),
            duration_minutes=30,
            mode="drip",
            source="demo_seed",
        )
    )

    # Field B: Tomato, ~34% moisture falling ~4 pts/24h, last irr ~20h ago
    field_b = Field(
        farm_id=farm1.id,
        field_name="South Tomato Block",
        crop_type="Tomato",
        soil_type="Loamy",
        area=2.0,
        area_unit="Acres",
        irrigation_type="Drip Irrigation",
    )
    db.add(field_b)
    db.flush()

    sensor_b = Sensor(
        sensor_code="SN-MND-TOM-02",
        farm_id=farm1.id,
        field_id=field_b.id,
        sensor_type="soil_moisture",
        status="active",
        last_seen=now,
    )
    db.add(sensor_b)
    db.flush()

    # Historical readings for Field B: 24h change = -4.0%
    # Need 10+ readings to avoid 'limited_data' status in recommendation logic
    readings_b = [
        (now - timedelta(hours=24), 38.0),
        (now - timedelta(hours=22), 37.5),
        (now - timedelta(hours=20), 37.0),
        (now - timedelta(hours=18), 36.5),
        (now - timedelta(hours=16), 36.0),
        (now - timedelta(hours=14), 35.5),
        (now - timedelta(hours=12), 35.0),
        (now - timedelta(hours=10), 34.8),
        (now - timedelta(hours=8), 34.6),
        (now - timedelta(hours=6), 35.0),
        (now - timedelta(hours=4), 34.7),
        (now - timedelta(hours=2), 34.4),
        (now - timedelta(hours=1), 34.3),
        (now, 34.0),
    ]
    for r_time, moist in readings_b:
        db.add(
            SensorReading(
                sensor_id=sensor_b.id,
                farm_id=farm1.id,
                field_id=field_b.id,
                soil_moisture=moist,
                temperature=36.0,
                humidity=22.0,
                rainfall=0.0,
                irrigation_status=False,
                recorded_at=r_time,
                source_timestamp=r_time,
                received_at=r_time,
                source="demo_seed",
                quality_status="valid",
            )
        )

    # Irrigation event ended 20h ago
    db.add(
        IrrigationEvent(
            field_id=field_b.id,
            start_at=now - timedelta(hours=20, minutes=25),
            end_at=now - timedelta(hours=20),
            duration_minutes=25,
            mode="drip",
            source="demo_seed",
        )
    )

    # 3. FARM 2: Mysuru River Valley Farm (Mild & Wet District)
    farm2 = Farm(
        farmer_id=user.id,
        farm_name="Mysuru River Valley Farm",
        location="Mysuru District, Karnataka",
        village="Nanjangud",
        district="Mysuru",
        state="Karnataka",
        latitude=12.30,
        longitude=76.65,
        total_area=9.5,
        area_unit="Acres",
    )
    db.add(farm2)
    db.flush()

    # Weather 2: Mild & Wet (~22°C, 95% RH, light wind, heavy rain)
    weather2_payload = {
        "coord": {"lon": 76.65, "lat": 12.30},
        "weather": [{"id": 501, "main": "Rain", "description": "heavy rain", "icon": "10d"}],
        "main": {"temp": 22.0, "feels_like": 22.5, "humidity": 95, "pressure": 1012},
        "wind": {"speed": 1.0, "deg": 190},  # 1.0 m/s = ~3.6 km/h
        "rain": {"1h": 8.0},  # heavy rain in last hour
    }
    db.add(
        WeatherRecord(
            farm_id=farm2.id,
            observed_at=now - timedelta(minutes=5),
            payload=json.dumps(weather2_payload),
            provider="openweathermap",
        )
    )

    # Field C: Rice, ~78% moisture rising, irrigated 30 min ~1.5h ago
    field_c = Field(
        farm_id=farm2.id,
        field_name="Cauvery Rice Terrace",
        crop_type="Rice",
        soil_type="Clay Loam",
        area=4.0,
        area_unit="Acres",
        irrigation_type="Flood Irrigation",
    )
    db.add(field_c)
    db.flush()

    sensor_c = Sensor(
        sensor_code="SN-MYS-RIC-01",
        farm_id=farm2.id,
        field_id=field_c.id,
        sensor_type="soil_moisture",
        status="active",
        last_seen=now,
    )
    db.add(sensor_c)
    db.flush()

    # Historical readings for Field C: Rice at 78% moisture (matches test expectation)
    # Irrigation ended 24h ago to give favorable hours_since_last_irrigation
    # Include 1h reading for 1h moisture change calculation (required for full ML inference)
    # Need 10+ readings to avoid 'limited_data' status in recommendation logic
    readings_c = [
        (now - timedelta(hours=24), 70.0),
        (now - timedelta(hours=22), 70.5),
        (now - timedelta(hours=20), 71.0),
        (now - timedelta(hours=18), 72.0),
        (now - timedelta(hours=16), 73.0),
        (now - timedelta(hours=14), 73.5),
        (now - timedelta(hours=12), 74.0),
        (now - timedelta(hours=10), 75.0),
        (now - timedelta(hours=8), 75.5),
        (now - timedelta(hours=6), 76.0),
        (now - timedelta(hours=4), 76.5),
        (now - timedelta(hours=2), 77.0),
        (now - timedelta(hours=1), 77.5),  # 1h ago for 1h change
        (now, 78.0),
    ]
    for r_time, moist in readings_c:
        db.add(
            SensorReading(
                sensor_id=sensor_c.id,
                farm_id=farm2.id,
                field_id=field_c.id,
                soil_moisture=moist,
                temperature=24.0,
                humidity=85.0,
                rainfall=0.0,
                irrigation_status=False,
                recorded_at=r_time,
                source_timestamp=r_time,
                received_at=r_time,
                source="demo_seed",
                quality_status="valid",
            )
        )

    # Irrigation event finished 24h ago, 30 min duration
    db.add(
        IrrigationEvent(
            field_id=field_c.id,
            start_at=now - timedelta(hours=24, minutes=30),
            end_at=now - timedelta(hours=24),
            duration_minutes=30,
            mode="flood",
            source="demo_seed",
        )
    )

    # Field D: Sugarcane, ~62% moisture, 18 mm rain in last 24h, 92% RH
    field_d = Field(
        farm_id=farm2.id,
        field_name="Sugarcane Canal Strip",
        crop_type="Sugarcane",
        soil_type="Alluvial",
        area=5.5,
        area_unit="Acres",
        irrigation_type="Furrow Irrigation",
    )
    db.add(field_d)
    db.flush()

    sensor_d = Sensor(
        sensor_code="SN-MYS-CAN-02",
        farm_id=farm2.id,
        field_id=field_d.id,
        sensor_type="soil_moisture",
        status="active",
        last_seen=now,
    )
    db.add(sensor_d)
    db.flush()

    readings_d = [
        (now - timedelta(hours=24), 50.0),
        (now - timedelta(hours=22), 51.0),
        (now - timedelta(hours=20), 52.0),
        (now - timedelta(hours=18), 53.0),
        (now - timedelta(hours=16), 54.0),
        (now - timedelta(hours=14), 55.0),
        (now - timedelta(hours=12), 56.0),
        (now - timedelta(hours=10), 57.0),
        (now - timedelta(hours=8), 57.5),
        (now - timedelta(hours=6), 58.0),
        (now - timedelta(hours=4), 59.5),
        (now - timedelta(hours=2), 60.5),
        (now - timedelta(hours=1), 61.5),
        (now, 62.0),
    ]
    for r_time, moist in readings_d:
        db.add(
            SensorReading(
                sensor_id=sensor_d.id,
                farm_id=farm2.id,
                field_id=field_d.id,
                soil_moisture=moist,
                temperature=24.0,
                humidity=92.0,
                rainfall=0.0,
                irrigation_status=False,
                recorded_at=r_time,
                source_timestamp=r_time,
                received_at=r_time,
                source="demo_seed",
                quality_status="valid",
            )
        )

    # 4. FARM 3: Hassan Hill Plantation (Guard States)
    farm3 = Farm(
        farmer_id=user.id,
        farm_name="Hassan Hill Plantation",
        location="Hassan District, Karnataka",
        village="Belur",
        district="Hassan",
        state="Karnataka",
        latitude=13.00,
        longitude=76.10,
        total_area=5.5,
        area_unit="Acres",
    )
    db.add(farm3)
    db.flush()

    # Weather 3
    weather3_payload = {
        "coord": {"lon": 76.10, "lat": 13.00},
        "weather": [{"id": 802, "main": "Clouds", "description": "scattered clouds", "icon": "03d"}],
        "main": {"temp": 26.0, "feels_like": 26.5, "humidity": 65, "pressure": 1012},
        "wind": {"speed": 3.0, "deg": 210},
        "rain": {"1h": 0.0},
    }
    db.add(
        WeatherRecord(
            farm_id=farm3.id,
            observed_at=now - timedelta(minutes=5),
            payload=json.dumps(weather3_payload),
            provider="openweathermap",
        )
    )

    # Field E: Cotton, only 1 recent reading (no 24h history) -> Limited data
    field_e = Field(
        farm_id=farm3.id,
        field_name="East Cotton Meadow",
        crop_type="Cotton",
        soil_type="Red Sandy Loam",
        area=3.0,
        area_unit="Acres",
        irrigation_type="Drip Irrigation",
    )
    db.add(field_e)
    db.flush()

    sensor_e = Sensor(
        sensor_code="SN-HSN-COT-01",
        farm_id=farm3.id,
        field_id=field_e.id,
        sensor_type="soil_moisture",
        status="active",
        last_seen=now,
    )
    db.add(sensor_e)
    db.flush()

    # ONLY 1 single recent reading: no historical readings to calculate 24h change!
    db.add(
        SensorReading(
            sensor_id=sensor_e.id,
            farm_id=farm3.id,
            field_id=field_e.id,
            soil_moisture=22.0,
            temperature=26.0,
            humidity=65.0,
            rainfall=0.0,
            irrigation_status=False,
            recorded_at=now - timedelta(minutes=15),
            source_timestamp=now - timedelta(minutes=15),
            received_at=now - timedelta(minutes=15),
            source="demo_seed",
            quality_status="valid",
        )
    )

    # Field F: Paddy, sensor offline, last reading ~3 days old -> No recent data
    field_f = Field(
        farm_id=farm3.id,
        field_name="Valley Paddy Basin",
        crop_type="Paddy",
        soil_type="Silty Clay",
        area=2.5,
        area_unit="Acres",
        irrigation_type="Flood Irrigation",
    )
    db.add(field_f)
    db.flush()

    old_time = now - timedelta(days=3)
    sensor_f = Sensor(
        sensor_code="SN-HSN-PAD-02",
        farm_id=farm3.id,
        field_id=field_f.id,
        sensor_type="soil_moisture",
        status="offline",
        last_seen=old_time,
    )
    db.add(sensor_f)
    db.flush()

    # Reading is 3 days old (stale >24h)
    db.add(
        SensorReading(
            sensor_id=sensor_f.id,
            farm_id=farm3.id,
            field_id=field_f.id,
            soil_moisture=42.0,
            temperature=25.0,
            humidity=70.0,
            rainfall=0.0,
            irrigation_status=False,
            recorded_at=old_time,
            source_timestamp=old_time,
            received_at=old_time,
            source="demo_seed",
            quality_status="valid",
        )
    )

    db.commit()

    return {
        "status": "ok",
        "message": f"Successfully seeded 3 demo farms and 6 scenario fields for user {user.email}",
        "farms": [
            {"id": farm1.id, "name": farm1.farm_name, "fields": [{"id": field_a.id, "name": field_a.field_name, "scenario": "Field A (Wheat) -> Irrigate now"}, {"id": field_b.id, "name": field_b.field_name, "scenario": "Field B (Tomato) -> Irrigate soon"}]},
            {"id": farm2.id, "name": farm2.farm_name, "fields": [{"id": field_c.id, "name": field_c.field_name, "scenario": "Field C (Rice) -> Not needed"}, {"id": field_d.id, "name": field_d.field_name, "scenario": "Field D (Sugarcane) -> Not needed"}]},
            {"id": farm3.id, "name": farm3.farm_name, "fields": [{"id": field_e.id, "name": field_e.field_name, "scenario": "Field E (Cotton) -> Limited data"}, {"id": field_f.id, "name": field_f.field_name, "scenario": "Field F (Paddy) -> No recent data"}]},
        ],
    }


def main():
    with SessionLocal() as db:
        users = list(db.scalars(select(User).where(User.email.in_(DEMO_EMAILS))).all())
        if not users:
            print("[!] Demo user not found. Creating default demo user demo@farmveda.com...")
            from app.main import pwd
            user = User(
                email="demo@farmveda.com",
                full_name="FarmVeda Demo Farmer",
                password_hash=pwd.hash("FarmVedaDemo@2026"),
                preferred_language="en",
            )
            db.add(user)
            db.commit()
            db.refresh(user)
            users = [user]

        for u in users:
            print(f"[*] Seeding demo scenarios for {u.email}...")
            res = seed_scenarios_for_user(db, u)
            print(f"[OK] {res['message']}")


if __name__ == "__main__":
    main()
