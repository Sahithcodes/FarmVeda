import sys
sys.path.insert(0, '.')
from app.main import SessionLocal, Farm, Field, Sensor, SensorReading
from datetime import datetime, timezone, timedelta
import asyncio

db = SessionLocal()

# Get demo user's farms and fields
farms = db.query(Farm).filter(Farm.farmer_id == 'd510cc4b-e503-4363-bf5a-682de224953e').all()
print('Farms:')
for f in farms:
    print(f'  {f.id} - {f.farm_name}')
    fields = db.query(Field).filter(Field.farm_id == f.id).all()
    for field in fields:
        print(f'    {field.id} - {field.field_name} ({field.crop_type})')
        sensors = db.query(Sensor).filter(Sensor.field_id == field.id).all()
        for s in sensors:
            print(f'      Sensor: {s.id} - {s.sensor_code}')
            # Get latest reading
            reading = db.query(SensorReading).filter(SensorReading.sensor_id == s.id).order_by(SensorReading.recorded_at.desc()).first()
            if reading:
                print(f'        Latest reading: moisture={reading.soil_moisture}, time={reading.recorded_at}')

db.close()
