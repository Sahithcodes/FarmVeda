import sys; sys.path.insert(0, '.'); from app.main import settings; t=settings.thresholds(); print(t); print(t.get('wheat')); print(30*0.6)
