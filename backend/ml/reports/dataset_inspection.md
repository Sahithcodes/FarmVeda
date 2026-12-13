# Dataset inspection report

## Source and attribution

The supplied archive describes **Soil Moisture, Irrigation Actuator and Weather Dataset from a Multi-Sector Precision-Irrigation Field Trial (Arnesano, Apulia, Italy, 2025)**, version 1, CC BY 4.0. Its README's citation authors and DOI are placeholders, so they are not inferred here. The dataset listing is [Mendeley Data, DOI 10.17632/c837v6p8ph.1](https://data.mendeley.com/datasets/c837v6p8ph/1). Weather is derived from Open-Meteo historical ERA5 data.

The README, data dictionary, five merged zone tables, five preprocessed zone tables, relevant source code, and raw moisture/pH/EC tables were extracted to a temporary directory for inspection. The original ZIP is untouched; the temporary extraction is removed after report generation.

## Dataset documentation findings

- All CSV timestamps are naive local Europe/Rome timestamps; the published pipeline says no DST correction was applied.
- Each merged zone contains a complete 10-minute grid (33,259 rows, 2025-02-09 00:00 through 2025-09-27 23:00).
- Published preprocessed targets use 144 rows after cleaning, not necessarily timestamps exactly 24 hours apart. This pipeline rebuilds the label by exact `ts + 24 hours` matching on the merged 10-minute grid.
- Published preprocessed EC and pH values are not range-filtered; documented valid bands are EC 0–1000 µS/cm and pH 3–9.
- Published water-volume calculations use 1.1 L/min for all zones, while the documented Zone 5 nominal rate is 0.4 L/min. This pipeline excludes water-volume features and uses only lagged past valve duration.
- The supplied archive has no embedded CITATION.cff, LICENSE.txt, or file manifest despite the README describing these items; see README for citation metadata limits.

## Raw sensor value checks

| Sensor | Rows | Missing values | Invalid by documented band | Min | Max |
|---|---:|---:|---:|---:|---:|
| soil_moisture | 55,272 | 0 | 2,911 | -50.0 | 717.0 |
| ph | 147,135 | 0 | 350 | 0.0 | 77.0 |
| ec | 70,432 | 0 | 929 | -32768.0 | 32512.0 |

Raw sensor timestamp coverage from inspected CSVs:

| Sensor | First timestamp | Last timestamp | Sampling description |
|---|---|---|---|
| soil_moisture | 2025-02-10 13:58:18 | 2025-09-26 16:31:40 | Event-driven; sensor-dependent (per source data dictionary) |
| ph | 2025-02-11 08:37:02 | 2025-09-26 16:31:40 | Event-driven; sensor-dependent (per source data dictionary) |
| ec | 2025-02-10 12:31:09 | 2025-09-26 16:31:40 | Event-driven; sensor-dependent (per source data dictionary) |

## Published preprocessed zone CSVs

### `02_processed_data/preprocessed/dataset_zone_1_preprocessed.csv`

- Rows / columns: 9,531 / 23
- Exact duplicate rows: 0
- Timestamp coverage: 2025-02-28 15:00:00 to 2025-09-04 18:50:00
- Duplicate timestamps: 0
- Most common timestamp interval (minutes): 10.0
- Columns / dtypes: `ts: object, weather_temp: float64, weather_humidity: float64, weather_rain: float64, weather_pressure: float64, weather_wind_speed: float64, weather_radiation: float64, soil_temperature_0-7cm: float64, soil_temperature_7-18cm: float64, ec: float64, ph: float64, soil_moisture: float64, irrigation_duration_minutes: int64, month: int64, day: int64, hour: int64, day_period: int64, quarter: int64, target_point_24h: float64, target_mean_24h: float64, water_vol_to_24h: float64, water_vol_past_4h: float64, real_moisture_delta: float64`
- Missing values: `{'real_moisture_delta': 144}`
- `soil_moisture`: valid-range violations (0..115) = 0; observed min/max = 7.0 / 80.0
- `ph`: valid-range violations (3..9) = 0; observed min/max = 4.9 / 8.2
- `ec`: valid-range violations (0..1000) = 0; observed min/max = 97.0 / 679.0
### `02_processed_data/preprocessed/dataset_zone_2_preprocessed.csv`

- Rows / columns: 11,929 / 23
- Exact duplicate rows: 0
- Timestamp coverage: 2025-02-28 14:20:00 to 2025-09-23 10:10:00
- Duplicate timestamps: 0
- Most common timestamp interval (minutes): 10.0
- Columns / dtypes: `ts: object, weather_temp: float64, weather_humidity: float64, weather_rain: float64, weather_pressure: float64, weather_wind_speed: float64, weather_radiation: float64, soil_temperature_0-7cm: float64, soil_temperature_7-18cm: float64, ec: float64, ph: float64, soil_moisture: float64, irrigation_duration_minutes: int64, month: int64, day: int64, hour: int64, day_period: int64, quarter: int64, target_point_24h: float64, target_mean_24h: float64, water_vol_to_24h: float64, water_vol_past_4h: float64, real_moisture_delta: float64`
- Missing values: `{'real_moisture_delta': 144}`
- `soil_moisture`: valid-range violations (0..115) = 0; observed min/max = 3.0 / 82.0
- `ph`: valid-range violations (3..9) = 0; observed min/max = 3.0 / 7.9
- `ec`: valid-range violations (0..1000) = 0; observed min/max = 0.0 / 529.0
### `02_processed_data/preprocessed/dataset_zone_3_preprocessed.csv`

- Rows / columns: 1,118 / 23
- Exact duplicate rows: 0
- Timestamp coverage: 2025-02-14 13:10:00 to 2025-06-25 08:10:00
- Duplicate timestamps: 0
- Most common timestamp interval (minutes): 10.0
- Columns / dtypes: `ts: object, weather_temp: float64, weather_humidity: float64, weather_rain: float64, weather_pressure: float64, weather_wind_speed: float64, weather_radiation: float64, soil_temperature_0-7cm: float64, soil_temperature_7-18cm: float64, ec: float64, ph: float64, soil_moisture: float64, irrigation_duration_minutes: int64, month: int64, day: int64, hour: int64, day_period: int64, quarter: int64, target_point_24h: float64, target_mean_24h: float64, water_vol_to_24h: float64, water_vol_past_4h: float64, real_moisture_delta: float64`
- Missing values: `{'real_moisture_delta': 144}`
- `soil_moisture`: valid-range violations (0..115) = 0; observed min/max = 21.0 / 100.0
- `ph`: valid-range violations (3..9) = 12; observed min/max = 3.0 / 76.75463917525774
- `ec`: valid-range violations (0..1000) = 19; observed min/max = -32256.0 / 31488.0
### `02_processed_data/preprocessed/dataset_zone_4_preprocessed.csv`

- Rows / columns: 12,676 / 23
- Exact duplicate rows: 0
- Timestamp coverage: 2025-03-01 07:10:00 to 2025-09-23 14:40:00
- Duplicate timestamps: 0
- Most common timestamp interval (minutes): 10.0
- Columns / dtypes: `ts: object, weather_temp: float64, weather_humidity: float64, weather_rain: float64, weather_pressure: float64, weather_wind_speed: float64, weather_radiation: float64, soil_temperature_0-7cm: float64, soil_temperature_7-18cm: float64, ec: float64, ph: float64, soil_moisture: float64, irrigation_duration_minutes: int64, month: int64, day: int64, hour: int64, day_period: int64, quarter: int64, target_point_24h: float64, target_mean_24h: float64, water_vol_to_24h: float64, water_vol_past_4h: float64, real_moisture_delta: float64`
- Missing values: `{'real_moisture_delta': 144}`
- `soil_moisture`: valid-range violations (0..115) = 0; observed min/max = 35.0 / 100.0
- `ph`: valid-range violations (3..9) = 0; observed min/max = 4.6 / 7.6
- `ec`: valid-range violations (0..1000) = 0; observed min/max = 102.0 / 956.3333333333334
### `02_processed_data/preprocessed/dataset_zone_5_preprocessed.csv`

- Rows / columns: 11,814 / 23
- Exact duplicate rows: 0
- Timestamp coverage: 2025-02-11 09:20:00 to 2025-09-22 20:00:00
- Duplicate timestamps: 0
- Most common timestamp interval (minutes): 10.0
- Columns / dtypes: `ts: object, weather_temp: float64, weather_humidity: float64, weather_rain: float64, weather_pressure: float64, weather_wind_speed: float64, weather_radiation: float64, soil_temperature_0-7cm: float64, soil_temperature_7-18cm: float64, ec: float64, ph: float64, soil_moisture: float64, irrigation_duration_minutes: int64, month: int64, day: int64, hour: int64, day_period: int64, quarter: int64, target_point_24h: float64, target_mean_24h: float64, water_vol_to_24h: float64, water_vol_past_4h: float64, real_moisture_delta: float64`
- Missing values: `{'real_moisture_delta': 144}`
- `soil_moisture`: valid-range violations (0..115) = 0; observed min/max = 0.0 / 100.0
- `ph`: valid-range violations (3..9) = 33; observed min/max = 0.0 / 55.89090909090909
- `ec`: valid-range violations (0..1000) = 26; observed min/max = -32256.0 / 31488.0

## Merged zone CSVs

### `02_processed_data/merged/dataset_zone_1.csv`

- Rows / columns: 33,259 / 18
- Exact duplicate rows: 0
- Timestamp coverage: 2025-02-09 00:00:00 to 2025-09-27 23:00:00
- Duplicate timestamps: 0
- Most common timestamp interval (minutes): 10.0
- Columns / dtypes: `ts: object, outside_temperature: float64, inside_temperature: float64, outside_humidity: float64, inside_humidity: float64, weather_temp: float64, weather_humidity: float64, weather_rain: float64, weather_pressure: float64, weather_wind_speed: float64, weather_radiation: float64, soil_temperature_0-7cm: float64, soil_temperature_7-18cm: float64, ec: float64, ph: float64, soil_moisture: float64, irrigation_duration_minutes: int64, liters_total: float64`
- Missing values: `{'outside_temperature': 31174, 'inside_temperature': 24316, 'outside_humidity': 31167, 'inside_humidity': 24317, 'ec': 18177, 'ph': 5701, 'soil_moisture': 22516}`
- `soil_moisture`: valid-range violations (0..115) = 2,584; observed min/max = -47.0 / 84.0
- `ph`: valid-range violations (3..9) = 14; observed min/max = 1.7999999999999998 / 8.3
- `ec`: valid-range violations (0..1000) = 0; observed min/max = 0.0 / 707.0
### `02_processed_data/merged/dataset_zone_2.csv`

- Rows / columns: 33,259 / 18
- Exact duplicate rows: 0
- Timestamp coverage: 2025-02-09 00:00:00 to 2025-09-27 23:00:00
- Duplicate timestamps: 0
- Most common timestamp interval (minutes): 10.0
- Columns / dtypes: `ts: object, outside_temperature: float64, inside_temperature: float64, outside_humidity: float64, inside_humidity: float64, weather_temp: float64, weather_humidity: float64, weather_rain: float64, weather_pressure: float64, weather_wind_speed: float64, weather_radiation: float64, soil_temperature_0-7cm: float64, soil_temperature_7-18cm: float64, ec: float64, ph: float64, soil_moisture: float64, irrigation_duration_minutes: int64, liters_total: float64`
- Missing values: `{'outside_temperature': 31174, 'inside_temperature': 24316, 'outside_humidity': 31167, 'inside_humidity': 24317, 'ec': 19169, 'ph': 5699, 'soil_moisture': 22784}`
- `soil_moisture`: valid-range violations (0..115) = 3; observed min/max = -46.0 / 92.0
- `ph`: valid-range violations (3..9) = 0; observed min/max = 3.0 / 8.0
- `ec`: valid-range violations (0..1000) = 0; observed min/max = 0.0 / 529.0
### `02_processed_data/merged/dataset_zone_3.csv`

- Rows / columns: 33,259 / 18
- Exact duplicate rows: 0
- Timestamp coverage: 2025-02-09 00:00:00 to 2025-09-27 23:00:00
- Duplicate timestamps: 0
- Most common timestamp interval (minutes): 10.0
- Columns / dtypes: `ts: object, outside_temperature: float64, inside_temperature: float64, outside_humidity: float64, inside_humidity: float64, weather_temp: float64, weather_humidity: float64, weather_rain: float64, weather_pressure: float64, weather_wind_speed: float64, weather_radiation: float64, soil_temperature_0-7cm: float64, soil_temperature_7-18cm: float64, ec: float64, ph: float64, soil_moisture: float64, irrigation_duration_minutes: int64, liters_total: float64`
- Missing values: `{'outside_temperature': 31174, 'inside_temperature': 24316, 'outside_humidity': 31167, 'inside_humidity': 24317, 'ec': 22652, 'ph': 5742, 'soil_moisture': 23159}`
- `soil_moisture`: valid-range violations (0..115) = 48; observed min/max = -47.0 / 717.0
- `ph`: valid-range violations (3..9) = 258; observed min/max = 3.0 / 77.0
- `ec`: valid-range violations (0..1000) = 782; observed min/max = -32768.0 / 32512.0
### `02_processed_data/merged/dataset_zone_4.csv`

- Rows / columns: 33,259 / 18
- Exact duplicate rows: 0
- Timestamp coverage: 2025-02-09 00:00:00 to 2025-09-27 23:00:00
- Duplicate timestamps: 0
- Most common timestamp interval (minutes): 10.0
- Columns / dtypes: `ts: object, outside_temperature: float64, inside_temperature: float64, outside_humidity: float64, inside_humidity: float64, weather_temp: float64, weather_humidity: float64, weather_rain: float64, weather_pressure: float64, weather_wind_speed: float64, weather_radiation: float64, soil_temperature_0-7cm: float64, soil_temperature_7-18cm: float64, ec: float64, ph: float64, soil_moisture: float64, irrigation_duration_minutes: int64, liters_total: float64`
- Missing values: `{'outside_temperature': 31174, 'inside_temperature': 24316, 'outside_humidity': 31167, 'inside_humidity': 24317, 'ec': 17114, 'ph': 5354, 'soil_moisture': 22337}`
- `soil_moisture`: valid-range violations (0..115) = 5; observed min/max = -46.0 / 123.0
- `ph`: valid-range violations (3..9) = 0; observed min/max = 4.5 / 7.9
- `ec`: valid-range violations (0..1000) = 0; observed min/max = 0.0 / 959.0
### `02_processed_data/merged/dataset_zone_5.csv`

- Rows / columns: 33,259 / 18
- Exact duplicate rows: 0
- Timestamp coverage: 2025-02-09 00:00:00 to 2025-09-27 23:00:00
- Duplicate timestamps: 0
- Most common timestamp interval (minutes): 10.0
- Columns / dtypes: `ts: object, outside_temperature: float64, inside_temperature: float64, outside_humidity: float64, inside_humidity: float64, weather_temp: float64, weather_humidity: float64, weather_rain: float64, weather_pressure: float64, weather_wind_speed: float64, weather_radiation: float64, soil_temperature_0-7cm: float64, soil_temperature_7-18cm: float64, ec: float64, ph: float64, soil_moisture: float64, irrigation_duration_minutes: int64, liters_total: float64`
- Missing values: `{'outside_temperature': 31174, 'inside_temperature': 24316, 'outside_humidity': 31167, 'inside_humidity': 24317, 'ec': 20676, 'ph': 6375, 'soil_moisture': 21093}`
- `soil_moisture`: valid-range violations (0..115) = 243; observed min/max = -50.0 / 112.0
- `ph`: valid-range violations (3..9) = 27; observed min/max = 0.0 / 77.0
- `ec`: valid-range violations (0..1000) = 147; observed min/max = -32256.0 / 32256.0

## Source preprocessing rules relevant to this pipeline

The dataset source code declares soil moisture plausible from 0 to 115 and clips 100–115 to 100; pH/EC bands are declared but not enforced. Its 24-hour windows are 144 samples in the cleaned sequence, and its water features are calculated using a generic flow rate that is wrong for Zone 5. The new pipeline validates soil moisture against 0–115 then clips to 100 as the source procedure specifies; pH/EC outside their stated ranges become missing and are excluded from model features because sparse sensor coverage and documented error codes make their use unreliable.

The merged table's weather variables are historical reanalysis aligned to timestamps, not a forecast feed. At inference, current measured/available weather must be supplied; this model does not forecast weather.

## Original documentation excerpts

The complete README and data dictionary are included in the source ZIP. Dataset README sections describing 24-hour targets, interpolation and water-volume calculation were reviewed before defining the new processing rules.
