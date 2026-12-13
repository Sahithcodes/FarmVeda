"""Threshold-based alert evaluation service for FarmVeda.

Evaluates per-field alert conditions using FieldThreshold configuration
and the latest sensor readings / ML inference results. Creates in-app
Notification records for triggered alerts with deduplication.

Conditions evaluated:
  A. Low soil moisture (moisture < min_moisture) -> warning
  B. Critical soil moisture (moisture < critical_moisture) -> urgent
  C. Rapid moisture decline (6h change exceeds threshold) -> high
  D. ML irrigation probability (probability > configured threshold) -> normal
  E. Stale sensor data (reading older than staleness minutes) -> normal
"""

from __future__ import annotations

import json
import logging
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any, Optional
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.main import (
    Base,
    Field,
    FieldThreshold,
    Farm,
    Notification,
    SensorReading,
    User,
    as_utc,
    settings,
)

log = logging.getLogger(__name__)

from app.services.notification.delivery import CHANNEL_IN_APP, deliver_notification  # noqa: E402

# --- Alert severity / category constants ---

SEVERITY_LOW = "low"
SEVERITY_NORMAL = "normal"
SEVERITY_HIGH = "high"
SEVERITY_URGENT = "urgent"

TYPE_MOISTURE_LOW = "moisture_low"
TYPE_MOISTURE_CRITICAL = "moisture_critical"
TYPE_MOISTURE_DECLINE = "moisture_decline"
TYPE_ML_IRRIGATION = "ml_irrigation"
TYPE_STALE_SENSOR = "stale_sensor"
TYPE_TEMPERATURE_LOW = "temperature_low"
TYPE_TEMPERATURE_HIGH = "temperature_high"

CHANNEL_IN_APP = "in_app"


@dataclass
class AlertCondition:
    """A single evaluated alert condition."""
    alert_type: str
    priority: str
    title: str
    body: str
    measured_value: Optional[float]
    configured_threshold: Optional[float]
    data: dict[str, Any]


@dataclass
class AlertEvaluationResult:
    """Result of evaluating all conditions for a field."""
    field_id: str
    farm_id: str
    user_id: str
    evaluated_at: datetime
    conditions_checked: list[str]
    alerts_triggered: list[AlertCondition]
    errors: list[str]


def _load_thresholds(db: Session, field_id: str) -> Optional[FieldThreshold]:
    """Load the FieldThreshold record for a field."""
    return db.scalar(select(FieldThreshold).where(FieldThreshold.field_id == field_id))


def _load_latest_reading(db: Session, field_id: str) -> Optional[SensorReading]:
    """Load the most recent sensor reading for a field."""
    return db.scalar(
        select(SensorReading)
        .where(SensorReading.field_id == field_id)
        .order_by(SensorReading.recorded_at.desc())
    )


def _load_recent_readings(
    db: Session,
    field_id: str,
    hours: int = 6,
    reference_time: Optional[datetime] = None,
) -> list[SensorReading]:
    """Load recent sensor readings for a field within the given window."""
    if reference_time is None:
        reference_time = datetime.now(timezone.utc)
    cutoff = reference_time - timedelta(hours=hours)
    return list(
        db.scalars(
            select(SensorReading)
            .where(
                SensorReading.field_id == field_id,
                SensorReading.soil_moisture.is_not(None),
                SensorReading.recorded_at >= cutoff,
            )
            .order_by(SensorReading.recorded_at.asc())
        )
    )


def _notification_field_id(n: Notification) -> Optional[str]:
    """Extract field_id from a notification's JSON data column."""
    try:
        data = json.loads(n.data or "{}")
        return data.get("field_id")
    except Exception:
        return None


def _find_existing_unresolved_alert(
    db: Session,
    user_id: str,
    field_id: str,
    alert_type: str,
) -> Optional[Notification]:
    """Find an existing unread, unresolved alert for this field and type."""
    rows = db.scalars(
        select(Notification).where(
            Notification.user_id == user_id,
            Notification.type == alert_type,
            Notification.read == False,  # noqa: E712
            Notification.resolved == False,  # noqa: E712
        )
    ).all()
    for n in rows:
        if _notification_field_id(n) == field_id:
            return n
    return None


def _resolve_existing_alerts(
    db: Session,
    user_id: str,
    field_id: str,
    alert_type: str,
) -> int:
    """Mark existing unresolved alerts of this type for this field as resolved."""
    rows = db.scalars(
        select(Notification).where(
            Notification.user_id == user_id,
            Notification.type == alert_type,
            Notification.read == False,  # noqa: E712
            Notification.resolved == False,  # noqa: E712
        )
    ).all()
    count = 0
    now = datetime.now(timezone.utc)
    for n in rows:
        if _notification_field_id(n) != field_id:
            continue
        n.resolved = True
        n.resolved_at = now
        count += 1
    return count


def _create_alert(
    db: Session,
    user: User,
    farm_id: str,
    field_id: str,
    condition: AlertCondition,
) -> Notification:
    """Create a new in-app notification for an alert condition and deliver it
    across the user's enabled channels (web push, sms, email, in-app)."""
    data_payload = {
        "field_id": field_id,
        "farm_id": farm_id,
        "alert_type": condition.alert_type,
        "measured_value": condition.measured_value,
        "configured_threshold": condition.configured_threshold,
        "evaluated_at": datetime.now(timezone.utc).isoformat(),
        "url": f"/farms/{farm_id}/fields/{field_id}/alerts",
    }
    data_payload.update(condition.data)

    notification = Notification(
        id=str(uuid4()),
        user_id=user.id,
        title=condition.title,
        body=condition.body,
        channel=CHANNEL_IN_APP,
        type=condition.alert_type,
        priority=condition.priority,
        data=json.dumps(data_payload),
        read=False,
        resolved=False,
    )
    db.add(notification)
    db.flush()

    # --- Multi-channel delivery (degraded gracefully on provider issues) ---
    try:
        # channels=None -> resolved from user.notification_preferences
        deliver_notification(db, notification, user, None)
    except Exception as exc:  # pragma: no cover - delivery must not break alerting
        log.warning("Multi-channel delivery failed for alert %s: %s", notification.id, exc)

    return notification


def evaluate_low_moisture(
    latest: Optional[SensorReading],
    thresholds: Optional[FieldThreshold],
) -> Optional[AlertCondition]:
    """Condition A: Low soil moisture below min_moisture threshold."""
    if not thresholds or thresholds.min_moisture is None:
        return None
    if not latest or latest.soil_moisture is None:
        return None
    if latest.quality_status and latest.quality_status != "valid":
        return None
    if latest.soil_moisture >= thresholds.min_moisture:
        return None
    return AlertCondition(
        alert_type=TYPE_MOISTURE_LOW,
        priority=SEVERITY_HIGH,
        title=f"Soil moisture below minimum threshold",
        body=(
            f"Current soil moisture is {latest.soil_moisture:.1f}%, "
            f"below the configured minimum of {thresholds.min_moisture:.1f}%."
        ),
        measured_value=latest.soil_moisture,
        configured_threshold=thresholds.min_moisture,
        data={"condition": "low_moisture", "sensor_id": latest.sensor_id},
    )


def evaluate_critical_moisture(
    latest: Optional[SensorReading],
    thresholds: Optional[FieldThreshold],
) -> Optional[AlertCondition]:
    """Condition B: Critical soil moisture below critical_moisture threshold."""
    if not thresholds or thresholds.critical_moisture is None:
        return None
    if not latest or latest.soil_moisture is None:
        return None
    if latest.quality_status and latest.quality_status != "valid":
        return None
    if latest.soil_moisture >= thresholds.critical_moisture:
        return None
    return AlertCondition(
        alert_type=TYPE_MOISTURE_CRITICAL,
        priority=SEVERITY_URGENT,
        title=f"Soil moisture at critical level",
        body=(
            f"Current soil moisture is {latest.soil_moisture:.1f}%, "
            f"below the critical threshold of {thresholds.critical_moisture:.1f}%."
        ),
        measured_value=latest.soil_moisture,
        configured_threshold=thresholds.critical_moisture,
        data={"condition": "critical_moisture", "sensor_id": latest.sensor_id},
    )


def evaluate_rapid_decline(
    readings: list[SensorReading],
    thresholds: Optional[FieldThreshold],
) -> Optional[AlertCondition]:
    """Condition C: Rapid moisture decline over the configured window.

    Uses the difference between the earliest and latest reading within
    the staleness window (default 6h). A decline exceeding the configured
    threshold (rapid_decline_threshold_ppm, default 10 percentage points)
    within the window is considered rapid.
    """
    if not thresholds:
        return None
    if len(readings) < 2:
        return None
    valid = [r for r in readings if r.soil_moisture is not None and r.quality_status in (None, "valid")]
    if len(valid) < 2:
        return None
    first = valid[0]
    last = valid[-1]
    decline = first.soil_moisture - last.soil_moisture
    # Use configured threshold or default to 10 percentage points
    decline_threshold = thresholds.rapid_decline_threshold_ppm if thresholds.rapid_decline_threshold_ppm is not None else 10.0
    if decline < decline_threshold:
        return None
    hours = (last.recorded_at - first.recorded_at).total_seconds() / 3600.0
    return AlertCondition(
        alert_type=TYPE_MOISTURE_DECLINE,
        priority=SEVERITY_HIGH,
        title=f"Rapid soil moisture decline detected",
        body=(
            f"Soil moisture dropped {decline:.1f} percentage points over "
            f"{hours:.1f} hours (from {first.soil_moisture:.1f}% to {last.soil_moisture:.1f}%)."
        ),
        measured_value=decline,
        configured_threshold=decline_threshold,
        data={
            "condition": "rapid_decline",
            "start_moisture": first.soil_moisture,
            "end_moisture": last.soil_moisture,
            "window_hours": round(hours, 2),
            "sensor_id": last.sensor_id,
        },
    )


def evaluate_ml_irrigation_probability(
    ml_probability: Optional[float],
    thresholds: Optional[FieldThreshold],
) -> Optional[AlertCondition]:
    """Condition D: ML irrigation probability crosses configured threshold."""
    if not thresholds or thresholds.ml_irrigation_probability_threshold is None:
        return None
    if ml_probability is None:
        return None
    if not (0.0 <= ml_probability <= 1.0):
        return None
    if ml_probability <= thresholds.ml_irrigation_probability_threshold:
        return None
    return AlertCondition(
        alert_type=TYPE_ML_IRRIGATION,
        priority=SEVERITY_NORMAL,
        title=f"ML model recommends irrigation",
        body=(
            f"ML irrigation probability is {ml_probability:.0%}, "
            f"above the configured threshold of {thresholds.ml_irrigation_probability_threshold:.0%}."
        ),
        measured_value=ml_probability,
        configured_threshold=thresholds.ml_irrigation_probability_threshold,
        data={"condition": "ml_irrigation_probability"},
    )


def evaluate_stale_sensor(
    latest: Optional[SensorReading],
    thresholds: Optional[FieldThreshold],
    reference_time: Optional[datetime] = None,
) -> Optional[AlertCondition]:
    """Condition E: Sensor data staleness.

    Generates a sensor-data-quality alert (not a false low-moisture alert)
    when the latest reading is older than the configured staleness duration.
    Staleness is always evaluated against the current wall-clock time, not
    the reference_time passed from ingestion (which would be the reading's
    own timestamp and therefore never stale).
    """
    if not thresholds or thresholds.sensor_staleness_minutes is None:
        return None
    if not latest:
        return None
    now = datetime.now(timezone.utc)
    latest_at = as_utc(latest.recorded_at)
    age_minutes = (now - latest_at).total_seconds() / 60.0
    if age_minutes <= thresholds.sensor_staleness_minutes:
        return None
    return AlertCondition(
        alert_type=TYPE_STALE_SENSOR,
        priority=SEVERITY_NORMAL,
        title=f"Sensor data is stale",
        body=(
            f"Latest sensor reading is {age_minutes:.0f} minutes old, "
            f"exceeding the {thresholds.sensor_staleness_minutes}-minute staleness threshold."
        ),
        measured_value=age_minutes,
        configured_threshold=float(thresholds.sensor_staleness_minutes),
        data={
            "condition": "stale_sensor",
            "sensor_id": latest.sensor_id,
            "last_recorded_at": latest_at.isoformat(),
        },
    )


def evaluate_temperature_low(
    latest: Optional[SensorReading],
    thresholds: Optional[FieldThreshold],
) -> Optional[AlertCondition]:
    """Condition F: Temperature below configured minimum threshold."""
    if not thresholds or thresholds.min_temperature is None:
        return None
    if not latest or latest.temperature is None:
        return None
    if latest.quality_status and latest.quality_status != "valid":
        return None
    if latest.temperature >= thresholds.min_temperature:
        return None
    return AlertCondition(
        alert_type=TYPE_TEMPERATURE_LOW,
        priority=SEVERITY_HIGH,
        title=f"Temperature below minimum threshold",
        body=(
            f"Current temperature is {latest.temperature:.1f}°C, "
            f"below the configured minimum of {thresholds.min_temperature:.1f}°C."
        ),
        measured_value=latest.temperature,
        configured_threshold=thresholds.min_temperature,
        data={"condition": "temperature_low", "sensor_id": latest.sensor_id},
    )


def evaluate_temperature_high(
    latest: Optional[SensorReading],
    thresholds: Optional[FieldThreshold],
) -> Optional[AlertCondition]:
    """Condition G: Temperature above configured maximum threshold."""
    if not thresholds or thresholds.max_temperature is None:
        return None
    if not latest or latest.temperature is None:
        return None
    if latest.quality_status and latest.quality_status != "valid":
        return None
    if latest.temperature <= thresholds.max_temperature:
        return None
    return AlertCondition(
        alert_type=TYPE_TEMPERATURE_HIGH,
        priority=SEVERITY_HIGH,
        title=f"Temperature above maximum threshold",
        body=(
            f"Current temperature is {latest.temperature:.1f}°C, "
            f"above the configured maximum of {thresholds.max_temperature:.1f}°C."
        ),
        measured_value=latest.temperature,
        configured_threshold=thresholds.max_temperature,
        data={"condition": "temperature_high", "sensor_id": latest.sensor_id},
    )


def evaluate_field_alerts(
    db: Session,
    field_id: str,
    user_id: str,
    farm_id: str,
    reference_time: Optional[datetime] = None,
    ml_probability: Optional[float] = None,
) -> AlertEvaluationResult:
    """Evaluate all alert conditions for a field and create notifications.

    This is the main entry point. It loads thresholds, sensor readings,
    evaluates each condition, handles deduplication, and persists new
    alerts. Evaluation errors are captured but do not raise.

    Args:
        db: Database session.
        field_id: Field to evaluate.
        user_id: Owner user (for notification recipient).
        farm_id: Farm containing the field.
        reference_time: Time reference for staleness checks (defaults to now).
        ml_probability: Optional ML irrigation probability from a prior inference run.

    Returns:
        AlertEvaluationResult with triggered conditions and any errors.
    """
    if reference_time is None:
        reference_time = datetime.now(timezone.utc)

    user = db.get(User, user_id)

    errors: list[str] = []
    conditions_checked: list[str] = []
    alerts_triggered: list[AlertCondition] = []

    try:
        thresholds = _load_thresholds(db, field_id)
    except Exception as exc:
        errors.append(f"Failed to load thresholds: {exc}")
        thresholds = None

    try:
        latest = _load_latest_reading(db, field_id)
    except Exception as exc:
        errors.append(f"Failed to load latest reading: {exc}")
        latest = None

    try:
        recent = _load_recent_readings(db, field_id, hours=6, reference_time=reference_time)
    except Exception as exc:
        errors.append(f"Failed to load recent readings: {exc}")
        recent = []

    # --- Condition A: Low soil moisture ---
    conditions_checked.append(TYPE_MOISTURE_LOW)
    active_types: set[str] = set()
    try:
        cond = evaluate_low_moisture(latest, thresholds)
        if cond:
            active_types.add(TYPE_MOISTURE_LOW)
            existing = _find_existing_unresolved_alert(db, user_id, field_id, TYPE_MOISTURE_LOW)
            if not existing:
                _create_alert(db, user, farm_id, field_id, cond)
                alerts_triggered.append(cond)
    except Exception as exc:
        errors.append(f"Low moisture evaluation failed: {exc}")

    # --- Condition B: Critical soil moisture ---
    conditions_checked.append(TYPE_MOISTURE_CRITICAL)
    try:
        cond = evaluate_critical_moisture(latest, thresholds)
        if cond:
            active_types.add(TYPE_MOISTURE_CRITICAL)
            existing = _find_existing_unresolved_alert(db, user_id, field_id, TYPE_MOISTURE_CRITICAL)
            if not existing:
                _create_alert(db, user, farm_id, field_id, cond)
                alerts_triggered.append(cond)
    except Exception as exc:
        errors.append(f"Critical moisture evaluation failed: {exc}")

    # --- Condition C: Rapid moisture decline ---
    conditions_checked.append(TYPE_MOISTURE_DECLINE)
    try:
        cond = evaluate_rapid_decline(recent, thresholds)
        if cond:
            active_types.add(TYPE_MOISTURE_DECLINE)
            existing = _find_existing_unresolved_alert(db, user_id, field_id, TYPE_MOISTURE_DECLINE)
            if not existing:
                _create_alert(db, user, farm_id, field_id, cond)
                alerts_triggered.append(cond)
    except Exception as exc:
        errors.append(f"Rapid decline evaluation failed: {exc}")

    # --- Condition D: ML irrigation probability ---
    conditions_checked.append(TYPE_ML_IRRIGATION)
    try:
        cond = evaluate_ml_irrigation_probability(ml_probability, thresholds)
        if cond:
            active_types.add(TYPE_ML_IRRIGATION)
            existing = _find_existing_unresolved_alert(db, user_id, field_id, TYPE_ML_IRRIGATION)
            if not existing:
                _create_alert(db, user, farm_id, field_id, cond)
                alerts_triggered.append(cond)
    except Exception as exc:
        errors.append(f"ML probability evaluation failed: {exc}")

    # --- Condition E: Stale sensor data ---
    conditions_checked.append(TYPE_STALE_SENSOR)
    try:
        cond = evaluate_stale_sensor(latest, thresholds, reference_time)
        if cond:
            active_types.add(TYPE_STALE_SENSOR)
            existing = _find_existing_unresolved_alert(db, user_id, field_id, TYPE_STALE_SENSOR)
            if not existing:
                _create_alert(db, user, farm_id, field_id, cond)
                alerts_triggered.append(cond)
    except Exception as exc:
        errors.append(f"Stale sensor evaluation failed: {exc}")

    # --- Condition F: Low temperature ---
    conditions_checked.append(TYPE_TEMPERATURE_LOW)
    try:
        cond = evaluate_temperature_low(latest, thresholds)
        if cond:
            active_types.add(TYPE_TEMPERATURE_LOW)
            existing = _find_existing_unresolved_alert(db, user_id, field_id, TYPE_TEMPERATURE_LOW)
            if not existing:
                _create_alert(db, user, farm_id, field_id, cond)
                alerts_triggered.append(cond)
    except Exception as exc:
        errors.append(f"Low temperature evaluation failed: {exc}")

    # --- Condition G: High temperature ---
    conditions_checked.append(TYPE_TEMPERATURE_HIGH)
    try:
        cond = evaluate_temperature_high(latest, thresholds)
        if cond:
            active_types.add(TYPE_TEMPERATURE_HIGH)
            existing = _find_existing_unresolved_alert(db, user_id, field_id, TYPE_TEMPERATURE_HIGH)
            if not existing:
                _create_alert(db, user, farm_id, field_id, cond)
                alerts_triggered.append(cond)
    except Exception as exc:
        errors.append(f"High temperature evaluation failed: {exc}")

    # --- Resolution: mark resolved alerts for conditions that are no longer active ---
    all_types = [
        TYPE_MOISTURE_LOW,
        TYPE_MOISTURE_CRITICAL,
        TYPE_MOISTURE_DECLINE,
        TYPE_ML_IRRIGATION,
        TYPE_STALE_SENSOR,
        TYPE_TEMPERATURE_LOW,
        TYPE_TEMPERATURE_HIGH,
    ]
    for alert_type in all_types:
        if alert_type not in active_types:
            try:
                _resolve_existing_alerts(db, user_id, field_id, alert_type)
            except Exception as exc:
                errors.append(f"Resolution tracking failed for {alert_type}: {exc}")

    try:
        db.flush()
    except Exception as exc:
        errors.append(f"Failed to persist alerts: {exc}")

    return AlertEvaluationResult(
        field_id=field_id,
        farm_id=farm_id,
        user_id=user_id,
        evaluated_at=reference_time,
        conditions_checked=conditions_checked,
        alerts_triggered=alerts_triggered,
        errors=errors,
    )


def evaluate_from_latest_ml_inference(
    db: Session,
    field_id: str,
    user_id: str,
    farm_id: str,
    reference_time: Optional[datetime] = None,
) -> AlertEvaluationResult:
    """Convenience wrapper that runs ML inference then evaluates alerts.

    Does NOT block on notification delivery. Evaluation errors are isolated.
    """
    from app.services.ml_inference import run_ml_inference

    ml_result = None
    ml_probability = None
    try:
        ml_result = run_ml_inference(db, field_id, reference_time)
        ml_probability = ml_result.irrigation_probability
    except Exception as exc:
        log.warning(f"ML inference failed during alert evaluation for field {field_id}: {exc}")

    return evaluate_field_alerts(
        db=db,
        field_id=field_id,
        user_id=user_id,
        farm_id=farm_id,
        reference_time=reference_time,
        ml_probability=ml_probability,
    )
