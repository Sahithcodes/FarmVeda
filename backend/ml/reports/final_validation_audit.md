# FarmVeda ML final validation audit — after Zone 3 correction

## Summary

The original ZIP and its source files remain unchanged. Raw `SUT00003` records establish a terminal zero flatline beginning **2025-07-23 08:12** after a seven-day gap; its last nonzero record is **2025-07-15 19:29:52**. The merged ten-minute grid's first affected bin is **2025-07-23 08:10**. The cleaner sets only the 8,536 Zone 3 observed zero bins from that grid time onward to missing. It preserves earlier Zone 3 observations and zeros in other zones.

After regeneration, 166,295 grid rows remain, 32,489 have both current moisture and an exact 24-hour target, and 31,589 are assigned to the purged train/validation/test partitions. Zone 3 has 323 eligible examples and none in the pooled test. Ridge remains selected by validation MAE, but persistence still performs better overall on the test set.

## 1. Raw evidence and correction

The source archive's `MEASUREMENT_sut.csv` uses `humidity_percentage` for soil moisture. For `SUT00003`:

- It has 10,110 raw records overall; two isolated zero records occur before the terminal flatline and are retained.
- Values vary through July 15, 2025 19:29:52, then there is a gap until July 23 08:12.
- Every subsequent raw record (8,539 records through September 24 16:13:08) is exactly zero.
- The merged Zone 3 grid has 8,536 observed zero bins from July 23 08:10 to the end of its grid; there are no nonzero readings in that interval.
- The published preprocessed Zone 3 table ends June 25, 2025. The raw stream supports retaining varying nonzero observations after June 25 through the last observed nonzero on July 15; the present correction does not use the earlier published cutoff.

The cleaner's documented, dataset-specific rule sets moisture missing only when `zone == 3`, `ts >= 2025-07-23 08:10`, and `soil_moisture == 0`. This removes **8,536 observed grid values** without deleting grid rows, changing their source/zone, or imputing replacement values. A target whose exact `t + 24h` observation is one of those invalid flatline values is excluded naturally.

Other raw probes do not show a comparable terminal-zero period. SUT00001's terminal negative readings are already invalidated by the existing physical range check. SUT00002 and SUT00004 have short nonzero terminal repeats. SUT00005 has 16 terminal zero reads over about 2.5 hours, but it also has intermittent zeros during a drying trend; the evidence does not establish failure, so those readings remain. This correction does not remove zeros from any other zone.

## 2. Rebuilt dataset and counts

The source grid is still five zones × 33,259 rows = **166,295 rows**. Cleaning marks the identified 8,536 values missing; it does not drop timestamps or source rows. Relative to the previous cleaning output, eligible current-moisture/exact-target examples decrease from 40,395 to **32,489** (7,906 fewer examples whose current or future measurement intersects the invalid flatline). After the chronological boundary purges, **21,459 train**, **5,318 validation**, and **4,812 test** rows are scored (31,589 total). No labels or measurements are synthesized.

| Zone | Eligible examples | Flatline values set missing | Train | Validation | Test |
|---|---:|---:|---:|---:|---:|
| 1 | 6,032 | 0 | 4,994 | 902 | 0 |
| 2 | 8,042 | 0 | 4,713 | 1,412 | 1,663 |
| 3 | 323 | 8,536 | 323 | 0 | 0 |
| 4 | 8,648 | 0 | 5,134 | 1,574 | 1,685 |
| 5 | 9,444 | 0 | 6,295 | 1,430 | 1,464 |

The cleaner records the correction count and per-zone row counts in `data/processed/cleaning_summary.json`. It is deterministic from the unchanged ZIP and overwrites the same processed outputs on rerun.

### Data integrity checks

- The original archive hash/content was not written or changed by the pipeline.
- Zone 3 values at and after the flatline cutoff are all missing; no zero flatline remains as a feature or target.
- Zone 3 earlier readings, including its isolated earlier zeros, remain. Other-zone zeros remain.
- Each zone's merged grid remains sorted on its unique ten-minute timestamps; there are no duplicate or non-ten-minute steps.
- The target remains an exact timestamp match at `t + 24 hours`; no interpolation is applied to current moisture or labels.
- The input feature list remains the existing causal feature list. Target, target mean, future delta, future water volume, current-bin irrigation duration, and sensor IDs are excluded.

## 3. Chronological split verification

The split is recomputed from unique eligible timestamps, chronologically, with a 24-hour feature-time purge at each boundary:

| Partition | Feature timestamp range | Exact target timestamp range | Rows |
|---|---|---|---:|
| Train | 2025-02-14 14:10 – 2025-08-28 11:00 | 2025-02-15 14:10 – 2025-08-29 11:00 | 21,459 |
| Validation | 2025-08-29 11:10 – 2025-09-10 00:30 | 2025-08-30 11:10 – 2025-09-11 00:30 | 5,318 |
| Test | 2025-09-11 00:40 – 2025-09-23 16:10 | 2025-09-12 00:40 – 2025-09-24 16:10 | 4,812 |

The last train target is ten minutes before validation starts; the last validation target is ten minutes before test starts. Thus train precedes validation and validation precedes test, with no label crossing either boundary. The ten-minute separation is the result of applying a 24-hour purge to a ten-minute grid.

Candidate preprocessors are fitted on training rows when scoring validation. After validation selects Ridge, evaluation refits candidates on train plus validation and evaluates the test once. The exported preprocessor is therefore fitted on train plus validation, not training only; no test rows are used in fitting or selection. Lag and rolling features are shifted and computed within zone using only past/current information, and irrigation sums use completed bins only.

## 4. Model comparison on identical test observations

Persistence predicts the current cleaned soil moisture as the 24-hour target. Every row below uses the exact same 4,812 observations and target values. Validation MAE selected Ridge from the ML candidates; persistence was added as a fixed comparator and did not affect model selection.

| Model | N | MAE (%) | RMSE (%) | R² |
|---|---:|---:|---:|---:|
| Persistence | 4,812 | **0.525** | **1.589** | **0.99547** |
| Ridge (validation-selected) | 4,812 | 1.223 | 1.634 | 0.99520 |
| Histogram gradient boosting | 4,812 | 3.280 | 4.263 | 0.96737 |
| Random Forest | 4,812 | 4.295 | 6.040 | 0.93450 |
| Dummy mean | 4,812 | 28.615 | 32.661 | -0.91519 |

Persistence beats Ridge overall on MAE, RMSE, and R². Ridge beats the mean dummy but does not improve on the simpler persistence forecast. The test result is not used to switch the selected model.

### Per-zone test metrics

| Zone | N | Ridge MAE | Ridge RMSE | Ridge R² | Persistence MAE | Persistence RMSE | Persistence R² |
|---|---:|---:|---:|---:|---:|---:|---:|
| 1 | 0 | n/a | n/a | n/a | n/a | n/a | n/a |
| 2 | 1,663 | 1.165 | 1.324 | -3.072 | **0.135** | **0.670** | -0.044 |
| 3 | 0 | n/a | n/a | n/a | n/a | n/a | n/a |
| 4 | 1,685 | 1.326 | **2.068** | **0.213** | **0.824** | 2.480 | -0.132 |
| 5 | 1,464 | 1.169 | 1.366 | 0.074 | **0.624** | **0.840** | **0.650** |

Persistence has lower MAE in every zone with test observations. Ridge has lower RMSE and higher R² only in Zone 4; persistence has lower RMSE in Zones 2 and 5. Zones 1 and 3 have no observations in the late pooled test window, so no per-zone test score is reported for them.

## 5. Leave-one-zone-out transfer results

These are the existing Ridge diagnostic, regenerated after cleaning. For each zone, its latest 15% of eligible timestamps are held out; the other zones train only on earlier rows, with a 24-hour purge.

| Held-out zone | N | MAE (%) | RMSE (%) | R² |
|---|---:|---:|---:|---:|
| 1 | 905 | 8.238 | 8.387 | -86.635 |
| 2 | 1,207 | 0.706 | 0.960 | -0.929 |
| 3 | 49 | 19.193 | 19.672 | -11.874 |
| 4 | 1,298 | 0.837 | 1.843 | 0.061 |
| 5 | 1,417 | 4.642 | 4.685 | -11.792 |

Zone 3's diagnostic now has only 49 rows and is highly uncertain. Negative or near-zero R² in most held-out zones indicates that transfer to an unseen zone is weak relative to predicting that zone's mean. The low absolute errors in some zones occur alongside low within-zone target variance and should not be read as evidence of robust transfer.

## 6. Prediction function

The existing `src/predict.py` was not changed. It requires the exact metadata feature keys and builds the input row in the metadata order. That order matches the saved preprocessing pipeline and the model pipeline's fitted preprocessor. Numeric `None` is converted to NaN and median-imputed; raw NaN/infinity and unsupported types are rejected. Zone must be `1`–`5`; moisture, humidity, cyclic, irrigation-duration, and age ranges are checked. Other weather and soil-temperature fields only receive finite-number validation, so callers must enforce their physical ranges.

The function returns a Python float, the saved model version, and prediction metadata. It does not request future information. The caller must supply current and causal historical features; the function does not construct lags from raw readings.

## 7. Recommendation

**Not yet reliable.** The Zone 3 zero flatline is corrected without discarding earlier or other-zone zero observations. However, Ridge still loses to persistence on all aggregate test metrics and has weak transfer results. Keep Ridge selected by validation MAE for reproducibility, but do not claim it adds predictive value or use it to justify an irrigation pilot. Future work should test on an independent site/season and examine whether added weather/history inputs consistently outperform persistence.

## Tests and reproducibility

The full preprocessing, training, and evaluation pipeline was run from the preserved archive. The existing ML test suite plus the Zone 3 flatline and idempotence checks passes: **9 tests** with `python -B -m unittest discover -s ml\tests -v`.
