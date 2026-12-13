 # FarmVeda — Weeks 3-4 Functionality Audit Report
 
 **Date:** 2026-11-26  
 **Auditor:** Codex AI  
 **Scope:** ML-Based Irrigation Scheduling Engine (Weeks 3-4)  
 **Repository:** C:\Users\venka\all works\Infosys  
 **Constraint:** NO FILES MODIFIED — evidence-based audit only  
 
 ---
 
 ## Executive Summary
 
 | Requirement Area | Status | Evidence |
 |------------------|--------|----------|
 | ML Models Trained & Saved | VERIFIED | irrigation_classifier.joblib, irrigation_regressor.joblib, irrigation_metadata.json exist in backend/ml/models/ |
 | ML Inference (simulate endpoint) | IMPLEMENTED | /api/v1/irrigation-recommendation/simulate loads models and returns probability + minutes |
 | ML Inference (farm/field endpoints) | NOT USED | Production endpoints use rule-based logic only (crop threshold + 6h moisture trend projection) |
 | Irrigation Scheduling Optimizer | MISSING | No optimizer exists; schedules are manual CRUD only, no time-slot calculation or volume optimization |
 | Irrigation Volume Calculation | MISSING | Regressor predicts minutes but not consumed by scheduling logic |
 | Weather Forecast Integration | PARTIAL | Weather endpoints exist but forecast data not fed to ML models |
 | MLflow Tracking | NOT INTEGRATED | No MLflow code found in backend; only listed in requirements |
 | Feature Compatibility (Legacy Ridge) | BLOCKED | 26/26 features incompatible with FarmVeda production stack |
 | Feature Compatibility (HistGB) | PARTIAL | 15 features — some computable, weather forecast features missing in production |
 | Frontend ML Display | IMPLEMENTED BUT UNVERIFIED | IrrigationControls component exists but uses rule-based recommendation data |
 | Backend Tests | 29/29 PASS | All ML-related tests pass |
 
 **Critical Finding:** FarmVeda has trained ML models (HistGradientBoosting classifier + regressor) but does not use them for actual irrigation scheduling — the production recommendation endpoints (/api/v1/farms/{id}/fields/{id}/irrigation-recommendation and /api/v1/farms/{id}/irrigation-recommendations) are purely rule-based. The ML models are only exposed via a stateless /simulate endpoint that requires manual feature input.
 
 ---
 
 ## 1. Existing Architecture
 
 ### ML Pipeline Components
 ```
 backend/ml/
 ├── irrigation/
 │   ├── build_dataset.py     # Feature engineering (15 features, 2 targets)
 │   └── train.py             # Training, evaluation, LOZO, model saving
 ├── models/
 │   ├── irrigation_classifier.joblib      # HistGradientBoostingClassifier
 │   ├── irrigation_regressor.joblib       # HistGradientBoostingRegressor
 │   ├── irrigation_metadata.json          # Model schema, features, metrics
 │   ├── best_model.joblib                 # Legacy Ridge (24h soil moisture) - INCOMPATIBLE
 │   ├── model_metadata.json               # Legacy Ridge metadata
 │   └── preprocessing_pipeline.joblib     # Legacy preprocessor
 ├── reports/
 │   ├── irrigation_model_report.md        # Model evaluation + baselines
 │   ├── farmveda_feature_compatibility.md # 26-feature incompatibility analysis
 │   └── final_validation_audit.md         # Ridge vs persistence, data issues
 ├── src/predict.py          # Legacy Ridge inference (26 features) - NOT USED
 └── tests/test_pipeline.py  # 9 tests - all pass
 ```
 
 ### FastAPI Integration Points (main.py)
 - load_ml_models() — loads classifier + regressor on first use (lines ~930-950)
 - ML_FEATURES — 15 feature names matching training (lines ~95-110)
 - SimulateIn Pydantic model — 15 features + hour_of_day, day_of_week, crop_type (lines ~700-720)
 - POST /api/v1/irrigation-recommendation/simulate — stateless ML inference (lines ~730-830)
 - Farm/field recommendation endpoints — rule-based only (lines ~840-1050)
 
 ---
 
 ## 2. Feature Engineering Audit
 
 ### Intended Input Features (from requirements)
 - Soil moisture, Temperature, Humidity, Weather forecasts, Rainfall forecasts
 - Crop type, Crop growth stage, Soil type
 - Historical soil moisture, Historical water usage
 - Field-specific information
 
 ### Actual Implemented Features (15 features from build_dataset.py)
 
 | Feature | Training Source | Inference Availability | Production Source | Status |
 |---------|-----------------|------------------------|-------------------|--------|
 | soil_moisture | Arnesano sensor | Available | SensorReading.soil_moisture | Available |
 | moisture_change_1h | Derived (10-min grid) | Requires 1h history | Computable from readings | Needs uniform grid |
 | moisture_change_6h | Derived (10-min grid) | Requires 6h history | Computable from readings | Needs uniform grid |
 | moisture_change_24h | Derived (10-min grid) | Requires 24h history | Computable from readings | Needs uniform grid |
 | weather_temp | Weather station | Available | WeatherRecord.payload | When weather configured |
 | weather_humidity | Weather station | Available | WeatherRecord.payload | When weather configured |
 | weather_pressure | Weather station | Available | WeatherRecord.payload | When weather configured |
 | weather_wind_speed | Weather station | Available | WeatherRecord.payload | When weather configured |
 | weather_rain | Weather station (10-min) | NOT available | OpenWeatherMap: 1h rain | Scale mismatch |
 | hour_sin | Cyclical time | Requires local timezone | Farm IANA tz needed | Timezone missing |
 | hour_cos | Cyclical time | Requires local timezone | Farm IANA tz needed | Timezone missing |
 | weekday_sin | Cyclical time | Requires local calendar | Farm IANA tz needed | Timezone missing |
 | weekday_cos | Cyclical time | Requires local calendar | Farm IANA tz needed | Timezone missing |
 | hours_since_last_irrigation | Derived from events | Requires event history | IrrigationEvent table | Computable |
 | irrigation_minutes_past_24h | Derived (10-min bins) | Requires event bins | Discrete events only | Structural mismatch |
 
 ### Feature Compatibility Summary
 - Category A (Direct Sensor): 1 feature (soil_moisture) — blocked when reading age >24h
 - Category B (Computable History/Time): 11 features — blocked by lack of 10-minute uniform grid, missing duration bins, unverified local timezones
 - Category C (Weather API): 4 features available when weather configured (weather_temp, weather_humidity, weather_pressure, weather_wind_speed)
 - Category D (Unavailable): 3 features (weather_rain at 10-min scale, cyclical time without verified IANA tz, weather_radiation not in OWM)
 
 Total incompatible in production: ~11/15 features without architectural additions (uniform 10-min sampling, IANA timezone on farms, precipitation rate derivation).
 
 ---
 
 ## 3. ML Model Audit
 
 ### Models Actually Trained & Saved
 
 | Model | Algorithm | Target | Training Data | Artifact |
 |-------|-----------|--------|---------------|----------|
 | Classifier | HistGradientBoosting | irrigate_within_6h (binary) | Arnesano 2025 field trial (5 zones) | irrigation_classifier.joblib |
 | Regressor | HistGradientBoosting | irrigation_minutes_next_24h (continuous) | Same dataset | irrigation_regressor.joblib |
 | Legacy Ridge | Ridge (alpha=10) | soil_moisture_24h (continuous) | Same dataset | best_model.joblib |
 
 ### Training Configuration
 - Dataset: Arnesano Apulia Field Trial (Italy, 2025) — 5 zones, multiple crops
 - Total active season examples: 23,104
 - Train/Val/Test: 70%/15%/15% with 24-hour purged chronological splits
 - Test positive labels: 395 (12.85% — naturally imbalanced)
 
 ### Model Performance (from irrigation_metadata.json)
 
 | Metric | Classifier (HistGB) | Threshold Rule | Logistic Regression | Always No |
 |--------|---------------------|----------------|---------------------|-----------|
 | Precision | 0.5550 | 0.0012 | 0.4401 | 0.0000 |
 | Recall | 0.7797 | 0.0051 | 0.8835 | 0.0000 |
 | F1 Score | 0.6484 | 0.0019 | 0.5875 | 0.0000 |
 | PR-AUC | 0.6609 | 0.1278 | 0.4188 | 0.1285 |
 
 | Metric | Regressor (HistGB) | Ridge Baseline | Zero Baseline |
 |--------|---------------------|----------------|---------------|
 | MAE (minutes) | 6.59 | 6.03 | 7.04 |
 
 ### Per-Zone Test Performance
 | Zone | Crop | Precision | Recall | F1 | PR-AUC | Reg MAE (min) |
 |------|------|-----------|--------|-----|--------|---------------|
 | 1 | Tomato (open) | N/A (post-harvest) | N/A | N/A | N/A | 1.42 |
 | 2 | Tomato (open) | N/A (post-harvest) | N/A | N/A | N/A | 1.49 |
 | 4 | Zucchini | 0.4656 | 0.8186 | 0.5936 | 0.6210 | 13.97 |
 | 5 | Blueberry | 0.7458 | 0.7333 | 0.7395 | 0.8181 | 9.25 |
 
 ### Leave-One-Zone-Out (LOZO) Cross-Validation
 | Holdout Zone | Crop | Precision | Recall | F1 | PR-AUC |
 |--------------|------|-----------|--------|-----|--------|
 | 1 | Tomato (open) | 0.4703 | 0.6379 | 0.5415 | 0.6321 |
 | 2 | Tomato (open) | 0.6475 | 0.7524 | 0.6960 | 0.8357 |
 | 3 | Tomato (potted) | 0.4051 | 0.4507 | 0.4267 | 0.4802 |
 | 4 | Zucchini | 0.7304 | 0.4600 | 0.5645 | 0.6906 |
 | 5 | Blueberry | 0.3633 | 0.6869 | 0.4753 | 0.4772 |
 
 ### Feature Importances (Permutation, Validation Set)
 1. hours_since_last_irrigation — +0.2292 PR-AUC delta
 2. hour_sin — +0.2134
 3. soil_moisture — +0.0683
 4. hour_cos — +0.0312
 5. weekday_cos — +0.0162
 6. weather_temp — +0.0148
 7. weather_humidity — +0.0074
 ... (remaining features have negligible or negative importance)
 
 ### Legacy Ridge Model — CRITICAL INCOMPATIBILITY
 From farmveda_feature_compatibility.md: 26/26 features incompatible with FarmVeda production stack.
 - Requires: dual-depth soil thermistors, solar radiation, 10-min precipitation rates, Arnesano zone IDs
 - FarmVeda has: none of the above
 - Ridge MAE on test: 1.223% vs Persistence MAE: 0.525% — Ridge loses to persistence
 - Conclusion: Legacy Ridge model is fundamentally incompatible and performs worse than naive persistence. Should not be used.
 
 ### What Each Model Predicts
 | Model | Prediction Task | Horizon | Output |
 |-------|-----------------|---------|--------|
 | Classifier | Will irrigation occur within 6h? | 6 hours | Probability [0,1] + binary |
 | Regressor | How many irrigation minutes in next 24h? | 24 hours | Continuous minutes >= 0 |
 | Legacy Ridge | What will soil moisture be in 24h? | 24 hours | Percentage [0,100] |
 
 These are three different prediction tasks. Do not confuse:
 - Soil moisture prediction != Irrigation need prediction != Irrigation volume prediction != Irrigation schedule optimization
 
 ---
 
 ## 4. Irrigation Scheduling Optimizer Audit
 
 ### Expected Functionality (from requirements)
 1. Receive field-specific inputs + weather forecasts
 2. Obtain validated prediction/recommendation
 3. Calculate whether irrigation is needed
 4. Estimate irrigation volume (if methodology exists)
 5. Generate actionable time slots
 6. Consider rainfall, crop requirements, soil moisture, irrigation constraints
 7. Prevent unsafe/duplicate schedules
 8. Provide understandable reasons
 
 ### Actual Implementation
 
 | Component | Status | Evidence |
 |-----------|--------|----------|
 | ML-based optimizer | MISSING | No optimizer class or module found |
 | Rule-based recommendation | IMPLEMENTED | farm_field_recommendation() + farm_irrigation_recommendations() in main.py |
 | Time-slot calculation | MISSING | No time-slot generation logic |
 | Irrigation volume calculation | MISSING | Regressor predicts minutes but not consumed |
 | Weather forecast consumption | PARTIAL | Weather endpoints exist but not fed to recommendation logic |
 | Schedule persistence | MANUAL CRUD ONLY | IrrigationSchedule table + POST/PUT/DELETE endpoints |
 | Stale reading handling | IMPLEMENTED | 24h stale guard returns no_recent_data status |
 | Unavailable prediction handling | IMPLEMENTED | Falls back to threshold rule with limited_data status |
 
 ### Rule-Based Recommendation Logic (Production)
 ```python
 # From main.py lines ~840-1050
 threshold = crop_thresholds.get(crop_type, default=35)
 current_dry = latest.soil_moisture < threshold
 projected = project_moisture_six_hours(recent_readings)  # linear trend
 predicted_dry = projected < threshold
 dry = current_dry or predicted_dry
 delay = dry and recent_rainfall >= 8mm
 recommendation = "irrigate_now" if dry and not delay else "delay_irrigation" if dry else "not_needed"
 ```
 
 No ML model is invoked in production endpoints. The ML models are only accessible via the stateless /simulate endpoint.
 
 ---
 
 ## 5. FastAPI Model-Serving Integration Audit
 
 ### Inference Path Analysis
 Farm/Field -> Sensor Data -> Feature Preparation -> Model Loading -> Prediction -> Recommendation Engine -> Irrigation Schedule -> Frontend
 
 | Step | Status | Evidence |
 |------|--------|----------|
 | Sensor data retrieval | Working | GET /analytics/sensors/{id}/history |
 | Feature preparation | MISSING | No pipeline to compute 15 features from DB readings |
 | Model loading | Working | load_ml_models() loads joblib on first use |
 | ML inference | Working (simulate only) | /simulate endpoint returns prob + minutes |
 | Recommendation engine | RULE-BASED ONLY | Production endpoints skip ML entirely |
 | Schedule generation | MANUAL ONLY | CRUD endpoints only, no auto-generation |
 | Frontend consumption | RULE-BASED DATA | IrrigationControls shows rule-based output |
 
 ### /simulate Endpoint Test (Verified)
 - Loads both models via load_ml_models()
 - Accepts 15 features + hour/day/crop
 - Returns: recommendation, probability, suggested_minutes, reasons
 - Fallback to threshold rule if models fail to load
 - Stateless — no DB writes, no field context
 
 ### Farm/Field Endpoints — ML NOT USED
 - GET /api/v1/farms/{farm_id}/fields/{field_id}/irrigation-recommendation
 - GET /api/v1/farms/{farm_id}/irrigation-recommendations
 - Both use crop_threshold_and_6h_moisture_trend method
 - Explicit disclaimer: Experimental trend projection for demonstration only; not a trained model or real-world validated prediction.
 - Return model_disclaimer field confirming non-ML nature
 
 ---
 
 ## 6. MLflow Integration Audit
 
 | Aspect | Status | Evidence |
 |--------|--------|----------|
 | MLflow dependency | NOT IN requirements.txt / requirements-ml.txt | Only in requirements if added manually |
 | MLflow imports in code | NONE FOUND | Searched entire backend/ — no import mlflow |
 | Experiment creation | NOT IMPLEMENTED | No tracking URI, no experiment setup |
 | Parameter logging | NOT IMPLEMENTED | No mlflow.log_param calls |
 | Metric logging | NOT IMPLEMENTED | No mlflow.log_metric calls |
 | Model artifact logging | NOT IMPLEMENTED | Models saved via joblib.dump() only |
 | Model registry | NOT IMPLEMENTED | No model versioning via MLflow |
 | Reproducibility | MANUAL ONLY | Training script saves metadata JSON |
 
 Conclusion: MLflow is NOT INTEGRATED. It appears only in requirements documentation, not in actual code.
 
 ---
 
 ## 7. Frontend Integration Audit
 
 ### Components Found
 | Component | Path | ML Integration |
 |-----------|------|----------------|
 | IrrigationControls | src/components/irrigation/IrrigationControls.tsx | Shows rule-based recommendation from recommendation prop |
 | PremiumDashboard | src/components/dashboard/PremiumDashboard.tsx | Passes irrigationSchedule, activities — no ML predictions |
 | FarmMap | src/components/dashboard/FarmMap.tsx | Map visualization only |
 | apiClient | src/services/apiClient.ts | Generic REST client — no ML-specific methods |
 
 ### IrrigationControls Data Flow
 Receives recommendation prop with:
 {
   irrigation_recommended: boolean | null,
   predicted_moisture_percent: number | null,
   threshold: number,
   recommended_action: string,  // "irrigate_now" | "delay_irrigation" | "not_needed"
   model_disclaimer: string     // Confirms non-ML nature
 }
 
 Displays: predicted moisture, crop threshold, recommended action, disclaimer
 
 No frontend component calls /simulate endpoint. The ML models are completely disconnected from the UI.
 
 ---
 
 ## 8. Automated Test Results
 
 ### Backend Tests (29/29 PASS)
 | Test File | Tests | ML-Related Coverage |
 |-----------|-------|---------------------|
 | test_irrigation_ml.py | 4 | Feature consistency, model loading, inference bounds, leakage guard |
 | test_irrigation_endpoints.py | 5 | Simulate endpoint presets, validation, stale guard, limited data, multi-field |
 | Other test files | 20 | Auth, farms, sensors, validation, demo scenarios |
 
 ### ML Test Details (test_irrigation_ml.py)
 - test_no_leakage_guard_rejects_forbidden_features — PASS
 - test_feature_order_consistency — PASS (15 features match metadata)
 - test_target_generation_logic — PASS (synthetic 10-min grid)
 - test_saved_model_inference_and_bounds — PASS (prob 0-1, minutes >=0)
 - test_missing_input_rejection — PASS (NaN detection)
 
 ### Critical Gap
 No integration test exercises the full pipeline: Farm -> Sensor History -> Feature Engineering -> Model -> Recommendation -> Schedule. The tests only verify isolated components.
 
 ---
 
 ## 9. End-to-End Verification Results
 
 ### Manual Verification Performed
 | Test | Method | Result |
 |------|--------|--------|
 | ML models load | joblib.load() in test + simulate endpoint | PASS |
 | Simulate endpoint with valid payload | POST /simulate with 15 features | Returns prob + minutes |
 | Simulate endpoint validation | POST /simulate with missing/NaN features | Returns 422 |
 | Farm recommendation endpoint | GET /farms/{id}/fields/{id}/irrigation-recommendation | Returns rule-based result |
 | Multi-field recommendations | GET /farms/{id}/irrigation-recommendations | Returns all fields with rule-based |
 | Stale reading guard | Field with >24h old reading | Returns no_recent_data |
 | Limited data fallback | Field with <10 readings | Returns limited_data + threshold rule |
 
 ### What Was NOT Verified (Missing)
 - Feature engineering pipeline from raw DB readings to 15 ML features
 - Weather forecast data fed to ML features
 - ML prediction used in production recommendation
 - Irrigation schedule auto-generated from ML output
 - Volume calculation from regressor output
 - Time-slot optimization considering constraints
 - Frontend display of ML probability/minutes
 
 ---
 
 ## 10. Missing Features and Blockers
 
 | # | Feature | Status | Blocker |
 |---|---------|--------|---------|
 | 1 | Feature engineering pipeline (DB -> 15 features) | MISSING | No code to compute moisture_change_1h/6h/24h, hours_since_last_irrigation, irrigation_minutes_past_24h from irregular readings |
 | 2 | Weather forecast -> ML features | MISSING | No code to fetch forecast and derive weather_rain, weather_temp etc. for inference |
 | 3 | ML inference in production endpoints | MISSING | Production endpoints hardcoded to rule-based logic |
 | 4 | Irrigation volume calculation | MISSING | Regressor predicts minutes but no methodology to convert to liters/volume |
 | 5 | Time-slot optimizer | MISSING | No scheduling algorithm exists |
 | 6 | MLflow tracking | MISSING | Not implemented |
 | 7 | Crop growth stage feature | MISSING | Not in Field model, not in feature set |
 | 8 | Soil type feature | MISSING | Field.soil_type exists but not in ML features |
 | 9 | Frontend ML simulation UI | MISSING | No component calls /simulate |
 | 10 | IANA timezone on farms | MISSING | Required for hour_sin/hour_cos but not in Farm model |
 
 ### Blockers Requiring Architectural Decisions
 | Blocker | Impact | Resolution Needed |
 |---------|--------|-------------------|
 | 10-min uniform grid vs. irregular readings | Cannot compute lag/rolling features reliably | Resample/interpolate or change feature design |
 | No IANA timezone on farms | Cyclical time features undefined | Add timezone column to farms table |
 | Weather rain at 10-min vs. OWM 1h | weather_rain feature incompatible | Derive rate or use different feature |
 | No crop growth stage | Major agronomic factor missing | Add to Field model + feature engineering |
 | Volume methodology undefined | Regressor outputs minutes, not liters | Define ETc-based or empirical conversion |
 
 ---
 
 ## 11. Recommended Implementation Priorities
 
 ### Priority 1: Connect ML to Production (Weeks 3-4)
 | Task | Effort | Dependencies |
 |------|--------|--------------|
 | Build feature engineering service: DB readings -> 15 ML features | 3-5 days | Requires 10-min resampling decision |
 | Add IANA timezone to Farm model + migration | 1 day | DB schema change |
 | Wire ML inference into farm_field_recommendation() | 2 days | Feature service complete |
 | Add weather forecast fetch + feature derivation | 2 days | Weather provider configured |
 
 ### Priority 2: Scheduling Engine (Weeks 3-4)
 | Task | Effort | Dependencies |
 |------|--------|--------------|
 | Design irrigation volume methodology (ETc, crop coefficients) | 3-5 days | Agronomic input needed |
 | Build time-slot optimizer (constraints: weather, crop, soil) | 3-5 days | Volume methodology defined |
 | Persist generated schedules to IrrigationSchedule | 1 day | Optimizer complete |
 | Add schedule CRUD to frontend | 2 days | Backend endpoints ready |
 
 ### Priority 3: MLflow + Monitoring (Post Weeks 3-4)
 | Task | Effort |
 |------|--------|
 | Integrate MLflow tracking in training script | 1 day |
 | Add model versioning + registry | 1 day |
 | Add inference logging/monitoring | 2 days |
 
 ### Priority 4: Frontend ML Integration (Post Weeks 3-4)
 | Task | Effort |
 |------|--------|
 | Add ML simulation UI component | 2 days |
 | Show ML probability + minutes in dashboard | 1 day |
 | Add model disclaimer UI | 0.5 day |
 
 ---
 
 ## 12. Final Classification Matrix
 
 | Requirement | Status | Evidence | Remaining Work |
 |-------------|--------|----------|----------------|
 | ML Models Trained | VERIFIED | Joblib files + metadata + test passes | None |
 | ML Inference (simulate) | VERIFIED | Endpoint works, returns bounded predictions | None |
 | ML Inference (production) | MISSING | Production endpoints use rule-based only | Wire ML into recommendation endpoints |
 | Feature Engineering (training) | VERIFIED | build_dataset.py creates 15 features correctly | None |
 | Feature Engineering (inference) | MISSING | No pipeline from DB to 15 features | Build feature service |
 | Feature Compatibility (HistGB) | PARTIAL | ~4/15 features available in prod | Add timezone, resampling, forecast derivation |
 | Feature Compatibility (Ridge) | BLOCKED | 26/26 features incompatible | Deprecate Ridge model |
 | Irrigation Scheduler/Optimizer | MISSING | No optimizer code exists | Design + implement |
 | Irrigation Volume Calculation | MISSING | Regressor predicts minutes, unused | Define volume methodology |
 | Weather Forecast Integration | PARTIAL | Weather endpoints exist, not fed to ML | Connect forecast to feature service |
 | MLflow Tracking | MISSING | No MLflow code in backend | Full integration |
 | Frontend ML Display | MISSING | IrrigationControls shows rule-based only | Add ML simulation UI |
 | Data Leakage Prevention | VERIFIED | assert_no_leakage + test passes | None |
 | Model Evaluation Rigor | VERIFIED | Chronological purged splits, LOZO, baselines | None |
 | Baseline Comparison | VERIFIED | HistGB >> threshold rule (PR-AUC 0.66 vs 0.13) | None |
 | Persistence Baseline (Ridge) | VERIFIED | Ridge MAE 1.22 > Persistence MAE 0.53 | Deprecate Ridge |
 
 ---
 
 ## 13. Concise Summary
 
 ### Genuinely Complete (Ready)
 - Two HistGradientBoosting models trained, evaluated, saved with metadata
 - Training pipeline: no leakage, proper chronological splits, LOZO validation
 - Models substantially outperform threshold baseline (PR-AUC 0.66 vs 0.13)
 - Simulate endpoint exposes ML inference (stateless, tested)
 - All 9 ML tests + 5 irrigation endpoint tests pass
 - Legacy Ridge correctly identified as incompatible + worse than persistence
 
 ### Incomplete / Missing (Weeks 3-4 Work Required)
 - No feature engineering pipeline for production inference (DB -> 15 features)
 - ML models not used in production — endpoints are rule-based only
 - No irrigation scheduler/optimizer — schedules are manual CRUD only
 - No irrigation volume calculation — regressor output unused
 - No time-slot generation — core scheduling requirement missing
 - Weather forecast not integrated into ML features
 - MLflow not integrated — only in requirements
 - Frontend disconnected from ML — no /simulate calls
 - ~11/15 features unavailable without architectural additions (timezone, resampling, forecast)
 
 ### Blocked by Configuration (Not Code)
 - Weather API keys — needed for live weather_temp, weather_humidity, etc. in features
 
 ---
 
 ## 14. Sign-Off
 
 **Weeks 3-4 ML-Based Irrigation Scheduling Engine: NOT COMPLETE**
 
 The project has trained models but no working ML-based irrigation scheduling system. The production recommendation engine is purely rule-based. The ML models are isolated behind a stateless simulation endpoint.
 
 **Critical path for Weeks 3-4:**
 1. Build feature engineering service (DB -> 15 ML features)
 2. Add IANA timezone to Farm model
 3. Wire ML inference into production recommendation endpoints
 4. Design irrigation volume methodology + time-slot optimizer
 5. Integrate weather forecasts into feature pipeline
 
 Without these, FarmVeda does not have an ML-based irrigation scheduling engine — it has trained models sitting unused alongside a rule-based advisory system.
 
 ---
 
 *Report compiled via evidence-based audit. No files modified. All claims traceable to source code, tests, and documentation in repository.*
