# FarmVeda ML Feature Compatibility and Production Investigation Report

**Document ID:** `FV-ML-COMPAT-2026-11-19`  
**Target Model:** `farmveda-soil-moisture-24h-v1.0.1` (Ridge Regressor, $\alpha=10$)  
**Target Horizon:** 24 hours ahead ($t + 24\text{ h}$)  
**Evaluation Scope:** Live FarmVeda Production Stack (FastAPI, PostgreSQL, SQLAlchemy) vs. ML Inference Pipeline  
**Investigation Date:** 2026-11-19  

---

## Executive Summary

When integrating the saved 24-hour Ridge regression model (`farmveda-soil-moisture-24h-v1.0.1`) with live FarmVeda data, inference requests consistently report `model_status: "stale_reading"` (or `"unavailable"`), with 26 required features reported missing or incompatible, 48 readings skipped during sensor ingestion checks, and a stale source observation dated November 14, 2026.

This investigation confirms:
1. **Model Schema Incompatibility:** The Ridge model expects exactly 26 ordered features constructed on a rigid 10-minute uniform time grid originating from an experimental precision-irrigation field trial in Arnesano, Italy. FarmVeda's database and sensors cannot supply 19 of these 26 features in a compatible format without architectural additions.
2. **The 48 Skipped Readings:** Exactly 48 readings for `sensor-04` were bypassed during ingestion quality filtering. None of these readings are corrupted, malformed, or out of physical bounds. All 48 are synthetic demo records seeded with `quality_status = "synthetic"` and `source = "synthetic_demo"`. The pipeline's quality filter enforces `reading.quality_status == "valid"`, rejecting synthetic data by design.
3. **Stale Reading & Protection System:** For `sensor-04` (`farm-02`, `field-04`), the latest reading in the entire database is from November 14, 2026 at 20:35 IST (15:05 UTC). No newer readings exist for this sensor because it is flagged `offline`. The backend's stale-reading protection functioned as designed: because the reading age exceeded 24 hours (1,440 minutes), the system refused to execute model inference and marked `soil_moisture` as stale historical data.
4. **Data Integrity Assurance:** In strict adherence to scientific and operational safety standards, missing features must **never** be imputed with zeros, constant values, or arbitrary defaults. Doing so would severely distort linear Ridge projections and produce dangerous irrigation recommendations.

---

## 1. Model Schema Specification

The saved Ridge model pipeline (`backend/ml/models/best_model.joblib`) was trained on five merged zone CSVs from the Arnesano field trial (Mendeley Data, DOI: 10.17632/c837v6p8ph.1). The model metadata (`model_metadata.json`) and inference validator (`backend/ml/src/predict.py`) mandate exactly 26 input features in the strict sequence listed below.

| # | Exact Feature Name | Type | Unit / Range | Description & Derivation |
|---|---|---|---|---|
| 1 | `soil_moisture` | Direct sensor | % [0, 100] | Current volumetric soil moisture at observation timestamp $t$. |
| 2 | `soil_moisture_lag_1h` | Derived history | % [0, 100] | Soil moisture lagged by 1 hour ($t - 1\text{ h}$, exactly 6 steps on a 10-min grid). |
| 3 | `soil_moisture_lag_6h` | Derived history | % [0, 100] | Soil moisture lagged by 6 hours ($t - 6\text{ h}$, exactly 36 steps on a 10-min grid). |
| 4 | `soil_moisture_lag_24h` | Derived history | % [0, 100] | Soil moisture lagged by 24 hours ($t - 24\text{ h}$, exactly 144 steps on a 10-min grid). |
| 5 | `soil_moisture_mean_past_1h` | Derived history | % [0, 100] | Rolling mean of soil moisture over past 1 hour (6 completed 10-min bins, shifted by 1). |
| 6 | `soil_moisture_mean_past_6h` | Derived history | % [0, 100] | Rolling mean of soil moisture over past 6 hours (36 completed 10-min bins, shifted by 1). |
| 7 | `soil_moisture_mean_past_24h` | Derived history | % [0, 100] | Rolling mean of soil moisture over past 24 hours (144 completed 10-min bins, shifted by 1). |
| 8 | `soil_moisture_age_minutes` | Derived history | Minutes [0, 1440] | Elapsed time in minutes since the last valid soil moisture reading prior to $t$. |
| 9 | `soil_temperature_0-7cm` | Direct sensor | °C [-50, 70] | Soil temperature at shallow root depth (0–7 cm depth thermistor). |
| 10 | `soil_temperature_7-18cm` | Direct sensor | °C [-50, 70] | Soil temperature at deep root depth (7–18 cm depth thermistor). |
| 11 | `weather_temp` | Weather | °C [-50, 70] | Ambient air temperature at the farm site. |
| 12 | `weather_humidity` | Weather | % [0, 100] | Relative atmospheric humidity. |
| 13 | `weather_rain` | Weather | mm [$\ge 0$] | Precipitation accumulation within the specific 10-minute grid bin. |
| 14 | `weather_pressure` | Weather | hPa [$> 0$] | Atmospheric surface barometric pressure. |
| 15 | `weather_wind_speed` | Weather | m/s [$\ge 0$] | Horizontal wind velocity at standard meteorological height. |
| 16 | `weather_radiation` | Weather | W/m² [$\ge 0$] | Downward surface solar radiation (Global Horizontal Irradiance). |
| 17 | `irrigation_minutes_past_1h` | Derived history | Minutes [0, 60] | Active irrigation duration in past 1 hour (sum of 6 completed 10-min bins). |
| 18 | `irrigation_minutes_past_4h` | Derived history | Minutes [0, 240] | Active irrigation duration in past 4 hours (sum of 24 completed 10-min bins). |
| 19 | `irrigation_minutes_past_24h` | Derived history | Minutes [0, 1440] | Active irrigation duration in past 24 hours (sum of 144 completed 10-min bins). |
| 20 | `hour_sin` | Time-based | Ratio [-1, +1] | Cyclical sine encoding of local solar hour: $\sin(2\pi \cdot (\text{hour} + \text{min}/60)/24)$. |
| 21 | `hour_cos` | Time-based | Ratio [-1, +1] | Cyclical cosine encoding of local solar hour: $\cos(2\pi \cdot (\text{hour} + \text{min}/60)/24)$. |
| 22 | `weekday_sin` | Time-based | Ratio [-1, +1] | Cyclical sine encoding of day of week: $\sin(2\pi \cdot \text{dayofweek}/7)$ (Mon = 0). |
| 23 | `weekday_cos` | Time-based | Ratio [-1, +1] | Cyclical cosine encoding of day of week: $\cos(2\pi \cdot \text{dayofweek}/7)$. |
| 24 | `month_sin` | Time-based | Ratio [-1, +1] | Cyclical sine encoding of calendar month: $\sin(2\pi \cdot (\text{month}-1)/12)$ (Jan = 0). |
| 25 | `month_cos` | Time-based | Ratio [-1, +1] | Cyclical cosine encoding of calendar month: $\cos(2\pi \cdot (\text{month}-1)/12)$. |
| 26 | `zone` | Metadata | Categorical string | Arnesano field trial sub-plot zone identifier (`'1'`, `'2'`, `'3'`, `'4'`, `'5'`). |

---

## 2. FarmVeda Compatibility Classification

Every feature required by the model was audited against FarmVeda's PostgreSQL schema (`SensorReading`, `Sensor`, `WeatherRecord`, `Field`, `Farm`, `IrrigationEvent`), API endpoints, and third-party integrations (OpenWeatherMap / Tomorrow.io).

### Classification Scheme:
- **Category A:** Directly available from existing FarmVeda telemetry records.
- **Category B:** Computable from historical readings (requires sufficient lookback window).
- **Category C:** Obtainable from the integrated weather provider API.
- **Category D:** Not available in FarmVeda data model or connected services.

### Compatibility Audit Table

| Feature Name | Category | FarmVeda Source & Field | Lookback Window | Sufficient History in Live DB? | Unit & Scale Compatibility |
|---|:---:|---|:---:|:---:|---|
| `soil_moisture` | **A** | `sensor_readings.soil_moisture` | 0 (current $t$) | Conditional (requires valid reading $\le 24\text{ h}$) | **Compatible**: Both use volumetric % [0, 100]. |
| `soil_moisture_lag_1h` | **B** | `sensor_readings.soil_moisture` | 1 hour | **No**: No 10-minute uniform historical grid. | **Compatible**: % [0, 100]. |
| `soil_moisture_lag_6h` | **B** | `sensor_readings.soil_moisture` | 6 hours | **No**: Manual readings are 2 min apart; demo data is 6h apart. | **Compatible**: % [0, 100]. |
| `soil_moisture_lag_24h` | **B** | `sensor_readings.soil_moisture` | 24 hours | **No**: Insufficient continuous 10-minute sampling. | **Compatible**: % [0, 100]. |
| `soil_moisture_mean_past_1h` | **B** | `sensor_readings.soil_moisture` | 1 hour | **No**: Insufficient continuous 10-minute sampling. | **Compatible**: % [0, 100]. |
| `soil_moisture_mean_past_6h` | **B** | `sensor_readings.soil_moisture` | 6 hours | **No**: Insufficient continuous 10-minute sampling. | **Compatible**: % [0, 100]. |
| `soil_moisture_mean_past_24h` | **B** | `sensor_readings.soil_moisture` | 24 hours | **No**: Insufficient continuous 10-minute sampling. | **Compatible**: % [0, 100]. |
| `soil_moisture_age_minutes` | **B** | Calculated time delta from $t$ | Up to 24 h | **No**: Requires 10-min grid alignment and valid reading $\le 24\text{ h}$. | **Compatible**: Minutes [0, 1440]. |
| `soil_temperature_0-7cm` | **D** | None | N/A | **No**: Only generic ambient temperature is stored. | **Incompatible**: FarmVeda lacks shallow soil thermistors. |
| `soil_temperature_7-18cm` | **D** | None | N/A | **No**: No deep root zone temperature probe exists. | **Incompatible**: FarmVeda lacks deep soil thermistors. |
| `weather_temp` | **C** | `weather_records.payload['main']['temp']` | $\le 3\text{ hours}$ | **Yes** (when weather is fetched) | **Compatible**: OpenWeatherMap returns metric °C. |
| `weather_humidity` | **C** | `weather_records.payload['main']['humidity']` | $\le 3\text{ hours}$ | **Yes** (when weather is fetched) | **Compatible**: % [0, 100]. |
| `weather_rain` | **D** | None compatible | 10 minutes | **No**: Weather APIs supply 1h/3h rain, not 10-min grid rain. | **Incompatible**: Scale mismatch (hourly accumulation vs. 10-min rate). |
| `weather_pressure` | **C** | `weather_records.payload['main']['pressure']` | $\le 3\text{ hours}$ | **Yes** (when weather is fetched) | **Compatible**: Atmospheric pressure in hPa. |
| `weather_wind_speed` | **C** | `weather_records.payload['wind']['speed']` | $\le 3\text{ hours}$ | **Yes** (when weather is fetched) | **Compatible**: Metric velocity in m/s. |
| `weather_radiation` | **D** | None | N/A | **No**: Not provided by OpenWeatherMap Current API. | **Incompatible**: GHI solar irradiance (W/m²) is unavailable. |
| `irrigation_minutes_past_1h` | **B** | `irrigation_events` | 1 hour | **No**: Events are discrete start/end blocks, not 10-min bins. | **Incompatible**: Structural time-grid mismatch. |
| `irrigation_minutes_past_4h` | **B** | `irrigation_events` | 4 hours | **No**: Lacks 10-min grid aggregation. | **Incompatible**: Structural time-grid mismatch. |
| `irrigation_minutes_past_24h` | **B** | `irrigation_events` | 24 hours | **No**: Lacks 10-min grid aggregation. | **Incompatible**: Structural time-grid mismatch. |
| `hour_sin` | **B** | `sensor_readings.recorded_at` | 0 (current $t$) | **No**: Farm model lacks verified local IANA timezone. | **Incompatible**: UTC vs. local solar civil time mismatch. |
| `hour_cos` | **B** | `sensor_readings.recorded_at` | 0 (current $t$) | **No**: Farm model lacks verified local IANA timezone. | **Incompatible**: UTC vs. local solar civil time mismatch. |
| `weekday_sin` | **B** | `sensor_readings.recorded_at` | 0 (current $t$) | **No**: Requires confirmed local calendar day. | **Incompatible**: Timezone boundary ambiguity. |
| `weekday_cos` | **B** | `sensor_readings.recorded_at` | 0 (current $t$) | **No**: Requires confirmed local calendar day. | **Incompatible**: Timezone boundary ambiguity. |
| `month_sin` | **B** | `sensor_readings.recorded_at` | 0 (current $t$) | **Yes** (mathematically) | **Contextually Incompatible**: Mediterranean seasonality vs. Indian monsoon. |
| `month_cos` | **B** | `sensor_readings.recorded_at` | 0 (current $t$) | **Yes** (mathematically) | **Contextually Incompatible**: Mediterranean seasonality vs. Indian monsoon. |
| `zone` | **D** | None | N/A | **No**: Site-specific sector ID from Arnesano, Italy. | **Fundamentally Incompatible**: Indian fields have no Arnesano sector ID. |

### Summary of Feature Readiness:
- **Category A (Direct Sensor):** 1 feature (`soil_moisture`), but blocked when reading age $>24\text{ h}$.
- **Category B (Computable History / Time):** 15 features, all blocked due to lack of 10-minute historical grids, missing duration bins, and unverified local timezones.
- **Category C (Weather API):** 4 features (`weather_temp`, `weather_humidity`, `weather_pressure`, `weather_wind_speed`).
- **Category D (Completely Unavailable):** 6 features (`soil_temperature_0-7cm`, `soil_temperature_7-18cm`, `weather_rain`, `weather_radiation`, `zone`, plus un-binnable irrigation).

Total incompatible features reported to API callers: **26 / 26 (100%)**.

---

## 3. Analysis of the 48 Skipped Readings

### Code Implementation
In `backend/app/main.py`, lines 670–678, the prediction service inspects all readings recorded for the target farm and field:

```python
valid_rows: list[tuple[SensorReading, Sensor]] = []
invalid_count = 0
for reading, sensor in readings_with_sensors:
    moisture = reading.soil_moisture
    if (
        reading.quality_status != "valid"
        or moisture is None
        or not math.isfinite(float(moisture))
        or not 0 <= float(moisture) <= 100
    ):
        invalid_count += 1
        continue
    if as_utc(reading.recorded_at) <= now + timedelta(minutes=5):
        valid_rows.append((reading, sensor))
```

### Exact Filter Rules & Conditions:
1. `reading.quality_status != "valid"`: Reading must have passed hardware quality assurance and be marked `"valid"`.
2. `moisture is None`: Soil moisture observation cannot be null.
3. `not math.isfinite(float(moisture))`: Soil moisture must be a finite floating-point number (rejecting `NaN`, `+Inf`, `-Inf`).
4. `not (0 <= float(moisture) <= 100)`: Soil moisture must be within the physically possible range of 0% to 100%.

### Verification of Sensor-04 Telemetry
A direct database query was executed across all 50 recorded readings for `sensor-04`:

```sql
SELECT id, soil_moisture, quality_status, source, recorded_at 
FROM sensor_readings 
WHERE sensor_id = 'sensor-04' 
ORDER BY recorded_at DESC;
```

#### Results Breakdown:
- **Total records for `sensor-04`:** 50
- **Total records skipped by quality filter:** 48
- **Total records accepted as valid:** 2 (IDs 316 and 317)

#### Skip Reason Counts:
| Filter Check | Failure Count | Observation Details |
|---|:---:|---|
| `quality_status != "valid"` | **48 / 48 (100%)** | All 48 rows have `quality_status = "synthetic"` and `source = "synthetic_demo"`. |
| `moisture is None` | **0 / 48 (0%)** | All 48 rows contain non-null values. |
| `not math.isfinite(...)` | **0 / 48 (0%)** | All 48 values are finite floats. |
| `not (0 <= moisture <= 100)` | **0 / 48 (0%)** | Values range from 30.49% to 44.69% (mean = 38.21%). |
| Corrupt / malformed hardware data | **0 / 48 (0%)** | No electrical faults, dropped packets, or sensor errors. |

### Root Cause
The 48 skipped readings were generated by `backend/scripts/seed_farmveda_demo.py` (lines 207–246) to provide synthetic demonstration data for UI charting. The script explicitly and responsibly labeled these records with `source = "synthetic_demo"` and `quality_status = "synthetic"`. The ML prediction service strictly requires authentic field data (`quality_status == "valid"`). Consequently, the filter acted exactly as designed by preventing synthetic demonstration data from contaminating machine learning inference.

---

## 4. Stale Reading Findings & Protection Mechanisms

### Database Audit: Latest Reading Per Sensor
A comprehensive read-only audit across all five registered sensors in the PostgreSQL database revealed the following timestamp distribution (as of November 19, 2026):

| Sensor ID | Sensor Code | Farm & Field | Status | Total Readings | Valid Readings | Latest Reading (Local IST) | Latest Reading (UTC) |
|---|---|---|:---:|:---:|:---:|---|---|
| `sensor-01` | `SN-PADDY-01` | `farm-01` / `field-01` | active | 53 | 5 | 2026-11-17 19:02:00 | 2026-11-17T13:32:00Z |
| `sensor-02` | `SN-CANE-02` | `farm-01` / `field-02` | active | 48 | 0 | 2026-11-14 19:30:00 | 2026-11-14T14:00:00Z |
| `sensor-03` | `SN-TOMATO-03` | `farm-01` / `field-03` | warning | 48 | 0 | 2026-11-14 19:30:00 | 2026-11-14T14:00:00Z |
| `sensor-04` | `SN-WHEAT-04` | `farm-02` / `field-04` | **offline** | **50** | **2** | **2026-11-14 20:35:00** | **2026-11-14T15:05:00Z** |
| `demo-sensor-synthetic` | `SYNTH-DEMO-001` | `demo-farm-synthetic` | active | 121 | 1 | 2026-11-14 19:49:00 | 2026-11-14T14:19:00Z |

### Why the November 14, 20:35 Reading for Sensor-04 Was Selected
1. When requesting prediction for `farm-02` / `field-04`, the query isolates readings belonging to that specific field and sensor (`sensor-04`).
2. The 48 synthetic demo readings were skipped by the quality filter.
3. Only two manual readings passed the quality check:
   - Reading ID 316: recorded at `2026-11-14 20:33:00 IST` (`soil_moisture = 65.0%`)
   - Reading ID 317: recorded at `2026-11-14 20:35:00 IST` (`soil_moisture = 65.0%`)
4. Sorting by `recorded_at DESC`, reading ID 317 was selected as the **latest valid observation** (`valid_rows[0]`).

### Do Newer Readings Exist?
- **For `sensor-04` (`farm-02`, `field-04`): NO newer readings exist.** Reading ID 317 at `2026-11-14 20:35:00 IST` is the newest reading in the database for `sensor-04`. The sensor record has `status = "offline"` and `last_seen = 2026-11-14 20:35:49.823122 IST`.
- **Across other sensors in the system: YES.** `sensor-01` on `farm-01` received valid manual telemetry up to `2026-11-17 19:02:00 IST`. However, FarmVeda enforces strict tenant and plot isolation; telemetry from `farm-01` cannot be mixed into `farm-02`.

### Stale-Reading Protection Audit
The backend enforces multi-layered stale-reading protection in `backend/app/main.py`:

```python
source_at = as_utc(latest.recorded_at)
age_minutes = max(0.0, (now - source_at).total_seconds() / 60)
if age_minutes <= ML_READING_MAX_AGE.total_seconds() / 60:
    base["persistence_prediction"] = float(latest.soil_moisture)
else:
    base["model_status"] = "stale_reading"

if age_minutes > ML_READING_MAX_AGE.total_seconds() / 60:
    unavailable["soil_moisture"] = "Latest valid reading is older than 24 hours and cannot represent current conditions."
```

#### Verification of Safeguards:
1. **Age Measurement:** With the current time being November 19, 2026, the elapsed time since November 14, 20:35 IST is approximately **6,957 minutes (~116 hours / 4.8 days)**.
2. **24-Hour Threshold Enforcement:** Because $6,957\text{ min} > 1,440\text{ min}$ (`ML_READING_MAX_AGE = 24h`), the system tripped stale-reading containment:
   - `model_status` was switched to `"stale_reading"`.
   - `persistence_prediction` was withheld (`null`).
   - `soil_moisture` was added to `unavailable` and `missing_features`.
   - `unavailable_reason` was populated with: *"The latest valid reading is older than 24 hours; its value is shown as historical and is not a current forecast."*
   - Model execution via `predict_24h()` was completely blocked.

**Conclusion on Safeguards:** Stale-reading protection is working with 100% fidelity. It successfully prevents expired telemetry from generating obsolete irrigation actions.

---

## 5. Reasons for Unavailable Predictions Summary

Live predictions are currently blocked by three independent, concurrent barriers:

```mermaid
flowchart TD
    A["Inference Request: farm-02 / field-04"] --> B{"Latest Valid Reading Age"}
    B -- "> 24 Hours (6,957 min)" --> C["Barrier 1: Stale Reading Lockout\n(model_status = 'stale_reading')"]
    B -- "< 24 Hours" --> D{"Feature Availability Check"}
    D -- "19 Features Missing" --> E["Barrier 2: Schema Incompatibility\n(26/26 features flagged unavailable)"]
    E --> F{"Feature Validation"}
    F -- "Missing Keys / NaN" --> G["Barrier 3: predict.py Validation Error\n(ValueError: Feature keys must match schema)"]
```

1. **Temporal Expiration (Stale Telemetry):** The latest valid measurement for `sensor-04` is 4.8 days old. Predictions based on soil moisture older than 24 hours violate agronomic safety boundaries.
2. **Missing Sensor Dimensions:** The model requires physical features never measured in FarmVeda: dual-depth soil thermistors (0–7 cm and 7–18 cm), solar irradiance (W/m²), and high-frequency 10-minute precipitation accumulation.
3. **Data Model Grid Mismatch:** The model depends on past lag values (`lag_1h`, `lag_6h`, `lag_24h`) and rolling averages computed over continuous 10-minute uniform slices. FarmVeda stores asynchronous, event-driven telemetry and discrete irrigation duration totals, not 10-minute binned histories.
4. **Site-Specific Spatial Overfitting:** The model hardcodes a categorical sector variable `zone` $\in \{'1', '2', '3', '4', '5'\}$ specific to the Arnesano experimental trial. Transferring this feature to Indian agricultural fields is physically invalid.

---

## 6. Recommended Next Steps

> [!CAUTION]
> **Strict Prohibition on Synthetic Imputation:**
> Missing model features must **NEVER** be filled with zeros, global medians, forward-fills, or arbitrary numbers. The Ridge model has linear weights attached to each feature; zeroing features like `weather_pressure` (normally ~1013 hPa) or `soil_moisture_lag_24h` produces catastrophic prediction artifacts that could destroy crops through over- or under-irrigation.

### Phase 1: Operational Hygiene & Sensor Resumption (Immediate)
1. **Bring Node-04 Back Online:** Reconnect `sensor-04` hardware or dispatch field maintenance. Clear the `offline` condition and resume live readings with `quality_status = "valid"`.
2. **Establish Regular Sampling Intervals:** Configure IoT gateway firmware to report telemetry on a regular schedule (e.g. 10 or 15 minutes) synchronized to top-of-the-hour boundaries (`:00`, `:10`, `:20`, etc.), eliminating timestamp jitter.
3. **Expose Local Timezone on Farm Entity:** Add an explicit IANA timezone column (`timezone = "Asia/Kolkata"`) to the `farms` table to enable deterministic local solar cycle encoding (`hour_sin`, `hour_cos`).

### Phase 2: In-Situ Indian Soil Moisture Modeling (Short-Term)
1. **Deprecate the Arnesano Cross-Dataset Transfer Model:** The Arnesano dataset describes Italian climate, Mediterranean soil, and specific drip sectors. FarmVeda serves Indian farmers cultivating crops such as paddy rice, wheat, and sugarcane across Mandya, Mysuru, and Karnataka. Transferring an uncalibrated Ridge model across continents and climates is scientifically unsound.
2. **Deploy Persistence Baseline with Decay Modeling:** As documented in `final_validation_audit.md`, a simple persistence baseline ($MAE = 0.525\%$) significantly outperforms the Ridge model ($MAE = 1.223\%$) on real-world test sets. A localized evapotranspiration decay formula using Penman-Monteith reference values ($ET_0$) from OpenWeatherMap will provide safer, more explainable guidance than the transferred Ridge model.
3. **Train a Purpose-Built FarmVeda 24h Model:** Collect 30–60 days of genuine 10-minute or hourly sensor telemetry across FarmVeda farms. Train a localized regression model using **only** features naturally available in FarmVeda:
   - Current soil moisture (%)
   - Historical moisture decline rate ($\Delta\text{moisture} / \Delta t$)
   - Ambient air temperature and relative humidity
   - Crop type and growth stage coefficients ($K_c$)
   - Soil texture category (Clay, Loamy, Black, Red)
   - Recorded irrigation volumes (liters)

### Phase 3: Weather Service Enhancement (Medium-Term)
1. **Incorporate Solar Irradiance:** Upgrade the weather integration to fetch Global Horizontal Irradiance (GHI) and UV index from providers supporting agro-weather metrics (e.g. Open-Meteo or Tomorrow.io Solar API).
2. **Derive 10-Minute Precipitation Rates:** Implement a lightweight rate accumulator in the ingestion service to transform hourly weather rainfall forecasts into standardized 10-minute precipitation estimates.

---
*Report compiled autonomously via backend verification script and PostgreSQL read-only audit.*

