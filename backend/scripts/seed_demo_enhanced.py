"""Enhanced demo seeding with richer data variety for demo account."""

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


def seed_enhanced_demo(db: Session, user: User, now: datetime | None = None) -> dict[str, Any]:
    """Seed enhanced demo with richer variety of data."""
    # Use fixed reference time (14:00 UTC) for deterministic scenarios
    if now is None:
        base_now = datetime.now(timezone.utc).replace(second=0, microsecond=0)
        now = base_now.replace(hour=14, minute=0, second=0, microsecond=0)
    else:
        now = now.replace(hour=14, minute=0, second=0, microsecond=0)

    # 1. Clean existing demo farms & telemetry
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

    farms_data = []

    # ============================================================
    # FARM 1: Mandya Green Fields (Hot & Dry) - 3 fields
    # ============================================================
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

    # Weather: Hot & Dry (~36°C, 22% RH, 18 km/h wind, no rain)
    weather1_payload = {
        "coord": {"lon": 76.90, "lat": 12.52},
        "weather": [{"id": 800, "main": "Clear", "description": "hot and clear", "icon": "01d"}],
        "main": {"temp": 36.0, "feels_like": 37.5, "humidity": 22, "pressure": 1008},
        "wind": {"speed": 5.0, "deg": 280},
        "rain": {"1h": 0.0},
    }
    db.add(WeatherRecord(farm_id=farm1.id, observed_at=now - timedelta(minutes=5), payload=json.dumps(weather1_payload), provider="openweathermap"))

    # Field 1A: Wheat - IRRIGATE NOW (safety override)
    field_1a = Field(farm_id=farm1.id, field_name="North Wheat Plot", crop_type="Wheat", soil_type="Sandy Loam", area=3.5, area_unit="Acres", irrigation_type="Drip Irrigation")
    db.add(field_1a); db.flush()
    sensor_1a = Sensor(sensor_code="SN-MND-WHT-01", farm_id=farm1.id, field_id=field_1a.id, sensor_type="soil_moisture", status="active", last_seen=now)
    db.add(sensor_1a); db.flush()
    for h, moist in [(24, 27.0), (18, 23.5), (12, 21.0), (6, 20.2), (3, 19.0), (1, 18.5), (0, 18.0)]:
        r = now - timedelta(hours=h)
        db.add(SensorReading(sensor_id=sensor_1a.id, farm_id=farm1.id, field_id=field_1a.id, soil_moisture=moist, temperature=36.0, humidity=22.0, rainfall=0.0, irrigation_status=False, recorded_at=r, source_timestamp=r, received_at=r, source="demo_seed", quality_status="valid"))
    db.add(IrrigationEvent(field_id=field_1a.id, start_at=now - timedelta(hours=48, minutes=30), end_at=now - timedelta(hours=48), duration_minutes=30, mode="drip", source="demo_seed"))

    # Field 1B: Tomato - IRRIGATE SOON (borderline)
    field_1b = Field(farm_id=farm1.id, field_name="South Tomato Block", crop_type="Tomato", soil_type="Loamy", area=2.0, area_unit="Acres", irrigation_type="Drip Irrigation")
    db.add(field_1b); db.flush()
    sensor_1b = Sensor(sensor_code="SN-MND-TOM-02", farm_id=farm1.id, field_id=field_1b.id, sensor_type="soil_moisture", status="active", last_seen=now)
    db.add(sensor_1b); db.flush()
    for h, moist in [(24, 38.0), (18, 36.5), (12, 35.5), (6, 34.8), (3, 34.3), (1, 34.1), (0, 34.0)]:
        r = now - timedelta(hours=h)
        db.add(SensorReading(sensor_id=sensor_1b.id, farm_id=farm1.id, field_id=field_1b.id, soil_moisture=moist, temperature=36.0, humidity=22.0, rainfall=0.0, irrigation_status=False, recorded_at=r, source_timestamp=r, received_at=r, source="demo_seed", quality_status="valid"))
    db.add(IrrigationEvent(field_id=field_1b.id, start_at=now - timedelta(hours=20, minutes=25), end_at=now - timedelta(hours=20), duration_minutes=25, mode="drip", source="demo_seed"))

    # Field 1C: Maize - NOT NEEDED (healthy moisture)
    field_1c = Field(farm_id=farm1.id, field_name="East Maize Patch", crop_type="Maize", soil_type="Red Sandy Loam", area=2.5, area_unit="Acres", irrigation_type="Sprinkler Irrigation")
    db.add(field_1c); db.flush()
    sensor_1c = Sensor(sensor_code="SN-MND-MAZ-03", farm_id=farm1.id, field_id=field_1c.id, sensor_type="soil_moisture", status="active", last_seen=now)
    db.add(sensor_1c); db.flush()
    for h, moist in [(24, 68.0), (18, 70.0), (12, 72.0), (6, 73.5), (3, 74.0), (1, 74.5), (0, 75.0)]:
        r = now - timedelta(hours=h)
        db.add(SensorReading(sensor_id=sensor_1c.id, farm_id=farm1.id, field_id=field_1c.id, soil_moisture=moist, temperature=35.0, humidity=30.0, rainfall=0.0, irrigation_status=False, recorded_at=r, source_timestamp=r, received_at=r, source="demo_seed", quality_status="valid"))
    db.add(IrrigationEvent(field_id=field_1c.id, start_at=now - timedelta(hours=72), end_at=now - timedelta(hours=71, minutes=30), duration_minutes=30, mode="sprinkler", source="demo_seed"))

    farms_data.append({"id": farm1.id, "name": farm1.farm_name, "fields": [
        {"id": field_1a.id, "name": field_1a.field_name, "scenario": "Irrigate now (safety override)"},
        {"id": field_1b.id, "name": field_1b.field_name, "scenario": "Irrigate soon (borderline)"},
        {"id": field_1c.id, "name": field_1c.field_name, "scenario": "Not needed (healthy)"}
    ]})

    # ============================================================
    # FARM 2: Mysuru River Valley Farm (Mild & Wet) - 3 fields
    # ============================================================
    farm2 = Farm(farmer_id=user.id, farm_name="Mysuru River Valley Farm", location="Mysuru District, Karnataka", village="Nanjangud", district="Mysuru", state="Karnataka", latitude=12.30, longitude=76.65, total_area=15.0, area_unit="Acres")
    db.add(farm2); db.flush()

    weather2_payload = {"coord": {"lon": 76.65, "lat": 12.30}, "weather": [{"id": 501, "main": "Rain", "description": "heavy rain", "icon": "10d"}], "main": {"temp": 22.0, "feels_like": 22.5, "humidity": 95, "pressure": 1012}, "wind": {"speed": 1.0, "deg": 190}, "rain": {"1h": 8.0}}
    db.add(WeatherRecord(farm_id=farm2.id, observed_at=now - timedelta(minutes=5), payload=json.dumps(weather2_payload), provider="openweathermap"))

    # Field 2A: Rice - NOT NEEDED (recently irrigated, high moisture)
    field_2a = Field(farm_id=farm2.id, field_name="Cauvery Rice Terrace", crop_type="Rice", soil_type="Clay Loam", area=4.0, area_unit="Acres", irrigation_type="Flood Irrigation")
    db.add(field_2a); db.flush()
    sensor_2a = Sensor(sensor_code="SN-MYS-RIC-01", farm_id=farm2.id, field_id=field_2a.id, sensor_type="soil_moisture", status="active", last_seen=now)
    db.add(sensor_2a); db.flush()
    for h, moist in [(24, 70.0), (18, 72.0), (12, 74.0), (6, 76.0), (3, 77.0), (1, 77.5), (0, 78.0)]:
        r = now - timedelta(hours=h)
        db.add(SensorReading(sensor_id=sensor_2a.id, farm_id=farm2.id, field_id=field_2a.id, soil_moisture=moist, temperature=22.0, humidity=95.0, rainfall=5.0, irrigation_status=False, recorded_at=r, source_timestamp=r, received_at=r, source="demo_seed", quality_status="valid"))
    db.add(IrrigationEvent(field_id=field_2a.id, start_at=now - timedelta(hours=1, minutes=30), end_at=now - timedelta(hours=1), duration_minutes=30, mode="flood", source="demo_seed"))

    # Field 2B: Sugarcane - NOT NEEDED (good moisture, high rain)
    field_2b = Field(farm_id=farm2.id, field_name="Sugarcane Canal Strip", crop_type="Sugarcane", soil_type="Alluvial", area=5.5, area_unit="Acres", irrigation_type="Furrow Irrigation")
    db.add(field_2b); db.flush()
    sensor_2b = Sensor(sensor_code="SN-MYS-CAN-02", farm_id=farm2.id, field_id=field_2b.id, sensor_type="soil_moisture", status="active", last_seen=now)
    db.add(sensor_2b); db.flush()
    for h, moist in [(24, 50.0), (18, 55.0), (12, 58.0), (6, 60.0), (3, 61.0), (1, 61.5), (0, 62.0)]:
        r = now - timedelta(hours=h)
        db.add(SensorReading(sensor_id=sensor_2b.id, farm_id=farm2.id, field_id=field_2b.id, soil_moisture=moist, temperature=24.0, humidity=92.0, rainfall=2.5, irrigation_status=False, recorded_at=r, source_timestamp=r, received_at=r, source="demo_seed", quality_status="valid"))

    # Field 2C: Groundnut - IRRIGATE SOON (declining moisture)
    field_2c = Field(farm_id=farm2.id, field_name="West Groundnut Plot", crop_type="Groundnut", soil_type="Sandy Loam", area=3.0, area_unit="Acres", irrigation_type="Drip Irrigation")
    db.add(field_2c); db.flush()
    sensor_2c = Sensor(sensor_code="SN-MYS-GRN-03", farm_id=farm2.id, field_id=field_2c.id, sensor_type="soil_moisture", status="active", last_seen=now)
    db.add(sensor_2c); db.flush()
    for h, moist in [(24, 48.0), (18, 45.0), (12, 42.0), (6, 38.0), (3, 36.0), (1, 35.0), (0, 34.0)]:
        r = now - timedelta(hours=h)
        db.add(SensorReading(sensor_id=sensor_2c.id, farm_id=farm2.id, field_id=field_2c.id, soil_moisture=moist, temperature=24.0, humidity=75.0, rainfall=0.0, irrigation_status=False, recorded_at=r, source_timestamp=r, received_at=r, source="demo_seed", quality_status="valid"))
    db.add(IrrigationEvent(field_id=field_2c.id, start_at=now - timedelta(hours=36), end_at=now - timedelta(hours=35, minutes=30), duration_minutes=30, mode="drip", source="demo_seed"))

    farms_data.append({"id": farm2.id, "name": farm2.farm_name, "fields": [
        {"id": field_2a.id, "name": field_2a.field_name, "scenario": "Not needed (recently irrigated)"},
        {"id": field_2b.id, "name": field_2b.field_name, "scenario": "Not needed (high rain)"},
        {"id": field_2c.id, "name": field_2c.field_name, "scenario": "Irrigate soon (declining)"}
    ]})

    # ============================================================
    # FARM 3: Hassan Hill Plantation (Guard States) - 3 fields
    # ============================================================
    farm3 = Farm(farmer_id=user.id, farm_name="Hassan Hill Plantation", location="Hassan District, Karnataka", village="Belur", district="Hassan", state="Karnataka", latitude=13.00, longitude=76.10, total_area=10.0, area_unit="Acres")
    db.add(farm3); db.flush()

    weather3_payload = {"coord": {"lon": 76.10, "lat": 13.00}, "weather": [{"id": 802, "main": "Clouds", "description": "scattered clouds", "icon": "03d"}], "main": {"temp": 26.0, "feels_like": 26.5, "humidity": 65, "pressure": 1012}, "wind": {"speed": 3.0, "deg": 210}, "rain": {"1h": 0.0}}
    db.add(WeatherRecord(farm_id=farm3.id, observed_at=now - timedelta(minutes=5), payload=json.dumps(weather3_payload), provider="openweathermap"))

    # Field 3A: Cotton - LIMITED DATA (single reading)
    field_3a = Field(farm_id=farm3.id, field_name="East Cotton Meadow", crop_type="Cotton", soil_type="Red Sandy Loam", area=3.0, area_unit="Acres", irrigation_type="Drip Irrigation")
    db.add(field_3a); db.flush()
    sensor_3a = Sensor(sensor_code="SN-HSN-COT-01", farm_id=farm3.id, field_id=field_3a.id, sensor_type="soil_moisture", status="active", last_seen=now)
    db.add(sensor_3a); db.flush()
    r = now - timedelta(minutes=15)
    db.add(SensorReading(sensor_id=sensor_3a.id, farm_id=farm3.id, field_id=field_3a.id, soil_moisture=22.0, temperature=26.0, humidity=65.0, rainfall=0.0, irrigation_status=False, recorded_at=r, source_timestamp=r, received_at=r, source="demo_seed", quality_status="valid"))

    # Field 3B: Paddy - NO RECENT DATA (offline sensor, 3 days old)
    field_3b = Field(farm_id=farm3.id, field_name="Valley Paddy Basin", crop_type="Paddy", soil_type="Silty Clay", area=2.5, area_unit="Acres", irrigation_type="Flood Irrigation")
    db.add(field_3b); db.flush()
    old_time = now - timedelta(days=3)
    sensor_3b = Sensor(sensor_code="SN-HSN-PAD-02", farm_id=farm3.id, field_id=field_3b.id, sensor_type="soil_moisture", status="offline", last_seen=old_time)
    db.add(sensor_3b); db.flush()
    db.add(SensorReading(sensor_id=sensor_3b.id, farm_id=farm3.id, field_id=field_3b.id, soil_moisture=42.0, temperature=25.0, humidity=70.0, rainfall=0.0, irrigation_status=False, recorded_at=now - timedelta(days=3), source_timestamp=now - timedelta(days=3), received_at=now - timedelta(days=3), source="demo_seed", quality_status="valid"))

    # Field 3C: Cotton (new) - IRRIGATE NOW (critical low moisture)
    field_3c = Field(farm_id=farm3.id, field_name="North Cotton Extension", crop_type="Cotton", soil_type="Black Cotton Soil", area=2.0, area_unit="Acres", irrigation_type="Drip Irrigation")
    db.add(field_3c); db.flush()
    sensor_3c = Sensor(sensor_code="SN-HSN-COT-04", farm_id=farm3.id, field_id=field_3c.id, sensor_type="soil_moisture", status="active", last_seen=now)
    db.add(sensor_3c); db.flush()
    for h, moist in [(24, 28.0), (18, 24.0), (12, 21.0), (6, 19.0), (3, 17.0), (1, 16.0), (0, 15.0)]:
        r = now - timedelta(hours=h)
        db.add(SensorReading(sensor_id=sensor_3c.id, farm_id=farm3.id, field_id=field_3c.id, soil_moisture=moist, temperature=27.0, humidity=60.0, rainfall=0.0, irrigation_status=False, recorded_at=r, source_timestamp=r, received_at=r, source="demo_seed", quality_status="valid"))
    db.add(IrrigationEvent(field_id=field_3c.id, start_at=now - timedelta(hours=48), end_at=now - timedelta(hours=47, minutes=30), duration_minutes=30, mode="drip", source="demo_seed"))

    farms_data.append({"id": farm3.id, "name": farm3.farm_name, "fields": [
        {"id": field_3a.id, "name": field_3a.field_name, "scenario": "Limited data (single reading)"},
        {"id": field_3b.id, "name": field_3b.field_name, "scenario": "No recent data (offline 3 days)"},
        {"id": field_3c.id, "name": field_3c.field_name, "scenario": "Irrigate now (critical low)"}
    ]})

    # ============================================================
    # FARM 4: Bangalore Peri-Urban (Mixed) - 2 fields
    # ============================================================
    farm4 = Farm(farmer_id=user.id, farm_name="Bangalore Peri-Urban Farm", location="Bangalore Rural, Karnataka", village="Devanahalli", district="Bangalore Rural", state="Karnataka", latitude=13.25, longitude=77.70, total_area=8.0, area_unit="Acres")
    db.add(farm4); db.flush()

    weather4_payload = {"coord": {"lon": 77.70, "lat": 13.25}, "weather": [{"id": 801, "main": "Clouds", "description": "few clouds", "icon": "02d"}], "main": {"temp": 29.0, "feels_like": 30.0, "humidity": 55, "pressure": 1010}, "wind": {"speed": 2.5, "deg": 180}, "rain": {"1h": 0.0}}
    db.add(WeatherRecord(farm_id=farm4.id, observed_at=now - timedelta(minutes=5), payload=json.dumps(weather4_payload), provider="openweathermap"))

    # Field 4A: Tomato - IRRIGATE SOON
    field_4a = Field(farm_id=farm4.id, field_name="Polyhouse Tomato", crop_type="Tomato", soil_type="Coco Peat Mix", area=1.5, area_unit="Acres", irrigation_type="Drip Irrigation")
    db.add(field_4a); db.flush()
    sensor_4a = Sensor(sensor_code="SN-BLR-TOM-01", farm_id=farm4.id, field_id=field_4a.id, sensor_type="soil_moisture", status="active", last_seen=now)
    db.add(sensor_4a); db.flush()
    for h, moist in [(24, 42.0), (18, 40.0), (12, 38.0), (6, 36.0), (3, 35.0), (1, 34.5), (0, 34.0)]:
        r = now - timedelta(hours=h)
        db.add(SensorReading(sensor_id=sensor_4a.id, farm_id=farm4.id, field_id=field_4a.id, soil_moisture=moist, temperature=29.0, humidity=55.0, rainfall=0.0, irrigation_status=False, recorded_at=r, source_timestamp=r, received_at=r, source="demo_seed", quality_status="valid"))
    db.add(IrrigationEvent(field_id=field_4a.id, start_at=now - timedelta(hours=18), end_at=now - timedelta(hours=17, minutes=30), duration_minutes=30, mode="drip", source="demo_seed"))

    # Field 4B: Marigold - NOT NEEDED
    field_4b = Field(farm_id=farm4.id, field_name="Marigold Border", crop_type="Marigold", soil_type="Red Loam", area=1.0, area_unit="Acres", irrigation_type="Manual Irrigation")
    db.add(field_4b); db.flush()
    sensor_4b = Sensor(sensor_code="SN-BLR-MAR-02", farm_id=farm4.id, field_id=field_4b.id, sensor_type="soil_moisture", status="warning", last_seen=now - timedelta(hours=2))
    db.add(sensor_4b); db.flush()
    for h, moist in [(24, 65.0), (18, 66.0), (12, 67.0), (6, 68.0), (3, 68.5), (1, 69.0), (0, 70.0)]:
        r = now - timedelta(hours=h)
        db.add(SensorReading(sensor_id=sensor_4b.id, farm_id=farm4.id, field_id=field_4b.id, soil_moisture=moist, temperature=28.0, humidity=60.0, rainfall=0.0, irrigation_status=False, recorded_at=r, source_timestamp=r, received_at=r, source="demo_seed", quality_status="valid"))

    farms_data.append({"id": farm4.id, "name": farm4.farm_name, "fields": [
        {"id": field_4a.id, "name": field_4a.field_name, "scenario": "Irrigate soon (polyhouse)"},
        {"id": field_4b.id, "name": field_4b.field_name, "scenario": "Not needed (warning sensor)"}
    ]})

    db.commit()

    return {"status": "ok", "message": f"Enhanced demo seeded: 4 farms, 11 fields for {user.email}", "farms": farms_data}


def main():
    with SessionLocal() as db:
        users = list(db.scalars(select(User).where(User.email.in_(["demo@farmveda.com", "farmveda@demo.com"]))).all())
        if not users:
            print("[!] Demo user not found. Creating default demo user demo@farmveda.com...")
            from app.main import hash_password
            user = User(email="demo@farmveda.com", full_name="FarmVeda Demo Farmer", password_hash="dummy", role="farmer", district="Mandya", state="Karnataka", phone_number="+91 98450 12345")
            db.add(user); db.commit(); db.refresh(user)
            users = [user]

        for u in users:
            print(f"[*] Seeding enhanced demo for {u.email}...")
            res = seed_enhanced_demo(db, u)
            print(f"[OK] {res['message']}")
            for f in res["farms"]:
                print(f"  Farm: {f['name']}")
                for fd in f["fields"]:
                    print(f"    - {fd['name']}: {fd['scenario']}")


if __name__ == "__main__":
    main()