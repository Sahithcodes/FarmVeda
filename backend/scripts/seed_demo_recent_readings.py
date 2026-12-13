"""Seed recent (~48h) sensor readings for the FarmVeda demo account.

Idempotent: removes any previous 'demo_seed' records for the demo account before
inserting regular, fresh readings relative to datetime.now(timezone.utc).
Readings are marked source='demo_seed' and quality_status='valid' so they can
be processed by the ML irrigation model without imputation.
"""
from __future__ import annotations

import json
import math
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

from sqlalchemy import delete, select

if __package__ in {None, ""}:
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.main import Farm, Field, Sensor, SensorReading, SessionLocal, User, WeatherRecord

DEMO_EMAILS = ["demo@farmveda.com", "farmveda@demo.com"]


def seed_demo_readings() -> None:
    now = datetime.now(timezone.utc).replace(second=0, microsecond=0)
    print(f"[*] Seeding demo readings relative to current time: {now.isoformat()}")

    with SessionLocal() as db:
        users = list(db.scalars(select(User).where(User.email.in_(DEMO_EMAILS))).all())
        if not users:
            print("[!] No demo user found with emails demo@farmveda.com or farmveda@demo.com.")
            return

        total_inserted = 0
        for user in users:
            print(f"[*] Processing demo user: {user.email} (id: {user.id})")
            farms = list(db.scalars(select(Farm).where(Farm.farmer_id == user.id)).all())
            if not farms:
                print(f"[-] No farms found for user {user.email}")
                continue

            for farm in farms:
                fields = list(db.scalars(select(Field).where(Field.farm_id == farm.id)).all())
                for field in fields:
                    sensors = list(db.scalars(select(Sensor).where(Sensor.field_id == field.id)).all())
                    if not sensors:
                        continue

                    for sensor in sensors:
                        # Clean existing demo_seed records for idempotence
                        db.execute(
                            delete(SensorReading).where(
                                SensorReading.sensor_id == sensor.id,
                                SensorReading.source == "demo_seed"
                            )
                        )

                        # Generate 49 hourly points (48 hours back to now)
                        # Tailor moisture profile by crop type so some need irrigation and some are fine
                        crop = (field.crop_type or "").lower()
                        if "rice" in crop or "paddy" in crop:
                            base_moist = 41.5  # threshold is 45 -> needs irrigation soon
                            drop_rate = 0.12
                        elif "tomato" in crop:
                            base_moist = 28.0  # threshold is 40 -> needs irrigation now
                            drop_rate = 0.18
                        elif "sugarcane" in crop:
                            base_moist = 48.0  # threshold is 40 -> healthy / not needed
                            drop_rate = 0.08
                        elif "wheat" in crop:
                            base_moist = 34.0  # threshold is 30 -> adequate
                            drop_rate = 0.07
                        else:
                            base_moist = 38.0
                            drop_rate = 0.10

                        for step in range(49):
                            t = now - timedelta(hours=(48 - step))
                            hour = t.hour
                            # Diurnal temperature cycle: peak 14:00, trough 06:00
                            temp = 25.0 + 6.5 * math.sin((hour - 8) * math.pi / 12) + 0.3 * math.sin(step)
                            humidity = max(35.0, min(90.0, 75.0 - (temp - 25.0) * 1.5 + 2.0 * math.cos(step)))
                            
                            # Gradual moisture decline over time with slight diurnal evaporation
                            moist = base_moist - ((48 - step) * drop_rate * 0.4) - 0.8 * math.sin((hour - 12) * math.pi / 12)
                            moist = round(max(15.0, min(85.0, moist)), 2)

                            reading = SensorReading(
                                sensor_id=sensor.id,
                                farm_id=farm.id,
                                field_id=field.id,
                                soil_moisture=moist,
                                temperature=round(temp, 1),
                                humidity=round(humidity, 1),
                                rainfall=0.0,
                                irrigation_status=False,
                                recorded_at=t,
                                source_timestamp=t,
                                received_at=t,
                                source="demo_seed",
                                quality_status="valid",
                            )
                            db.add(reading)
                            total_inserted += 1

                        sensor.last_seen = now
                        db.add(sensor)

                # Seed a recent weather snapshot if none exists within 3 hours
                recent_weather = db.scalar(
                    select(WeatherRecord)
                    .where(
                        WeatherRecord.farm_id == farm.id,
                        WeatherRecord.observed_at >= now - timedelta(hours=3)
                    )
                    .order_by(WeatherRecord.observed_at.desc())
                )
                if not recent_weather:
                    sample_weather = {
                        "coord": {"lon": farm.longitude or 76.90, "lat": farm.latitude or 12.52},
                        "weather": [{"id": 801, "main": "Clouds", "description": "few clouds", "icon": "02d"}],
                        "main": {"temp": 28.4, "feels_like": 29.8, "humidity": 56, "pressure": 1012},
                        "wind": {"speed": 3.4, "deg": 180},
                        "rain": {"1h": 0.0},
                    }
                    db.add(
                        WeatherRecord(
                            farm_id=farm.id,
                            observed_at=now - timedelta(minutes=5),
                            payload=json.dumps(sample_weather),
                            provider="openweathermap",
                        )
                    )
                    print(f"[+] Added fresh demo WeatherRecord for farm {farm.farm_name}")

        db.commit()
        print(f"[✓] Successfully seeded {total_inserted} recent readings with source='demo_seed' and quality_status='valid'.")


if __name__ == "__main__":
    seed_demo_readings()

