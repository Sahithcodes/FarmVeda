"""Tests for per-field alert threshold management (Phase 1)."""
from datetime import datetime, timezone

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


def test_default_threshold_creation(client):
    """1. Default threshold creation uses crop-specific moisture threshold from settings."""
    _, headers = register_user(client, "default-threshold@example.com")
    farm = make_farm(client, headers)
    field = make_field(client, headers, farm, crop="tomato")

    res = client.post(
        f"/api/v1/farms/{farm['id']}/fields/{field['id']}/thresholds",
        headers=headers,
        json={},
    )
    assert res.status_code == 201, res.text
    data = res.json()
    assert data["field_id"] == field["id"]
    assert data["min_moisture"] == 40.0  # tomato default from settings
    assert data["max_moisture"] == 70.0  # min + 30, capped at 100
    assert data["critical_moisture"] == 30.0  # min - 10, floored at 0
    assert data["ml_irrigation_probability_threshold"] == 0.5
    assert data["sensor_staleness_minutes"] == 120


def test_threshold_retrieval(client):
    """2. Threshold retrieval returns the stored thresholds."""
    _, headers = register_user(client, "retrieve-threshold@example.com")
    farm = make_farm(client, headers)
    field = make_field(client, headers, farm, crop="wheat")

    create_res = client.post(
        f"/api/v1/farms/{farm['id']}/fields/{field['id']}/thresholds",
        headers=headers,
        json={"min_moisture": 25.0, "max_moisture": 60.0},
    )
    assert create_res.status_code == 201

    res = client.get(
        f"/api/v1/farms/{farm['id']}/fields/{field['id']}/thresholds",
        headers=headers,
    )
    assert res.status_code == 200, res.text
    data = res.json()
    assert data["field_id"] == field["id"]
    assert data["min_moisture"] == 25.0
    assert data["max_moisture"] == 60.0
    assert data["id"] is not None


def test_threshold_updates(client):
    """3. Threshold updates modify stored values."""
    _, headers = register_user(client, "update-threshold@example.com")
    farm = make_farm(client, headers)
    field = make_field(client, headers, farm, crop="rice")

    client.post(
        f"/api/v1/farms/{farm['id']}/fields/{field['id']}/thresholds",
        headers=headers,
        json={},
    )

    res = client.put(
        f"/api/v1/farms/{farm['id']}/fields/{field['id']}/thresholds",
        headers=headers,
        json={"min_moisture": 50.0, "sensor_staleness_minutes": 60},
    )
    assert res.status_code == 200, res.text
    data = res.json()
    assert data["min_moisture"] == 50.0
    assert data["sensor_staleness_minutes"] == 60
    assert data["max_moisture"] == 75.0  # unchanged from default


def test_invalid_moisture_values(client):
    """4. Invalid moisture values (outside 0-100) are rejected."""
    _, headers = register_user(client, "invalid-moisture@example.com")
    farm = make_farm(client, headers)
    field = make_field(client, headers, farm, crop="tomato")

    res = client.post(
        f"/api/v1/farms/{farm['id']}/fields/{field['id']}/thresholds",
        headers=headers,
        json={"min_moisture": 150.0},
    )
    assert res.status_code == 422, res.text

    res = client.post(
        f"/api/v1/farms/{farm['id']}/fields/{field['id']}/thresholds",
        headers=headers,
        json={"max_moisture": -10.0},
    )
    assert res.status_code == 422, res.text


def test_invalid_probability_values(client):
    """5. Invalid probability values (outside 0-1) are rejected."""
    _, headers = register_user(client, "invalid-prob@example.com")
    farm = make_farm(client, headers)
    field = make_field(client, headers, farm, crop="tomato")

    res = client.post(
        f"/api/v1/farms/{farm['id']}/fields/{field['id']}/thresholds",
        headers=headers,
        json={"ml_irrigation_probability_threshold": 1.5},
    )
    assert res.status_code == 422, res.text

    res = client.post(
        f"/api/v1/farms/{farm['id']}/fields/{field['id']}/thresholds",
        headers=headers,
        json={"ml_irrigation_probability_threshold": -0.5},
    )
    assert res.status_code == 422, res.text


def test_invalid_staleness_values(client):
    """6. Invalid staleness values (non-positive) are rejected."""
    _, headers = register_user(client, "invalid-staleness@example.com")
    farm = make_farm(client, headers)
    field = make_field(client, headers, farm, crop="tomato")

    res = client.post(
        f"/api/v1/farms/{farm['id']}/fields/{field['id']}/thresholds",
        headers=headers,
        json={"sensor_staleness_minutes": 0},
    )
    assert res.status_code == 422, res.text

    res = client.post(
        f"/api/v1/farms/{farm['id']}/fields/{field['id']}/thresholds",
        headers=headers,
        json={"sensor_staleness_minutes": -5},
    )
    assert res.status_code == 422, res.text


def test_contradictory_thresholds(client):
    """7. Contradictory thresholds (max_moisture <= min_moisture) are rejected."""
    _, headers = register_user(client, "contradictory@example.com")
    farm = make_farm(client, headers)
    field = make_field(client, headers, farm, crop="tomato")

    res = client.post(
        f"/api/v1/farms/{farm['id']}/fields/{field['id']}/thresholds",
        headers=headers,
        json={"min_moisture": 50.0, "max_moisture": 40.0},
    )
    assert res.status_code == 422, res.text

    res = client.post(
        f"/api/v1/farms/{farm['id']}/fields/{field['id']}/thresholds",
        headers=headers,
        json={"min_moisture": 50.0, "max_moisture": 50.0},
    )
    assert res.status_code == 422, res.text


def test_missing_field(client):
    """8. Missing field returns 404."""
    _, headers = register_user(client, "missing-field@example.com")
    farm = make_farm(client, headers)

    res = client.get(
        f"/api/v1/farms/{farm['id']}/fields/nonexistent-field-id/thresholds",
        headers=headers,
    )
    assert res.status_code == 404, res.text


def test_field_belongs_to_another_farm(client):
    """9. Field belonging to another farm returns 404."""
    _, headers = register_user(client, "cross-farm@example.com")
    farm1 = make_farm(client, headers, name="Farm One")
    farm2 = make_farm(client, headers, name="Farm Two")
    field = make_field(client, headers, farm1, crop="tomato")

    res = client.get(
        f"/api/v1/farms/{farm2['id']}/fields/{field['id']}/thresholds",
        headers=headers,
    )
    assert res.status_code == 404, res.text


def test_unauthorized_access(client):
    """10. Unauthorized access (no token) returns 401."""
    _, headers = register_user(client, "unauthorized@example.com")
    farm = make_farm(client, headers)
    field = make_field(client, headers, farm, crop="tomato")

    no_auth_client = TestClient(client.app)
    res = no_auth_client.get(
        f"/api/v1/farms/{farm['id']}/fields/{field['id']}/thresholds",
    )
    assert res.status_code == 401, res.text


def test_duplicate_threshold_prevention(client):
    """11. Duplicate threshold records for a field are rejected."""
    _, headers = register_user(client, "duplicate@example.com")
    farm = make_farm(client, headers)
    field = make_field(client, headers, farm, crop="tomato")

    res1 = client.post(
        f"/api/v1/farms/{farm['id']}/fields/{field['id']}/thresholds",
        headers=headers,
        json={},
    )
    assert res1.status_code == 201, res1.text

    res2 = client.post(
        f"/api/v1/farms/{farm['id']}/fields/{field['id']}/thresholds",
        headers=headers,
        json={},
    )
    assert res2.status_code == 409, res2.text


def test_farm_wide_threshold_retrieval(client):
    """12. Farm-wide threshold retrieval returns thresholds for all fields."""
    _, headers = register_user(client, "farm-wide@example.com")
    farm = make_farm(client, headers)
    field1 = make_field(client, headers, farm, crop="tomato", area=2.0)
    field2 = make_field(client, headers, farm, crop="wheat", area=3.0)

    client.post(
        f"/api/v1/farms/{farm['id']}/fields/{field1['id']}/thresholds",
        headers=headers,
        json={"min_moisture": 40.0},
    )
    client.post(
        f"/api/v1/farms/{farm['id']}/fields/{field2['id']}/thresholds",
        headers=headers,
        json={"min_moisture": 30.0},
    )

    res = client.get(
        f"/api/v1/farms/{farm['id']}/fields/thresholds",
        headers=headers,
    )
    assert res.status_code == 200, res.text
    data = res.json()
    assert len(data) == 2
    field_ids = {d["field_id"] for d in data}
    assert field_ids == {field1["id"], field2["id"]}
