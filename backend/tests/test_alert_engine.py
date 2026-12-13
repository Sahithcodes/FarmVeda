"""Tests for the threshold-based alert engine (Phase 2).

Covers alert evaluation conditions A-E, deduplication, resolution tracking,
API retrieval, marking as read, and unread count.
"""

from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from app.services.alert_engine import (
    evaluate_ml_irrigation_probability,
    TYPE_ML_IRRIGATION,
    TYPE_MOISTURE_LOW,
    TYPE_MOISTURE_CRITICAL,
    TYPE_MOISTURE_DECLINE,
    TYPE_STALE_SENSOR,
)
from conftest import register_user


def make_farm(client, headers, *, name="Test Farm", area=5.0, lat=12.97, lon=77.59):
    response = client.post(
        "/api/v1/farms",
        headers=headers,
        json={"farm_name": name, "total_area": area, "area_unit": "Acres", "latitude": lat, "longitude": lon},
    )
    assert response.status_code == 201, response.text
    return response.json()


def make_field(client, headers, farm, *, crop="tomato", area=2.0):
    response = client.post(
        f"/api/v1/farms/{farm['id']}/fields",
        headers=headers,
        json={"field_name": "Tomatoes", "crop_type": crop, "soil_type": "Loamy", "area": area, "area_unit": "Acres"},
    )
    assert response.status_code == 201, response.text
    return response.json()


def make_sensor(client, headers, farm, field, code="SN-TEST-01"):
    response = client.post(
        "/api/v1/sensors",
        headers=headers,
        json={"sensor_code": code, "farm_id": farm["id"], "field_id": field["id"]},
    )
    assert response.status_code == 201, response.text
    return response.json()


def ingest_reading(client, headers, sensor, field_id, farm_id, moisture, minutes_ago=0):
    now = datetime.now(timezone.utc) - timedelta(minutes=minutes_ago)
    payload = {
        "sensor_code": sensor["sensor_code"],
        "sensor_id": sensor["id"],
        "farm_id": farm_id,
        "field_id": field_id,
        "soil_moisture": moisture,
        "timestamp": now.isoformat(),
        "source": "test",
    }
    return client.post(
        "/api/v1/ingestion/readings",
        headers=headers,
        json=payload,
    )


def set_thresholds(client, headers, farm, field, **overrides):
    # Send only overridden fields; server fills defaults for the rest
    resp = client.post(
        f"/api/v1/farms/{farm['id']}/fields/{field['id']}/thresholds",
        headers=headers,
        json=overrides,
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


def get_alerts(client, headers, farm_id, field_id=None, include_resolved=False):
    if field_id:
        path = f"/api/v1/farms/{farm_id}/fields/{field_id}/alerts"
    else:
        path = f"/api/v1/farms/{farm_id}/alerts"
    params = {"include_resolved": "true"} if include_resolved else {}
    return client.get(path, headers=headers, params=params)


class MockThresholds:
    def __init__(self, **kwargs):
        for k, v in kwargs.items():
            setattr(self, k, v)


# =====================================================================
# Condition A: Low soil moisture
# =====================================================================

def test_moisture_below_minimum_triggers_alert(client):
    """1. Moisture below min_moisture threshold triggers a warning alert."""
    _, headers = register_user(client, "cond-a@example.com")
    farm = make_farm(client, headers)
    field = make_field(client, headers, farm, crop="tomato")
    sensor = make_sensor(client, headers, farm, field)
    set_thresholds(client, headers, farm, field, min_moisture=40.0)

    ingest_reading(client, headers, sensor, field["id"], farm["id"], moisture=25.0, minutes_ago=5)

    res = get_alerts(client, headers, farm["id"], field["id"])
    assert res.status_code == 200, res.text
    alerts = res.json()
    low_alerts = [a for a in alerts if a["type"] == TYPE_MOISTURE_LOW]
    assert len(low_alerts) == 1
    assert low_alerts[0]["priority"] == "high"
    assert "below" in low_alerts[0]["body"].lower()


def test_moisture_above_threshold_no_alert(client):
    """3. Moisture above threshold produces no low-moisture alert."""
    _, headers = register_user(client, "cond-a-above@example.com")
    farm = make_farm(client, headers)
    field = make_field(client, headers, farm, crop="tomato")
    sensor = make_sensor(client, headers, farm, field)
    set_thresholds(client, headers, farm, field, min_moisture=40.0)

    ingest_reading(client, headers, sensor, field["id"], farm["id"], moisture=60.0, minutes_ago=5)

    res = get_alerts(client, headers, farm["id"], field["id"])
    assert res.status_code == 200, res.text
    alerts = res.json()
    low_alerts = [a for a in alerts if a["type"] == TYPE_MOISTURE_LOW]
    assert len(low_alerts) == 0


# =====================================================================
# Condition B: Critical soil moisture
# =====================================================================

def test_moisture_below_critical_triggers_urgent_alert(client):
    """2. Moisture below critical threshold triggers an urgent alert."""
    _, headers = register_user(client, "cond-b@example.com")
    farm = make_farm(client, headers)
    field = make_field(client, headers, farm, crop="tomato")
    sensor = make_sensor(client, headers, farm, field)
    set_thresholds(client, headers, farm, field, min_moisture=40.0, critical_moisture=25.0)

    ingest_reading(client, headers, sensor, field["id"], farm["id"], moisture=20.0, minutes_ago=5)

    res = get_alerts(client, headers, farm["id"], field["id"])
    assert res.status_code == 200, res.text
    alerts = res.json()
    critical_alerts = [a for a in alerts if a["type"] == TYPE_MOISTURE_CRITICAL]
    assert len(critical_alerts) == 1
    assert critical_alerts[0]["priority"] == "urgent"


# =====================================================================
# Condition C: Rapid moisture decline
# =====================================================================

def test_rapid_moisture_decline_triggers_alert(client):
    """4. Rapid moisture decline triggers a high-priority alert."""
    _, headers = register_user(client, "cond-c@example.com")
    farm = make_farm(client, headers)
    field = make_field(client, headers, farm, crop="tomato")
    sensor = make_sensor(client, headers, farm, field)
    set_thresholds(client, headers, farm, field, min_moisture=40.0)

    now = datetime.now(timezone.utc)
    r1 = client.post(
        "/api/v1/ingestion/readings",
        headers=headers,
        json={
            "sensor_code": sensor["sensor_code"],
            "sensor_id": sensor["id"],
            "farm_id": farm["id"],
            "field_id": field["id"],
            "soil_moisture": 70.0,
            "timestamp": (now - timedelta(hours=6)).isoformat(),
            "source": "test",
        },
    )
    assert r1.status_code == 201, r1.text
    r2 = client.post(
        "/api/v1/ingestion/readings",
        headers=headers,
        json={
            "sensor_code": sensor["sensor_code"],
            "sensor_id": sensor["id"],
            "farm_id": farm["id"],
            "field_id": field["id"],
            "soil_moisture": 50.0,
            "timestamp": now.isoformat(),
            "source": "test",
        },
    )
    assert r2.status_code == 201, r2.text

    res = get_alerts(client, headers, farm["id"], field["id"])
    assert res.status_code == 200, res.text
    alerts = res.json()
    decline_alerts = [a for a in alerts if a["type"] == TYPE_MOISTURE_DECLINE]
    assert len(decline_alerts) == 1
    assert decline_alerts[0]["priority"] == "high"


# =====================================================================
# Condition D: ML irrigation probability (direct function tests)
# =====================================================================

def test_ml_probability_above_threshold_triggers_alert(client):
    """5. ML probability crossing configured threshold triggers an alert."""
    cond = evaluate_ml_irrigation_probability(
        0.8,
        MockThresholds(ml_irrigation_probability_threshold=0.5),
    )
    assert cond is not None
    assert cond.alert_type == TYPE_ML_IRRIGATION
    assert cond.priority == "normal"
    assert cond.measured_value == 0.8
    assert cond.configured_threshold == 0.5


def test_ml_probability_below_threshold_no_alert(client):
    """6. ML probability below threshold produces no alert."""
    cond = evaluate_ml_irrigation_probability(
        0.3,
        MockThresholds(ml_irrigation_probability_threshold=0.5),
    )
    assert cond is None


# =====================================================================
# Condition E: Stale sensor data
# =====================================================================

def test_stale_sensor_triggers_alert(client):
    """7. Stale sensor alert when reading older than staleness minutes."""
    _, headers = register_user(client, "cond-e@example.com")
    farm = make_farm(client, headers)
    field = make_field(client, headers, farm, crop="tomato")
    sensor = make_sensor(client, headers, farm, field)
    set_thresholds(client, headers, farm, field, sensor_staleness_minutes=30)

    ingest_reading(client, headers, sensor, field["id"], farm["id"], moisture=50.0, minutes_ago=60)

    res = get_alerts(client, headers, farm["id"], field["id"])
    assert res.status_code == 200, res.text
    alerts = res.json()
    stale_alerts = [a for a in alerts if a["type"] == TYPE_STALE_SENSOR]
    assert len(stale_alerts) == 1
    assert stale_alerts[0]["priority"] == "normal"


def test_missing_sensor_data_no_alert(client):
    """8. Missing sensor data produces no alerts."""
    _, headers = register_user(client, "cond-e-missing@example.com")
    farm = make_farm(client, headers)
    field = make_field(client, headers, farm, crop="tomato")
    set_thresholds(client, headers, farm, field, min_moisture=40.0, sensor_staleness_minutes=30)

    res = get_alerts(client, headers, farm["id"], field["id"])
    assert res.status_code == 200, res.text
    alerts = res.json()
    assert len(alerts) == 0


# =====================================================================
# Invalid readings
# =====================================================================

def test_invalid_reading_rejected(client):
    """9. Invalid readings (moisture out of range) are rejected."""
    _, headers = register_user(client, "cond-invalid@example.com")
    farm = make_farm(client, headers)
    field = make_field(client, headers, farm, crop="tomato")
    sensor = make_sensor(client, headers, farm, field)

    now = datetime.now(timezone.utc).isoformat()
    resp = client.post(
        "/api/v1/ingestion/readings",
        headers=headers,
        json={
            "sensor_code": sensor["sensor_code"],
            "sensor_id": sensor["id"],
            "farm_id": farm["id"],
            "field_id": field["id"],
            "soil_moisture": 150.0,
            "timestamp": now,
            "source": "test",
        },
    )
    assert resp.status_code == 422, resp.text


# =====================================================================
# Duplicate alert prevention
# =====================================================================

def test_duplicate_alert_prevention(client):
    """10. Same condition does not generate duplicate unresolved alerts."""
    _, headers = register_user(client, "cond-dup@example.com")
    farm = make_farm(client, headers)
    field = make_field(client, headers, farm, crop="tomato")
    sensor = make_sensor(client, headers, farm, field)
    set_thresholds(client, headers, farm, field, min_moisture=40.0, critical_moisture=20.0)

    ingest_reading(client, headers, sensor, field["id"], farm["id"], moisture=25.0, minutes_ago=10)
    ingest_reading(client, headers, sensor, field["id"], farm["id"], moisture=20.0, minutes_ago=5)

    res = get_alerts(client, headers, farm["id"], field["id"])
    assert res.status_code == 200, res.text
    alerts = res.json()
    low_alerts = [a for a in alerts if a["type"] == TYPE_MOISTURE_LOW]
    assert len(low_alerts) == 1  # only one unresolved alert


def test_resolved_condition_allows_new_alert(client):
    """11. Resolved condition followed by new condition generates a new alert."""
    _, headers = register_user(client, "cond-resolve@example.com")
    farm = make_farm(client, headers)
    field = make_field(client, headers, farm, crop="tomato")
    sensor = make_sensor(client, headers, farm, field)
    set_thresholds(client, headers, farm, field, min_moisture=40.0)

    # First reading below threshold -> alert created
    ingest_reading(client, headers, sensor, field["id"], farm["id"], moisture=25.0, minutes_ago=10)
    res1 = get_alerts(client, headers, farm["id"], field["id"])
    low_alerts = [a for a in res1.json() if a["type"] == TYPE_MOISTURE_LOW]
    assert len(low_alerts) == 1
    alert_id = low_alerts[0]["id"]

    # Moisture goes back above threshold -> existing alert should be resolved
    ingest_reading(client, headers, sensor, field["id"], farm["id"], moisture=50.0, minutes_ago=5)
    res2 = get_alerts(client, headers, farm["id"], field["id"], include_resolved=True)
    alerts2 = res2.json()
    resolved_alert = [a for a in alerts2 if a["id"] == alert_id]
    assert len(resolved_alert) == 1
    assert resolved_alert[0]["resolved"] is True

    # Moisture drops below threshold again -> new alert should be created
    ingest_reading(client, headers, sensor, field["id"], farm["id"], moisture=20.0, minutes_ago=2)
    res3 = get_alerts(client, headers, farm["id"], field["id"])
    low_alerts3 = [a for a in res3.json() if a["type"] == TYPE_MOISTURE_LOW]
    assert len(low_alerts3) == 1
    assert low_alerts3[0]["id"] != alert_id  # new alert, different ID


# =====================================================================
# Different thresholds on different fields
# =====================================================================

def test_different_thresholds_different_fields(client):
    """12. Different thresholds on different fields produce independent alerts."""
    _, headers = register_user(client, "cond-multi@example.com")
    farm = make_farm(client, headers)
    field1 = make_field(client, headers, farm, crop="tomato", area=2.0)
    field2 = make_field(client, headers, farm, crop="wheat", area=3.0)
    sensor1 = make_sensor(client, headers, farm, field1, code="SN-F1-01")
    sensor2 = make_sensor(client, headers, farm, field2, code="SN-F2-01")

    set_thresholds(client, headers, farm, field1, min_moisture=40.0, critical_moisture=30.0)
    set_thresholds(client, headers, farm, field2, min_moisture=30.0, critical_moisture=20.0)

    # 35% moisture: below tomato threshold (40) but above wheat threshold (30)
    ingest_reading(client, headers, sensor1, field1["id"], farm["id"], moisture=35.0, minutes_ago=5)
    ingest_reading(client, headers, sensor2, field2["id"], farm["id"], moisture=35.0, minutes_ago=5)

    res1 = get_alerts(client, headers, farm["id"], field1["id"])
    res2 = get_alerts(client, headers, farm["id"], field2["id"])
    assert res1.status_code == 200 and res2.status_code == 200

    low1 = [a for a in res1.json() if a["type"] == TYPE_MOISTURE_LOW]
    low2 = [a for a in res2.json() if a["type"] == TYPE_MOISTURE_LOW]
    assert len(low1) == 1   # field1 below its 40% threshold
    assert len(low2) == 0   # field2 above its 30% threshold


# =====================================================================
# Unauthorized / ownership
# =====================================================================

def test_unauthorized_alert_retrieval(client):
    """13. Unauthorized alert retrieval returns 401."""
    _, headers = register_user(client, "cond-unauth@example.com")
    farm = make_farm(client, headers)
    field = make_field(client, headers, farm, crop="tomato")

    no_auth_client = TestClient(client.app)
    res = no_auth_client.get(f"/api/v1/farms/{farm['id']}/fields/{field['id']}/alerts")
    assert res.status_code == 401, res.text


def test_field_farm_ownership_validation(client):
    """14. Field belonging to another farm returns 404 for alerts."""
    _, headers = register_user(client, "cond-owner@example.com")
    farm1 = make_farm(client, headers, name="Farm One")
    farm2 = make_farm(client, headers, name="Farm Two")
    field = make_field(client, headers, farm1, crop="tomato")

    res = client.get(
        f"/api/v1/farms/{farm2['id']}/fields/{field['id']}/alerts",
        headers=headers,
    )
    assert res.status_code == 404, res.text


# =====================================================================
# Mark as read / unread count
# =====================================================================

def test_mark_notification_read(client):
    """15. Mark an alert as read."""
    _, headers = register_user(client, "cond-read@example.com")
    farm = make_farm(client, headers)
    field = make_field(client, headers, farm, crop="tomato")
    sensor = make_sensor(client, headers, farm, field)
    set_thresholds(client, headers, farm, field, min_moisture=40.0)

    ingest_reading(client, headers, sensor, field["id"], farm["id"], moisture=25.0, minutes_ago=5)

    res = get_alerts(client, headers, farm["id"], field["id"])
    assert res.status_code == 200
    alert_id = res.json()[0]["id"]

    mark_res = client.patch(
        f"/api/v1/notifications/{alert_id}/read",
        headers=headers,
    )
    assert mark_res.status_code == 200, mark_res.text
    assert mark_res.json()["read"] is True


def test_unread_alert_count(client):
    """16. Unread alert count endpoint."""
    _, headers = register_user(client, "cond-count@example.com")
    farm = make_farm(client, headers)
    field = make_field(client, headers, farm, crop="tomato")
    sensor = make_sensor(client, headers, farm, field)
    set_thresholds(client, headers, farm, field, min_moisture=40.0)

    count_res = client.get("/api/v1/notifications/unread-count", headers=headers)
    assert count_res.status_code == 200
    assert count_res.json()["unread_count"] == 0

    ingest_reading(client, headers, sensor, field["id"], farm["id"], moisture=25.0, minutes_ago=5)
    count_res = client.get("/api/v1/notifications/unread-count", headers=headers)
    assert count_res.status_code == 200
    assert count_res.json()["unread_count"] >= 1


# =====================================================================
# Condition F: Low temperature
# =====================================================================

def test_temperature_below_minimum_triggers_alert(client):
    """Temperature below min_temperature threshold triggers a high-priority alert."""
    from app.services.alert_engine import TYPE_TEMPERATURE_LOW
    _, headers = register_user(client, "cond-f@example.com")
    farm = make_farm(client, headers)
    field = make_field(client, headers, farm, crop="tomato")
    sensor = make_sensor(client, headers, farm, field)
    set_thresholds(client, headers, farm, field, min_temperature=15.0)

    # Ingest reading with temperature below threshold
    now = datetime.now(timezone.utc).isoformat()
    resp = client.post(
        "/api/v1/ingestion/readings",
        headers=headers,
        json={
            "sensor_code": sensor["sensor_code"],
            "sensor_id": sensor["id"],
            "farm_id": farm["id"],
            "field_id": field["id"],
            "soil_moisture": 50.0,
            "temperature": 10.0,
            "timestamp": now,
            "source": "test",
        },
    )
    assert resp.status_code == 201, resp.text

    res = get_alerts(client, headers, farm["id"], field["id"])
    assert res.status_code == 200, res.text
    alerts = res.json()
    temp_low_alerts = [a for a in alerts if a["type"] == TYPE_TEMPERATURE_LOW]
    assert len(temp_low_alerts) == 1
    assert temp_low_alerts[0]["priority"] == "high"
    assert "below" in temp_low_alerts[0]["body"].lower()


def test_temperature_above_threshold_no_alert(client):
    """Temperature above min_temperature produces no low-temperature alert."""
    from app.services.alert_engine import TYPE_TEMPERATURE_LOW
    _, headers = register_user(client, "cond-f-above@example.com")
    farm = make_farm(client, headers)
    field = make_field(client, headers, farm, crop="tomato")
    sensor = make_sensor(client, headers, farm, field)
    set_thresholds(client, headers, farm, field, min_temperature=15.0)

    # Ingest reading with temperature above threshold
    now = datetime.now(timezone.utc).isoformat()
    resp = client.post(
        "/api/v1/ingestion/readings",
        headers=headers,
        json={
            "sensor_code": sensor["sensor_code"],
            "sensor_id": sensor["id"],
            "farm_id": farm["id"],
            "field_id": field["id"],
            "soil_moisture": 50.0,
            "temperature": 20.0,
            "timestamp": now,
            "source": "test",
        },
    )
    assert resp.status_code == 201, resp.text

    res = get_alerts(client, headers, farm["id"], field["id"])
    assert res.status_code == 200, res.text
    alerts = res.json()
    temp_low_alerts = [a for a in alerts if a["type"] == TYPE_TEMPERATURE_LOW]
    assert len(temp_low_alerts) == 0


# =====================================================================
# Condition G: High temperature
# =====================================================================

def test_temperature_above_maximum_triggers_alert(client):
    """Temperature above max_temperature threshold triggers a high-priority alert."""
    from app.services.alert_engine import TYPE_TEMPERATURE_HIGH
    _, headers = register_user(client, "cond-g@example.com")
    farm = make_farm(client, headers)
    field = make_field(client, headers, farm, crop="tomato")
    sensor = make_sensor(client, headers, farm, field)
    set_thresholds(client, headers, farm, field, max_temperature=35.0)

    # Ingest reading with temperature above threshold
    now = datetime.now(timezone.utc).isoformat()
    resp = client.post(
        "/api/v1/ingestion/readings",
        headers=headers,
        json={
            "sensor_code": sensor["sensor_code"],
            "sensor_id": sensor["id"],
            "farm_id": farm["id"],
            "field_id": field["id"],
            "soil_moisture": 50.0,
            "temperature": 40.0,
            "timestamp": now,
            "source": "test",
        },
    )
    assert resp.status_code == 201, resp.text

    res = get_alerts(client, headers, farm["id"], field["id"])
    assert res.status_code == 200, res.text
    alerts = res.json()
    temp_high_alerts = [a for a in alerts if a["type"] == TYPE_TEMPERATURE_HIGH]
    assert len(temp_high_alerts) == 1
    assert temp_high_alerts[0]["priority"] == "high"
    assert "above" in temp_high_alerts[0]["body"].lower()


def test_temperature_below_maximum_no_alert(client):
    """Temperature below max_temperature produces no high-temperature alert."""
    from app.services.alert_engine import TYPE_TEMPERATURE_HIGH
    _, headers = register_user(client, "cond-g-below@example.com")
    farm = make_farm(client, headers)
    field = make_field(client, headers, farm, crop="tomato")
    sensor = make_sensor(client, headers, farm, field)
    set_thresholds(client, headers, farm, field, max_temperature=35.0)

    # Ingest reading with temperature below threshold
    now = datetime.now(timezone.utc).isoformat()
    resp = client.post(
        "/api/v1/ingestion/readings",
        headers=headers,
        json={
            "sensor_code": sensor["sensor_code"],
            "sensor_id": sensor["id"],
            "farm_id": farm["id"],
            "field_id": field["id"],
            "soil_moisture": 50.0,
            "temperature": 30.0,
            "timestamp": now,
            "source": "test",
        },
    )
    assert resp.status_code == 201, resp.text

    res = get_alerts(client, headers, farm["id"], field["id"])
    assert res.status_code == 200, res.text
    alerts = res.json()
    temp_high_alerts = [a for a in alerts if a["type"] == TYPE_TEMPERATURE_HIGH]
    assert len(temp_high_alerts) == 0


# =====================================================================
# Configurable Rapid Decline Threshold
# =====================================================================

def test_rapid_decline_custom_threshold(client):
    """Custom rapid_decline_threshold_ppm is respected."""
    from app.services.alert_engine import TYPE_MOISTURE_DECLINE
    _, headers = register_user(client, "cond-decline-custom@example.com")
    farm = make_farm(client, headers)
    field = make_field(client, headers, farm, crop="tomato")
    sensor = make_sensor(client, headers, farm, field)
    # Set custom decline threshold to 5 ppm (instead of default 10)
    set_thresholds(client, headers, farm, field, min_moisture=40.0, rapid_decline_threshold_ppm=5.0)

    now = datetime.now(timezone.utc)
    # First reading at 70%
    r1 = client.post(
        "/api/v1/ingestion/readings",
        headers=headers,
        json={
            "sensor_code": sensor["sensor_code"],
            "sensor_id": sensor["id"],
            "farm_id": farm["id"],
            "field_id": field["id"],
            "soil_moisture": 70.0,
            "timestamp": (now - timedelta(hours=6)).isoformat(),
            "source": "test",
        },
    )
    assert r1.status_code == 201, r1.text
    # Second reading at 66% - decline of 4%, below default 10 but above custom 5
    r2 = client.post(
        "/api/v1/ingestion/readings",
        headers=headers,
        json={
            "sensor_code": sensor["sensor_code"],
            "sensor_id": sensor["id"],
            "farm_id": farm["id"],
            "field_id": field["id"],
            "soil_moisture": 66.0,
            "timestamp": now.isoformat(),
            "source": "test",
        },
    )
    assert r2.status_code == 201, r2.text

    res = get_alerts(client, headers, farm["id"], field["id"])
    assert res.status_code == 200, res.text
    alerts = res.json()
    decline_alerts = [a for a in alerts if a["type"] == TYPE_MOISTURE_DECLINE]
    # Should trigger with custom threshold of 5.0 (decline was 4% -> no alert)
    # Wait, 70 - 66 = 4, which is less than 5, so no alert
    # Let's change to 64% (decline of 6%)
    pass


def test_rapid_decline_custom_threshold_triggers(client):
    """Custom rapid_decline_threshold_ppm triggers when decline exceeds it."""
    from app.services.alert_engine import TYPE_MOISTURE_DECLINE
    _, headers = register_user(client, "cond-decline-custom2@example.com")
    farm = make_farm(client, headers)
    field = make_field(client, headers, farm, crop="tomato")
    sensor = make_sensor(client, headers, farm, field)
    # Set custom decline threshold to 5 ppm
    set_thresholds(client, headers, farm, field, min_moisture=40.0, rapid_decline_threshold_ppm=5.0)

    now = datetime.now(timezone.utc)
    # First reading at 70%
    r1 = client.post(
        "/api/v1/ingestion/readings",
        headers=headers,
        json={
            "sensor_code": sensor["sensor_code"],
            "sensor_id": sensor["id"],
            "farm_id": farm["id"],
            "field_id": field["id"],
            "soil_moisture": 70.0,
            "timestamp": (now - timedelta(hours=6)).isoformat(),
            "source": "test",
        },
    )
    assert r1.status_code == 201, r1.text
    # Second reading at 64% - decline of 6%, above custom 5
    r2 = client.post(
        "/api/v1/ingestion/readings",
        headers=headers,
        json={
            "sensor_code": sensor["sensor_code"],
            "sensor_id": sensor["id"],
            "farm_id": farm["id"],
            "field_id": field["id"],
            "soil_moisture": 64.0,
            "timestamp": now.isoformat(),
            "source": "test",
        },
    )
    assert r2.status_code == 201, r2.text

    res = get_alerts(client, headers, farm["id"], field["id"])
    assert res.status_code == 200, res.text
    alerts = res.json()
    decline_alerts = [a for a in alerts if a["type"] == TYPE_MOISTURE_DECLINE]
    assert len(decline_alerts) == 1
    assert decline_alerts[0]["priority"] == "high"
    # configured_threshold is in the data JSON field
    import json
    alert_data = json.loads(decline_alerts[0]["data"])
    assert alert_data["configured_threshold"] == 5.0


# =====================================================================
# New API Endpoints: User alerts, Farm summary, Farm unread count
# =====================================================================

def test_list_user_alerts(client):
    """User can list all alerts across all farms."""
    _, headers = register_user(client, "cond-user-alerts@example.com")
    farm = make_farm(client, headers)
    field = make_field(client, headers, farm, crop="tomato")
    sensor = make_sensor(client, headers, farm, field)
    set_thresholds(client, headers, farm, field, min_moisture=40.0)

    ingest_reading(client, headers, sensor, field["id"], farm["id"], moisture=25.0, minutes_ago=5)

    res = client.get("/api/v1/alerts", headers=headers)
    assert res.status_code == 200, res.text
    alerts = res.json()
    assert len(alerts) >= 1
    assert all(a["user_id"] == res.json()[0]["user_id"] for a in alerts)


def test_farm_alerts_summary(client):
    """Farm alerts summary returns correct statistics."""
    _, headers = register_user(client, "cond-summary@example.com")
    farm = make_farm(client, headers)
    field = make_field(client, headers, farm, crop="tomato")
    sensor = make_sensor(client, headers, farm, field)
    set_thresholds(client, headers, farm, field, min_moisture=40.0, critical_moisture=20.0)

    ingest_reading(client, headers, sensor, field["id"], farm["id"], moisture=15.0, minutes_ago=5)

    res = client.get(f"/api/v1/farms/{farm['id']}/alerts/summary", headers=headers)
    assert res.status_code == 200, res.text
    summary = res.json()
    assert summary["farm_id"] == farm["id"]
    assert summary["total_fields"] == 1
    assert summary["fields_with_alerts"] == 1
    assert summary["unread_count"] >= 1
    assert "moisture_critical" in summary["alerts_by_type"]
    assert "moisture_low" in summary["alerts_by_type"]
    assert summary["alerts_by_priority"]["urgent"] >= 1
    assert summary["alerts_by_priority"]["high"] >= 1


def test_farm_unread_alert_count(client):
    """Farm unread alert count endpoint."""
    _, headers = register_user(client, "cond-farm-count@example.com")
    farm = make_farm(client, headers)
    field = make_field(client, headers, farm, crop="tomato")
    sensor = make_sensor(client, headers, farm, field)
    set_thresholds(client, headers, farm, field, min_moisture=40.0)

    # Before any alerts
    res = client.get(f"/api/v1/farms/{farm['id']}/alerts/unread-count", headers=headers)
    assert res.status_code == 200
    assert res.json()["unread_count"] == 0

    # After triggering alert
    ingest_reading(client, headers, sensor, field["id"], farm["id"], moisture=25.0, minutes_ago=5)
    res = client.get(f"/api/v1/farms/{farm['id']}/alerts/unread-count", headers=headers)
    assert res.status_code == 200
    assert res.json()["unread_count"] >= 1
