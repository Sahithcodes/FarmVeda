import sys
sys.path.insert(0, '.')
from app.main import app
from fastapi.testclient import TestClient

client = TestClient(app)

# Login
response = client.post('/api/v1/auth/login', json={'email': 'demo@farmveda.com', 'password': 'demo123456'})
token = response.json()['access_token']
headers = {'Authorization': 'Bearer ' + token}

# Get all farms
response = client.get('/api/v1/farms', headers=headers)
farms = response.json()

for farm in farms:
    farm_id = farm['id']
    print('=== Farm: ' + farm['farm_name'] + ' ===')
    
    # Get farm irrigation recommendations
    response = client.get('/api/v1/farms/' + farm_id + '/irrigation-recommendations', headers=headers)
    data = response.json()
    print('Summary: ' + data['summary']['headline'])
    
    for field in data['fields']:
        print('  ' + field['field_name'] + ' (' + field['crop_type'] + '): ' + str(field['recommendation']) + ' - Moisture: ' + str(field['current_moisture']) + '% - Prob: ' + str(field['probability']) + ' - Min: ' + str(field['suggested_minutes']) + ' - Status: ' + field['status'] + ' - Safety: ' + str(field['safety_override']))
        
        # Get detailed recommendation
        response = client.get('/api/v1/farms/' + farm_id + '/fields/' + field['field_id'] + '/irrigation-recommendation', headers=headers)
        detail = response.json()
        print('    Reasons: ' + str(detail['reasons']))
        
        # Get schedule
        response = client.get('/api/v1/farms/' + farm_id + '/fields/' + field['field_id'] + '/irrigation-schedule', headers=headers)
        sched = response.json()
        print('    Schedule: ' + sched['status'] + ' - ' + sched['reason'] + ' - Source: ' + sched['recommendation_source'])
        if sched['schedules']:
            for s in sched['schedules']:
                print('      Slot: ' + s['start_at'] + ' - ' + str(s['duration_minutes']) + ' min - ' + s['confidence'] + ' - ' + s['reason'])
