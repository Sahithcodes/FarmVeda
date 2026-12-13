# FarmVeda soil-moisture 24-hour model

This directory contains a reproducible offline research pipeline for forecasting the dataset's soil-moisture probe reading exactly 24 hours after an observation. It is separate from FarmVeda's API, PostgreSQL tables, and synthetic demo seed data. It makes no changes to database records or migrations.

## Dataset and attribution

The supplied ZIP is titled **Soil Moisture, Irrigation Actuator and Weather Dataset from a Multi-Sector Precision-Irrigation Field Trial (Arnesano, Apulia, Italy, 2025)**. It describes five sectors at one Italian field site during February–September 2025. The dataset listing is [Mendeley Data, version 1, DOI 10.17632/c837v6p8ph.1](https://data.mendeley.com/datasets/c837v6p8ph/1). The supplied README marks the data **CC BY 4.0**. The archive's author/citation fields remain placeholders, so no contributor names are invented; cite the title, version, DOI, link, and licence when redistributing derived data. Weather inputs come from Open-Meteo historical ERA5 reanalysis; credit Open-Meteo and ECMWF/Copernicus when redistributing those derived weather values.

The archive lives at `data/raw/Soil Moisture, Irrigation Actuator and Weather Dat.zip`. The pipeline reads CSVs directly from this immutable archive. No FarmVeda demo readings are combined with the Italian trial data.

### Source structure

- `02_processed_data/merged/dataset_zone_1.csv` through `dataset_zone_5.csv`: five sector grids, each with 33,259 ten-minute rows and 18 columns.
- `02_processed_data/preprocessed/dataset_zone_*_preprocessed.csv`: source-prepared tables with 23 columns, including target and diagnostic columns.
- `01_raw_data/raw_sensor/MEASUREMENT_*.csv`: source sensor measurements. Raw sensor files are inspected in chunks by the report generator; the merged grid is used for training because it has weather and actuator context.

Source timestamps are naive local Europe/Rome time, and the source says it made no DST correction. The model's “24 hours” means exact dataset-clock timestamp `t + 24h`; it is not claimed to mean 24 elapsed UTC hours across a daylight-saving transition.

## Dataset inspection and cleaning

`preprocessing/inspect_dataset.py` inspects the five merged and five preprocessed files, samples the raw moisture/pH/EC exports in chunks, and writes `reports/dataset_inspection.md` and `reports/data_quality_report.md`.

`preprocessing/clean_dataset.py` combines the five merged zones and preserves `zone` and the source archive path for each row. It parses timestamps, sorts chronologically, removes duplicate rows/timestamps, checks the ten-minute grid, and does not interpolate soil moisture or labels. In line with the source preprocessing code, moisture outside 0–115 is invalidated and accepted 100–115 values are clipped to 100. pH outside 3–9 and EC outside 0–1000 µS/cm are set missing. pH and EC are omitted from the first model because they are sparse and contain documented out-of-range values, particularly in zones 3 and 5.

The dataset reports that Zone 3's sensor stopped returning valid moisture readings in late June. Its published preprocessed table has 1,118 rows, compared with 9,531–12,676 for other zones. It also contains extreme pH/EC codes. Zone 5 has extreme pH/EC codes as well. The pipeline does not treat those numbers as valid measurements.

The raw `SUT00003` export refines the failure point: nonzero, varying readings continue through July 15, 2025 19:29:52, then there is a gap until July 23, 08:12, when the sensor resumes as an exact-zero flatline through September 24. The merged ten-minute grid has 8,536 observed zero bins from July 23 08:10 onward. Cleaning sets only those Zone 3 zero bins to missing. It preserves earlier Zone 3 readings (including two isolated earlier zeros) and all zero readings from other zones. Other probes have no equally long terminal-zero run; short Zone 5 terminal zeros are retained because they are not sufficient evidence of failure.

The source's published `target_point_24h` is a 144-row shift after cleaning. Missing rows mean that this is not always 24 clock hours. This pipeline rebuilds that target from the merged grid by matching an observed, cleaned moisture value at exactly `ts + 24 hours`. An example is eligible only when both current and exact future moisture are present. No target is imputed.

The source's water-volume columns multiply duration by 1.1 L/min for every zone, but the documented Zone 5 flow rate is 0.4 L/min. `liters_total`, `water_vol_past_4h`, and `water_vol_to_24h` are excluded. Historical irrigation input is represented by the sum of valve-open minutes in completed bins strictly before the prediction timestamp. The current ten-minute bin is excluded because it is incomplete at its left edge.

## Features and leakage controls

Features are defined in order in `preprocessing/feature_engineering.py` and saved to model metadata:

- Current cleaned soil moisture, previous 1-hour, 6-hour, and 24-hour observed-as-of moisture, causal rolling means, and minutes since the last valid probe reading (at most 24-hour carry-forward for these features).
- Soil temperature at 0–7 cm and 7–18 cm; weather temperature, humidity, rain, pressure, wind, and radiation aligned to the current timestamp.
- Completed-bin irrigation duration sums over the preceding 1, 4, and 24 hours.
- Cyclic hour, weekday, and month features, plus categorical zone identity.

No feature uses a future row. Training-only median imputation and scaling are fit inside each scikit-learn pipeline. The following are excluded: both target columns except the selected target label; `real_moisture_delta`; future `water_vol_to_24h`; all volume columns because of the Zone 5 flow calculation; current-bin irrigation duration; raw pH and EC; very sparse indoor/outdoor sensor columns; source row index and raw device identifiers. Weather values are timestamp-aligned historical reanalysis, not a weather forecast. A live prediction requires values available at the prediction time; this model does not predict future weather.

## Training and evaluation

The candidates are a mean `DummyRegressor`, Ridge regression, a seeded Random Forest, and a seeded histogram gradient boosting regressor. The model is selected by validation MAE. Persistence (current soil moisture carried forward 24 hours) is also evaluated as a fixed benchmark and is not part of model selection. Unique timestamps are split chronologically into approximately 70/15/15% windows; a 24-hour purge before each boundary prevents a training label from reaching into the next window. Candidates are refit on training plus validation, then scored on the untouched later test period. No random row split or test-based tuning is used.

Evaluation reports MAE, RMSE, and R² overall and per zone. A separate leave-one-zone-out temporal diagnostic trains on other zones strictly before the held-out zone's latest 15% window. That diagnostic helps expose transfer limitations and does not select the model. Plots show actual vs predicted values and residuals. Results are generated in `reports/model_comparison.md`, with metrics in CSV and model metadata in JSON.

After the Zone 3 flatline correction, 166,295 ten-minute grid rows remain; 32,489 rows have both current moisture and an exact 24-hour target, and 31,589 enter the purged train/validation/test partitions. The cleaner marks 8,536 Zone 3 merged values missing; it does not delete grid rows. Ridge remains selected by validation MAE (4.040%). On the 4,812-row chronological test set, Ridge scores MAE 1.223%, RMSE 1.634%, R² 0.9952. Persistence scores MAE 0.525%, RMSE 1.589%, R² 0.9955 and therefore still performs better overall. The test includes Zones 2, 4, and 5; Zones 1 and 3 have no eligible observations in that late test window. See `reports/model_comparison.md` for full model, per-zone, and leave-one-zone-out metrics. The model has not demonstrated added value over persistence and is not suitable for pilot reliance.

High R² alone is not evidence of production accuracy. These observations are from one site, season, sensor setup, and crop/substrate configuration; Zone 3 has only 323 eligible exact-horizon rows after correction and no pooled test rows. The output is a relative probe scale, not calibrated volumetric water content. The exported estimator remains a research model, not an irrigation controller.

## Install and reproduce

Run these from `backend` in PowerShell (Python 3.11+):

```powershell
python -m venv .venv-ml
.\.venv-ml\Scripts\Activate.ps1
python -m pip install -r ml\requirements-ml.txt
python -m ml.preprocessing.inspect_dataset
python -m ml.preprocessing.clean_dataset
python -m ml.training.train
python -m ml.training.evaluate
python -m unittest discover -s ml\tests -v
```

Training is deterministic for the seeded estimators. It writes temporary candidate/config files under `data/processed/`; `evaluate` reads them, exports the final model, and removes them. Rerun inspection, cleaning, training, and evaluation after changing data or code. No internet access is needed after installing requirements.

## Prediction

Load `models/model_metadata.json` for the exact feature order and pass one mapping with all feature values to `ml.src.predict.predict_24h`. Required values must match the metadata schema exactly; `None` is allowed for numeric features and is imputed by the fitted training pipeline. The zone must be one of `1`–`5`. The response contains the predicted moisture percentage, model version, prediction timestamp, horizon, zone, and feature list. Predictions are not clipped; callers should inspect possible out-of-range output rather than hide it.

Example after training, from `backend`:

```python
import json
from ml.src.predict import predict_24h

metadata = json.load(open("ml/models/model_metadata.json", encoding="utf-8"))
features = {name: 0.0 for name in metadata["feature_names_and_order"]}
features["zone"] = "1"
features["soil_moisture"] = 35.0
features["soil_moisture_age_minutes"] = 0.0
print(predict_24h(features))
```

That placeholder example only demonstrates the input shape; provide real, timestamp-consistent inputs in use.

## Authenticated FarmVeda API demonstration

FarmVeda also exposes the read-only endpoint `GET /api/v1/ml/prediction/{farm_id}/{field_id}`. It requires the existing bearer authentication and checks that both records belong to the authenticated user. It reads the field's latest valid PostgreSQL moisture reading, same-sensor history, and only stored weather observations at or before the source reading. It never calls the forecast provider, writes predictions/readings, or changes irrigation schedules.

The endpoint reads the feature order from this model's metadata and verifies that `best_model.joblib`, its embedded preprocessor, and `preprocessing_pipeline.joblib` have the same ordered input schema before inference. ML libraries are optional for ordinary FastAPI routes. To enable inference in the backend virtual environment, install them from `backend`:

```powershell
.\.venv\Scripts\python.exe -m pip install -r ml\requirements-ml.txt
```

The endpoint returns `model_status: unavailable` plus per-feature reasons whenever safe inputs cannot be sourced. This is expected for current FarmVeda records: generic temperature is not either depth-specific soil probe feature; irrigation status is not a measured duration; the database has no mapping to the Italian training zones or verified local timezone; and rain/radiation provider values may not have the trained grid-bin semantics. The model has no crop feature, so crop-specific performance cannot be assessed. These gaps are not filled with arbitrary values, and the current model must not control irrigation or support operational recommendations. If required features are populated from measured, semantically compatible sources and the model version is still experimental, the response may include a Ridge estimate alongside the separate persistence reference.

## Artifacts

- `models/best_model.joblib`: fitted full prediction pipeline.
- `models/preprocessing_pipeline.joblib`: fitted preprocessing transformer.
- `models/model_metadata.json`: version, target, feature order, dataset attribution, configuration, split, and test/cross-zone metrics.
- `data/processed/irrigation_training_dataset.csv`: cleaned causal features and exact-horizon labels, including zone/source provenance.
- `reports/` and `plots/`: inspection, data quality, model results, and evaluation figures.

Joblib files should only be loaded from trusted sources. Retraining may produce library-version-specific serialization; the metadata records the scikit-learn version.
