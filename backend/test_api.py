import asyncio
import sys
sys.path.insert(0, '.')
from app.services.ml_inference import run_ml_inference, run_rule_based_inference
from app.main import SessionLocal, Field

async def test():
    db = SessionLocal()
    field_id = '67b25564-de1a-446c-8179-39c32f8f4c24'  # North Wheat Plot
    print('Testing ML inference for field:', field_id)
    result = run_ml_inference(db, field_id)
    print('ML Result:', result.to_dict())
    print()
    print('Testing Rule-based inference:')
    result2 = run_rule_based_inference(db, field_id)
    print('Rule Result:', result2.to_dict())
    db.close()

asyncio.run(test())
