import sys
sys.path.insert(0, '.')
from app.main import SessionLocal, SensorReading, Sensor
from datetime import datetime, timezone
from datetime import timedelta

db = SessionLocal()

# Get all sensors
sensors = db.query(Sensor).all()
print('Sensors:')
for s in sensors:
    print(f'  {s.id} - {s.sensor_code} (field: {s.field_id})')

# Insert fresh readings for all sensors (current time)
now = datetime.now(timezone.utc)

readings_data = [
    # Mandya Wheat - low moisture (should trigger irrigation)
    ('531bd330-cda4-4c53-8eb5-b9d48594a273', 'e18f1f15-053b-43c1-8c4f-06190f03178d', '67b25564-de1a-446c-8179-39c32f8f4c24', 25.0, 28.0, 65.0, 0.0),
    # Mandya Tomato - low moisture
    ('24e8d7e6-c31a-4948-b0da-c53454b9b396', 'e18f1f15-053b-43c1-8c4f-06190f03178d', 'ca862af8-1331-4ea1-af5b-4ef6694e684e', 30.0, 29.0, 70.0, 0.0),
    # Mysuru Rice - high moisture
    ('36f1b232-33a8-4810-b482-bb2918d529a7', 'b9801dc6-17cd-451c-8e49-f2b49b4b916d', 'ea3d4905-03ab-477e-9116-f75719f463cc', 75.0, 27.0, 80.0, 0.0),
    # Mysuru Sugarcane - high moisture
    ('8f2a16e2-91bd-4597-9e4c-8d00141c4a43', 'b9801dc6-17cd-451c-8e49-f2b49b4b916d', 'e477144c-51c0-4cec-ab3e-0165cb9ebed1', 60.0, 26.0, 75.0, 0.0),
    # Hassan Cotton - low moisture
    ('d102d5f3-9773-48ac-a8ff-142a617dc046', '8d9d6e6f-5f9c-44d9-b21f-e3f849271b9f', '45d8ce77-bafc-4476-98ad-65e10c07f3bc', 28.0, 30.0, 60.0, 0.0),
    # Hassan Paddy - medium moisture
    ('042cae7f-5ab1-4142-805a-13ccfb0afdc8', '8d9d6e6f-5f9c-44d9-b21f-e3f849271b9f', '9b18ae82-2ff1-4c23-a050-8c39caf4392f', 45.0, 28.0, 70.0, 0.0),
]

for sensor_id, farm_id, field_id, moisture, temp, humidity, rain in readings_data:
    reading = SensorReading(
        sensor_id=sensor_id,
        farm_id=farm_id,
        field_id=field_id,
        soil_moisture=moisture,
        temperature=temp,
        humidity=humidity,
        rainfall=rain,
        irrigation_status=False,
        recorded_at=now,
        source_timestamp=now,
        source='sensor',
        quality_status='valid'
    )
    db.add(reading)

# Also add some historical readings (for moisture change calculations)
for sensor_id, farm_id, field_id, moisture, temp, humidity, rain in readings_data:
    for hours_ago in [1, 6, 24]:
        past_time = now - timedelta(hours=hours_ago)
        reading = SensorReading(
            sensor_id=sensor_id,
            farm_id=farm_id,
            field_id=field_id,
            soil_moisture=moisture + (hours_ago * 0.5),  # Slightly higher in past
            temperature=temp,
            humidity=humidity,
            rainfall=0.0,
            irrigation_status=False,
            recorded_at=past_time,
            source_timestamp=past_time,
            source='sensor',
            quality_status='valid'
        )
        db.add(reading)

# Add irrigation events history
from app.main import IrrigationEvent
for field_id in ['67b25564-de1a-446c-8179-39c32f8f4c24', 'ca862af8-1331-4ea1-af5b-4ef6694e684e',
                 'ea3d4905-03ab-477e-9116-f75719f463cc', 'e477144c-51c0-4cec-ab3e-0165cb9ebed1',
                 '45d8ce77-bafc-4476-98ad-65e10c07f3bc', '9b18ae82-2ff1-4c23-a050-8c39caf4392f']:
    for days_ago in [2, 5, 8]:
        event_time = now - timedelta(days=days_ago)
        event = IrrigationEvent(
            field_id=field_id,
            mode='drip',
            start_at=event_time,
            end_at=event_time + timedelta(minutes=30),
            duration_minutes=30,
            water_usage_liters=None,
            status='completed',
            source='farmer_confirmed'
        )
        db.add(event)

# Add weather record
from app.main import WeatherRecord
import json
weather = WeatherRecord(
    farm_id='e18f1f15-053b-43c1-8c4f-06190f03178d',
    observed_at=now,
    payload=json.dumps({
        'main': {'temp': 28.0, 'humidity': 65, 'pressure': 1013},
        'wind': {'speed': 3.5},
        'rain': {'1h': 0.0}
    }),
    provider='OpenWeatherMap'
)
db.add(weather)

weather2 = WeatherRecord(
    farm_id='b9801dc6-17cd-451c-8e49-f2b49b4b916d',
    observed_at=now,
    payload=json.dumps({
        'main': {'temp': 27.0, 'humidity': 75, 'pressure': 1015},
        'wind': {'speed': 2.0},
        'rain': {'1h': 0.0}
    }),
    provider='OpenWeatherMap'
)
db.add(weather2)

weather3 = WeatherRecord(
    farm_id='8d9d6e6f-5f9c-44d9-b21f-e3f849271b9f',
    observed_at=now,
    payload=json.dumps({
        'main': {'temp': 29.0, 'humidity': 60, 'pressure': 1012},
        'wind': {'speed': 4.0},
        'rain': {'1h': 0.0}
    }),
    provider='OpenWeatherMap'
)
db.add(weather3)

db.commit()
print('Fresh readings inserted successfully!')
db.close()
