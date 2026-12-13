import sys
sys.path.insert(0, '.')
from app.main import SessionLocal, User
from passlib.context import CryptContext

pwd = CryptContext(schemes=['argon2'], deprecated='auto')
db = SessionLocal()

# Get demo user
user = db.query(User).filter(User.email == 'demo@farmveda.com').first()
print('User:', user.id if user else 'None')

# Create a fresh token
import jwt
from datetime import datetime, timezone, timedelta
from app.main import settings

token = jwt.encode({'sub': user.id, 'type': 'access', 'exp': datetime.now(timezone.utc) + timedelta(minutes=30)}, settings.jwt_secret_key, algorithm='HS256')
print('Token:', token[:50] + '...')

db.close()
