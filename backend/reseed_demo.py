from app.main import SessionLocal, User
from scripts.seed_demo_scenarios import seed_scenarios_for_user
from datetime import datetime, timezone

db = SessionLocal()
try:
    user = db.query(User).filter(User.email == 'demo@farmveda.com').first()
    result = seed_scenarios_for_user(db, user, datetime.now(timezone.utc))
    print(result['message'])
    for farm in result['farms']:
        print('  Farm: ' + farm['name'])
        for field in farm['fields']:
            print('    Field: ' + field['name'] + ' - ' + field['scenario'])
finally:
    db.close()