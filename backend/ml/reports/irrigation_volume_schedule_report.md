# FarmVeda ML Irrigation Volume & Schedule Prediction Report Random Forest PR-AUC | Random Forest F1 | Random Forest MAE | Lightgbm PR-AUC | Lightgbm F1 | Lightgbm MAE | Lstm PR-AUC | Lstm F1 | Lstm MAE | Random Forest PR-AUC | Random Forest F1 | Lightgbm PR-AUC | Lightgbm F1 | Lstm PR-AUC | Lstm F1 |

- **Model Version:** `2.0.0`
- **Trained On:** `Arnesano field-trial dataset` (Arnesano, Lecce, Apulia, Italy - 2025)
- **Training Date:** `2026-12-09T16:13:07.782991+00:00`
- **Target Horizon:** 6 hours for classification (`irrigate_within_6h`), 24 hours for duration (`irrigation_minutes_next_24h`)

## 1. Executive Summary & Model Comparison

Models evaluated on strictly held-out chronological test partition with 24-hour purged buffer.

| Model | Type | Test PR-AUC (Cls) | Test F1 (Cls) | Test MAE (Reg, min) | Test RMSE (Reg, min) | Test R² (Reg) |
|---|---|---|---|---|---|---|
| Random Forest | Multi-task | 0.7501 | 0.6423 | 7.13 | 13.54 | -1.9228 |
| Lightgbm | Multi-task | 0.6145 | 0.6388 | 9.42 | 16.82 | -3.5127 |
| LSTM | Multi-task | 0.0859 | 0.0000 | 7.74 | 8.76 | -0.2245 |

## 2. Dataset Partition & Chronological Purging

- **Total Active Season Examples:** 23,104
- **Train Partition:** 16,953 examples (70%)
- **Validation Partition:** 3,076 examples (15%) [24h purge gap]
- **Test Partition:** 3,075 examples (15%) [24h purge gap]
- **Test Positive Labels:** 395 (12.85%)

## 3. Per-Zone Breakdown on Chronological Test Set

| Zone | Crop | Total Rows | Positive Rows |
|---|---|---|---|---|---|---||---|---|---||---|---|---||
| Zone 1 | tomato (open field) | 805 | 0 | 0.0000 | 0.0000 | 0.06 | 0.0000 | 0.0000 | 3.67 | 0.0000 | 0.0000 | 7.74 |
| Zone 2 | tomato (open field) | 731 | 0 | 0.0000 | 0.0000 | 0.06 | 0.0000 | 0.0000 | 3.98 | 0.0000 | 0.0000 | 7.72 |
| Zone 4 | zucchini | 804 | 215 | 0.7288 | 0.6034 | 18.48 | 0.5532 | 0.5880 | 17.53 | 0.0859 | 0.0000 | 7.74 |
| Zone 5 | blueberry | 735 | 180 | 0.8491 | 0.7039 | 9.49 | 0.8325 | 0.7241 | 12.25 | 0.0866 | 0.0000 | 7.73 |

## 4. Leave-One-Zone-Out (LOZO) Cross-Validation

| Holdout Zone | Crop | Total Rows | Positive Rows |
|---|---|---|---|---|---||---|---||---|---||
| Zone 1 | tomato (open field) | 5,773 | 348 (6.0%) | 0.6404 | 0.5903 | 0.6226 | 0.5196 | N/A | N/A |
| Zone 2 | tomato (open field) | 5,478 | 210 (3.8%) | 0.8292 | 0.6996 | 0.8272 | 0.7054 | N/A | N/A |
| Zone 3 | tomato (potted greenhouse) | 234 | 71 (30.3%) | 0.4372 | 0.4663 | 0.4647 | 0.4533 | N/A | N/A |
| Zone 4 | zucchini | 6,106 | 2274 (37.2%) | 0.6775 | 0.5814 | 0.7023 | 0.5758 | N/A | N/A |
| Zone 5 | blueberry | 6,625 | 1134 (17.1%) | 0.5068 | 0.4799 | 0.4301 | 0.4750 | N/A | N/A |

## 5. Feature Importances (Permutation Importance on Validation - Best Classifier)

| Rank | Feature | Mean PR-AUC Delta |
|---|---|---|

## 6. LSTM Training History

| Epoch | Train Loss | Val Loss | Train Cls PR-AUC | Val Cls PR-AUC |
|---|---|---|---|---|
| 1 | 2169.0063 | 82.1783 | 0.1987 | 0.2113 |
| 2 | 1945.6405 | 74.3957 | 0.2172 | 0.0909 |
| 3 | 1867.2722 | 71.4234 | 0.2193 | 0.1428 |
| 4 | 1832.5413 | 70.4116 | 0.2265 | 0.1013 |
| 5 | 1788.0077 | 67.5251 | 0.2554 | 0.0950 |
| 6 | 1778.3435 | 67.9049 | 0.2585 | 0.0992 |
| 7 | 1740.3700 | 66.0322 | 0.2626 | 0.0846 |
| 8 | 1717.3184 | 66.2260 | 0.2637 | 0.0863 |
| 9 | 1672.6520 | 65.1590 | 0.2729 | 0.0814 |
| 10 | 1689.1293 | 66.5497 | 0.2767 | 0.0798 |
| 11 | 1646.4492 | 65.2393 | 0.2902 | 0.0800 |
| 12 | 1598.3916 | 65.3772 | 0.2989 | 0.0867 |
| 13 | 1569.1733 | 65.7131 | 0.3122 | 0.0808 |
| 14 | 1537.6980 | 66.9211 | 0.3310 | 0.1014 |
| 15 | 1477.5044 | 67.3427 | 0.3313 | 0.1229 |
| 16 | 1465.1599 | 65.3751 | 0.3447 | 0.1502 |
| 17 | 1442.4354 | 65.5954 | 0.3442 | 0.1376 |
| 18 | 1400.0994 | 65.7960 | 0.3545 | 0.1455 |
| 19 | 1366.5078 | 65.2682 | 0.3703 | 0.1533 |

## 7. Constraints & Safety Adherence

- **No Imputation with Zeros or Constants:** Rows with missing lag readings or missing weather were dropped during training; at inference, missing data triggers `limited_data` fallback with explicit warning.
- **No Leakage:** Targets strictly look forward ($t$ to $t+6h$ / $t+24h$); all features strictly use completed prior observations ($< t$ or measured current state at $t$).
- **Forbidden Features Omitted:** Soil temperatures, solar radiation, EC, pH, and zone identifiers were strictly excluded.
- **LSTM Sequence Length:** 24 time steps (4 hours at 10-min resolution) to capture temporal dynamics.
- **Disclaimer:** All outputs carry the explicit notification: *'ML-assisted, trained on public field-trial data from Italy; not yet calibrated to this field.'*
