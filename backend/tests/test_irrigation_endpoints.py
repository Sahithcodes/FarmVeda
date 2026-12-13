"""Unit and integration tests for irrigation recommendation endpoints (real-farm & simulate)."""
from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient
from conftest import register_user


def make_farm(client: TestClient, headers: dict, *, name="Test Farm", area=5.0, lat=12.97, lon=77.59):
    response = client.post(
        "/api/v1/farms",
        headers=headers,
        json={"farm_name": name, "total_area": area, "area_unit": "Acres", "latitude": lat, "longitude": lon},
    )
    assert response.status_code == 201, response.text
    return response.json()


def make_field(client: TestClient, headers: dict, farm: dict, *, crop="tomato", area=2.0):
    response = client.post(
        f"/api/v1/farms/{farm['id']}/fields",
        headers=headers,
        json={"field_name": "Tomatoes", "crop_type": crop, "soil_type": "Loamy", "area": area, "area_unit": "Acres"},
    )
    assert response.status_code == 201, response.text
    return response.json()


def make_sensor(client: TestClient, headers: dict, farm: dict, field: dict, code="SN-TEST-01"):
    response = client.post(
        "/api/v1/sensors",
        headers=headers,
        json={"sensor_code": code, "farm_id": farm["id"], "field_id": field["id"]},
    )
    assert response.status_code == 201, response.text
    return response.json()


def test_simulate_endpoint_presets_stateless(client):
    """Stateless simulation returns proper schema and writes zero database rows."""
    _, headers = register_user(client, "stateless-farmer@example.com")
    farm = make_farm(client, headers)
    field = make_field(client, headers, farm)
    sensor = make_sensor(client, headers, farm, field, "SN-SIM-CHECK")

    history_before = client.get(f"/api/v1/analytics/sensors/{sensor['id']}/history", headers=headers).json()
    assert len(history_before) == 0

    # Preset 1: Hot and Dry
    payload_hot = {
        "soil_moisture": 18.0,
        "moisture_change_1h": -1.2,
        "moisture_change_6h": -4.5,
        "moisture_change_24h": -9.0,
        "weather_temp": 36.0,
        "weather_humidity": 22.0,
        "weather_pressure": 1008.0,
        "weather_wind_speed": 18.0,
        "weather_rain": 0.0,
        "hours_since_last_irrigation": 48.0,
        "irrigation_minutes_past_24h": 0.0,
        "hour_of_day": 14,
        "day_of_week": 3,
        "crop_type": "Tomato",
    }
    res_hot = client.post("/api/v1/irrigation-recommendation/simulate", json=payload_hot)
    assert res_hot.status_code == 200, res_hot.text
    data_hot = res_hot.json()
    assert data_hot["simulated"] is True
    assert data_hot["status"] == "ok"
    assert data_hot["recommendation"] == "irrigate_now"
    assert data_hot["probability"] >= 0.5
    assert data_hot["suggested_minutes"] > 0
    assert len(data_hot["reasons"]) >= 3

    # Preset 2: Recently Irrigated
    payload_wet = {
        "soil_moisture": 78.0,
        "moisture_change_1h": 5.0,
        "moisture_change_6h": 22.0,
        "moisture_change_24h": 18.0,
        "weather_temp": 24.0,
        "weather_humidity": 75.0,
        "weather_pressure": 1014.0,
        "weather_wind_speed": 6.0,
        "weather_rain": 0.0,
        "hours_since_last_irrigation": 1.5,
        "irrigation_minutes_past_24h": 45.0,
        "hour_of_day": 10,
        "day_of_week": 2,
        "crop_type": "Tomato",
    }
    res_wet = client.post("/irrigation-recommendation/simulate", json=payload_wet)
    assert res_wet.status_code == 200, res_wet.text
    data_wet = res_wet.json()
    assert data_wet["recommendation"] == "not_needed"
    assert data_wet["probability"] < 0.35

    # Check zero DB writes: history must still be empty
    history_after = client.get(f"/api/v1/analytics/sensors/{sensor['id']}/history", headers=headers).json()
    assert len(history_after) == 0


def test_simulate_endpoint_validation_errors(client):
    """Simulate endpoint strictly validates ranges and returns 422 with clear errors."""
    bad_moist = {
        "soil_moisture": 150.0,
        "moisture_change_1h": 0.0,
        "moisture_change_6h": 0.0,
        "moisture_change_24h": 0.0,
        "weather_temp": 25.0,
        "weather_humidity": 50.0,
        "weather_pressure": 1013.0,
        "weather_wind_speed": 10.0,
        "hours_since_last_irrigation": 24.0,
    }
    res = client.post("/api/v1/irrigation-recommendation/simulate", json=bad_moist)
    assert res.status_code == 422

    missing_changes = {
        "soil_moisture": 30.0,
        "weather_temp": 25.0,
        "weather_humidity": 50.0,
        "weather_pressure": 1013.0,
        "weather_wind_speed": 10.0,
        "hours_since_last_irrigation": 24.0,
    }
    res2 = client.post("/api/v1/irrigation-recommendation/simulate", json=missing_changes)
    assert res2.status_code == 422


def test_real_farm_stale_reading_guard(client):
    """Readings older than 24h must return no_recent_data and NO numbers."""
    _, headers = register_user(client, "stale-farmer@example.com")
    farm = make_farm(client, headers)
    field = make_field(client, headers, farm)
    sensor = make_sensor(client, headers, farm, field, "SN-STALE-01")

    old_time = datetime.now(timezone.utc) - timedelta(hours=30)
    ingest = client.post(
        "/api/v1/ingestion/readings",
        headers=headers,
        json={
            "sensor_code": sensor["sensor_code"],
            "sensor_id": sensor["id"],
            "farm_id": farm["id"],
            "field_id": field["id"],
            "soil_moisture": 28.5,
            "timestamp": old_time.isoformat(),
        },
    )
    assert ingest.status_code == 201

    res = client.get(
        f"/api/v1/farms/{farm['id']}/fields/{field['id']}/irrigation-recommendation",
        headers=headers,
    )
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "no_recent_data"
    assert data["current_moisture"] is None
    assert data["probability"] is None
    assert data["suggested_minutes"] is None
    assert data["recommendation"] is None
    assert "older than 24 hours" in data["reasons"][0]


def test_real_farm_limited_data_fallback(client):
    """Recent reading without sufficient history or weather returns limited_data with threshold rule."""
    _, headers = register_user(client, "limited-farmer@example.com")
    farm = make_farm(client, headers)
    field = make_field(client, headers, farm, crop="tomato")
    sensor = make_sensor(client, headers, farm, field, "SN-LIM-01")

    now = datetime.now(timezone.utc)
    ingest = client.post(
        "/api/v1/ingestion/readings",
        headers=headers,
        json={
            "sensor_code": sensor["sensor_code"],
            "sensor_id": sensor["id"],
            "farm_id": farm["id"],
            "field_id": field["id"],
            "soil_moisture": 20.0,
            "timestamp": (now - timedelta(minutes=15)).isoformat(),
        },
    )
    assert ingest.status_code == 201

    res = client.get(
        f"/farms/{farm['id']}/fields/{field['id']}/irrigation-recommendation",
        headers=headers,
    )
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "limited_data"
    assert data["fallback_method"] == "crop_threshold_rule"
    assert data["recommendation"] == "irrigate_now"
    assert data["current_moisture"] == 20.0
    assert data["probability"] is None


def test_farm_multi_field_recommendations_and_no_coordinates(client):
    """Multi-field endpoint returns all fields in one call, handles no-coords gracefully, and does zero DB writes."""
    _, headers = register_user(client, "multi-farmer@example.com")
    # Farm without coordinates
    farm_no_coords = make_farm(client, headers, name="Hilltop Farm", lat=None, lon=None)
    fld1 = make_field(client, headers, farm_no_coords, crop="tomato", area=1.5)
    fld2 = make_field(client, headers, farm_no_coords, crop="wheat", area=3.0)

    # Weather current endpoint returns 200 with hint (no 422 breaking dashboard)
    w_res = client.get(f"/api/v1/weather/current?farm_id={farm_no_coords['id']}", headers=headers)
    assert w_res.status_code == 200
    w_data = w_res.json()
    assert w_data.get("data_status") == "no_coordinates"
    assert "Add coordinates" in w_data.get("hint", "")

    # Sensor on field 1 with recent dry reading
    sensor1 = make_sensor(client, headers, farm_no_coords, fld1, "SN-MULTI-01")
    now = datetime.now(timezone.utc)
    ingest1 = client.post(
        "/api/v1/ingestion/readings",
        headers=headers,
        json={
            "sensor_code": sensor1["sensor_code"],
            "sensor_id": sensor1["id"],
            "farm_id": farm_no_coords["id"],
            "field_id": fld1["id"],
            "soil_moisture": 18.0,
            "timestamp": (now - timedelta(minutes=10)).isoformat(),
        },
    )
    assert ingest1.status_code == 201

    # Call multi-field endpoint
    res = client.get(f"/api/v1/farms/{farm_no_coords['id']}/irrigation-recommendations", headers=headers)
    assert res.status_code == 200
    data = res.json()
    assert data["farm_id"] == farm_no_coords["id"]
    assert data["has_coordinates"] is False
    assert data["coordinates_hint"] == "Add coordinates for accurate weather"
    assert data["summary"]["total_fields"] == 2
    assert len(data["fields"]) == 2

    # Field 1: has reading -> limited_data (dry -> irrigate_now)
    f1_rec = next(f for f in data["fields"] if f["field_id"] == fld1["id"])
    assert f1_rec["field_name"] == "Tomatoes"
    assert f1_rec["crop_type"] == "tomato"
    assert f1_rec["status"] == "limited_data"
    assert f1_rec["recommendation"] == "irrigate_now"

    # Field 2: no readings -> no_recent_data
    f2_rec = next(f for f in data["fields"] if f["field_id"] == fld2["id"])
    assert f2_rec["status"] == "no_recent_data"
    assert f2_rec["recommendation"] is None

    assert data["summary"]["irrigate_now_count"] == 1
    assert data["summary"]["no_recent_data_count"] == 1
    assert "need water today" in data["summary"]["headline"].lower()


def test_farm_multi_field_zero_db_writes(client):
    """Calling multi-field recommendation endpoint does not insert readings or events."""
    _, headers = register_user(client, "readonly-farmer@example.com")
    farm = make_farm(client, headers, lat=13.08, lon=80.27)
    fld = make_field(client, headers, farm, crop="rice")
    sensor = make_sensor(client, headers, farm, fld, "SN-ZERO-WRITE")

    # Ingest one valid reading
    now = datetime.now(timezone.utc)
    client.post(
        "/api/v1/ingestion/readings",
        headers=headers,
        json={
            "sensor_code": sensor["sensor_code"],
            "sensor_id": sensor["id"],
            "farm_id": farm["id"],
            "field_id": fld["id"],
            "soil_moisture": 42.0,
            "timestamp": (now - timedelta(minutes=5)).isoformat(),
        },
    )

    history_before = client.get(f"/api/v1/analytics/sensors/{sensor['id']}/history", headers=headers).json()
    count_before = len(history_before)

    # Call multi-field recommendation endpoint 3 times
    for _ in range(3):
        res = client.get(f"/farms/{farm['id']}/irrigation-recommendations", headers=headers)
        assert res.status_code == 200

    history_after = client.get(f"/api/v1/analytics/sensors/{sensor['id']}/history", headers=headers).json()
    assert len(history_after) == count_before

