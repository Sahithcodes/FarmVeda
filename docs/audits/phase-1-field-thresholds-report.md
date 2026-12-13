# FarmVeda Phase 1: Per-Field Alert Threshold Management — Audit Report

## Summary

Implemented complete per-field alert threshold management for the FarmVeda backend, including database models, Pydantic schemas with validation, REST API endpoints, alembic migration, and 12 test cases. All 78 backend tests pass (66 pre-existing + 12 new).

---

## Existing Functionality Discovered

### Models (already present in `backend/app/main.py`)

- **`Field`** (`fields` table): represents a farm field with crop_type, soil_type, area, etc.
- **`FieldThreshold`** (`field_thresholds` table): per-field alert thresholds with columns:
  - `id`, `field_id` (FK unique), `min_moisture`, `max_moisture`, `min_temperature`, `max_temperature`, `created_at`, `updated_at`
- **`User.notification_preferences.threshold_alerts`**: boolean flag enabling/disabling threshold alerts per user
- **`Settings.thresholds()`**: returns crop-specific moisture threshold defaults from `moisture_thresholds` setting (e.g., tomato=40, rice=45, wheat=30)

### Relationships

- `Field.thresholds` → `FieldThreshold` (one-to-many, cascade delete)
- `FieldThreshold.field` → `Field` (many-to-one)
- `FieldThreshold.field_id` has a `unique=True` constraint (one threshold record per field)

### Missing Functionality (before this implementation)

- No REST API endpoints for threshold CRUD
- No Pydantic input/output schemas for thresholds
- No validation for threshold values (moisture range, probability range, contradictory values)
- No alembic migration for `field_thresholds` table
- No tests for threshold management

---

## Missing Functionality Implemented

### 1. Extended `FieldThreshold` model

Added 3 new columns to `backend/app/main.py`:

| Column | Type | Purpose |
|--------|------|---------|
| `critical_moisture` | `Float` (nullable) | Critical soil moisture level (below = critical alert) |
| `ml_irrigation_probability_threshold` | `Float` (nullable) | ML irrigation probability threshold (0–1) |
| `sensor_staleness_minutes` | `Integer` (nullable) | Sensor data staleness threshold in minutes |

Existing columns retained: `min_moisture`, `max_moisture`, `min_temperature`, `max_temperature`.

### 2. Pydantic schemas with validation

Added to `backend/app/main.py`:

- **`FieldThresholdIn`** — input schema with validators:
  - Moisture values: `0 <= value <= 100`
  - Probability: `0 <= value <= 1`
  - Staleness: `value > 0`
  - `max_moisture > min_moisture` (contradiction check)
  - `critical_moisture <= min_moisture` (critical is lower than warning threshold)
  - `max_temperature > min_temperature` (contradiction check)

- **`FieldThresholdOut`** — output schema (ORM mode) with all fields including `id`, `created_at`, `updated_at`.

### 3. Alembic migration

Created `backend/alembic/versions/0003_add_notification_and_threshold_tables.py`:

- Revision: `1aafa6385e97`, down_revision: `082fc836a5a6`
- Creates `field_thresholds` table with all 11 columns
- Creates notification tables (`notification_preferences`, `notifications`, `push_subscriptions`, `notification_deliveries`) — these were added in a prior session without a migration
- Downgrade drops all tables in reverse order

### 4. REST API endpoints

Added to `backend/app/main.py`, all under `/api/v1/` and requiring authentication:

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/v1/farms/{farm_id}/fields/{field_id}/thresholds` | Retrieve thresholds for a field (404 if none) |
| `POST` | `/api/v1/farms/{farm_id}/fields/{field_id}/thresholds` | Create thresholds with defaults (409 if duplicate) |
| `PUT` | `/api/v1/farms/{farm_id}/fields/{field_id}/thresholds` | Update thresholds (404 if none) |
| `DELETE` | `/api/v1/farms/{farm_id}/fields/{field_id}/thresholds` | Reset thresholds to defaults (204) |
| `GET` | `/api/v1/farms/{farm_id}/fields/thresholds` | Farm-wide threshold retrieval for all fields |

Authorization: all endpoints use `current_user` dependency, `owned_farm`/`owned_field` for ownership verification, preventing cross-user and cross-farm access.

### 5. Default threshold values

`_default_thresholds(crop_type)` helper computes sensible defaults from `settings.thresholds()`:

| Field | Default | Source |
|-------|---------|--------|
| `min_moisture` | crop-specific from settings (e.g., tomato=40, rice=45, wheat=30) | `Settings.thresholds()` |
| `max_moisture` | min_moisture + 30, capped at 100 | computed |
| `critical_moisture` | max(min_moisture - 10, 0) | computed |
| `ml_irrigation_probability_threshold` | 0.5 | constant |
| `sensor_staleness_minutes` | 120 | constant |
| `min_temperature` | null | not set |
| `max_temperature` | null | not set |

---

## API Endpoints

### GET `/api/v1/farms/{farm_id}/fields/{field_id}/thresholds`

- **Auth:** Required (Bearer token)
- **Response:** `FieldThresholdOut` or 404
- **Authz:** Verifies farm ownership and field belongs to farm

### POST `/api/v1/farms/{farm_id}/fields/{field_id}/thresholds`

- **Auth:** Required
- **Body:** `FieldThresholdIn` (partial, all fields optional)
- **Response:** `FieldThresholdOut` (201) or 409 (duplicate) or 422 (validation)
- **Behavior:** Creates with defaults for unset values; rejects if thresholds already exist

### PUT `/api/v1/farms/{farm_id}/fields/{field_id}/thresholds`

- **Auth:** Required
- **Body:** `FieldThresholdIn` (partial, all fields optional)
- **Response:** `FieldThresholdOut` (200) or 404 or 422
- **Behavior:** Updates only provided fields

### DELETE `/api/v1/farms/{farm_id}/fields/{field_id}/thresholds`

- **Auth:** Required
- **Response:** 204 or 404
- **Behavior:** Resets all threshold values to crop-specific defaults

### GET `/api/v1/farms/{farm_id}/fields/thresholds`

- **Auth:** Required
- **Response:** `list[FieldThresholdOut]`
- **Behavior:** Returns thresholds for all fields in the farm

---

## Threshold Fields and Defaults

| Field | Type | Range | Default | Description |
|-------|------|-------|---------|-------------|
| `min_moisture` | float | 0–100 | crop-specific (settings) | Minimum acceptable soil moisture % |
| `max_moisture` | float | 0–100 | min + 30 (cap 100) | Maximum soil moisture % (over-watering) |
| `critical_moisture` | float | 0–100 | min - 10 (floor 0) | Critical low moisture % |
| `ml_irrigation_probability_threshold` | float | 0–1 | 0.5 | ML probability threshold for irrigation |
| `sensor_staleness_minutes` | int | >0 | 120 | Max minutes before sensor data is stale |
| `min_temperature` | float | — | null | Minimum temperature alert |
| `max_temperature` | float | — | null | Maximum temperature alert |

---

## Validation and Authorization Rules

### Validation

1. **Moisture range:** `min_moisture`, `max_moisture`, `critical_moisture` must be in [0, 100]
2. **Probability range:** `ml_irrigation_probability_threshold` must be in [0, 1]
3. **Staleness positive:** `sensor_staleness_minutes` must be > 0
4. **No contradictions:** `max_moisture > min_moisture`, `max_temperature > min_temperature`
5. **Critical below min:** `critical_moisture <= min_moisture`

### Authorization

1. **Authentication:** Bearer JWT required on all endpoints
2. **Farm ownership:** User must own the farm (`owned_farm`)
3. **Field access:** Field must belong to the requested farm (`owned_field` checks `Farm.farmer_id == user.id`)
4. **Cross-user access prevented:** All queries filter by `user.id` through farm ownership

---

## Database Migration Details

- **File:** `backend/alembic/versions/0003_add_notification_and_threshold_tables.py`
- **Revision:** `1aafa6385e97`
- **Down revision:** `082fc836a5a6`
- **Operations:** CREATE TABLE for `field_thresholds`, `notification_preferences`, `notifications`, `push_subscriptions`, `notification_deliveries`
- **Indexes:** unique index on `field_thresholds.field_id`, non-unique on user_id columns for notification tables
- **Verified:** `alembic upgrade head` applies cleanly against SQLite

---

## Exact Test Results

**File:** `backend/tests/test_field_thresholds.py`

| # | Test | Status |
|---|------|--------|
| 1 | Default threshold creation (crop-specific defaults) | PASSED |
| 2 | Threshold retrieval | PASSED |
| 3 | Threshold updates | PASSED |
| 4 | Invalid moisture values (outside 0–100) | PASSED |
| 5 | Invalid probability values (outside 0–1) | PASSED |
| 6 | Invalid staleness values (non-positive) | PASSED |
| 7 | Contradictory thresholds (max <= min) | PASSED |
| 8 | Missing field | PASSED |
| 9 | Field belonging to another farm | PASSED |
| 10 | Unauthorized access (no token) | PASSED |
| 11 | Duplicate threshold prevention | PASSED |
| 12 | Farm-wide threshold retrieval | PASSED |

**Full suite:** 78 passed, 0 failed (66 pre-existing + 12 new), 26.26s

---

## Remaining Limitations

1. **Critical moisture semantics:** `critical_moisture <= min_moisture` (critical is a lower, more severe threshold than min). The API does not yet emit threshold breach alerts — this is a data layer only; alert triggering/notifications are out of scope for Phase 1.

2. **Rapid soil moisture decline and sensor staleness detection:** These require time-series analysis of sensor readings and are not implemented as stored threshold fields with detection logic. The `sensor_staleness_minutes` column stores the configured value but no staleness-checking endpoint exists.

3. **ML irrigation probability threshold:** The `ml_irrigation_probability_threshold` column stores the configured value but is not yet wired into the ML inference pipeline. The existing ML code uses its own internal threshold (0.5) in `app/services/ml_inference.py`.

4. **Temperature thresholds:** `min_temperature` and `max_temperature` are stored but no temperature-based alert logic exists.

5. **Frontend:** No frontend UI for threshold management was implemented (out of scope per task constraints).

---

## Files Changed

| File | Change |
|------|--------|
| `backend/app/main.py` | Added 3 columns to `FieldThreshold` model; added `FieldThresholdIn` and `FieldThresholdOut` schemas; added `_default_thresholds()` helper; added 5 threshold API endpoints |
| `backend/alembic/versions/0003_add_notification_and_threshold_tables.py` | New migration creating `field_thresholds` and notification tables |
| `backend/tests/test_field_thresholds.py` | New test file with 12 test cases |

## Files Unchanged

- ML models, feature engineering, irrigation recommendations (not modified)
- Frontend components (not modified)
- Existing database data (migrations are additive)
- Pre-existing tests (all pass)
