"""ML configuration constants to avoid circular imports."""
from __future__ import annotations

ML_FEATURES = [
    "soil_moisture",
    "moisture_change_1h",
    "moisture_change_6h",
    "moisture_change_24h",
    "weather_temp",
    "weather_humidity",
    "weather_pressure",
    "weather_wind_speed",
    "weather_rain",
    "hour_sin",
    "hour_cos",
    "weekday_sin",
    "weekday_cos",
    "hours_since_last_irrigation",
    "irrigation_minutes_past_24h",
    "crop_growth_stage",
]

MODEL_FEATURE_VERSION = "1.0.0"

ML_MODELS_DIR_NAME = "ml/models"
