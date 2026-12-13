from __future__ import annotations

import unittest
from pathlib import Path

import numpy as np
import pandas as pd

from ml.preprocessing.clean_dataset import ZONE3_ZERO_FLATLINE_START, load_and_clean, validate_zone
from ml.preprocessing.feature_engineering import FEATURES, TARGET, add_features, assert_no_leakage
from ml.src.predict import load_artifacts, predict_24h, validate_features


class DataCleaningTests(unittest.TestCase):
    def test_invalid_sensor_values_are_invalidated(self):
        frame = pd.DataFrame({
            "ts": pd.date_range("2025-01-01", periods=4, freq="10min"),
            "soil_moisture": [-1.0, 110.0, 116.0, 60.0],
            "ph": [2.0, 5.0, 77.0, 6.0],
            "ec": [-32768.0, 100.0, 1200.0, 10.0],
            "irrigation_duration_minutes": [0, 0, 0, 0],
        })
        cleaned, counts = validate_zone(frame)
        self.assertTrue(np.isnan(cleaned.loc[0, "soil_moisture"]))
        self.assertEqual(cleaned.loc[1, "soil_moisture"], 100.0)
        self.assertTrue(np.isnan(cleaned.loc[2, "soil_moisture"]))
        self.assertTrue(np.isnan(cleaned.loc[0, "ph"]))
        self.assertTrue(np.isnan(cleaned.loc[2, "ph"]))
        self.assertTrue(np.isnan(cleaned.loc[0, "ec"]))
        self.assertTrue(np.isnan(cleaned.loc[2, "ec"]))
        self.assertEqual(counts["invalid_soil_moisture_values"], 2)
        self.assertEqual(counts["invalid_ph_values_set_missing"], 2)
        self.assertEqual(counts["invalid_ec_values_set_missing"], 2)

    def test_missing_values_are_not_fabricated(self):
        frame = pd.DataFrame({"ts": pd.date_range("2025-01-01", periods=3, freq="10min"),
                              "soil_moisture": [40.0, np.nan, 42.0], "ph": [5.0, np.nan, 5.1],
                              "ec": [100.0, np.nan, 101.0], "irrigation_duration_minutes": [0, 0, 0]})
        cleaned, _ = validate_zone(frame)
        self.assertTrue(pd.isna(cleaned.loc[1, "soil_moisture"]))
        self.assertTrue(pd.isna(cleaned.loc[1, "ph"]))
        self.assertTrue(pd.isna(cleaned.loc[1, "ec"]))

    def test_only_zone3_terminal_zero_flatline_is_invalidated(self):
        ts = [ZONE3_ZERO_FLATLINE_START - pd.Timedelta(minutes=10),
              ZONE3_ZERO_FLATLINE_START,
              ZONE3_ZERO_FLATLINE_START + pd.Timedelta(minutes=10),
              ZONE3_ZERO_FLATLINE_START + pd.Timedelta(minutes=20)]
        frame = pd.DataFrame({"ts": ts, "soil_moisture": [0.0, 0.0, 0.0, 45.0],
                              "ph": [6.0] * 4, "ec": [100.0] * 4,
                              "irrigation_duration_minutes": [0] * 4})
        zone3, counts = validate_zone(frame, zone=3)
        self.assertEqual(zone3.loc[0, "soil_moisture"], 0.0)  # pre-failure zero is preserved
        self.assertTrue(pd.isna(zone3.loc[1, "soil_moisture"]))
        self.assertTrue(pd.isna(zone3.loc[2, "soil_moisture"]))
        self.assertEqual(zone3.loc[3, "soil_moisture"], 45.0)  # valid post-cutoff reading is not blanket-dropped
        self.assertEqual(counts["zone3_terminal_zero_flatline_values_set_missing"], 2)
        other_zone, other_counts = validate_zone(frame, zone=5)
        self.assertEqual(other_zone.loc[1, "soil_moisture"], 0.0)
        self.assertEqual(other_counts["zone3_terminal_zero_flatline_values_set_missing"], 0)

    def test_archive_loading_preserves_five_zone_sources_and_exact_labels(self):
        df, summary = load_and_clean()
        self.assertEqual(set(df["zone"].astype(int)), {1, 2, 3, 4, 5})
        self.assertEqual(len(summary), 5)
        self.assertTrue(df["ts"].is_monotonic_increasing)
        self.assertTrue(df["source"].str.contains("dataset_zone_").all())
        self.assertGreater(int(df[TARGET].notna().sum()), 0)
        self.assertTrue((df[TARGET].dropna().between(0, 100)).all())
        z3 = df[df.zone.astype(str).eq("3")]
        post_failure = z3[z3.ts >= ZONE3_ZERO_FLATLINE_START]
        self.assertTrue(post_failure.soil_moisture.isna().all())
        self.assertEqual(summary["3"]["zone3_terminal_zero_flatline_values_set_missing"], 8536)
        self.assertGreater(int(z3.loc[z3.ts < ZONE3_ZERO_FLATLINE_START, "soil_moisture"].eq(0).sum()), 0)
        other_zones = df[(df.zone.astype(str) != "3") & (df.ts >= ZONE3_ZERO_FLATLINE_START)]
        self.assertGreater(int(other_zones.soil_moisture.eq(0).sum()), 0)
        repeated_df, repeated_summary = load_and_clean()
        pd.testing.assert_frame_equal(df, repeated_df)
        self.assertEqual(summary, repeated_summary)


class FeatureEngineeringTests(unittest.TestCase):
    def test_target_is_exactly_24_hours_later(self):
        ts = pd.date_range("2025-01-01", periods=160, freq="10min")
        frame = pd.DataFrame({"ts": ts, "soil_moisture": np.arange(160, dtype=float) % 100,
                              "irrigation_duration_minutes": np.ones(160),
                              "weather_temp": 20.0, "weather_humidity": 50.0, "weather_rain": 0.0,
                              "weather_pressure": 1010.0, "weather_wind_speed": 3.0, "weather_radiation": 0.0,
                              "soil_temperature_0-7cm": 18.0, "soil_temperature_7-18cm": 17.0})
        featured = add_features(frame, 2, "fixture.csv")
        self.assertEqual(featured.loc[0, TARGET], frame.loc[144, "soil_moisture"])
        self.assertEqual(featured.loc[0, "ts"] + pd.Timedelta(hours=24), ts[144])

    def test_irrigation_features_exclude_current_bin(self):
        ts = pd.date_range("2025-01-01", periods=12, freq="10min")
        frame = pd.DataFrame({"ts": ts, "soil_moisture": [40.0] * 12,
                              "irrigation_duration_minutes": [10.0] + [0.0] * 11,
                              "weather_temp": 20.0, "weather_humidity": 50.0, "weather_rain": 0.0,
                              "weather_pressure": 1010.0, "weather_wind_speed": 3.0, "weather_radiation": 0.0,
                              "soil_temperature_0-7cm": 18.0, "soil_temperature_7-18cm": 17.0})
        featured = add_features(frame, 1, "fixture.csv")
        # History before the first row is unknown (missing), not fabricated as zero.
        self.assertTrue(pd.isna(featured.loc[0, "irrigation_minutes_past_1h"]))
        self.assertEqual(featured.loc[1, "irrigation_minutes_past_1h"], 10.0)

    def test_leakage_columns_are_rejected(self):
        for bad in (TARGET, "target_mean_24h", "real_moisture_delta", "water_vol_to_24h", "liters_total", "irrigation_duration_minutes"):
            with self.subTest(feature=bad), self.assertRaises(ValueError):
                assert_no_leakage([bad])


class PredictionTests(unittest.TestCase):
    def test_prediction_input_validation(self):
        sample = {name: 0.0 for name in FEATURES}
        sample["zone"] = "1"
        sample["soil_moisture"] = 40.0
        self.assertEqual(validate_features(sample, FEATURES)["zone"], "1")
        bad = dict(sample); bad["zone"] = "9"
        with self.assertRaises(ValueError):
            validate_features(bad, FEATURES)
        bad = dict(sample); bad.pop(FEATURES[0])
        with self.assertRaises(ValueError):
            validate_features(bad, FEATURES)
        bad = dict(sample); bad["soil_moisture"] = 120
        with self.assertRaises(ValueError):
            validate_features(bad, FEATURES)

    def test_saved_model_load_and_prediction(self):
        model_path = Path(__file__).resolve().parents[1] / "models" / "best_model.joblib"
        if not model_path.exists():
            self.skipTest("Run the documented train and evaluate commands before model integration test")
        model, metadata = load_artifacts()
        sample = {name: 0.0 for name in metadata["feature_names_and_order"]}
        sample.update({"zone": "1", "soil_moisture": 40.0, "soil_moisture_age_minutes": 0.0})
        result = predict_24h(sample, model, metadata)
        self.assertIn("predicted_soil_moisture_24h", result)
        self.assertEqual(result["model_version"], metadata["model_version"])
        self.assertEqual(result["prediction_metadata"]["horizon_hours"], 24)


if __name__ == "__main__":
    unittest.main()
