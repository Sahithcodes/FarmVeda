# FarmVeda Phase 2: Alert Engine Integration — Audit Report

## Summary

Connected per-field alert threshold configuration to FarmVeda's existing sensor and ML alert functionality. When sensor data or ML inference results satisfy a configured alert condition, an in-app notification is generated. All 94 backend tests pass (78 pre-existing + 16 new), with zero regressions.

---

## Existing Functionality Reused

| Component | Location | How It Was Reused |
|-----------|----------|-------------------|
| `FieldThreshold` model | `backend/app/main.py:219` | Per-field threshold configuration (min/max/critical moisture, ML probability threshold, staleness minutes) |
| `Notification` model | `backend/app/main.py:189` | In-app notification records with title, body, type, priority, data (JSON), read flag |
| `NotificationPreference.threshold_alerts` | `backend/app/main.py:214` | Per-user flag enabling/disabling threshold alerts (default True) |
| `SensorReading` model | `backend/app/main.py:137` | Soil moisture, temperature, recorded_at, quality_status for threshold evaluation |
| `ML inference service` | `backend/app/services/ml_inference.py` | `run_ml_inference()` returns `irrigation_probability` for Condition D |
| `Sensor ingestion endpoint` | `backend/app/main.py:682` | `/api/v1/ingestion/readings` — alert evaluation triggered after successful ingestion |
| `Irrigation recommendation endpoint` | `backend/app/main.py:1022` | `/api/v1/farms/{farm_id}/fields/{field_id}/irrigation-recommendation` — ML alerts evaluated after inference |
| `owned_farm` / `owned_field` | `backend/app/main.py:450-456` | Ownership verification for all alert APIs |
| Alembic migrations | `backend/alembic/versions/` | Migration 0004 adds `resolved`/`resolved_at` to Notification |

---

## Alert Conditions Implemented (A-E)

### A. Low Soil Moisture
- **Trigger:** Latest valid soil moisture reading < configured `min_moisture`
- **Severity:** `high`
- **Type:** `moisture_low`
- **Source:** Latest `SensorReading` for the field

### B. Critical Soil Moisture
- **Trigger:** Latest valid soil moisture reading < configured `critical_moisture`
- **Severity:** `urgent`
- **Type:** `moisture_critical`
- **Source:** Latest `SensorReading` for the field

### C. Rapid Moisture Decline
- **Trigger:** Drop of 10+ percentage points between earliest and latest reading within a 6-hour window
- **Severity:** `high`
- **Type:** `moisture_decline`
- **Source:** Historical `SensorReading` records (last 6 hours)
- **Safety:** Requires at least 2 valid readings; ignores invalid/duplicate readings

### D. ML Irrigation Probability
- **Trigger:** ML `irrigation_probability` > configured `ml_irrigation_probability_threshold`
- **Severity:** `normal`
- **Type:** `ml_irrigation`
- **Source:** `run_ml_inference()` output; only when probability is within [0, 1]

### E. Stale Sensor Data
- **Trigger:** Latest reading older than configured `sensor_staleness_minutes`
- **Severity:** `normal`
- **Type:** `stale_sensor`
- **Important:** Generates a sensor-data-quality alert, NOT a false low-moisture alert
- Staleness is evaluated against wall-clock time (not the reading's own timestamp)

---

## Alert Structure

Each alert reuses the existing `Notification` model:

| Field | Source |
|-------|--------|
| `id` | UUID |
| `user_id` | Field owner (from authentication) |
| `title` | Human-readable (e.g., "Soil moisture below minimum threshold") |
| `body` | Detailed message with measured value and threshold |
| `channel` | `"in_app"` |
| `type` | Condition type (`moisture_low`, `moisture_critical`, `moisture_decline`, `ml_irrigation`, `stale_sensor`) |
| `priority` | `low`, `normal`, `high`, or `urgent` |
| `data` | JSON with field_id, farm_id, alert_type, measured_value, configured_threshold, evaluated_at, condition-specific details |
| `read` | `false` (new alerts) |
| `resolved` | `false` (new alerts); set to `true` when condition clears |
| `resolved_at` | Timestamp when resolved |
| `created_at` | Alert creation timestamp |

No new model columns were added beyond `resolved` and `resolved_at` (migration 0004).

---

## Alert Deduplication

### Prevention
- Before creating a new alert, the engine checks for an existing **unread, unresolved** alert of the same type for the same field
- If one exists, no duplicate is created
- Matching is field-scoped (via `field_id` in the `data` JSON column), so alerts for different fields don't interfere

### Resolution
- When a condition is no longer active (e.g., moisture rises back above threshold), existing unresolved alerts of that type for the field are marked `resolved=true` with `resolved_at` set
- If the condition re-occurs later, a new alert is created (since the previous one is resolved)
- Evaluation errors are captured but do not block sensor ingestion or ML recommendation APIs

### Field Scoping
Both deduplication and resolution are field-scoped using `field_id` extracted from the notification's `data` JSON column, preventing cross-field interference.

---

## Integration Points

### 1. Sensor Ingestion (`/api/v1/ingestion/readings`)
After a reading is accepted and committed, `evaluate_field_alerts()` is called synchronously within the same request. Alert evaluation errors are caught and logged; they do not affect the ingestion response.

### 2. ML Irrigation Recommendation (`/api/v1/farms/{farm_id}/fields/{field_id}/irrigation-recommendation`)
After ML inference completes, `evaluate_field_alerts()` is called with the `irrigation_probability` from the ML result. Errors are isolated from the recommendation response.

### Design Constraints Honored
- Does not block sensor ingestion or irrigation recommendation APIs on alert evaluation
- Does not create duplicate evaluation paths
- No background worker or queue system introduced
- Evaluation errors are isolated from critical paths
- Advisory-only operation (no automatic pump activation)

---

## APIs Added

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| `GET` | `/api/v1/farms/{farm_id}/fields/{field_id}/alerts` | Bearer | List alerts for a specific field (field-scoped via data JSON) |
| `GET` | `/api/v1/farms/{farm_id}/alerts` | Bearer | List alerts for all fields in a farm |
| `PATCH` | `/api/v1/notifications/{notification_id}/read` | Bearer | Mark a notification as read |
| `GET` | `/api/v1/notifications/unread-count` | Bearer | Get count of unread, unresolved alerts |

All endpoints verify farm/field ownership. No push, SMS, or email delivery is implemented.

### Response Schema (`NotificationOut`)
```json
{
  "id": "string",
  "user_id": "string",
  "title": "string",
  "body": "string",
  "channel": "string",
  "type": "string",
  "priority": "string",
  "data": "string (JSON)",
  "read": "boolean",
  "resolved": "boolean",
  "resolved_at": "string (datetime, nullable)",
  "created_at": "string (datetime)"
}
```

---

## Database Changes

### Migration 0004: `add_resolved_to_notification`
- **File:** `backend/alembic/versions/0004_add_resolved_to_notification.py`
- **Revision:** `d2e98ff0f092`
- **Down revision:** `1aafa6385e97` (migration 0003)
- **Operations:** ADD COLUMN `notifications.resolved` (Boolean, default false), ADD COLUMN `notifications.resolved_at` (DateTime, nullable)
- **Verified:** `alembic upgrade head` applies cleanly against SQLite

No new tables were created. The existing `Notification` model was extended with two columns.

---

## Test Results

**File:** `backend/tests/test_alert_engine.py` — 16 test cases, all passing

| # | Test | Status |
|---|------|--------|
| 1 | Moisture below minimum threshold triggers alert | PASSED |
| 2 | Moisture below critical threshold triggers urgent alert | PASSED |
| 3 | Moisture above threshold produces no low-moisture alert | PASSED |
| 4 | Rapid moisture decline triggers high-priority alert | PASSED |
| 5 | ML probability above threshold triggers alert | PASSED |
| 6 | ML probability below threshold produces no alert | PASSED |
| 7 | Stale sensor data triggers alert | PASSED |
| 8 | Missing sensor data produces no alerts | PASSED |
| 9 | Invalid readings (moisture out of range) are rejected | PASSED |
| 10 | Duplicate alert prevention (same condition, no duplicate) | PASSED |
| 11 | Resolved condition followed by new alert generates new alert | PASSED |
| 12 | Different thresholds on different fields produce independent alerts | PASSED |
| 13 | Unauthorized alert retrieval returns 401 | PASSED |
| 14 | Field belonging to another farm returns 404 | PASSED |
| 15 | Mark notification as read | PASSED |
| 16 | Unread alert count endpoint | PASSED |

**Full backend suite: 94 passed, 0 failed** (78 pre-existing + 16 new), 18.17s

---

## Remaining Limitations

1. **No alert triggering engine:** Alerts are generated on-demand during sensor ingestion and ML inference. There is no periodic background evaluation for conditions that might change without new data (e.g., ML probability threshold crossing without a new inference run).

2. **Critical moisture vs low moisture overlap:** When moisture is below both `critical_moisture` and `min_moisture`, both alerts fire (critical is a subset of low). This is intentional — they have different severities.

3. **Field-scoped deduplication via JSON parsing:** `field_id` is extracted from the `data` JSON column rather than a dedicated database column. This works correctly but is less efficient than a native column for large datasets.

4. **No notification delivery:** In-app alerts are stored but not delivered via push, SMS, or email. `NotificationPreference` flags (`email_enabled`, `sms_enabled`, `webpush_enabled`, `in_app_enabled`) are respected conceptually but not enforced at delivery time (no delivery worker exists).

5. **ML models not modified:** The `ml_irrigation_probability_threshold` is stored per-field but is not wired into the ML inference pipeline itself. The pipeline uses its own internal 0.5 threshold; the configured threshold only affects alert generation.

6. **No temperature-based alerts:** `min_temperature` and `max_temperature` columns exist on `FieldThreshold` but no temperature-based alert conditions are implemented.

7. **Rapid decline threshold is fixed:** The 10 percentage point decline threshold is hardcoded, not configurable per-field.

---

## Files Changed

| File | Change |
|------|--------|
| `backend/app/main.py` | Added `resolved`/`resolved_at` columns to `Notification` model; added `NotificationOut` schema; added 5 alert retrieval API endpoints; integrated `evaluate_field_alerts()` into sensor ingestion and ML recommendation endpoints |
| `backend/app/services/alert_engine.py` | New file: complete alert evaluation service with conditions A-E, deduplication, resolution tracking |
| `backend/alembic/versions/0004_add_resolved_to_notification.py` | New migration adding `resolved` and `resolved_at` columns to `notifications` table |
| `backend/tests/test_alert_engine.py` | New test file with 16 test cases |

## Files Unchanged

- Trained ML artifacts (`backend/ml/models/`)
- Feature engineering definitions (`backend/app/services/feature_engineering.py`)
- Irrigation model training
- Scheduling optimizer (`backend/app/services/scheduling.py`)
- Existing threshold configuration behavior (Phase 1)
- Frontend components (not in scope for Phase 2)
