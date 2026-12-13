""""Production ML Inference Service for FarmVeda.

Loads trained HistGradientBoosting models and runs inference using the
production feature engineering service. Provides structured results with
model versions, prediction timestamps, data quality, and fallback reasons.
"""
from __future__ import annotations

import logging
import math
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Optional
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sqlalchemy.orm import Session

from app.ml_config import ML_FEATURES
from app.services.feature_engineering import (
    generate_features,
    FeatureResult,
    FeatureQuality,
    UnavailableFeature,
)

log = logging.getLogger(__name__)

# Model paths — prefer the new Random Forest / LightGBM volume+schedule models
# trained by backend/ml/irrigation/train_volume_schedule.py; fall back to the
# legacy HistGradientBoosting artifacts if the new ones are absent.
ML_MODELS_DIR = Path(__file__).resolve().parents[2] / "ml" / "models"
CLASSIFIER_PATH = ML_MODELS_DIR / "irrigation_random_forest_classifier.joblib"
REGRESSOR_PATH = ML_MODELS_DIR / "irrigation_random_forest_regressor.joblib"
LEGACY_CLASSIFIER_PATH = ML_MODELS_DIR / "irrigation_classifier.joblib"
LEGACY_REGRESSOR_PATH = ML_MODELS_DIR / "irrigation_regressor.joblib"
METADATA_PATH = ML_MODELS_DIR / "irrigation_volume_schedule_metadata.json"
LEGACY_METADATA_PATH = ML_MODELS_DIR / "irrigation_metadata.json"


# --- Data Classes for Inference Results ---

@dataclass
class MLInferenceResult:
    """Structured result from ML inference."""
    field_id: str
    generated_at: datetime
    model_version: str
    recommendation_source: str  # "ml" or "rule_based"
    fallback_reason: Optional[str] = None
    safety_override: bool = False

    # ML outputs (None if rule_based)
    irrigation_probability: Optional[float] = None
    irrigation_required_within_6h: Optional[bool] = None
    predicted_irrigation_minutes: Optional[int] = None

    # Feature metadata
    feature_data_quality: Optional[dict[str, Any]] = None
    feature_order: Optional[list[str]] = None
    unavailable_features: Optional[list[dict[str, str]]] = None
    warnings: Optional[list[str]] = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "field_id": self.field_id,
            "generated_at": self.generated_at.isoformat(),
            "model_version": self.model_version,
            "recommendation_source": self.recommendation_source,
            "fallback_reason": self.fallback_reason,
            "safety_override": self.safety_override,
            "irrigation_probability": self.irrigation_probability,
            "irrigation_required_within_6h": self.irrigation_required_within_6h,
            "predicted_irrigation_minutes": self.predicted_irrigation_minutes,
            "feature_data_quality": self.feature_data_quality,
            "feature_order": self.feature_order,
            "unavailable_features": self.unavailable_features,
            "warnings": self.warnings,
        }


@dataclass
class ModelInfo:
    """Model metadata and load status."""
    classifier_loaded: bool = False
    regressor_loaded: bool = False
    model_version: Optional[str] = None
    feature_names: Optional[list[str]] = None
    trained_at: Optional[str] = None
    error: Optional[str] = None


# --- Global Model State (Lazy Loading) ---

_classifier = None
_regressor = None
_model_info: Optional[ModelInfo] = None
_load_attempted = False


def _load_models() -> bool:
    """Load ML models lazily. Returns True if successful."""
    global _classifier, _regressor, _model_info, _load_attempted

    if _load_attempted:
        return _classifier is not None and _regressor is not None

    _load_attempted = True

    try:
        # Prefer new Random Forest models; fall back to legacy HGB artifacts.
        clf_path = CLASSIFIER_PATH if CLASSIFIER_PATH.exists() else LEGACY_CLASSIFIER_PATH
        reg_path = REGRESSOR_PATH if REGRESSOR_PATH.exists() else LEGACY_REGRESSOR_PATH
        if not clf_path.exists() or not reg_path.exists():
            log.warning(f"Model files not found: {clf_path}, {reg_path}")
            _model_info = ModelInfo(error="Model files not found")
            return False

        _classifier = joblib.load(clf_path)
        _regressor = joblib.load(reg_path)

        # Load metadata
        model_version = "2.0.0"
        feature_names = ML_FEATURES
        trained_at = None
        meta_path = METADATA_PATH if METADATA_PATH.exists() else LEGACY_METADATA_PATH
        if meta_path.exists():
            import json
            with open(meta_path) as f:
                meta = json.load(f)
            model_version = meta.get("model_version", "2.0.0")
            feature_names = meta.get("feature_names", ML_FEATURES)
            trained_at = meta.get("trained_at")

        # Verify feature names match
        if hasattr(_classifier, "feature_names_in_"):
            clf_features = list(_classifier.feature_names_in_)
            if clf_features != feature_names:
                log.warning(f"Classifier feature names mismatch: {clf_features} vs {feature_names}")

        if hasattr(_regressor, "feature_names_in_"):
            reg_features = list(_regressor.feature_names_in_)
            if reg_features != feature_names:
                log.warning(f"Regressor feature names mismatch: {reg_features} vs {feature_names}")

        _model_info = ModelInfo(
            classifier_loaded=True,
            regressor_loaded=True,
            model_version=model_version,
            feature_names=feature_names,
            trained_at=trained_at,
        )
        log.info(f"ML models loaded successfully (version: {model_version})")
        return True

    except Exception as e:
        log.error(f"Failed to load ML models: {e}")
        _model_info = ModelInfo(error=str(e))
        _classifier = None
        _regressor = None
        return False


def get_model_info() -> ModelInfo:
    """Get model load status and metadata."""
    if _model_info is None:
        _load_models()
    return _model_info or ModelInfo(error="Models not loaded")


def _validate_feature_vector(features: list[float], feature_order: list[str]) -> tuple[bool, list[str]]:
    """Validate feature vector matches model expectations."""
    errors = []

    if len(features) != len(ML_FEATURES):
        errors.append(f"Expected {len(ML_FEATURES)} features, got {len(features)}")
    if feature_order != ML_FEATURES:
        errors.append("Feature order does not match ML_FEATURES")

    # Check for non-finite values that aren't NaN
    for i, (val, name) in enumerate(zip(features, feature_order)):
        if val is None or (not math.isfinite(val) and not (isinstance(val, float) and math.isnan(val))):
            errors.append(f"Feature {name} has invalid value: {val}")

    return len(errors) == 0, errors


def _run_classifier_inference(feature_df: pd.DataFrame) -> tuple[float, bool]:
    """Run classifier inference. Returns (probability, prediction)."""
    if _classifier is None:
        raise RuntimeError("Classifier not loaded")

    prob = float(_classifier.predict_proba(feature_df)[:, 1][0])
    # Classifier uses class_weight="balanced" -> threshold 0.5 is appropriate
    pred = int(prob >= 0.5)
    return prob, pred


def _run_regressor_inference(feature_df: pd.DataFrame) -> int:
    """Run regressor inference. Returns predicted minutes (non-negative integer)."""
    if _regressor is None:
        raise RuntimeError("Regressor not loaded")

    reg_pred = float(_regressor.predict(feature_df)[0])

    # Validate prediction
    if not math.isfinite(reg_pred):
        raise ValueError(f"Regressor returned non-finite value: {reg_pred}")

    # Clamp to non-negative and round
    predicted_minutes = max(0, int(round(reg_pred)))
    return predicted_minutes


def run_ml_inference(
    db: Session,
    field_id: str,
    reference_time: Optional[datetime] = None,
) -> MLInferenceResult:
    """Run complete ML inference for a field.

    This is the main entry point for production ML inference.
    """
    generated_at = datetime.now(timezone.utc)

    # Ensure models are loaded
    if not _load_models():
        model_info = get_model_info()
        return MLInferenceResult(
            field_id=field_id,
            generated_at=generated_at,
            model_version=model_info.model_version or "unknown",
            recommendation_source="rule_based",
            fallback_reason=f"ML models not loaded: {model_info.error}",
        )

    # Generate features using production feature engineering
    try:
        feature_result: FeatureResult = generate_features(db, field_id, reference_time)
    except Exception as e:
        log.warning(f"Feature generation failed for field {field_id}: {e}")
        return MLInferenceResult(
            field_id=field_id,
            generated_at=generated_at,
            model_version=get_model_info().model_version or "unknown",
            recommendation_source="rule_based",
            fallback_reason=f"Feature generation failed: {e}",
        )

    # Validate feature vector
    valid, errors = _validate_feature_vector(feature_result.features, feature_result.feature_order)
    if not valid:
        log.warning(f"Invalid feature vector for field {field_id}: {errors}")
        return MLInferenceResult(
            field_id=field_id,
            generated_at=generated_at,
            model_version=get_model_info().model_version,
            recommendation_source="rule_based",
            fallback_reason=f"Invalid features: {'; '.join(errors)}",
            feature_data_quality=feature_result.data_quality.to_dict(),
            feature_order=feature_result.feature_order,
            unavailable_features=[u.to_dict() for u in feature_result.unavailable_features],
            warnings=feature_result.warnings,
        )

    # Check for safety-critical missing features
    critical_unavailable = [u.feature for u in feature_result.unavailable_features if u.feature in {
        "soil_moisture",
        "moisture_change_1h",
        "moisture_change_6h",
        "moisture_change_24h",
    }]

    if critical_unavailable:
        # Missing critical sensor data - cannot produce reliable ML prediction
        # Determine fallback reason: if we have soil_moisture but missing moisture changes,
        # use crop_threshold_rule; otherwise use the detailed message
        has_soil_moisture = "soil_moisture" not in critical_unavailable
        only_moisture_changes_missing = has_soil_moisture and all(f.startswith("moisture_change_") for f in critical_unavailable)
        
        if only_moisture_changes_missing:
            fallback_reason = "crop_threshold_rule"
        else:
            fallback_reason = f"Critical sensor features unavailable: {', '.join(critical_unavailable)}"
        
        return MLInferenceResult(
            field_id=field_id,
            generated_at=generated_at,
            model_version=get_model_info().model_version,
            recommendation_source="rule_based",
            fallback_reason=fallback_reason,
            feature_data_quality=feature_result.data_quality.to_dict(),
            feature_order=feature_result.feature_order,
            unavailable_features=[u.to_dict() for u in feature_result.unavailable_features],
            warnings=feature_result.warnings,
        )

    # Check for stale sensor reading warning
    safety_override = False
    if "Soil moisture reading is stale" in (feature_result.warnings or []):
        safety_override = True

    # Prepare feature DataFrame for model inference (preserves feature names)
    feature_df = pd.DataFrame([feature_result.features], columns=feature_result.feature_order)

    # Run inference
    try:
        # Classifier: probability of irrigation within 6 hours
        prob, pred = _run_classifier_inference(feature_df)
        irrigation_required = bool(pred)

        # Regressor: predicted irrigation duration over next 24 hours
        predicted_minutes = _run_regressor_inference(feature_df)

        # Additional validation: if classifier says no irrigation, regressor output
        # should be treated as predicted duration if needed, not as recommendation
        if not irrigation_required and predicted_minutes > 0:
            # Model says no irrigation needed but predicts some duration
            # This can happen; log but don't override classifier
            log.debug(f"Classifier says no irrigation (prob={prob:.4f}) but regressor predicts {predicted_minutes} min")

        return MLInferenceResult(
            field_id=field_id,
            generated_at=generated_at,
            model_version=get_model_info().model_version,
            recommendation_source="ml",
            irrigation_probability=round(prob, 4),
            irrigation_required_within_6h=irrigation_required,
            predicted_irrigation_minutes=predicted_minutes,
            feature_data_quality=feature_result.data_quality.to_dict(),
            feature_order=feature_result.feature_order,
            unavailable_features=[u.to_dict() for u in feature_result.unavailable_features],
            warnings=feature_result.warnings,
            safety_override=safety_override,
        )

    except Exception as e:
        log.warning(f"ML inference failed for field {field_id}: {e}")
        return MLInferenceResult(
            field_id=field_id,
            generated_at=generated_at,
            model_version=get_model_info().model_version,
            recommendation_source="rule_based",
            fallback_reason=f"ML inference error: {e}",
            feature_data_quality=feature_result.data_quality.to_dict(),
            feature_order=feature_result.feature_order,
            unavailable_features=[u.to_dict() for u in feature_result.unavailable_features],
            warnings=feature_result.warnings,
            safety_override=safety_override,
        )


# --- Rule-based Fallback (for when ML is unavailable) ---

def run_rule_based_inference(
    db: Session,
    field_id: str,
    reference_time: Optional[datetime] = None,
) -> MLInferenceResult:
    """Run rule-based fallback inference using the existing logic from main.py."""
    from app.main import (
        SensorReading, IrrigationEvent, Field, Farm, WeatherRecord,
        project_moisture_six_hours, as_utc, settings, select, func, timedelta,
    )

    generated_at = datetime.now(timezone.utc)
    if reference_time is None:
        reference_time = generated_at
    else:
        reference_time = as_utc(reference_time)

    latest = db.scalar(
        select(SensorReading)
        .where(SensorReading.field_id == field_id)
        .order_by(SensorReading.recorded_at.desc())
    )

    recent = list(db.scalars(
        select(SensorReading)
        .where(
            SensorReading.field_id == field_id,
            SensorReading.soil_moisture.is_not(None),
            SensorReading.recorded_at >= reference_time - timedelta(hours=48),
        )
        .order_by(SensorReading.recorded_at.asc())
        .limit(500)
    ))

    projected = project_moisture_six_hours(recent)
    field = db.get(Field, field_id)
    farm = db.get(Farm, field.farm_id) if field else None

    model_version = get_model_info().model_version or "rule_based_v1"

    if not latest or reference_time - as_utc(latest.recorded_at) > timedelta(hours=24) or latest.soil_moisture is None:
        return MLInferenceResult(
            field_id=field_id,
            generated_at=generated_at,
            model_version=model_version,
            recommendation_source="rule_based",
            fallback_reason="No recent valid soil moisture reading",
        )

    thresholds = settings.thresholds()
    threshold = thresholds.get(field.crop_type.lower(), thresholds.get("default", 35))

    rain_recent = db.scalar(
        select(func.coalesce(func.sum(SensorReading.rainfall), 0))
        .where(
            SensorReading.field_id == field_id,
            SensorReading.recorded_at >= reference_time - timedelta(hours=24),
        )
    ) or 0

    current_dry = latest.soil_moisture < threshold
    predicted_dry = projected is not None and projected < threshold
    dry = current_dry or predicted_dry
    delay = dry and rain_recent >= 8

    if dry and not delay:
        recommendation = "irrigate_now"
    elif dry and delay:
        recommendation = "delay_irrigation"
    else:
        recommendation = "not_needed"

    # Suggested minutes based on threshold gap
    suggested_minutes = 0
    if dry:
        gap = threshold - (projected if projected is not None else latest.soil_moisture)
        suggested_minutes = max(15, min(120, int(gap * 2)))  # Rough heuristic

    return MLInferenceResult(
        field_id=field_id,
        generated_at=generated_at,
        model_version=model_version,
        recommendation_source="rule_based",
        fallback_reason="Rule-based threshold logic used",
        irrigation_probability=0.8 if dry else 0.2,
        irrigation_required_within_6h=dry,
        predicted_irrigation_minutes=suggested_minutes if dry and not delay else 0,
    )
