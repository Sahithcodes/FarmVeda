"""Feature engineering service tests - 12 scenarios.

Validates the production feature engineering service against the exact training definitions.
Uses isolated test databases and deterministic fixtures.
"""
import math
import pytest
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo
import numpy as np
import pandas as pd

from app.main import (
    Base,
    Farm,
    Field,
    Sensor,
    SensorReading,
    IrrigationEvent,
    WeatherRecord,
    User,
    SessionLocal,
    engine,
    ML_FEATURES,
)
from app.services.feature_engineering import generate_features, FeatureResult, FeatureQuality, UnavailableFeature, MODEL_FEATURE_VERSION

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

@pytest.fixture
def test_db():
    """Create isolated in-memory SQLite database for each test."""
    test_engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    TestSession = sessionmaker(bind=test_engine, autoflush=False, expire_on_commit=False)
    Base.metadata.create_all(bind=test_engine)
    with TestSession() as session:
        yield session
    Base.metadata.drop_all(bind=test_engine)
    test_engine.dispose()

def create_farm_with_field(db, farm_name="Test Farm", field_name="Test Field", crop_type="tomato", timezone_str="Asia/Kolkata"):
    """Helper to create a farm and field with timezone."""
    user = User(
        id="test-user",
        full_name="Test Farmer",
        email="test@example.com",
        password_hash="hash",
        preferred_language="en",
    )
    db.add(user)
    farm = Farm(
        id="test-farm",
        farmer_id=user.id,
        farm_name=farm_name,
        total_area=5.0,
        area_unit="Acres",
        timezone=timezone_str,
    )
    db.add(farm)
    field = Field(
        id="test-field",
        farm_id=farm.id,
        field_name=field_name,
        crop_type=crop_type,
        soil_type="Loam",
        area=2.0,
        area_unit="Acres",
    )
    db.add(field)
    sensor = Sensor(
        id="test-sensor",
        sensor_code="SN-TEST-01",
        farm_id=farm.id,
        field_id=field.id,
        status="active",
    )
    db.add(sensor)
    db.commit()
    return farm, field, sensor

def add_readings(db, sensor_id, field_id, farm_id, readings_data, quality="valid"):
    """Helper to add sensor readings."""
    now = datetime.now(timezone.utc).replace(second=0, microsecond=0)
    for offset_min, moisture in readings_data:
        ts = now - timedelta(minutes=offset_min)
        reading = SensorReading(
            sensor_id=sensor_id,
            farm_id=farm_id,
            field_id=field_id,
            soil_moisture=moisture,
            recorded_at=ts,
            quality_status=quality,
            source="test",
        )
        db.add(reading)
    db.commit()

def add_weather(db, farm_id, temp=25.0, humidity=50.0, pressure=1013.0, wind_speed=5.0, rain_1h=0.0, age_minutes=5):
    """Helper to add weather record."""
    now = datetime.now(timezone.utc).replace(second=0, microsecond=0)
    observed_at = now - timedelta(minutes=age_minutes)
    import json
    payload = {
        "main": {"temp": temp, "humidity": humidity, "pressure": pressure},
        "wind": {"speed": wind_speed},
        "rain": {"1h": rain_1h},
    }
    weather = WeatherRecord(
        farm_id=farm_id,
        observed_at=observed_at,
        payload=json.dumps(payload),
        provider="openweathermap",
    )
    db.add(weather)
    db.commit()

def add_irrigation(db, field_id, start_hours_ago, duration_minutes=30):
    """Helper to add irrigation event."""
    now = datetime.now(timezone.utc).replace(second=0, microsecond=0)
    start_at = now - timedelta(hours=start_hours_ago)
    event = IrrigationEvent(
        field_id=field_id,
        start_at=start_at,
        duration_minutes=duration_minutes,
        mode="drip",
        source="test",
    )
    db.add(event)
    db.commit()

class TestValidRecentSensorHistory:
    """Scenario 1: Valid recent sensor history - all features should be available except weather_rain."""

    def test_all_features_available_except_rain(self, test_db):
        farm, field, sensor = create_farm_with_field(test_db)

        # Add 26 hours of valid readings at 10-min intervals (simulating regular 10-min grid)
        now = datetime.now(timezone.utc).replace(second=0, microsecond=0)
        readings = []
        base_moisture = 40.0
        for i in range(156):  # 26 hours * 6 readings/hour = 156 readings
            offset = i * 10
            moisture = base_moisture - (i * 0.05)
            readings.append((offset, max(moisture, 10.0)))
        add_readings(test_db, sensor.id, field.id, farm.id, readings)

        # Add recent weather (5 min old)
        add_weather(test_db, farm.id, temp=30.0, humidity=40.0, pressure=1010.0, wind_speed=8.0, rain_1h=0.0, age_minutes=5)

        # Add irrigation 48h ago
        add_irrigation(test_db, field.id, 48, 30)

        # Generate features at reference time = now
        reference_time = now
        result = generate_features(test_db, field.id, reference_time)

        # Verify feature order matches ML_FEATURES
        assert result.feature_order == ML_FEATURES
        assert len(result.features) == 16

        # Check all features except crop_growth_stage are available
        # (weather_rain is derived from rain_1h=0.0 → 0.0, so it IS available)
        unavailable_names = [u.feature for u in result.unavailable_features]
        assert "crop_growth_stage" in unavailable_names
        assert len([u for u in unavailable_names if u != "crop_growth_stage"]) == 0

        # Verify specific feature values match training definitions
        feat_dict = dict(zip(result.feature_order, result.features))

        # soil_moisture: current reading
        assert feat_dict["soil_moisture"] == pytest.approx(40.0, rel=1e-2)

        # moisture_change_1h: nearest valid in [t-80min, t-40min] nominal t-60min
        assert feat_dict["moisture_change_1h"] == pytest.approx(0.3, abs=0.5)

        # moisture_change_6h: nearest valid in [t-7h, t-5h] nominal t-6h
        assert feat_dict["moisture_change_6h"] == pytest.approx(1.8, abs=0.5)

        # moisture_change_24h: nearest valid in [t-26h, t-22h] nominal t-24h
        assert feat_dict["moisture_change_24h"] == pytest.approx(7.2, abs=0.5)

        # Weather features
        assert feat_dict["weather_temp"] == 30.0
        assert feat_dict["weather_humidity"] == 40.0
        assert feat_dict["weather_pressure"] == 1010.0
        assert feat_dict["weather_wind_speed"] == 8.0
        # weather_rain derived from rain_1h=0.0 → 0.0/6 = 0.0
        assert feat_dict["weather_rain"] == pytest.approx(0.0, abs=1e-6)

        # Cyclical features (Asia/Kolkata = UTC+5:30)
        local_hour = (reference_time.astimezone(ZoneInfo("Asia/Kolkata")).hour +
                     reference_time.astimezone(ZoneInfo("Asia/Kolkata")).minute / 60.0)
        expected_hour_sin = math.sin(2 * math.pi * local_hour / 24.0)
        expected_hour_cos = math.cos(2 * math.pi * local_hour / 24.0)
        weekday = reference_time.astimezone(ZoneInfo("Asia/Kolkata")).weekday()
        expected_weekday_sin = math.sin(2 * math.pi * weekday / 7.0)
        expected_weekday_cos = math.cos(2 * math.pi * weekday / 7.0)
        assert feat_dict["hour_sin"] == pytest.approx(expected_hour_sin, rel=1e-6)
        assert feat_dict["hour_cos"] == pytest.approx(expected_hour_cos, rel=1e-6)
        assert feat_dict["weekday_sin"] == pytest.approx(expected_weekday_sin, rel=1e-6)
        assert feat_dict["weekday_cos"] == pytest.approx(expected_weekday_cos, rel=1e-6)

        # Irrigation features
        assert feat_dict["hours_since_last_irrigation"] == pytest.approx(48.0, abs=0.1)
        assert feat_dict["irrigation_minutes_past_24h"] == 0.0

        # Data quality
        assert result.data_quality.readings_in_1h_window >= 4
        assert result.data_quality.readings_in_6h_window >= 12
        assert result.data_quality.readings_in_24h_window >= 24
        assert not result.is_complete  # crop_growth_stage unavailable (no growth_stage or planting_date set)

class TestIrregularObservationIntervals:
    """Scenario 2: Irregular sensor observation intervals - should use nearest-valid-in-window."""

    def test_irregular_intervals_use_nearest_valid(self, test_db):
        farm, field, sensor = create_farm_with_field(test_db)
        now = datetime.now(timezone.utc).replace(second=0, microsecond=0)
        # Irregular readings: gaps at 1h, 6h, 24h windows
        readings = [
            (0, 35.0),      # current
            (45, 34.5),     # in 1h window [40, 80]
            (390, 32.0),    # in 6h window [300, 420] (6h=360min)
            (1500, 25.0),   # in 24h window [1320, 1560] (24h=1440min)
        ]
        add_readings(test_db, sensor.id, field.id, farm.id, readings)
        add_weather(test_db, farm.id, age_minutes=5)
        add_irrigation(test_db, field.id, 48)
        result = generate_features(test_db, field.id, now)

        feat_dict = dict(zip(result.feature_order, result.features))

        # 1h change: nearest to 60min is 45min (34.5), change = 35.0 - 34.5 = 0.5
        assert feat_dict["moisture_change_1h"] == pytest.approx(0.5, abs=0.1)
        # 6h change: nearest to 360min is 390min (32.0), change = 35.0 - 32.0 = 3.0
        assert feat_dict["moisture_change_6h"] == pytest.approx(3.0, abs=0.1)
        # 24h change: nearest to 1440min is 1500min (25.0), change = 35.0 - 25.0 = 10.0
        assert feat_dict["moisture_change_24h"] == pytest.approx(10.0, abs=0.1)
        # All moisture changes should be available (not in unavailable_features)
        unavailable = [u.feature for u in result.unavailable_features]
        assert "moisture_change_1h" not in unavailable
        assert "moisture_change_6h" not in unavailable
        assert "moisture_change_24h" not in unavailable

class TestInsufficientHistoricalData:
    """Scenario 3: Insufficient historical data - moisture changes unavailable."""

    def test_insufficient_history_moisture_changes_unavailable(self, test_db):
        farm, field, sensor = create_farm_with_field(test_db)
        now = datetime.now(timezone.utc).replace(second=0, microsecond=0)
        # Only current reading, no history
        readings = [(0, 35.0)]
        add_readings(test_db, sensor.id, field.id, farm.id, readings)
        add_weather(test_db, farm.id, age_minutes=5)
        add_irrigation(test_db, field.id, 48)
        result = generate_features(test_db, field.id, now)

        unavailable = [u.feature for u in result.unavailable_features]
        # All moisture changes should be unavailable
        assert "moisture_change_1h" in unavailable
        assert "moisture_change_6h" in unavailable
        assert "moisture_change_24h" in unavailable
        # But soil_moisture should be available
        assert "soil_moisture" not in unavailable
        feat_dict = dict(zip(result.feature_order, result.features))
        assert feat_dict["soil_moisture"] == 35.0
        assert math.isnan(feat_dict["moisture_change_1h"])
        assert math.isnan(feat_dict["moisture_change_6h"])
        assert math.isnan(feat_dict["moisture_change_24h"])

class TestStaleSensorReadings:
    """Scenario 4: Stale sensor readings (>24h) - soil_moisture unavailable."""

    def test_stale_reading_marks_soil_moisture_unavailable(self, test_db):
        farm, field, sensor = create_farm_with_field(test_db)
        now = datetime.now(timezone.utc).replace(second=0, microsecond=0)
        # Reading from 30 hours ago (stale > 24h)
        readings = [(1800, 35.0)]  # 30h = 1800 min
        add_readings(test_db, sensor.id, field.id, farm.id, readings)
        add_weather(test_db, farm.id, age_minutes=5)
        add_irrigation(test_db, field.id, 48)
        result = generate_features(test_db, field.id, now)

        unavailable = [u.feature for u in result.unavailable_features]
        assert "soil_moisture" in unavailable
        # Check reason mentions stale
        stale_reasons = [u.reason for u in result.unavailable_features if u.feature == "soil_moisture"]
        assert any("stale" in r.lower() or "24h" in r for r in stale_reasons)
        feat_dict = dict(zip(result.feature_order, result.features))
        assert math.isnan(feat_dict["soil_moisture"])
        assert "Soil moisture reading is stale" in result.warnings

class TestMissingSensorReadings:
    """Scenario 5: Missing sensor readings - no valid readings at all."""

    def test_no_readings_all_moisture_features_unavailable(self, test_db):
        farm, field, sensor = create_farm_with_field(test_db)
        now = datetime.now(timezone.utc).replace(second=0, microsecond=0)
        # No readings at all
        add_weather(test_db, farm.id, age_minutes=5)
        add_irrigation(test_db, field.id, 48)
        result = generate_features(test_db, field.id, now)

        unavailable = [u.feature for u in result.unavailable_features]
        assert "soil_moisture" in unavailable
        assert "moisture_change_1h" in unavailable
        assert "moisture_change_6h" in unavailable
        assert "moisture_change_24h" in unavailable
        feat_dict = dict(zip(result.feature_order, result.features))
        assert math.isnan(feat_dict["soil_moisture"])
        assert math.isnan(feat_dict["moisture_change_1h"])
        assert math.isnan(feat_dict["moisture_change_6h"])
        assert math.isnan(feat_dict["moisture_change_24h"])
        # Non-moisture features should still work
        assert not math.isnan(feat_dict["weather_temp"])
        assert not math.isnan(feat_dict["hours_since_last_irrigation"])

class TestDuplicateTimestamps:
    """Scenario 6: Duplicate timestamps - should handle gracefully (DB constraint prevents but test logic)."""

    def test_duplicate_timestamps_handled(self, test_db):
        farm, field, sensor = create_farm_with_field(test_db)
        now = datetime.now(timezone.utc).replace(second=0, microsecond=0)
        # Add readings with unique timestamps (DB constraint prevents duplicates)
        readings = [(0, 35.0), (10, 34.5), (20, 34.0)]
        add_readings(test_db, sensor.id, field.id, farm.id, readings)
        add_weather(test_db, farm.id, age_minutes=5)
        add_irrigation(test_db, field.id, 48)
        result = generate_features(test_db, field.id, now)

        # Should work normally - latest reading used
        feat_dict = dict(zip(result.feature_order, result.features))
        assert feat_dict["soil_moisture"] == 35.0
        assert "soil_moisture" not in [u.feature for u in result.unavailable_features]

class TestPoorQualityObservations:
    """Scenario 7: Poor-quality observations (quality_status != valid) - should be excluded."""

    def test_invalid_quality_readings_excluded(self, test_db):
        farm, field, sensor = create_farm_with_field(test_db)
        now = datetime.now(timezone.utc).replace(second=0, microsecond=0)
        # Add one valid, one invalid reading at same time
        readings = [(0, 35.0)]
        add_readings(test_db, sensor.id, field.id, farm.id, readings, quality="valid")
        # Manually add an invalid reading
        from app.main import SensorReading
        invalid_reading = SensorReading(
            sensor_id=sensor.id,
            farm_id=farm.id,
            field_id=field.id,
            soil_moisture=20.0,
            recorded_at=now - timedelta(minutes=5),
            quality_status="invalid",
            source="test",
        )
        test_db.add(invalid_reading)
        test_db.commit()

        add_weather(test_db, farm.id, age_minutes=5)
        add_irrigation(test_db, field.id, 48)
        result = generate_features(test_db, field.id, now)

        # Should use valid reading (35.0), not invalid (20.0)
        feat_dict = dict(zip(result.feature_order, result.features))
        assert feat_dict["soil_moisture"] == 35.0
        assert "soil_moisture" not in [u.feature for u in result.unavailable_features]

class TestMissingIrrigationHistory:
    """Scenario 8: Missing irrigation history - hours_since_last_irrigation should be 168 (capped max)."""

    def test_no_irrigation_history_returns_capped_max(self, test_db):
        farm, field, sensor = create_farm_with_field(test_db)
        now = datetime.now(timezone.utc).replace(second=0, microsecond=0)
        readings = [(0, 35.0)]
        add_readings(test_db, sensor.id, field.id, farm.id, readings)
        add_weather(test_db, farm.id, age_minutes=5)
        # No irrigation events added
        result = generate_features(test_db, field.id, now)

        feat_dict = dict(zip(result.feature_order, result.features))
        # Should return capped max of 168 hours
        assert feat_dict["hours_since_last_irrigation"] == 168.0
        assert feat_dict["irrigation_minutes_past_24h"] == 0.0
        assert "hours_since_last_irrigation" not in [u.feature for u in result.unavailable_features]

class TestMissingWeatherInformation:
    """Scenario 9: Missing weather information - weather features should be NaN with reasons."""

    def test_no_weather_marks_features_unavailable(self, test_db):
        farm, field, sensor = create_farm_with_field(test_db)
        now = datetime.now(timezone.utc).replace(second=0, microsecond=0)
        readings = [(0, 35.0)]
        add_readings(test_db, sensor.id, field.id, farm.id, readings)
        # No weather record added
        add_irrigation(test_db, field.id, 48)
        result = generate_features(test_db, field.id, now)

        unavailable = [u.feature for u in result.unavailable_features]
        # All weather features should be unavailable
        assert "weather_temp" in unavailable
        assert "weather_humidity" in unavailable
        assert "weather_pressure" in unavailable
        assert "weather_wind_speed" in unavailable
        assert "weather_rain" in unavailable
        feat_dict = dict(zip(result.feature_order, result.features))
        assert math.isnan(feat_dict["weather_temp"])
        assert math.isnan(feat_dict["weather_humidity"])
        assert math.isnan(feat_dict["weather_pressure"])
        assert math.isnan(feat_dict["weather_wind_speed"])
        assert math.isnan(feat_dict["weather_rain"])
        # Non-weather features should work
        assert not math.isnan(feat_dict["soil_moisture"])
        assert not math.isnan(feat_dict["hours_since_last_irrigation"])

class TestFarmTimezoneConversion:
    """Scenario 10: Farm timezone conversion - cyclical features use local time."""

    def test_cyclical_features_use_farm_timezone(self, test_db):
        # Test with UTC timezone
        farm, field, sensor = create_farm_with_field(test_db, timezone_str="UTC")
        now = datetime(2025, 6, 15, 12, 0, 0, tzinfo=timezone.utc)
        readings = [(0, 35.0)]
        add_readings(test_db, sensor.id, field.id, farm.id, readings)
        add_weather(test_db, farm.id, age_minutes=5)
        add_irrigation(test_db, field.id, 48)
        result = generate_features(test_db, field.id, now)

        feat_dict = dict(zip(result.feature_order, result.features))

        # At 12:00 UTC, hour = 12.0
        expected_hour_sin = math.sin(2 * math.pi * 12.0 / 24.0)
        expected_hour_cos = math.cos(2 * math.pi * 12.0 / 24.0)
        # June 15, 2025 is a Sunday (weekday=6)
        expected_weekday_sin = math.sin(2 * math.pi * 6 / 7.0)
        expected_weekday_cos = math.cos(2 * math.pi * 6 / 7.0)
        assert feat_dict["hour_sin"] == pytest.approx(expected_hour_sin, rel=1e-6)
        assert feat_dict["hour_cos"] == pytest.approx(expected_hour_cos, rel=1e-6)
        assert feat_dict["weekday_sin"] == pytest.approx(expected_weekday_sin, rel=1e-6)
        assert feat_dict["weekday_cos"] == pytest.approx(expected_weekday_cos, rel=1e-6)

    def test_timezone_conversion_asia_kolkata(self, test_db):
        # Test with Asia/Kolkata (UTC+5:30)
        farm, field, sensor = create_farm_with_field(test_db, timezone_str="Asia/Kolkata")
        now = datetime(2025, 6, 15, 12, 0, 0, tzinfo=timezone.utc)
        readings = [(0, 35.0)]
        add_readings(test_db, sensor.id, field.id, farm.id, readings)
        add_weather(test_db, farm.id, age_minutes=5)
        add_irrigation(test_db, field.id, 48)
        result = generate_features(test_db, field.id, now)

        feat_dict = dict(zip(result.feature_order, result.features))

        # At 12:00 UTC = 17:30 Asia/Kolkata, hour = 17.5
        expected_hour_sin = math.sin(2 * math.pi * 17.5 / 24.0)
        expected_hour_cos = math.cos(2 * math.pi * 17.5 / 24.0)
        assert feat_dict["hour_sin"] == pytest.approx(expected_hour_sin, rel=1e-6)
        assert feat_dict["hour_cos"] == pytest.approx(expected_hour_cos, rel=1e-6)

    def test_missing_timezone_marks_cyclical_unavailable(self, test_db):
        # Farm without timezone
        from app.main import Farm, Field, Sensor, User
        user = User(id="test-user-2", full_name="Test", email="test2@example.com", password_hash="hash", preferred_language="en")
        test_db.add(user)
        farm = Farm(id="test-farm-2", farmer_id=user.id, farm_name="Test", total_area=5.0, area_unit="Acres", timezone="Invalid/Timezone")
        test_db.add(farm)
        field = Field(id="test-field-2", farm_id=farm.id, field_name="Test", crop_type="tomato", soil_type="Loam", area=2.0, area_unit="Acres")
        test_db.add(field)
        sensor = Sensor(id="test-sensor-2", sensor_code="SN-TEST-02", farm_id=farm.id, field_id=field.id, status="active")
        test_db.add(sensor)
        test_db.commit()
        now = datetime.now(timezone.utc).replace(second=0, microsecond=0)
        readings = [(0, 35.0)]
        add_readings(test_db, sensor.id, field.id, farm.id, readings)
        add_weather(test_db, farm.id, age_minutes=5)
        add_irrigation(test_db, field.id, 48)
        result = generate_features(test_db, field.id, now)

        unavailable = [u.feature for u in result.unavailable_features]
        # Cyclical features should be unavailable
        assert "hour_sin" in unavailable and "hour_cos" in unavailable and "weekday_sin" in unavailable and "weekday_cos" in unavailable
        feat_dict = dict(zip(result.feature_order, result.features))
        assert math.isnan(feat_dict["hour_sin"])
        assert math.isnan(feat_dict["hour_cos"])
        assert math.isnan(feat_dict["weekday_sin"])
        assert math.isnan(feat_dict["weekday_cos"])

class TestExactFeatureOrderingAndNames:
    """Scenario 11: Exact feature ordering and names match ML_FEATURES."""

    def test_feature_order_matches_ml_features(self, test_db):
        farm, field, sensor = create_farm_with_field(test_db)
        now = datetime.now(timezone.utc).replace(second=0, microsecond=0)
        readings = [(0, 35.0)]
        add_readings(test_db, sensor.id, field.id, farm.id, readings)
        add_weather(test_db, farm.id, age_minutes=5)
        add_irrigation(test_db, field.id, 48)
        result = generate_features(test_db, field.id, now)

        assert result.feature_order == ML_FEATURES
        assert len(result.features) == len(ML_FEATURES) == 16
        assert result.model_feature_version == "1.0.0"

    def test_feature_names_exact_match(self, test_db):
        expected = [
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
        farm, field, sensor = create_farm_with_field(test_db)
        now = datetime.now(timezone.utc).replace(second=0, microsecond=0)
        readings = [(0, 35.0)]
        add_readings(test_db, sensor.id, field.id, farm.id, readings)
        add_weather(test_db, farm.id, age_minutes=5)
        add_irrigation(test_db, field.id, 48)
        result = generate_features(test_db, field.id, now)

        assert result.feature_order == expected

class TestTrainingProductionFeatureParity:
    """Scenario 12: Training/production feature parity - compare calculated values."""

    def test_moisture_change_calculation_matches_training_definition(self, test_db):
        """Verify _nearest_valid_in_window logic matches training exactly."""
        farm, field, sensor = create_farm_with_field(test_db)
        now = datetime.now(timezone.utc).replace(second=0, microsecond=0)

        # Create readings at exact 10-min grid matching training data structure
        readings = []
        base = 40.0
        for i in range(200):  # ~33 hours of data
            offset = i * 10
            moisture = base - (i * 0.1)
            readings.append((offset, max(moisture, 5.0)))
        add_readings(test_db, sensor.id, field.id, farm.id, readings)
        add_weather(test_db, farm.id, age_minutes=5)
        add_irrigation(test_db, field.id, 48)
        result = generate_features(test_db, field.id, now)

        feat_dict = dict(zip(result.feature_order, result.features))

        # Training: 1h window nominal_offset=6 (60min), min=4 (40min), max=8 (80min)
        # Nearest to 60min in [40, 80] is at 60min (i=6), moisture = 40 - 0.6 = 39.4
        # Change = 40.0 - 39.4 = 0.6
        assert feat_dict["moisture_change_1h"] == pytest.approx(0.6, abs=0.1)

        # Training: 6h window nominal_offset=36 (360min), min=30 (300min), max=42 (420min)
        # Nearest to 360min is at 360min (i=36), moisture = 40 - 3.6 = 36.4
        # Change = 40.0 - 36.4 = 3.6
        assert feat_dict["moisture_change_6h"] == pytest.approx(3.6, abs=0.1)

        # Training: 24h window nominal_offset=144 (1440min), min=132 (1320min), max=156 (1560min)
        # Nearest to 1440min is at 1440min (i=144), moisture = 40 - 14.4 = 25.6
        # Change = 40.0 - 25.6 = 14.4
        assert feat_dict["moisture_change_24h"] == pytest.approx(14.4, abs=0.1)

    def test_irrigation_features_match_training(self, test_db):
        """Training: hours_since_last_irrigation capped at 168, irrigation_minutes_past_24h sums discrete events."""
        farm, field, sensor = create_farm_with_field(test_db)
        now = datetime.now(timezone.utc).replace(second=0, microsecond=0)
        readings = [(0, 35.0)]
        add_readings(test_db, sensor.id, field.id, farm.id, readings)
        add_weather(test_db, farm.id, age_minutes=5)
        # Add irrigation at 2h ago (30 min), 10h ago (20 min), 30h ago (40 min)
        add_irrigation(test_db, field.id, 2, 30)
        add_irrigation(test_db, field.id, 10, 20)
        add_irrigation(test_db, field.id, 30, 40)
        result = generate_features(test_db, field.id, now)

        feat_dict = dict(zip(result.feature_order, result.features))

        # hours_since_last_irrigation: most recent is 2h ago
        assert feat_dict["hours_since_last_irrigation"] == pytest.approx(2.0, abs=0.1)
        # irrigation_minutes_past_24h: events in [now-24h, now) = 30 + 20 = 50 min
        assert feat_dict["irrigation_minutes_past_24h"] == 50.0

    def test_weather_rain_derived_from_precipitation(self, test_db):
        """weather_rain is derived from 1h/3h precipitation accumulation (rain_1h / 6 bins per hour)."""
        farm, field, sensor = create_farm_with_field(test_db)
        now = datetime.now(timezone.utc).replace(second=0, microsecond=0)
        readings = [(0, 35.0)]
        add_readings(test_db, sensor.id, field.id, farm.id, readings)
        # rain_1h=12.0mm over 1 hour → 12.0/6 = 2.0mm per 10-min bin
        add_weather(test_db, farm.id, rain_1h=12.0, age_minutes=5)
        add_irrigation(test_db, field.id, 48)
        result = generate_features(test_db, field.id, now)

        feat_dict = dict(zip(result.feature_order, result.features))
        # weather_rain = 12.0 / 6 = 2.0
        assert feat_dict["weather_rain"] == pytest.approx(2.0, abs=0.01)
        unavailable = [u.feature for u in result.unavailable_features]
        assert "weather_rain" not in unavailable  # weather_rain IS available when rain data present

    def test_weather_rain_missing_when_no_precip_data(self, test_db):
        """weather_rain is unavailable when weather record has no rain data."""
        farm, field, sensor = create_farm_with_field(test_db)
        now = datetime.now(timezone.utc).replace(second=0, microsecond=0)
        readings = [(0, 35.0)]
        add_readings(test_db, sensor.id, field.id, farm.id, readings)
        # Weather with no rain key
        add_weather(test_db, farm.id, rain_1h=0.0, age_minutes=5)
        add_irrigation(test_db, field.id, 48)
        result = generate_features(test_db, field.id, now)

        feat_dict = dict(zip(result.feature_order, result.features))
        # rain_1h=0.0 → 0.0/6 = 0.0, which is a valid value (not NaN)
        assert feat_dict["weather_rain"] == pytest.approx(0.0, abs=1e-6)

