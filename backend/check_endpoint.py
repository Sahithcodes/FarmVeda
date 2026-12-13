import sys
sys.path.insert(0, '.')
from app.main import SessionLocal, Farm, User
from app.main import owned_farm, owned_field, current_user
from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

# Test directly
bearer = HTTPBearer(auto_error=False)
db = SessionLocal()

# Test the owned_farm function
from app.main import Farm
farm = db.query(Farm).filter(Farm.farmer_id == 'd510cc4b-e503-4363-bf5a-682de224953e').first()
print('Farm:', farm)

# Test query directly
farms = db.query(Farm).filter(Farm.farmer_id == 'd510cc4b-e503-4363-bf5a-682de224953e').all()
print('Farms count:', len(farms))
for f in farms:
    print('  ', f.id, f.farm_name)

db.close()
