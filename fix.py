import pathlib
p = pathlib.Path('backend/app/main.py')
content = p.read_text(encoding='utf-8')
old = 'result = {**base, "status": "no_recent_data", "irrigation_recommended": None, "recommendation": None, "current_moisture": latest.soil_moisture if latest else None, "reason": "Recent soil moisture data is insufficient or stale."}'
new = 'result = {**base, "status": "no_recent_data", "irrigation_recommended": None, "recommendation": None, "current_moisture": None, "reason": "Recent soil moisture data is insufficient or stale."}'
content = content.replace(old, new)
p.write_text(content, encoding='utf-8')
print('Done')