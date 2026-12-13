from app.main import SessionLocal
from sqlalchemy import text
db = SessionLocal()

print('Users:')
for r in db.execute(text('SELECT id, full_name, email FROM users')).fetchall():
    print(' ', r)

print('Farms:')
for r in db.execute(text('SELECT id, farm_name, farmer_id FROM farms')).fetchall():
    print(' ', r)

print('Fields:')
for r in db.execute(text('SELECT id, farm_id, field_name, crop_type FROM fields')).fetchall():
    print(' ', r)

print('Sensors:')
for r in db.execute(text('SELECT id, sensor_code, farm_id, field_id FROM sensors')).fetchall():
    print(' ', r)

print('SensorReadings (recent):')
for r in db.execute(text('SELECT sensor_id, farm_id, field_id, soil_moisture, recorded_at FROM sensor_readings ORDER BY recorded_at DESC LIMIT 20')).fetchall():
    print(' ', r)

print('IrrigationSchedules:')
for r in db.execute(text('SELECT id, field_id, mode, start_at, duration_minutes, status FROM irrigation_schedules')).fetchall():
    print(' ', r)

print('IrrigationEvents:')
for r in db.execute(text('SELECT id, field_id, mode, start_at, duration_minutes, status FROM irrigation_events')).fetchall():
    print(' ', r)
