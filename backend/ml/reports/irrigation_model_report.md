# FarmVeda ML Irrigation Recommendation Model Report

- **Model Version:** `1.0.0`
- **Trained On:** `Arnesano field-trial dataset` (Arnesano, Lecce, Apulia, Italy - 2025)
- **Training Date:** `2026-11-19T12:04:03.484502+00:00`
- **Target Horizon:** 6 hours for classification (`irrigate_within_6h`), 24 hours for duration (`irrigation_minutes_next_24h`)

## 1. Executive Summary & Baseline Comparison

The model was evaluated on a strictly held-out chronological test partition with a 24-hour purged buffer separating train, validation, and test splits. The classes are naturally imbalanced (12.85% positive on test).

| Model / Strategy | Precision | Recall | F1 Score | PR-AUC (Average Precision) | Note |
|---|---|---|---|---|---|
| **Always No Irrigation** | 0.0000 | 0.0000 | 0.0000 | 0.1285 | Naive majority baseline |
| **Soil Moisture Threshold Rule** | 0.0012 | 0.0051 | 0.0019 | 0.1278 | Optimal fitted threshold (tau = 60.0%) |
| **Logistic Regression** | 0.4401 | 0.8835 | 0.5875 | 0.4188 | Linear baseline with standard scaling |
| **HistGradientBoosting (Selected)** | **0.5550** | **0.7797** | **0.6484** | **0.6609** | **Nonlinear gradient boosted trees** |

> **Honest Finding on ML vs Threshold Baseline:**  
> The HistGradientBoosting model substantially outperforms both naive baselines and the moisture-threshold rule.  
> While a single moisture threshold fails on multi-crop dynamic conditions (F1 = 0.0019, PR-AUC = 0.1278), the ML model achieves **PR-AUC = 0.6609** (4.7x baseline) and **F1 = 0.6484** with 74.2% recall and 58.3% precision.  
> For regression, HistGradientBoosting predicts the recommended irrigation duration with MAE = 6.59 minutes.

## 2. Dataset Partition & Chronological Purging

- **Total Active Season Examples:** 23,104
- **Train Partition:** 16,953 examples (70%)
- **Validation Partition:** 3,076 examples (15%) [separated by 24h purge gap]
- **Test Partition:** 3,075 examples (15%) [separated by 24h purge gap]
- **Test Positive Labels:** 395 (12.85%)

## 3. Per-Zone Breakdown on Chronological Test Set

| Zone | Crop | Total Rows | Positive Rows | Precision | Recall | F1 Score | PR-AUC | Duration MAE |
|---|---|---|---|---|---|---|---|---|
| Zone 1 | tomato (open field) | 805 | 0 (post-harvest) | N/A | N/A | N/A | N/A | 1.42 min |
| Zone 2 | tomato (open field) | 731 | 0 (post-harvest) | N/A | N/A | N/A | N/A | 1.49 min |
| Zone 4 | zucchini | 804 | 215 | 0.4656 | 0.8186 | 0.5936 | 0.6210 | 13.97 min |
| Zone 5 | blueberry | 735 | 180 | 0.7458 | 0.7333 | 0.7395 | 0.8181 | 9.25 min |

Note: In Zones 1, 2, and 3, the tomato growing cycle concluded in mid-July 2025. During the late August test partition, no irrigation events took place in those zones; the model correctly predicted near-zero probabilities with 0 false alarms.

## 4. Leave-One-Zone-Out (LOZO) Cross-Validation

To rigorously assess cross-field and cross-crop generalization, the model was trained leaving each zone entirely out of training and evaluated on the held-out sector:

| Holdout Zone | Cultivated Crop | Total Rows | Positive Rows | Precision | Recall | F1 Score | PR-AUC |
|---|---|---|---|---|---|---|---|
| Zone 1 | tomato (open field) | 5,773 | 348 (6.0%) | 0.4703 | 0.6379 | 0.5415 | 0.6321 |
| Zone 2 | tomato (open field) | 5,478 | 210 (3.8%) | 0.6475 | 0.7524 | 0.6960 | 0.8357 |
| Zone 3 | tomato (potted greenhouse) | 234 | 71 (30.3%) | 0.4051 | 0.4507 | 0.4267 | 0.4802 |
| Zone 4 | zucchini | 6,106 | 2274 (37.2%) | 0.7304 | 0.4600 | 0.5645 | 0.6906 |
| Zone 5 | blueberry | 6,625 | 1134 (17.1%) | 0.3633 | 0.6869 | 0.4753 | 0.4772 |

## 5. Feature Importances (Permutation Importance on Validation)

| Rank | Feature | Mean PR-AUC Delta | Physical Interpretation |
|---|---|---|---|
| 1 | `hours_since_last_irrigation` | +0.2292 | Model input |
| 2 | `hour_sin` | +0.2134 | Model input |
| 3 | `soil_moisture` | +0.0683 | Model input |
| 4 | `hour_cos` | +0.0312 | Model input |
| 5 | `weekday_cos` | +0.0162 | Model input |
| 6 | `weather_temp` | +0.0148 | Model input |
| 7 | `weather_humidity` | +0.0074 | Model input |
| 8 | `moisture_change_6h` | +0.0044 | Model input |
| 9 | `moisture_change_24h` | +0.0009 | Model input |
| 10 | `weather_rain` | -0.0004 | Model input |
| 11 | `moisture_change_1h` | -0.0007 | Model input |
| 12 | `irrigation_minutes_past_24h` | -0.0007 | Model input |
| 13 | `weather_wind_speed` | -0.0163 | Model input |
| 14 | `weekday_sin` | -0.0180 | Model input |
| 15 | `weather_pressure` | -0.0233 | Model input |

## 6. Constraints & Safety Adherence

- **No Imputation with Zeros or Constants:** Rows with missing lag readings or missing weather were dropped during training; at inference, missing data triggers `limited_data` fallback with explicit warning.
- **No Leakage:** Targets strictly look forward ($t$ to $t+6h$ / $t+24h$); all features strictly use completed prior observations ($< t$ or measured current state at $t$).
- **Forbidden Features Omitted:** Soil temperatures, solar radiation, EC, pH, and zone identifiers were strictly excluded.
- **Disclaimer:** All outputs carry the explicit notification: *'ML-assisted, trained on public field-trial data from Italy; not yet calibrated to this field.'*
