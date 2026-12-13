import sys
sys.path.insert(0, '.')
from app.main import SessionLocal, User
from passlib.context import CryptContext
import jwt
from datetime import datetime, timezone, timedelta
from app.main import settings

pwd = CryptContext(schemes=['argon2'], deprecated='auto')
db = SessionLocal()

# Create test user
email = 'test@farmveda.com'
existing = db.query(User).filter(User.email == email).first()
if existing:
    db.delete(existing)
    db.commit()

user = User(full_name='Test User', email=email, mobile_number='', password_hash=pwd.hash('test123456'), preferred_language='en')
db.add(user)
db.commit()

# Create token
token = jwt.encode({'sub': user.id, 'type': 'access', 'exp': datetime.now(timezone.utc) + timedelta(minutes=30)}, settings.jwt_secret_key, algorithm='HS256')
print('Token:', token)

db.close()
