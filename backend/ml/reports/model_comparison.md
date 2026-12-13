# Model comparison

Validation is used to choose the model by MAE. Candidates are then refit on training plus validation and evaluated once on the later test period. A 24-hour purge separates the windows.

Selected by validation MAE: **ridge** (4.040%).
Test MAE vs dummy baseline: 1.223% vs 28.615% (better on this split).

## Chronological test metrics

| Model | N | MAE (%) | RMSE (%) | R² |
|---|---:|---:|---:|---:|
| persistence | 4,812 | 0.525 | 1.589 | 0.995 |
| ridge | 4,812 | 1.223 | 1.634 | 0.995 |
| hist_gradient_boosting | 4,812 | 3.280 | 4.263 | 0.967 |
| random_forest | 4,812 | 4.295 | 6.040 | 0.935 |
| dummy_mean | 4,812 | 28.615 | 32.661 | -0.915 |

Persistence predicts current cleaned moisture at t as moisture at t+24h and is scored on the same 4,812 test rows. It is a fixed benchmark, not part of validation-based model selection.
Selected model versus persistence: MAE 1.223% vs 0.525%; RMSE 1.634% vs 1.589%; R² 0.995 vs 0.995.

## Per-zone test metrics for selected model

| Zone | N | MAE (%) | RMSE (%) | R² | Note |
|---|---:|---:|---:|---:|---|
| 1 | 0 | nan | nan | nan | no observations in pooled test window; zone ends before test begins |
| 2 | 1,663 | 1.165 | 1.324 | -3.072 |  |
| 3 | 0 | nan | nan | nan | no observations in pooled test window; zone ends before test begins |
| 4 | 1,685 | 1.326 | 2.068 | 0.213 |  |
| 5 | 1,464 | 1.169 | 1.366 | 0.074 |  |

## Persistence metrics by zone

| Zone | N | MAE (%) | RMSE (%) | R² |
|---|---:|---:|---:|---:|
| 1 | 0 | nan | nan | nan |
| 2 | 1,663 | 0.135 | 0.670 | -0.044 |
| 3 | 0 | nan | nan | nan |
| 4 | 1,685 | 0.824 | 2.480 | -0.132 |
| 5 | 1,464 | 0.624 | 0.840 | 0.650 |

## Corrected dataset counts

Processed grid rows: 166,295; eligible exact-horizon supervised rows: 32,489. Zone 3 terminal flatline zero values set missing: 8,536.

## Leave-one-zone-out temporal diagnostic

Each zone's latest 15% of labeled timestamps is held out; models train on the other zones strictly earlier than the held-out period, with a 24-hour purge. This is a supplementary transfer diagnostic, not the pooled test and not used for model selection.

| Held-out zone | N | MAE (%) | RMSE (%) | R² | Note |
|---|---:|---:|---:|---:|---|
| 1 | 905 | 8.238 | 8.387 | -86.635 |  |
| 2 | 1,207 | 0.706 | 0.960 | -0.929 |  |
| 3 | 49 | 19.193 | 19.672 | -11.874 |  |
| 4 | 1,298 | 0.837 | 1.843 | 0.061 |  |
| 5 | 1,417 | 4.642 | 4.685 | -11.792 |  |

## Plots

- `../plots/actual_vs_predicted.png`
- `../plots/residual_distribution.png`

## Interpretation

A lower test MAE than the dummy mean is necessary but not sufficient for a useful forecast. Per-zone and leave-one-zone-out variation matters; Zone 3 has much shorter coverage, and all zones belong to one site and one season. This model is a research baseline, not a production-validated irrigation controller.
