"""Validated single-row inference for the saved 24-hour soil-moisture model."""
from __future__ import annotations

import json
import math
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Mapping

import joblib
import pandas as pd

ML_DIR = Path(__file__).resolve().parents[1]
MODEL_PATH = ML_DIR / "models" / "best_model.joblib"
METADATA_PATH = ML_DIR / "models" / "model_metadata.json"


def load_artifacts(model_path: Path = MODEL_PATH, metadata_path: Path = METADATA_PATH):
    if not model_path.exists() or not metadata_path.exists():
        raise FileNotFoundError("Trained model artifacts not found; run the documented training pipeline first")
    model = joblib.load(model_path)
    metadata = json.loads(metadata_path.read_text(encoding="utf-8"))
    if not metadata.get("feature_names_and_order"):
        raise ValueError("Model metadata has no feature order")
    return model, metadata


def validate_features(features: Mapping[str, Any], feature_names: list[str]) -> dict[str, Any]:
    if not isinstance(features, Mapping):
        raise TypeError("features must be a mapping of feature name to value")
    missing = sorted(set(feature_names) - set(features))
    extra = sorted(set(features) - set(feature_names))
    if missing or extra:
        raise ValueError(f"Feature keys must match model schema; missing={missing}, unexpected={extra}")
    clean: dict[str, Any] = {}
    for name in feature_names:
        value = features[name]
        if name == "zone":
            if str(value) not in {"1", "2", "3", "4", "5"}:
                raise ValueError("zone must be one of '1', '2', '3', '4', '5'")
            clean[name] = str(value)
            continue
        if value is None:
            clean[name] = float("nan")
            continue
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            raise TypeError(f"{name} must be a number or None")
        number = float(value)
        if not math.isfinite(number):
            raise ValueError(f"{name} must be finite or None")
        if (name == "soil_moisture" or name.startswith("soil_moisture_lag_") or name.startswith("soil_moisture_mean_past_")) and not 0 <= number <= 100:
            raise ValueError(f"{name} must be between 0 and 100")
        if name == "weather_humidity" and not 0 <= number <= 100:
            raise ValueError("weather_humidity must be between 0 and 100")
        if name.endswith("_sin") or name.endswith("_cos"):
            if not -1.000001 <= number <= 1.000001:
                raise ValueError(f"{name} must be between -1 and 1")
        if name.startswith("irrigation_minutes_") and not 0 <= number <= 1440:
            raise ValueError(f"{name} must be between 0 and 1440")
        if name == "soil_moisture_age_minutes" and not 0 <= number <= 1440:
            raise ValueError("soil_moisture_age_minutes must be between 0 and 1440")
        clean[name] = number
    return clean


def predict_24h(features: Mapping[str, Any], model=None, metadata=None) -> dict[str, Any]:
    if model is None or metadata is None:
        model, metadata = load_artifacts()
    names = metadata["feature_names_and_order"]
    clean = validate_features(features, names)
    frame = pd.DataFrame([[clean[n] for n in names]], columns=names)
    value = float(model.predict(frame)[0])
    return {"predicted_soil_moisture_24h": value,
            "model_version": metadata["model_version"],
            "prediction_metadata": {"prediction_timestamp_utc": datetime.now(timezone.utc).isoformat(),
                                    "horizon_hours": 24, "zone": clean["zone"],
                                    "features_used": names,
                                    "prediction_is_clipped": False}}
