
import sys
sys.path.insert(0, '.')
from app.main import SessionLocal, SensorReading, Field, Farm, User
from app.services.ml_inference import run_ml_inference
from datetime import datetime, timezone

db = SessionLocal()
# Find the demo user
user = db.scalar(__import__('sqlalchemy').select(User).where(User.email == 'demo@farmveda.com'))
if user:
    farms = list(db.scalars(__import__('sqlalchemy').select(Farm).where(Farm.farmer_id == user.id)).all())
    for farm in farms:
        print(f'Farm: {farm.farm_name} (id={farm.id})')
        fields = list(db.scalars(__import__('sqlalchemy').select(Field).where(Field.farm_id == farm.id)).all())
        for field in fields:
            print(f'  Field: {field.field_name} (id={field.id}, crop={field.crop_type})')
            latest = db.scalar(__import__('sqlalchemy').select(SensorReading).where(SensorReading.field_id == field.id).order_by(SensorReading.recorded_at.desc()))
            if latest:
                print(f'    Latest reading: moisture={latest.soil_moisture}, time={latest.recorded_at}')
            else:
                print(f'    No readings')
            # Run ML inference
            ml_result = run_ml_inference(db, field.id)
            print(f'    ML Result: source={ml_result.recommendation_source}, prob={ml_result.irrigation_probability}, required={ml_result.irrigation_required_within_6h}, minutes={ml_result.predicted_irrigation_minutes}, safety={ml_result.safety_override}, fallback={ml_result.fallback_reason}')
            if ml_result.feature_data_quality:
                print(f'    Feature quality: {ml_result.feature_data_quality}')
db.close()

