from app.main import SessionLocal
from sqlalchemy import text
db = SessionLocal()
tables = db.execute(text('SELECT name FROM sqlite_master WHERE type="table"')).fetchall()
print('Tables:', tables)
