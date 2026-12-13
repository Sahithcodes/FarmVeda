
import sys
sys.path.insert(0, '.')
from datetime import datetime, timezone
from sqlalchemy import select
from app.main import Base, Farm, Field, Sensor, SensorReading, IrrigationEvent, WeatherRecord, User
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

# Create in-memory DB like tests do
engine = create_engine('sqlite://', connect_args={'check_same_thread': False}, poolclass=StaticPool)
TestSession = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
Base.metadata.create_all(bind=engine)

with TestSession() as db:
    # Simulate test: register demo user
    from app.main import pwd
    user = User(
        email='demo@farmveda.com',
        full_name='FarmVeda Demo Farmer',
        password_hash=pwd.hash('FarmVedaDemo@2026'),
        preferred_language='en',
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    print(f'Created user: {user.id}')
    
    # Call seed function
    from scripts.seed_demo_scenarios import seed_scenarios_for_user
    result = seed_scenarios_for_user(db, user)
    print(f'Seed result: {result}')
    
    # Check data
    farms = list(db.scalars(select(Farm).where(Farm.farmer_id == user.id)).all())
    for farm in farms:
        print(f'Farm: {farm.farm_name} (id={farm.id})')
        fields = list(db.scalars(select(Field).where(Field.farm_id == farm.id)).all())
        for field in fields:
            print(f'  Field: {field.field_name} (id={field.id}, crop={field.crop_type})')
            latest = db.scalar(select(SensorReading).where(SensorReading.field_id == field.id).order_by(SensorReading.recorded_at.desc()))
            if latest:
                print(f'    Latest reading: moisture={latest.soil_moisture}, time={latest.recorded_at}')
            else:
                print(f'    No readings')
            
            # Check all readings for this field
            all_readings = list(db.scalars(select(SensorReading).where(SensorReading.field_id == field.id).order_by(SensorReading.recorded_at.asc())))
            for r in all_readings:
                print(f'    Reading: moisture={r.soil_moisture}, time={r.recorded_at}')

