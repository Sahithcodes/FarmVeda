# FarmVeda — Weeks 1–4 DOCX Compliance Audit Report

**Document ID:** FV-DOCX-AUDIT-2026-12-09  
**Scope:** Weeks 1–4 only (Sensor Data Ingestion & Weather API Integration; ML-Based Irrigation Scheduling Engine)  
**Excluded:** Weeks 5–6 (PWA, Web Push, Twilio, SendGrid, Sarvam AI)  
**Constraint:** AUDIT ONLY — no code modified, no models trained, no database changes  
**Repository:** C:\Users\venka\all works\Infosys  
**Baseline:** 94 backend tests passing (per latest run)

---

## Executive Summary

| Requirement Area | Status | Summary |
|------------------|--------|---------|
| Weeks 1–2: Sensor Ingestion | COMPLETE | REST ingestion, validation, normalization, ownership, duplicate prevention all verified |
| Weeks 1–2: Weather Integration | PARTIAL / BLOCKED | Code complete; live calls blocked by missing API keys (WEATHER_PROVIDER=disabled) |
| Weeks 1–2: MQTT / TimescaleDB | MISSING | Not implemented (REST only; standard PostgreSQL/SQLite) |
| Weeks 3–4: ML Models Trained | COMPLETE | HistGradientBoosting classifier + regressor trained, saved, with metadata |
| Weeks 3–4: Random Forest | PARTIAL | Trained as candidate in ml/training/train.py but NOT saved as production artifact (Ridge selected for 24h moisture model) |
| Weeks 3–4: LSTM | MISSING | No LSTM code, artifacts, or training script anywhere in repo |
| Weeks 3–4: MLflow | CODE ONLY | mlflow imported in ml/irrigation/train.py but package not installed; no mlruns directory; no experiments recorded |
| Weeks 3–4: Scheduling Optimizer | COMPLETE | generate_irrigation_schedule() with time slots, conflict detection, rainfall deferral |
| Weeks 3–4: Irrigation Volume | PARTIAL | Regressor predicts minutes; no liters conversion (no flow rate stored) |
| Weeks 3–4: Crop Growth Stage | MISSING | Not in Field model or feature set |
| Weeks 3–4: Production ML Usage | COMPLETE (post-Feature 2) | ML inference wired into recommendation endpoints; rule-based fallback |

---

## Existing Architecture

```
┌─────────────────────────────────────────────────────────────────────┐
│                        FarmVeda Architecture                         │
├─────────────────────────────────────────────────────────────────────┤
│  Frontend (React/Vite) ──▶ Backend (FastAPI) ──▶ Database (PostgreSQL/SQLite) │
│                                                      │                    │
│                  ┌──────────────┴──────────────┐                  │
│                  │  ML Inference (joblib)       │                  │
│                  │  Feature Engineering         │                  │
│                  │  Scheduling Optimizer        │                  │
│                  │  Alert Engine                │                  │
│                  └──────────────┴──────────────┘                  │
│                                                                     │
│  Advisory-only operation — no physical pump automation exists       │
└─────────────────────────────────────────────────────────────────────┘
```

**Database schema:** SQLAlchemy ORM models in `backend/app/main.py`. Alembic migrations: `0001_initial_schema`, `0002_add_farm_coordinates`, `0003_add_notification_and_threshold_tables`, `0004_add_resolved_to_notification`, `082fc836a5a6_add_farm_timezone`.

**Core tables:** users, farms, fields, sensors, sensor_readings, weather_records, irrigation_schedules, irrigation_events, recommendations, field_thresholds, notifications, push_subscriptions, notification_deliveries, notification_preferences.

**Test database:** In-memory SQLite (per-test isolation). Production: PostgreSQL via psycopg.

---

## PART A — Weeks 1–2 Audit

### Requirement 1: Sensor Data Ingestion through REST APIs

| Exact DOCX Requirement | Implementation Location | Evidence | Test/Verification Result | Status | Recommended Action |
|------------------------|------------------------|----------|--------------------------|--------|-------------------|
| REST sensor data ingestion endpoint | `backend/app/main.py` POST `/api/v1/ingestion/readings` | ReadingIn Pydantic model with timezone-aware timestamp validator, range validators (moisture 0-100, temp -50 to 70), `normalize_reading()` unit conversion (F→C, in→mm, fraction→percent), `quality_status` tracking, `source` attribution | All ingestion validation tests pass (`test_validation.py`: 7 pass; `test_api.py`: 8 pass) | COMPLETE | None |
| Payload validation | `backend/app/main.py` ReadingIn model lines 243–267 | Strict Pydantic field validators; `normalize_reading()` called before DB write | Verified via test suite | COMPLETE | None |
| Sensor-to-field association | `backend/app/main.py` SensorReading.fk → Sensor.fk → Field | Foreign keys with CASCADE delete; ownership enforced via Farm.farmer_id == user.id | Verified via ownership tests | COMPLETE | None |
| Duplicate rejection | `backend/app/main.py` UniqueConstraint(sensor_id, recorded_at) | Explicit 422 check + DB constraint | Duplicate rejection verified (422 on same sensor+timestamp) | COMPLETE | None |
| Invalid reading handling | `backend/app/main.py` ingest endpoint | Returns 422 with clear error messages; `commit(db)` rollback on exception | Verified | COMPLETE | None |
| MQTT ingestion | — | **No MQTT broker/client code found anywhere in repo.** REST-only implementation. | Not applicable | MISSING | Add MQTT broker/client if IoT device integration is required |

**Finding:** REST sensor ingestion is fully implemented and tested. MQTT is NOT implemented — the system is REST-only by design.

---

### Requirement 2: OpenWeatherMap Integration

| Exact DOCX Requirement | Implementation Location | Evidence | Test/Verification Result | Status | Recommended Action |
|------------------------|------------------------|----------|--------------------------|--------|-------------------|
| Weather provider abstraction | `backend/app/main.py` `weather_call()` | Supports OpenWeatherMap + Tomorrow.io provider selection | Code exists; live call not testable (keys missing) | PARTIAL / BLOCKED | Configure API keys in backend/.env |
| Current weather endpoint | `backend/app/main.py` GET `/api/v1/weather/current` | Returns cached WeatherRecord data; 3-hour TTL via `cached_weather()` | Working — returns 200 with cached data when provider disabled | COMPLETE (code) | Configure keys for live data |
| Forecast endpoint | `backend/app/main.py` GET `/api/v1/weather/forecast` | Queries WeatherRecord table; supports days parameter | Working — returns 200 | COMPLETE (code) | Configure keys for live data |
| History endpoint | `backend/app/main.py` GET `/api/v1/weather/history` | Queries WeatherRecord table | Working — returns 200 | COMPLETE | None |
| Farm coordinate requirement | `backend/app/main.py` `weather_call()` | Returns 422 if latitude/longitude missing | Verified | COMPLETE | None |
| Caching (3-hour TTL) | `backend/app/main.py` `cached_weather()` | WeatherRecord table + observed_at age check | Bug fixed (timezone-safe comparison); verified | COMPLETE | None |
| Graceful fallback | `backend/app/main.py` | Returns 503 with cached data or clear error; no fake values | Verified via `test_irrigation_event_default_timestamp_schedule_and_weather_fallback` | COMPLETE | None |
| API key configuration | `backend/.env` | `WEATHER_PROVIDER=disabled`, `OPENWEATHER_API_KEY=` (empty) | **Live calls cannot be verified.** No test exercises live provider calls. | BLOCKED | Add valid API keys; set WEATHER_PROVIDER=openweathermap or tomorrow |

**Finding:** Weather integration code is complete and architecturally sound, but live API calls are BLOCKED because `WEATHER_PROVIDER=disabled` and both `OPENWEATHER_API_KEY` and `TOMORROW_API_KEY` are empty in `backend/.env`. No credentials were found anywhere in the repo.

---

### Requirement 3: Tomorrow.io Integration

| Exact DOCX Requirement | Implementation Location | Evidence | Test/Verification Result | Status | Recommended Action |
|------------------------|------------------------|----------|--------------------------|--------|-------------------|
| Tomorrow.io provider support | `backend/app/main.py` `weather_call()` | Provider abstraction supports Tomorrow.io alongside OpenWeatherMap | Code exists; live call not testable (keys missing) | PARTIAL / BLOCKED | Configure TOMORROW_API_KEY in backend/.env |

**Finding:** Tomorrow.io is supported in the provider abstraction but not configured. Same blocking issue as OpenWeatherMap.

---

### Requirement 4: Temperature, Rainfall and Humidity Retrieval

| Exact DOCX Requirement | Implementation Location | Evidence | Test/Verification Result | Status | Recommended Action |
|------------------------|------------------------|----------|--------------------------|--------|-------------------|
| Temperature retrieval | `backend/app/main.py` WeatherRecord.payload['main']['temp'] | OpenWeatherMap returns metric °C | Cached data returned; live blocked | COMPLETE (code) | Configure API keys |
| Humidity retrieval | `backend/app/main.py` WeatherRecord.payload['main']['humidity'] | % [0, 100] | Cached data returned; live blocked | COMPLETE (code) | Configure API keys |
| Rainfall retrieval | `backend/app/main.py` WeatherRecord.payload['rain']['1h'/'3h'] | Hourly/3-hour accumulation (NOT 10-min bin rate) | Cached data returned; live blocked | COMPLETE (code) | Configure API keys |
| Weather forecast consumption by downstream features | `backend/app/main.py` scheduling.py `_get_rainfall_forecast()` | Reads latest WeatherRecord; returns rain_1h or rain_3h | Weather data IS consumed by scheduling optimizer (rainfall deferral ≥8mm) but NOT by ML inference (weather_rain feature always unavailable in production due to 1h vs 10-min scale mismatch) | PARTIAL | Derive 10-min precipitation rate or use different feature |

**Finding:** Temperature, humidity, and rainfall are retrievable from cached weather records. Weather data IS consumed downstream by the scheduling optimizer (rainfall deferral) but weather_rain is NOT fed into ML inference features due to scale mismatch (OWM provides 1h/3h accumulation, model expects 10-min bin rates).

---

### Requirement 5: Crop Type and Field Configuration

| Exact DOCX Requirement | Implementation Location | Evidence | Test/Verification Result | Status | Recommended Action |
|------------------------|------------------------|----------|--------------------------|--------|-------------------|
| Farm CRUD | `backend/app/main.py` POST/PUT/DELETE `/api/v1/farms` | Ownership enforced via Farm.farmer_id == user.id | Verified via test suite | COMPLETE | None |
| Field CRUD | `backend/app/main.py` POST/PUT/DELETE `/api/v1/farms/{id}/fields` | Field.crop_type enum (Rice, Wheat, Cotton, Maize, Sugarcane, Groundnut, Tomato) | Verified | COMPLETE | None |
| Crop type assignment | `backend/app/main.py` Field.crop_type | Enum constraint | Verified | COMPLETE | None |
| Soil information | `backend/app/main.py` Field.soil_type enum + area, area_unit | Soil type stored per field | Verified | COMPLETE | None |
| Planting date | `backend/app/main.py` Field.planting_date (Date) | Nullable Date field | Verified | COMPLETE | None |
| Irrigation type | `backend/app/main.py` Field.irrigation_type enum | Default "Manual Irrigation" | Verified | COMPLETE | None |
| Area validation | `backend/app/main.py` | Field area ≤ farm total_area (422 if exceeded) | Verified | COMPLETE | None |

**Finding:** Crop type and field configuration fully implemented with ownership enforcement.

---

### Requirement 6: Sensor Identifier Registration

| Exact DOCX Requirement | Implementation Location | Evidence | Test/Verification Result | Status | Recommended Action |
|------------------------|------------------------|----------|--------------------------|--------|-------------------|
| Sensor registration | `backend/app/main.py` POST `/api/v1/sensors` | sensor_code UNIQUE constraint; farm_id + field_id association | Verified via ownership tests | COMPLETE | None |
| Sensor identifier | `backend/app/main.py` Sensor.sensor_code | Unique code per sensor | Verified | COMPLETE | None |

**Finding:** Sensor registration fully implemented.

---

### Requirement 7: Data Cleaning and Normalization

| Exact DOCX Requirement | Implementation Location | Evidence | Test/Verification Result | Status | Recommended Action |
|------------------------|------------------------|----------|--------------------------|--------|-------------------|
| Missing value handling | `backend/app/main.py` ReadingIn | Optional fields; NULL allowed in DB | Verified | COMPLETE | None |
| Invalid reading detection | `backend/app/main.py` normalize_reading() + validators | Moisture 0-100, humidity 0-100, rainfall ≥0, temp -50 to 70; quality_status: valid/synthetic/invalid | Verified (7 validation tests pass) | COMPLETE | None |
| Unit normalization | `backend/app/main.py` normalize_reading() | F→C, in→mm, fraction→percent | Verified | COMPLETE | None |
| Timestamp/timezone handling | `backend/app/main.py` require_aware validator | All timestamps timezone-aware UTC; rejects naive | Verified | COMPLETE | None |
| Duplicate prevention | `backend/app/main.py` UniqueConstraint + explicit 422 | Verified via test suite | Verified | COMPLETE | None |
| Sensor disconnection ≠ zero | `backend/app/main.py` | No reading inserted for disconnected sensors; last_seen tracks connectivity | Verified | COMPLETE | None |
| Weather data not fabricated | `backend/app/main.py` | Returns 503 + cached data; no fake values generated | Verified | COMPLETE | None |
| Data quality flags | `backend/app/main.py` SensorReading.quality_status | valid/synthetic/invalid; source attribution | Verified | COMPLETE | None |

**Finding:** Data cleaning and normalization fully implemented with quality tracking.

---

### Requirement 8: Missing Sensor Reading Handling

| Exact DOCX Requirement | Implementation Location | Evidence | Test/Verification Result | Status | Recommended Action |
|------------------------|------------------------|----------|--------------------------|--------|-------------------|
| Missing readings not treated as zero | `backend/app/services/ml_inference.py` run_ml_inference() | Missing critical features → rule-based fallback; NOT zero-imputed | Verified | COMPLETE | None |
| Stale sensor data handling | `backend/app/main.py` ML_READING_MAX_AGE = 24h | Stale-reading guard returns no_recent_data; current_moisture: null | Verified | COMPLETE | None |
| ML inference missing data fallback | `backend/app/services/ml_inference.py` run_rule_based_inference() | Rule-based threshold logic when ML unavailable | Verified | COMPLETE | None |

**Finding:** Missing/stale readings handled correctly — no zero imputation, graceful fallback to rule-based logic.

---

### Requirement 9: Weather API Downtime Handling

| Exact DOCX Requirement | Implementation Location | Evidence | Test/Verification Result | Status | Recommended Action |
|------------------------|------------------------|----------|--------------------------|--------|-------------------|
| Graceful fallback on provider error | `backend/app/main.py` weather_call() | Returns 503 with cached data or clear error hint | Verified via test | COMPLETE | None |
| No fake weather values | `backend/app/main.py` | No synthetic weather generation | Verified | COMPLETE | None |
| Cached data served on outage | `backend/app/main.py` cached_weather() | 3-hour TTL cache from WeatherRecord table | Verified | COMPLETE | None |

**Finding:** Weather API downtime handling fully implemented.

---

### Requirement 10: PostgreSQL Relational Database

| Exact DOCX Requirement | Implementation Location | Evidence | Test/Verification Result | Status | Recommended Action |
|------------------------|------------------------|----------|--------------------------|--------|-------------------|
| PostgreSQL via SQLAlchemy | `backend/app/main.py` settings.database_url; `requirements.txt` psycopg[binary] | SQLAlchemy ORM with PostgreSQL dialect | Tests use in-memory SQLite; production configured for PostgreSQL | COMPLETE | None |
| Farm → Field → Sensor → Reading relationships | `backend/app/main.py` SQLAlchemy FKs | CASCADE delete on relationships | Verified via test suite | COMPLETE | None |
| Historical readings persisted | `backend/app/main.py` SensorReading table | Indexes on recorded_at, composite farm/field/time | Verified | COMPLETE | None |
| Timestamp indexing | `backend/app/main.py` Index(ix_reading_farm_field_time, farm_id, field_id, recorded_at) | Composite index for time-range queries | Verified | COMPLETE | None |
| Alembic migrations | `backend/alembic/versions/` | 5 migrations (0001–0004, 082fc836a5a6) | `alembic upgrade head` applies cleanly | COMPLETE | None |
| Data ownership enforced | `backend/app/main.py` owned_farm()/owned_field() | All queries filter by Farm.farmer_id == user.id | Verified | COMPLETE | None |
| Transactions | `backend/app/main.py` commit(db) helper | Rollback on exception | Verified | COMPLETE | None |

**Finding:** PostgreSQL relational database fully implemented with proper relationships, indexing, migrations, and ownership enforcement.

---

### Requirement 11: InfluxDB or TimescaleDB Historical Sensor Storage

| Exact DOCX Requirement | Implementation Location | Evidence | Test/Verification Result | Status | Recommended Action |
|------------------------|------------------------|----------|--------------------------|--------|-------------------|
| TimescaleDB or InfluxDB | — | **Not found anywhere in repo.** No InfluxDB/TimescaleDB client code, no configuration, no references in requirements.txt | Not applicable | MISSING | Consider TimescaleDB if time-series scaling becomes necessary; standard PostgreSQL adequate for current scale |

**Finding:** No dedicated time-series database. Standard PostgreSQL/SQLite only. This is a documented architectural decision, not a code gap.

---

### PART A Weather Forecast Consumption Finding

Weather forecasts ARE consumed downstream by the scheduling optimizer (`scheduling.py:_get_rainfall_forecast()` reads latest WeatherRecord and applies ≥8mm rainfall deferral). However, weather forecast data is NOT fed into ML inference features — `weather_rain` is always unavailable in production because OpenWeatherMap provides 1h/3h precipitation accumulation, not 10-min bin rates required by the training feature set.

---

## PART B — Weeks 3–4 Audit

### Requirement 1: Feature Engineering Using Soil Moisture

| Exact DOCX Requirement | Implementation Location | Evidence | Test/Verification Result | Status | Recommended Action |
|------------------------|------------------------|----------|--------------------------|--------|-------------------|
| Soil moisture feature | `backend/app/services/feature_engineering.py` generate_features() | soil_moisture is feature #1; cleaned via _clean_soil_moisture() (0-115 range, clipped to 100) | Verified via test_feature_engineering.py (15 pass) | COMPLETE | None |
| Feature order consistency | `backend/app/ml_config.py` ML_FEATURES | 15 features exactly matching irrigation_metadata.json | Feature order consistency test passes | COMPLETE | None |
| Data quality tracking | `backend/app/services/feature_engineering.py` FeatureQuality dataclass | Tracks sensor_reading_age_minutes, weather_age_minutes, irrigation_history_span_hours, readings in windows | Verified | COMPLETE | None |
| Stale reading guard | ML_READING_MAX_AGE = 24h | Readings >24h old trigger unavailable feature | Verified | COMPLETE | None |

**Finding:** Feature engineering using soil moisture fully implemented with cleaning, normalization, and quality tracking.

---

### Requirement 2: Weather Forecast Features

| Exact DOCX Requirement | Implementation Location | Evidence | Test/Verification Result | Status | Recommended Action |
|------------------------|------------------------|----------|--------------------------|--------|-------------------|
| weather_temp | `backend/app/services/feature_engineering.py` _extract_weather_features() | From WeatherRecord.payload['main']['temp']; ≤3h freshness | Available when weather configured | COMPLETE (code) | Configure API keys |
| weather_humidity | Same | From payload['main']['humidity'] | Available when weather configured | COMPLETE (code) | Configure API keys |
| weather_pressure | Same | From payload['main']['pressure'] | Available when weather configured | COMPLETE (code) | Configure API keys |
| weather_wind_speed | Same | From payload['wind']['speed'] | Available when weather configured | COMPLETE (code) | Configure API keys |
| weather_rain | Same | **Always unavailable in production** — OWM provides 1h/3h rain, model expects 10-min bin rate | Feature always reported unavailable; model handles NaN natively | PARTIAL | Derive 10-min precipitation rate or use different feature |

**Finding:** 4 of 5 weather features available when API keys configured. weather_rain has scale mismatch (1h vs 10-min) and is always unavailable in production.

---

### Requirement 3: Crop Growth Stage Features

| Exact DOCX Requirement | Implementation Location | Evidence | Test/Verification Result | Status | Recommended Action |
|------------------------|------------------------|----------|--------------------------|--------|-------------------|
| Crop growth stage feature | — | **Not found.** Field model has crop_type but no growth_stage column. ML_FEATURES (15 features) does not include growth stage. Feature engineering does not compute growth stage. | Not applicable | MISSING | Add growth_stage to Field model + migration; add to feature engineering |

**Finding:** Crop growth stage feature is NOT implemented anywhere. Missing from model, feature set, and feature engineering.

---

### Requirement 4: Historical Irrigation and Water Usage Patterns

| Exact DOCX Requirement | Implementation Location | Evidence | Test/Verification Result | Status | Recommended Action |
|------------------------|------------------------|----------|--------------------------|--------|-------------------|
| hours_since_last_irrigation | `backend/app/services/feature_engineering.py` _compute_irrigation_features() | From IrrigationEvent table; clipped at 168h | Verified | COMPLETE | None |
| irrigation_minutes_past_24h | Same | From IrrigationEvent duration_minutes; summed over past 24h | Verified | COMPLETE | None |
| Water usage patterns | IrrigationEvent.water_usage_liters | Stored per event; nullable | Stored but not used in ML features | PARTIAL | Water usage stored but not consumed by ML feature pipeline |

**Finding:** Historical irrigation features implemented and used in ML. Water usage (liters) stored per event but not consumed by ML feature pipeline.

---

### Requirement 5: Random Forest Model Training

| Exact DOCX Requirement | Implementation Location | Evidence | Test/Verification Result | Status | Recommended Action |
|------------------------|------------------------|----------|--------------------------|--------|-------------------|
| Random Forest training | `backend/ml/training/train.py` candidates() | RandomForestRegressor(250 trees, min_samples_leaf=3, max_features=0.9) trained as candidate | Trained in ml/training/ pipeline but NOT exported as production artifact — Ridge selected by validation MAE and exported via evaluate.py | PARTIAL | Random Forest trained as candidate but not production-deployed |
| Random Forest artifact | `backend/ml/models/` | **No random_forest.joblib found.** Only irrigation_classifier.joblib, irrigation_regressor.joblib, best_model.joblib (Ridge) | Not applicable | PARTIAL | Not saved as production artifact |

**Finding:** Random Forest is trained as a candidate in ml/training/train.py but Ridge (alpha=10) was selected by validation MAE and exported. No Random Forest production artifact exists. The production ML models are HistGradientBoosting (classifier + regressor), not Random Forest.

---

### Requirement 6: Gradient Boosting Model Training

| Exact DOCX Requirement | Implementation Location | Evidence | Test/Verification Result | Status | Recommended Action |
|------------------------|------------------------|----------|--------------------------|--------|-------------------|
| Gradient Boosting training | `backend/ml/irrigation/train.py` | HistGradientBoostingClassifier + HistGradientBoostingRegressor trained with hyperparameter tuning on validation set | Models saved: irrigation_classifier.joblib, irrigation_regressor.joblib; metadata: irrigation_metadata.json | COMPLETE | None |
| Gradient Boosting artifact | `backend/ml/models/` | irrigation_classifier.joblib + irrigation_regressor.joblib exist | Verified (models load successfully in tests) | COMPLETE | None |
| Model performance | irrigation_metadata.json | Classifier: PR-AUC 0.6609, F1 0.6484, Recall 0.7797, Precision 0.5550; Regressor: MAE 6.59 min | Verified | COMPLETE | None |

**Finding:** HistGradientBoosting (gradient boosting) models trained, evaluated, saved with metadata. All tests pass.

---

### Requirement 7: LSTM Model Training

| Exact DOCX Requirement | Implementation Location | Evidence | Test/Verification Result | Status | Recommended Action |
|------------------------|------------------------|----------|--------------------------|--------|-------------------|
| LSTM model training | — | **No LSTM code, artifacts, or training script found anywhere in repo.** No TensorFlow/PyTorch imports. No LSTM model files. | Not applicable | MISSING | LSTM not implemented |

**Finding:** LSTM model training is NOT implemented. No LSTM code or artifacts exist in the repository.

---

### Requirement 8: Model Evaluation and Comparison

| Exact DOCX Requirement | Implementation Location | Evidence | Test/Verification Result | Status | Recommended Action |
|------------------------|------------------------|----------|--------------------------|--------|-------------------|
| Chronological train/val/test split | `backend/ml/irrigation/train.py` split_chronological_purged() | 70%/15%/15% with 24-hour purge gap between partitions | Verified | COMPLETE | None |
| Baseline comparison | Same | Always No, Threshold Rule, Logistic Regression, Ridge, Zero baselines | All baselines computed and reported | COMPLETE | None |
| Per-zone test metrics | irrigation_metadata.json | Per-zone precision/recall/F1/PR-AUC + reg MAE | Verified | COMPLETE | None |
| Leave-one-zone-out cross-validation | Same | LOZO diagnostics for all 5 zones | Verified | COMPLETE | None |
| Feature importance | Same | Permutation importance on validation set | Verified | COMPLETE | None |
| Model comparison report | `backend/ml/reports/model_comparison.md` | Ridge selected (MAE 4.04) vs persistence (MAE 0.525); HistGB MAE 3.28 vs Random Forest MAE 4.30 | Verified | COMPLETE | None |
| Data leakage prevention | `backend/ml/irrigation/build_dataset.py` assert_no_leakage() | Forbidden features rejected; targets strictly forward-looking | Verified via test | COMPLETE | None |

**Finding:** Model evaluation and comparison fully implemented with chronological purged splits, baselines, per-zone metrics, LOZO CV, and feature importance.

---

### Requirement 9: Irrigation Volume Prediction

| Exact DOCX Requirement | Implementation Location | Evidence | Test/Verification Result | Status | Recommended Action |
|------------------------|------------------------|----------|--------------------------|--------|-------------------|
| Irrigation volume prediction | `backend/app/services/ml_inference.py` MLInferenceResult.predicted_irrigation_minutes | Regressor predicts minutes (not liters/volume) | Model outputs minutes; no conversion to liters | PARTIAL | Define volume methodology (ETc, crop coefficients, flow rate) |
| Water volume calculation | `backend/app/services/scheduling.py` _calculate_water_volume() | Exists but requires flow_rate_lph; EquipmentInfo.has_flow_rate=False (no flow rate stored in DB) | Volume cannot be calculated — no flow rate stored | PARTIAL | Add flow_rate_lph to Field model; define volume methodology |

**Finding:** Irrigation volume prediction is PARTIAL — regressor outputs minutes but no liters conversion methodology exists because no equipment flow rate is stored in the database.

---

### Requirement 10: Irrigation Schedule Prediction

| Exact DOCX Requirement | Implementation Location | Evidence | Test/Verification Result | Status | Recommended Action |
|------------------------|------------------------|----------|--------------------------|--------|-------------------|
| Irrigation schedule generation | `backend/app/services/scheduling.py` generate_irrigation_schedule() | Converts ML recommendation into schedule with start_at, duration_minutes, status | Verified via test_scheduling.py (20 pass) | COMPLETE | None |
| Schedule persistence | `backend/app/main.py` IrrigationSchedule table + CRUD endpoints | POST/PUT/DELETE /irrigation-schedule endpoints | Verified | COMPLETE | None |
| Farmer confirmation workflow | scheduling.py confirm_schedule()/cancel_schedule()/complete_schedule() | Status transitions: scheduled → confirmed → completed; creates IrrigationEvent | Verified | COMPLETE | None |

**Finding:** Irrigation schedule prediction fully implemented with CRUD, confirmation workflow, and event creation.

---

### Requirement 11: Schedule Optimizer and Actionable Time Slots

| Exact DOCX Requirement | Implementation Location | Evidence | Test/Verification Result | Status | Recommended Action |
|------------------------|------------------------|----------|--------------------------|--------|-------------------|
| Time slot generation | `backend/app/services/scheduling.py` _find_suitable_slots() | Allowed windows: 6–10am and 4–8pm (local time); 2-day lookahead; conflict detection with 30-min buffer | Verified | COMPLETE | None |
| Rainfall deferral | Same | ≥8mm rainfall → deferred; ≥2mm → medium confidence | Verified | COMPLETE | None |
| Schedule conflict prevention | Same | _has_schedule_conflict() with 30-minute buffer | Verified | COMPLETE | None |
| Actionable reasons | ScheduleSlot.reason/confidence | Human-readable reasons (optimal window, rainfall delay, etc.) | Verified | COMPLETE | None |

**Finding:** Schedule optimizer fully implemented with time slots, allowed windows, conflict detection, and rainfall deferral.

---

### Requirement 12: FastAPI Model-Serving Endpoints

| Exact DOCX Requirement | Implementation Location | Evidence | Test/Verification Result | Status | Recommended Action |
|------------------------|------------------------|----------|--------------------------|--------|-------------------|
| ML inference endpoint | `backend/app/main.py` GET `/api/v1/farms/{farm_id}/fields/{field_id}/irrigation-recommendation` | Field-scoped ML recommendation with probability, minutes, model version | Verified | COMPLETE | None |
| Multi-field recommendations | `backend/app/main.py` GET `/api/v1/farms/{farm_id}/irrigation-recommendations` | Farm-scoped recommendations for all fields | Verified | COMPLETE | None |
| Stateless simulation | `backend/app/main.py` POST `/api/v1/irrigation-recommendation/simulate` | Accepts 15 features + hour/day/crop; returns probability + minutes | Verified | COMPLETE | None |
| Model loading | `backend/app/services/ml_inference.py` _load_models() | Lazy loading of joblib models on first use | Verified | COMPLETE | None |
| Rule-based fallback | `backend/app/services/ml_inference.py` run_rule_based_inference() | Threshold-based fallback when ML unavailable | Verified | COMPLETE | None |

**Finding:** FastAPI model-serving endpoints fully implemented with ML inference, simulation, and rule-based fallback.

---

### Requirement 13: MLflow Experiment Tracking

| Exact DOCX Requirement | Implementation Location | Evidence | Test/Verification Result | Status | Recommended Action |
|------------------------|------------------------|----------|--------------------------|--------|-------------------|
| MLflow dependency | `backend/ml/requirements-ml.txt` line 5 | `mlflow>=2.8,<3` listed | Package NOT installed (PyPI HTTPS blocked by network policy) | CODE ONLY | Install mlflow when network available |
| MLflow imports | `backend/ml/irrigation/train.py` line 14 | `import mlflow` present | Import would fail at runtime (package not installed) | CODE ONLY | Install mlflow |
| Tracking URI | train.py line 259 | `mlflow.set_tracking_uri(os.getenv("MLFLOW_TRACKING_URI", "file:./mlruns"))` | Code exists but not executed | CODE ONLY | Install mlflow; run training |
| Experiment creation | train.py line 263 | `mlflow.set_experiment("farmveda-irrigation")` | Code exists but not executed | CODE ONLY | Install mlflow; run training |
| Parameter logging | train.py lines 268–287 | model_version, trained_on, train/val/test samples, hyperparameters, threshold | Code exists but not executed | CODE ONLY | Install mlflow; run training |
| Metric logging | train.py lines 291–317 | classifier/regressor/baseline/per-zone/LOZO/feature importance metrics | Code exists but not executed | CODE ONLY | Install mlflow; run training |
| Model artifact logging | train.py lines 324–325 | mlflow.sklearn.log_model() with registered model names | Code exists but not executed | CODE ONLY | Install mlflow; run training |
| MLflow runs recorded on disk | `backend/ml/mlruns/` | **Directory does not exist.** No mlruns folder found anywhere in repo. | No experiments or runs recorded | MISSING | Install mlflow and run training pipeline to generate runs |

**Finding:** MLflow tracking code EXISTS in `backend/ml/irrigation/train.py` (lines 257–337) with complete parameter/metric/artifact logging. However:
1. mlflow package is NOT installed (PyPI HTTPS blocked)
2. No `mlruns/` directory exists on disk
3. No experiments or runs have ever been recorded
4. Training was run WITHOUT MLflow (models saved via joblib.dump only)

MLflow is code-integrated but NOT operational. No actual MLflow experiments or runs exist.

---

### Requirement 14: Model Versioning and Performance Tracking

| Exact DOCX Requirement | Implementation Location | Evidence | Test/Verification Result | Status | Recommended Action |
|------------------------|------------------------|----------|--------------------------|--------|-------------------|
| Model version | irrigation_metadata.json | model_version: "1.0.0"; trained_at timestamp | Verified | COMPLETE | None |
| Model artifacts | `backend/ml/models/` | irrigation_classifier.joblib, irrigation_regressor.joblib, irrigation_metadata.json | Verified | COMPLETE | None |
| Performance metrics | irrigation_metadata.json | Test metrics for classifier, regressor, baselines, per-zone, LOZO | Verified | COMPLETE | None |
| Model registry | — | **No model registry.** Models saved as joblib files only. No versioning beyond metadata timestamp. | Not applicable | PARTIAL | Add model registry if versioning beyond timestamp needed |
| MLflow model versioning | — | Code exists in train.py but not executed (see Requirement 13) | No MLflow runs recorded | CODE ONLY | Install mlflow; run training |

**Finding:** Model versioning exists via metadata JSON (version "1.0.0" + timestamp) but no model registry. MLflow-based versioning code exists but is not operational.

---

### PART B Summary Table

| Requirement | Status | Key Evidence |
|-------------|--------|--------------|
| Feature engineering using soil moisture | COMPLETE | feature_engineering.py; 15 features; quality tracking |
| Weather forecast features | PARTIAL | 4/5 available when keys configured; weather_rain always unavailable (scale mismatch) |
| Crop growth stage features | MISSING | Not in Field model or feature set |
| Historical irrigation/water usage | COMPLETE | hours_since_last_irrigation, irrigation_minutes_past_24h from IrrigationEvent |
| Random Forest model training | PARTIAL | Trained as candidate in ml/training/ but not exported; Ridge selected |
| Gradient Boosting model training | COMPLETE | HistGB classifier + regressor saved with metadata |
| LSTM model training | MISSING | No LSTM code or artifacts |
| Model evaluation and comparison | COMPLETE | Chronological splits, baselines, per-zone, LOZO, feature importance |
| Irrigation volume prediction | PARTIAL | Minutes predicted; no liters conversion (no flow rate stored) |
| Irrigation schedule prediction | COMPLETE | generate_irrigation_schedule() with CRUD |
| Schedule optimizer / time slots | COMPLETE | Allowed windows, conflict detection, rainfall deferral |
| FastAPI model-serving endpoints | COMPLETE | /recommendation, /recommendations, /simulate |
| MLflow experiment tracking | CODE ONLY | Code in train.py but mlflow not installed; no mlruns; no runs recorded |
| Model versioning/performance tracking | PARTIAL | Metadata JSON v1.0.0; no model registry |

---

## PART C — End-to-End Verification

### Workflow Trace

| Step | Implementation | Status | Evidence |
|------|---------------|--------|----------|
| 1. Sensor input | POST /api/v1/ingestion/readings | COMPLETE | ReadingIn validation + normalize_reading() |
| 2. Data validation and normalization | normalize_reading() + Pydantic validators | COMPLETE | 7 validation tests pass |
| 3. Database storage | SensorReading table (SQLAlchemy/PostgreSQL) | COMPLETE | FKs, indexes, unique constraint |
| 4. Weather integration | GET /api/v1/weather/{current,forecast,history} | PARTIAL (BLOCKED) | Code complete; API keys missing |
| 5. Feature engineering | feature_engineering.py generate_features() | COMPLETE | 15 features; quality tracking |
| 6. ML inference | ml_inference.py run_ml_inference() | COMPLETE | HistGB models; rule-based fallback |
| 7. Irrigation recommendation | main.py recommendation endpoints | COMPLETE | ML + rule-based; safety override |
| 8. Schedule optimization | scheduling.py generate_irrigation_schedule() | COMPLETE | Time slots; conflict detection; rainfall deferral |
| 9. Alert engine | alert_engine.py + Notification model | COMPLETE | Phase 2 implemented; deduplication; resolution |

### Edge Case Verification

| Edge Case | Handling | Status | Evidence |
|-----------|----------|--------|----------|
| Missing readings | Rule-based fallback; no zero imputation | COMPLETE | ml_inference.py run_rule_based_inference() |
| Stale sensor data | 24h stale-reading lockout; current_moisture: null | COMPLETE | ML_READING_MAX_AGE; no_recent_data status |
| Weather API unavailable | 503 + cached data; no fake values | COMPLETE | weather_call() fallback; test verified |
| Invalid sensor values | 422 rejection; normalize_reading() range checks | COMPLETE | test_validation.py 7 pass |
| Missing model artifacts | Rule-based fallback; ML models not loaded error | COMPLETE | _load_models() returns False → fallback |
| ML inference failure | Rule-based fallback with fallback_reason | COMPLETE | try/except in run_ml_inference() |
| Rule-based fallback | Crop threshold + 6h moisture trend projection | COMPLETE | farm_field_recommendation() in main.py |
| Timezone and schedule conflicts | Farm.timezone column; 30-min buffer conflict detection | COMPLETE | migration 082fc836a5a6; _has_schedule_conflict() |
| Advisory-only operation | No pump automation anywhere in codebase | COMPLETE | Verified — no actuator control code |

### Critical Finding: Training vs Production Feature Consistency

The production feature engineering service (`app/services/feature_engineering.py`) uses the same 15 feature names and order as `ML_FEATURES` in `ml_config.py`, which matches `irrigation_metadata.json`. However:

1. **weather_rain** is always unavailable in production (OWM 1h vs model 10-min scale mismatch) — model handles NaN natively.
2. **Cyclical time features** (hour_sin/cos, weekday_sin/cos) require Farm IANA timezone; if not configured, they are unavailable.
3. **moisture_change_1h/6h/24h** require historical readings within tolerance windows; unavailable if insufficient history.
4. Training used the Arnesano (Italy) field trial dataset; production inference uses FarmVeda's own sensor data. Cross-dataset transfer is documented as a research baseline, not production-validated.

---

## PART D — Compliance Report Summary

### Files Reviewed (Evidence Base)

| File | Role |
|------|------|
| `backend/app/main.py` | FastAPI app, all endpoints, SQLAlchemy models |
| `backend/app/services/feature_engineering.py` | 15-feature production feature engineering |
| `backend/app/services/ml_inference.py` | ML inference, rule-based fallback |
| `backend/app/services/scheduling.py` | Schedule optimizer, time slots, CRUD |
| `backend/app/services/alert_engine.py` | Threshold alert evaluation, deduplication |
| `backend/app/ml_config.py` | ML_FEATURES (15 features) |
| `backend/ml/irrigation/build_dataset.py` | Training dataset construction (15 features, 2 targets) |
| `backend/ml/irrigation/train.py` | Model training with MLflow code |
| `backend/ml/training/train.py` | Legacy Ridge training (candidates incl. Random Forest) |
| `backend/ml/training/evaluate.py` | Legacy Ridge evaluation & export |
| `backend/ml/models/irrigation_classifier.joblib` | Trained HistGB classifier artifact |
| `backend/ml/models/irrigation_regressor.joblib` | Trained HistGB regressor artifact |
| `backend/ml/models/irrigation_metadata.json` | Model metadata, features, metrics |
| `backend/ml/models/model_metadata.json` | Legacy Ridge metadata |
| `backend/ml/models/best_model.joblib` | Legacy Ridge artifact |
| `backend/ml/reports/model_comparison.md` | Model comparison results |
| `backend/ml/reports/farmveda_feature_compatibility.md` | Feature compatibility analysis |
| `backend/ml/reports/final_validation_audit.md` | Ridge vs persistence validation |
| `backend/alembic/versions/` | 5 database migrations |
| `backend/requirements.txt` | Backend dependencies (no mlflow) |
| `backend/ml/requirements-ml.txt` | ML dependencies (includes mlflow) |
| `backend/ml/data/processed/irrigation_training_dataset.csv` | Processed training dataset |
| `backend/ml/data/raw/Soil Moisture...Dat.zip` | Source Arnesano dataset archive |
| `docs/audits/phase-1-field-thresholds-report.md` | Phase 1 (thresholds) audit |
| `docs/audits/phase-2-alert-engine-integration-report.md` | Phase 2 (alert engine) audit |
| `docs/audits/weeks-1-2-functionality-audit.md` | Weeks 1-2 prior audit |
| `docs/audits/weeks-3-4-functionality-audit.md` | Weeks 3-4 prior audit |
| `docs/audits/weeks-1-2-final-verification.md` | Weeks 1-2 final verification |
| `docs/audits/weeks-3-4-final-verification.md` | Weeks 3-4 final verification |

### Remaining Work Ordered by Priority

| Priority | Item | Weeks | Effort | Blocker |
|----------|------|-------|--------|---------|
| P0 | Configure weather API keys in backend/.env (WEATHER_PROVIDER, OPENWEATHER_API_KEY, TOMORROW_API_KEY) | 1–2 | 5 min | Network/Policy (keys not in repo) |
| P1 | Install mlflow and run training pipeline to record actual experiments | 3–4 | 1 day | PyPI HTTPS blocked; mlflow not installed |
| P2 | Add crop growth stage to Field model + migration + feature engineering | 3–4 | 2–3 days | None |
| P3 | Derive 10-min precipitation rate from weather data for weather_rain feature | 3–4 | 1–2 days | None |
| P4 | Add equipment flow_rate_lph to Field model for irrigation volume (liters) calculation | 3–4 | 1–2 days | None |
| P5 | Consider TimescaleDB for time-series scaling if data volume grows | 5–6 | 1 week | None |
| P6 | Add MQTT ingestion if IoT device integration required | 5–6 | 1–2 days | None |
| P7 | Add model registry for versioning beyond metadata timestamp | 5–6 | 2–3 days | None |

### Verified Functionality vs. Unverified Claims

**VERIFIED (code + tests + documentation):**
- REST sensor ingestion with validation, normalization, duplicate prevention
- Farm/field/sensor CRUD with ownership enforcement
- Data cleaning (F→C, in→mm, fraction→percent) and quality tracking
- PostgreSQL relational database with Alembic migrations
- Weather integration code (blocked by missing API keys)
- HistGradientBoosting classifier + regressor trained, saved, with metadata
- Model evaluation: chronological purged splits, baselines, per-zone, LOZO, feature importance
- FastAPI ML-serving endpoints with rule-based fallback
- Schedule optimizer with time slots, allowed windows, conflict detection, rainfall deferral
- Alert engine with deduplication and resolution tracking (Phase 2)
- All 94 backend tests pass

**CODE EXISTS BUT NOT OPERATIONAL:**
- MLflow experiment tracking (imported in train.py but package not installed; no mlruns; no runs recorded)

**MISSING (not implemented anywhere):**
- MQTT ingestion
- TimescaleDB/InfluxDB
- LSTM model training
- Crop growth stage feature
- Irrigation volume (liters) calculation — no flow rate stored
- MLflow experiments/runs recorded on disk

---

## Conclusion

FarmVeda Weeks 1–4 implementation is **substantially complete** with the following caveats:

1. **Weather integration** is code-complete but **blocked** by missing API keys (`WEATHER_PROVIDER=disabled`, empty keys in `backend/.env`). Live weather cannot be verified without credentials.

2. **MLflow tracking** is code-integrated in `backend/ml/irrigation/train.py` but **not operational** — the mlflow package is not installed (PyPI HTTPS blocked), no `mlruns/` directory exists, and no experiments or runs have been recorded.

3. **LSTM model training** is **missing** — no LSTM code or artifacts exist.

4. **Random Forest** is trained as a candidate but **not exported** as a production artifact (Ridge selected for 24h moisture model; HistGB for 15-feature irrigation model).

5. **Crop growth stage** feature is **missing** from the Field model and feature set.

6. **Irrigation volume** prediction is **partial** — regressor outputs minutes but no liters conversion (no flow rate stored in database).

7. **No MQTT** and **no TimescaleDB/InfluxDB** — REST-only ingestion with standard PostgreSQL/SQLite (documented architectural decisions).

All 94 backend tests pass. The system operates in advisory-only mode with no physical pump automation.
