import sys
sys.path.insert(0, '.')
from app.main import app, SessionLocal, Farm, Field, User
from fastapi.testclient import TestClient

client = TestClient(app)

# Login
response = client.post('/api/v1/auth/login', json={'email': 'demo@farmveda.com', 'password': 'demo123456'})
print('Login:', response.status_code)
if response.status_code == 200:
    token = response.json()['access_token']
    print('Token:', token[:50] + '...')
    
    # Get farms
    headers = {'Authorization': f'Bearer {token}'}
    response = client.get('/api/v1/farms', headers=headers)
    print('Get farms:', response.status_code)
    print('Farms:', response.json())
    
    # Test irrigation recommendation
    farm_id = 'e18f1f15-053b-43c1-8c4f-06190f03178d'
    field_id = '67b25564-de1a-446c-8179-39c32f8f4c24'
    
    response = client.get(f'/api/v1/farms/{farm_id}/fields/{field_id}/irrigation-recommendation', headers=headers)
    print('Field irrigation recommendation:', response.status_code)
    print('Response:', response.json())
    
    response = client.get(f'/api/v1/farms/{farm_id}/irrigation-recommendations', headers=headers)
    print('Farm irrigation recommendations:', response.status_code)
    print('Response:', response.json())
    
    response = client.get(f'/api/v1/farms/{farm_id}/fields/{field_id}/irrigation-schedule', headers=headers)
    print('Field irrigation schedule:', response.status_code)
    print('Response:', response.json())
