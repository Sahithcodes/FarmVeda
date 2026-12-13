import sys
sys.path.insert(0, '.')
from app.main import SessionLocal, User
from passlib.context import CryptContext
import jwt
from datetime import datetime, timezone, timedelta
from app.main import settings

pwd = CryptContext(schemes=['argon2'], deprecated='auto')
db = SessionLocal()

# Update demo user password
user = db.query(User).filter(User.email == 'demo@farmveda.com').first()
print('User:', user.id)
user.password_hash = pwd.hash('demo123456')
db.commit()

# Create token
token = jwt.encode({'sub': user.id, 'type': 'access', 'exp': datetime.now(timezone.utc) + timedelta(minutes=30)}, settings.jwt_secret_key, algorithm='HS256')
print('Token:', token)

db.close()
