import sys
sys.path.insert(0, '.')
from app.main import SessionLocal, Farm, User
db = SessionLocal()
user = db.query(User).filter(User.email == 'test@farmveda.com').first()
print('User:', user.id)
farms = db.query(Farm).filter(Farm.farmer_id == user.id).all()
print('Farms:', farms)
db.close()
