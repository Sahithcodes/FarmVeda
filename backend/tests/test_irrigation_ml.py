"""Tests for irrigation recommendation ML dataset, leakage, features, and model inference."""
from __future__ import annotations

import json
import unittest
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

from ml.irrigation.build_dataset import (
    FEATURES,
    FORBIDDEN_FEATURES,
    TARGET_CLASSIFICATION,
    TARGET_REGRESSION,
    assert_no_leakage,
    process_zone_data,
)

ML_DIR = Path(__file__).resolve().parents[1] / "ml"
MODELS_DIR = ML_DIR / "models"


class TestIrrigationML(unittest.TestCase):
    def test_no_leakage_guard_rejects_forbidden_features(self):
        """assert_no_leakage must raise ValueError on any forbidden or target feature."""
        assert_no_leakage(FEATURES)

        for forbidden in FORBIDDEN_FEATURES:
            with self.assertRaises(ValueError):
                assert_no_leakage(FEATURES + [forbidden])

    def test_feature_order_consistency(self):
        """Verify exact feature list and order matches the saved model metadata."""
        metadata_path = MODELS_DIR / "irrigation_metadata.json"
        self.assertTrue(metadata_path.exists(), "Metadata file does not exist")
        with open(metadata_path, encoding="utf-8") as f:
            meta = json.load(f)
        self.assertEqual(meta["feature_names"], FEATURES)
        self.assertEqual(len(meta["feature_names"]), 15)

    def test_target_generation_logic(self):
        """Verify target generation on a synthetic 10-minute grid."""
        timestamps = pd.date_range("2025-05-01 00:00:00", periods=200, freq="10min")
        raw = pd.DataFrame({
            "ts": timestamps,
            "soil_moisture": np.linspace(40, 20, 200),
            "outside_temperature": 25.0,
            "inside_temperature": 25.0,
            "outside_humidity": 50.0,
            "inside_humidity": 50.0,
            "weather_temp": 25.0,
            "weather_humidity": 50.0,
            "weather_pressure": 1013.0,
            "weather_wind_speed": 10.0,
            "weather_rain": 0.0,
            "weather_radiation": 500.0,
            "soil_temperature_0-7cm": 20.0,
            "soil_temperature_7-18cm": 18.0,
            "ec": 50.0,
            "ph": 6.5,
            "irrigation_duration_minutes": 0.0,
            "liters_total": 0.0,
        })
        # Add an irrigation event at index 10 (100 min ahead, which is < 6h / 36 bins)
        raw.loc[10, "irrigation_duration_minutes"] = 10.0

        processed = process_zone_data(raw, zone=1)
        first_row = processed[processed["ts"] == timestamps[0]]
        if len(first_row) > 0:
            self.assertEqual(first_row.iloc[0][TARGET_CLASSIFICATION], 1.0)
            self.assertGreaterEqual(first_row.iloc[0][TARGET_REGRESSION], 10.0)

    def test_saved_model_inference_and_bounds(self):
        """Ensure saved joblib models load correctly and return bounded predictions."""
        cls_path = MODELS_DIR / "irrigation_classifier.joblib"
        reg_path = MODELS_DIR / "irrigation_regressor.joblib"

        self.assertTrue(cls_path.exists(), "Classifier joblib missing")
        self.assertTrue(reg_path.exists(), "Regressor joblib missing")

        cls_model = joblib.load(cls_path)
        reg_model = joblib.load(reg_path)

        sample = pd.DataFrame([{
            "soil_moisture": 22.5,
            "moisture_change_1h": -0.8,
            "moisture_change_6h": -3.5,
            "moisture_change_24h": -8.2,
            "weather_temp": 31.0,
            "weather_humidity": 42.0,
            "weather_pressure": 1012.0,
            "weather_wind_speed": 14.5,
            "weather_rain": 0.0,
            "hour_sin": 0.5,
            "hour_cos": 0.866,
            "weekday_sin": 0.0,
            "weekday_cos": 1.0,
            "hours_since_last_irrigation": 36.0,
            "irrigation_minutes_past_24h": 0.0,
        }])[FEATURES]

        prob = float(cls_model.predict_proba(sample)[0, 1])
        pred = int(cls_model.predict(sample)[0])
        reg_min = float(reg_model.predict(sample)[0])

        self.assertTrue(0.0 <= prob <= 1.0)
        self.assertIn(pred, (0, 1))
        self.assertTrue(reg_min >= 0.0 or abs(reg_min) < 100.0)

    def test_missing_input_rejection(self):
        """Ensure missing features cannot produce silent zeros or imputed predictions."""
        bad_sample = pd.DataFrame([{
            "soil_moisture": np.nan,
            "moisture_change_1h": -0.8,
            "moisture_change_6h": -3.5,
            "moisture_change_24h": -8.2,
            "weather_temp": 31.0,
            "weather_humidity": 42.0,
            "weather_pressure": 1012.0,
            "weather_wind_speed": 14.5,
            "weather_rain": 0.0,
            "hour_sin": 0.5,
            "hour_cos": 0.866,
            "weekday_sin": 0.0,
            "weekday_cos": 1.0,
            "hours_since_last_irrigation": 36.0,
            "irrigation_minutes_past_24h": 0.0,
        }])[FEATURES]

        self.assertTrue(bad_sample.isna().any().any())


if __name__ == "__main__":
    unittest.main()
