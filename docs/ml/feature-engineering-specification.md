# FarmVeda - Production ML Feature Engineering Specification

**Version:** 1.0  
**Date:** 2026-11-26  
**Models:** HistGradientBoosting Classifier (irrigate_within_6h) + Regressor (irrigation_minutes_next_24h)  
**Training Pipeline:** backend/ml/irrigation/build_dataset.py  
**Model Metadata:** backend/ml/models/irrigation_metadata.json

---

## 1. Feature Specification Table

| Feature | Training Definition | Unit | Production Source | Calculation | Missing-Data Policy |
|---------|---------------------|------|-------------------|-------------|---------------------|
| soil_moisture | Current volumetric soil moisture at observation timestamp t. Clipped to [0, 100]. Invalid values (>115 or <0) set to NaN. Zone 3 flatline (zero from 2025-07-23 08:10) set to NaN. | % [0, 100] | SensorReading.soil_moisture (latest valid reading <= 24h old) | Direct sensor value. Apply same cleaning: clip to 100, reject invalid, handle flatlines. | If latest valid reading > 24h old or no valid reading -> feature unavailable. Return unavailable_features with reason. |
| moisture_change_1h | soil_moisture(t) - m1 where m1 = nearest valid moisture in window [t-40min, t-80min] (nominal t-60min / 6 bins). Uses _nearest_valid_in_window with nominal_offset=6, min_offset=4, max_offset=8. | % (difference) | SensorReading.soil_moisture history | Query readings in [t-80min, t-40min]. Find nearest to t-60min by absolute time difference. Subtract from current. | If no valid reading in window -> feature unavailable. Do NOT interpolate or forward-fill. |
| moisture_change_6h | soil_moisture(t) - m6 where m6 = nearest valid moisture in window [t-5h, t-7h] (nominal t-6h / 36 bins). nominal_offset=36, min_offset=30, max_offset=42. | % (difference) | SensorReading.soil_moisture history | Query readings in [t-7h, t-5h]. Find nearest to t-6h by absolute time difference. Subtract from current. | If no valid reading in window -> feature unavailable. |
| moisture_change_24h | soil_moisture(t) - m24 where m24 = nearest valid moisture in window [t-22h, t-26h] (nominal t-24h / 144 bins). nominal_offset=144, min_offset=132, max_offset=156. | % (difference) | SensorReading.soil_moisture history | Query readings in [t-26h, t-22h]. Find nearest to t-24h by absolute time difference. Subtract from current. | If no valid reading in window -> feature unavailable. |
| weather_temp | Ambient air temperature from weather station at observation time. | C [-50, 70] | WeatherRecord.payload[main][temp] (OpenWeatherMap) or Tomorrow.io equivalent | Extract from latest cached weather record (<= 3h old). Convert Kelvin -> Celsius if needed. | If no cached weather <= 3h old and live fetch fails -> feature unavailable. Model tolerates NaN at inference (HistGB handles natively). |
| weather_humidity | Relative atmospheric humidity from weather station. | % [0, 100] | WeatherRecord.payload[main][humidity] | Extract from latest cached weather record (<= 3h old). | Same as weather_temp. |
| weather_pressure | Atmospheric surface barometric pressure. | hPa [>0] | WeatherRecord.payload[main][pressure] | Extract from latest cached weather record (<= 3h old). | Same as weather_temp. |
| weather_wind_speed | Horizontal wind velocity at standard meteorological height. | m/s [>=0] | WeatherRecord.payload[wind][speed] | Extract from latest cached weather record (<= 3h old). | Same as weather_temp. |
| weather_rain | Precipitation accumulation within the specific 10-minute grid bin. Training data: 10-min rain rate. | mm [>=0] | PROBLEMATIC - OpenWeatherMap provides 1h/3h rain, not 10-min bins. | Cannot be reliably calculated from available APIs. Training used 10-min grid rain; production has hourly forecasts only. | Feature unavailable. Report in unavailable_features. Do not approximate from hourly data. |
| hour_sin | sin(2pi * hour_local / 24) where hour_local = hour + minute/60 in farm's local IANA timezone. | Ratio [-1, +1] | SensorReading.recorded_at (UTC) + Farm IANA timezone | Convert UTC timestamp to farm local time using IANA tz. Compute sin(2pi * (hour + minute/60) / 24). | If farm timezone not set -> feature unavailable. Requires Alembic migration to add timezone column to farms table. |
| hour_cos | cos(2pi * hour_local / 24) in farm's local IANA timezone. | Ratio [-1, +1] | Same as hour_sin | cos(2pi * (hour + minute/60) / 24) in local time. | Same as hour_sin. |
| weekday_sin | sin(2pi * weekday_local / 7) where Monday=0, in farm's local calendar day. | Ratio [-1, +1] | Same as hour_sin | Convert UTC to local date. sin(2pi * weekday / 7). | Same as hour_sin. |
| weekday_cos | cos(2pi * weekday_local / 7) in farm's local calendar day. | Ratio [-1, +1] | Same as hour_sin | cos(2pi * weekday / 7) in local time. | Same as hour_sin. |
| hours_since_last_irrigation | Hours since last irrigation event strictly before t. Computed as (t - last_irr_ts).total_seconds() / 3600. Last irrigation timestamp forward-filled from irrigation_duration_minutes > 0. Capped at 168 hours (7 days). | Hours [0, 168] | IrrigationEvent table (start_at, duration_minutes) | Query events for field where start_at < t. Take most recent. Compute hours difference. Cap at 168. | If no irrigation events ever -> return 168 (capped max). If events exist but all in future (data error) -> unavailable. |
| irrigation_minutes_past_24h | Sum of irrigation_duration_minutes in past 24 hours (144 bins x 10min), strictly before t. Training: dur.shift(1).rolling(144, min_periods=144).sum() on 10-min grid. | Minutes [0, 1440] | IrrigationEvent table | Query events with start_at in [t-24h, t). Sum duration_minutes. Training uses 10-min bins; production uses discrete events. | If no events in window -> 0. If events table empty -> 0. |

---

## 2. Required Data Sources

### Database Tables / ORM Models
| Source | Fields Used | Notes |
|--------|-------------|-------|
| SensorReading | soil_moisture, recorded_at, quality_status, field_id, sensor_id | Only quality_status == valid readings. |
| IrrigationEvent | start_at, duration_minutes, field_id | Discrete events, not 10-min binned. |
| WeatherRecord | payload (JSON), observed_at, farm_id | Cached weather. Provider: OpenWeatherMap / Tomorrow.io. |
| Farm | id, latitude, longitude, timezone (NEW) | IANA timezone required for cyclical features. |
| Field | id, farm_id, crop_type | For crop-specific thresholds (not in ML features). |
| Sensor | id, field_id, status | Filter active sensors. |

### External Services
- OpenWeatherMap / Tomorrow.io - Current weather + forecast (for weather_temp, humidity, pressure, wind_speed). Rain at 10-min resolution NOT available.
- IANA Timezone Database - For validating farm timezone values (e.g., Asia/Kolkata, America/Los_Angeles).

---

## 3. Features Currently Unavailable in Production

| Feature | Reason | Mitigation |
|---------|--------|------------|
| weather_rain | Weather APIs provide 1h/3h precipitation, not 10-min bin rates. Training used 10-min grid. | Report as unavailable. Do not derive from hourly data (scale mismatch). HistGB handles NaN natively. |
| hour_sin, hour_cos, weekday_sin, weekday_cos | Farm model lacks IANA timezone column. | Add timezone column to farms table via Alembic migration. Default: Asia/Kolkata for existing Indian farms. |
| moisture_change_1h/6h/24h (partially) | Irregular sensor intervals; may lack readings in tolerance windows. | Implement _nearest_valid_in_window logic exactly as training. Return unavailable if window empty. |
| irrigation_minutes_past_24h (partially) | Training uses 10-min binned grid; production has discrete events. | Sum discrete event durations in [t-24h, t). Accept structural difference; document in spec. |

---

## 4. Training Pipeline Key Behaviors (Must Replicate)

1. No rigid lags - Uses nearest valid observation within tolerance window (+/-20min for 1h, +/-1h for 6h, +/-2h for 24h).
2. No interpolation/forward-fill for moisture lags - Only nearest valid within window.
3. Irrigation history - Uses shift(1) (strictly before t), then rolling sum over 144 bins (24h) on 10-min grid.
4. Hours since irrigation - Forward-fills last irrigation timestamp, computes hours difference, caps at 168h.
5. Cyclical time - Uses local solar time (hour + minute/60), not UTC. Requires IANA timezone.
6. Data cleaning - Soil moisture: clip to 100, reject outside [0, 115]. Zone 3 flatline handling (training-specific).
7. No imputation during training - Rows with any NaN feature or target are dropped.
8. Feature order - Must match ML_FEATURES list exactly (15 features, order per metadata).

---

## 5. Production Service Contract

### Input
- field_id (str)
- reference_time (datetime, timezone-aware, defaults to now UTC)

### Output (Structured)
{
    field_id: str,
    generated_at: datetime (UTC, ISO 8601),
    model_feature_version: 1.0.0,
    features: List[float],  # 15 values in exact ML_FEATURES order
    feature_order: List[str],  # ML_FEATURES list
    data_quality: {
        sensor_reading_age_minutes: float,
        weather_age_minutes: float,
        irrigation_history_span_hours: float,
        readings_in_1h_window: int,
        readings_in_6h_window: int,
        readings_in_24h_window: int,
    },
    is_complete: bool,  # True iff all 15 features available
    unavailable_features: List[{feature: str, reason: str}],
    warnings: List[str],
}

### Error Handling
- Never fabricate values.
- Never silently substitute defaults.
- Return is_complete=False with precise unavailable_features list.
- HistGB handles NaN natively; pass np.nan for unavailable weather features if model expects it.

---

## 6. Implementation Checklist

- [ ] Create backend/app/services/feature_engineering.py service module
- [ ] Add timezone column to Farm model + Alembic migration
- [ ] Implement _nearest_valid_in_window logic for moisture changes
- [ ] Implement irrigation history queries (discrete events -> minute sums)
- [ ] Implement weather feature extraction with staleness checks
- [ ] Implement cyclical time features with IANA timezone conversion
- [ ] Add data quality metadata to output
- [ ] Write comprehensive tests (12 scenarios per Task 7)
- [ ] Run existing backend test suite (29 tests must pass)
- [ ] Document in implementation report
