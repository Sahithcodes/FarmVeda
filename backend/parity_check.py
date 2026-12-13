"""Parity check between real endpoint and simulate endpoint."""
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool
from app.main import Base, Farm, Field, Sensor, SensorReading, IrrigationEvent, WeatherRecord, User, calculate_field_irrigation_recommendation, simulate_irrigation_recommendation, SimulateIn, pwd
from datetime import datetime, timedelta, timezone
import json
import math

engine = create_engine('sqlite://', connect_args={'check_same_thread': False}, poolclass=StaticPool)
TestSession = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
Base.metadata.create_all(bind=engine)

with TestSession() as db:
    user = User(email='demo@farmveda.com', full_name='Demo', password_hash=pwd.hash('pass'), preferred_language='en')
    db.add(user)
    db.flush()

    # Use fixed time (hour 14) for deterministic results
    now = datetime.now(timezone.utc).replace(hour=14, minute=0, second=0, microsecond=0)

    # Farm 2: Mysuru (Mild & Wet)
    farm2 = Farm(farmer_id=user.id, farm_name='Mysuru River Valley Farm', location='Mysuru', village='Nanjangud', district='Mysuru', state='Karnataka', latitude=12.30, longitude=76.65, total_area=9.5, area_unit='Acres')
    db.add(farm2)
    db.flush()

    weather2_payload = {'main': {'temp': 22, 'humidity': 95, 'pressure': 1012}, 'wind': {'speed': 1.0}, 'rain': {'1h': 8.0}}
    db.add(WeatherRecord(farm_id=farm2.id, observed_at=now - timedelta(minutes=5), payload=json.dumps(weather2_payload), provider='openweathermap'))

    # Field C: Rice - high moisture, recent irrigation
    field_c = Field(farm_id=farm2.id, field_name='Cauvery Rice Terrace', crop_type='Rice', soil_type='Clay Loam', area=4.0, area_unit='Acres', irrigation_type='Flood Irrigation')
    db.add(field_c)
    db.flush()
    sensor_c = Sensor(sensor_code='SN-MYS-RIC-01', farm_id=farm2.id, field_id=field_c.id, sensor_type='soil_moisture', status='active', last_seen=now)
    db.add(sensor_c)
    db.flush()
    for h, moist in [(24,80), (18,82), (12,83), (6,84), (1,84.5), (0,85)]:
        r_time = now - timedelta(hours=h)
        db.add(SensorReading(sensor_id=sensor_c.id, farm_id=farm2.id, field_id=field_c.id, soil_moisture=moist, temperature=22, humidity=95, rainfall=5, irrigation_status=False, recorded_at=r_time, source_timestamp=r_time, received_at=r_time, source='demo_seed', quality_status='valid'))
    db.add(IrrigationEvent(field_id=field_c.id, start_at=now - timedelta(hours=1, minutes=30), end_at=now - timedelta(hours=1), duration_minutes=30, mode='flood', source='demo_seed'))

    db.commit()

    # Call real endpoint
    real_result = calculate_field_irrigation_recommendation(farm2.id, field_c.id, db, user)
    print("=== REAL ENDPOINT ===")
    print(f"Recommendation: {real_result['recommendation']}")
    print(f"Probability: {real_result['probability']}")
    print(f"Status: {real_result['status']}")
    print(f"Current moisture: {real_result['current_moisture']}")
    print(f"Reading age: {real_result['reading_age_minutes']} min")
    print(f"Safety override: {real_result.get('safety_override')}")
    print(f"Inputs used: {real_result.get('inputs_used')}")

    # Extract features computed by real endpoint
    latest_at = now
    hour_val = latest_at.hour + latest_at.minute / 60.0
    wday_val = latest_at.weekday()

    readings = db.query(SensorReading).filter(SensorReading.field_id == field_c.id).order_by(SensorReading.recorded_at.desc()).all()
    readings_sorted = sorted(readings, key=lambda r: r.recorded_at)
    moisture_vals = [r.soil_moisture for r in readings_sorted if r.soil_moisture is not None]
    current_moist = moisture_vals[-1] if moisture_vals else 85.0
    m1 = moisture_vals[-2] if len(moisture_vals) >= 2 else current_moist
    m6 = moisture_vals[-7] if len(moisture_vals) >= 7 else current_moist
    m24 = moisture_vals[-25] if len(moisture_vals) >= 25 else current_moist
    ch1 = round(current_moist - m1, 2)
    ch6 = round(current_moist - m6, 2)
    ch24 = round(current_moist - m24, 2)

    weather_data = {'temp': 22.0, 'humidity': 95.0, 'pressure': 1012.0, 'wind_speed': 1.0, 'rain': 8.0}

    from app.main import IrrigationEvent
    last_event = db.query(IrrigationEvent).filter(IrrigationEvent.field_id == field_c.id, IrrigationEvent.start_at <= latest_at).order_by(IrrigationEvent.start_at.desc()).first()
    if last_event:
        last_event_at = last_event.end_at or last_event.start_at
        if last_event_at.tzinfo is None:
            last_event_at = last_event_at.replace(tzinfo=timezone.utc)
        hours_since_irr = min(500.0, max(0.0, (latest_at - last_event_at).total_seconds() / 3600))
    else:
        hours_since_irr = 168.0

    past_24h_events = db.query(IrrigationEvent).filter(IrrigationEvent.field_id == field_c.id, IrrigationEvent.start_at >= latest_at - timedelta(hours=24), IrrigationEvent.start_at <= latest_at).all()
    irr_mins_past_24h = sum(e.duration_minutes or 0 for e in past_24h_events)

    features_dict = {
        "soil_moisture": current_moist,
        "moisture_change_1h": ch1,
        "moisture_change_6h": ch6,
        "moisture_change_24h": ch24,
        "weather_temp": weather_data["temp"],
        "weather_humidity": weather_data["humidity"],
        "weather_pressure": weather_data["pressure"],
        "weather_wind_speed": weather_data["wind_speed"],
        "weather_rain": weather_data["rain"],
        "hour_sin": math.sin(2 * math.pi * hour_val / 24.0),
        "hour_cos": math.cos(2 * math.pi * hour_val / 24.0),
        "weekday_sin": math.sin(2 * math.pi * wday_val / 7.0),
        "weekday_cos": math.cos(2 * math.pi * wday_val / 7.0),
        "hours_since_last_irrigation": min(168.0, hours_since_irr),
        "irrigation_minutes_past_24h": irr_mins_past_24h,
    }

    print("\n=== FEATURES COMPUTED BY REAL ENDPOINT ===")
    for k, v in features_dict.items():
        print(f"  {k}: {v}")

    # Call simulate endpoint with the exact same features
    sim_data = SimulateIn(
        soil_moisture=features_dict["soil_moisture"],
        moisture_change_1h=features_dict["moisture_change_1h"],
        moisture_change_6h=features_dict["moisture_change_6h"],
        moisture_change_24h=features_dict["moisture_change_24h"],
        weather_temp=features_dict["weather_temp"],
        weather_humidity=features_dict["weather_humidity"],
        weather_pressure=features_dict["weather_pressure"],
        weather_wind_speed=features_dict["weather_wind_speed"],
        weather_rain=features_dict["weather_rain"],
        hours_since_last_irrigation=features_dict["hours_since_last_irrigation"],
        irrigation_minutes_past_24h=features_dict["irrigation_minutes_past_24h"],
        hour_of_day=int(hour_val),
        day_of_week=wday_val,
        crop_type='Rice'
    )

    sim_result = simulate_irrigation_recommendation(sim_data)
    print("\n=== SIMULATE ENDPOINT (with real endpoint's features) ===")
    print(f"Recommendation: {sim_result['recommendation']}")
    print(f"Probability: {sim_result['probability']}")
    print(f"Suggested minutes: {sim_result['suggested_minutes']}")
    print(f"Current moisture: {sim_result['current_moisture']}")

    print("\n=== PARITY CHECK ===")
    print(f"Real rec: {real_result['recommendation']}, Sim rec: {sim_result['recommendation']} -> {'MATCH' if real_result['recommendation'] == sim_result['recommendation'] else 'MISMATCH'}")
    print(f"Real prob: {real_result['probability']}, Sim prob: {sim_result['probability']} -> {'MATCH' if abs(real_result['probability'] - sim_result['probability']) < 0.01 else 'MISMATCH (diff > 0.01)'}")