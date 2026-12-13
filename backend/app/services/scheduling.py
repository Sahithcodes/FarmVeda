"""Irrigation Schedule Optimizer for FarmVeda.

Converts validated ML irrigation recommendations into actionable, time-slotted
irrigation plans per field. Supports multiple optimization strategies and
configurable field-level constraints (allowed watering windows, max session
duration, inter-session buffer, water budget, equipment flow rate).
"""
from __future__ import annotations

import logging
from dataclasses import dataclass, field
from datetime import datetime, time, timedelta, timezone
from typing import Any, Optional
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import select
from sqlalchemy.orm import Session

from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from app.services.ml_inference import MLInferenceResult

if TYPE_CHECKING:
    from app.main import Field, Farm, SensorReading, IrrigationSchedule, IrrigationEvent, WeatherRecord, as_utc, settings

log = logging.getLogger(__name__)


# --------------------------------------------------------------------------- #
# Data structures
# --------------------------------------------------------------------------- #

@dataclass
class ScheduleSlot:
    """A single irrigation time slot."""
    start_at: datetime
    duration_minutes: int
    end_at: datetime
    reason: str
    confidence: str
    strategy: str = "balanced"
    water_volume_liters: Optional[float] = None


@dataclass
class SchedulePlan:
    """A complete candidate irrigation plan (one or more slots)."""
    slots: list[ScheduleSlot]
    total_duration_minutes: int
    total_water_volume_liters: Optional[float]
    score: float
    strategy: str
    reason: str

    @property
    def first_slot_start(self) -> Optional[datetime]:
        return self.slots[0].start_at if self.slots else None


@dataclass
class SchedulingConstraints:
    """Field-specific constraints for schedule optimization."""
    # Allowed local-time irrigation windows (start, end) per day.
    allowed_windows: list[tuple[time, time]] = field(default_factory=lambda: [(time(6, 0), time(10, 0)), (time(16, 0), time(20, 0))])
    # Maximum minutes per irrigation session.
    max_session_minutes: int = 120
    # Minimum buffer (minutes) between consecutive sessions / existing schedules.
    buffer_minutes: int = 30
    # Max total water volume (litres) per day; None = unconstrained.
    daily_water_budget_liters: Optional[float] = None
    # Max lookahead horizon (hours) for scheduling.
    max_lookahead_hours: int = 24
    # Prefer early-morning windows when scores tie.
    prefer_early_windows: bool = True


@dataclass
class SchedulingResult:
    """Result of the scheduling optimization."""
    field_id: str
    generated_at: datetime
    recommendation_source: str
    irrigation_probability: Optional[float] = None
    irrigation_required_within_6h: Optional[bool] = None
    predicted_irrigation_minutes: Optional[int] = None
    model_version: Optional[str] = None
    schedules_generated: list = field(default_factory=list)
    status: str = "insufficient_data"
    reason: str = ""
    warnings: list = field(default_factory=list)
    fallback_reason: Optional[str] = None
    safety_override: bool = False
    water_volume_liters: Optional[float] = None
    flow_rate_lph: Optional[float] = None
    volume_calculation_note: Optional[str] = None
    constraints_used: Optional[dict[str, Any]] = None
    candidate_plans: list = field(default_factory=list)
    selected_strategy: Optional[str] = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "field_id": self.field_id,
            "generated_at": self.generated_at.isoformat(),
            "recommendation_source": self.recommendation_source,
            "irrigation_probability": self.irrigation_probability,
            "irrigation_required_within_6h": self.irrigation_required_within_6h,
            "predicted_irrigation_minutes": self.predicted_irrigation_minutes,
            "model_version": self.model_version,
            "schedules": [
                {
                    "start_at": s.start_at.isoformat(),
                    "end_at": s.end_at.isoformat(),
                    "duration_minutes": s.duration_minutes,
                    "reason": s.reason,
                    "confidence": s.confidence,
                    "strategy": s.strategy,
                    "water_volume_liters": s.water_volume_liters,
                }
                for s in self.schedules_generated
            ],
            "status": self.status,
            "reason": self.reason,
            "warnings": self.warnings,
            "fallback_reason": self.fallback_reason,
            "safety_override": self.safety_override,
            "water_volume_liters": self.water_volume_liters,
            "flow_rate_lph": self.flow_rate_lph,
            "volume_calculation_note": self.volume_calculation_note,
            "constraints_used": self.constraints_used,
            "candidate_plans": [
                {
                    "strategy": p.strategy,
                    "score": p.score,
                    "total_duration_minutes": p.total_duration_minutes,
                    "total_water_volume_liters": p.total_water_volume_liters,
                    "reason": p.reason,
                    "slots": [
                        {
                            "start_at": s.start_at.isoformat(),
                            "end_at": s.end_at.isoformat(),
                            "duration_minutes": s.duration_minutes,
                            "reason": s.reason,
                            "confidence": s.confidence,
                        }
                        for s in p.slots
                    ],
                }
                for p in self.candidate_plans
            ],
            "selected_strategy": self.selected_strategy,
        }


@dataclass
class EquipmentInfo:
    """Irrigation equipment information for volume calculation."""
    has_flow_rate: bool = False
    flow_rate_lph: Optional[float] = None
    equipment_type: Optional[str] = None
    notes: str = ""


# --------------------------------------------------------------------------- #
# Helpers
# --------------------------------------------------------------------------- #

def _validate_iana_timezone(tz_str: str) -> Optional[ZoneInfo]:
    try:
        return ZoneInfo(tz_str)
    except ZoneInfoNotFoundError:
        return None


def _get_farm_timezone(db: Session, farm_id: str) -> Optional[ZoneInfo]:
    from app.main import Farm
    farm = db.get(Farm, farm_id)
    if not farm or not farm.timezone:
        return None
    return _validate_iana_timezone(farm.timezone)


def _get_equipment_info(db: Session, field_id: str) -> EquipmentInfo:
    from app.main import Field
    field = db.get(Field, field_id)
    if not field:
        return EquipmentInfo(notes="Field not found")
    flow_rate = field.flow_rate_lph
    if flow_rate and flow_rate > 0:
        return EquipmentInfo(
            has_flow_rate=True,
            flow_rate_lph=float(flow_rate),
            equipment_type="Pump",
            notes=f"Flow rate {flow_rate} LPH configured for this field.",
        )
    return EquipmentInfo(
        has_flow_rate=False,
        flow_rate_lph=None,
        notes="No equipment flow rate stored in database. Water volume cannot be estimated.",
    )


def _calculate_water_volume(duration_minutes: int, flow_rate_lph: float) -> float:
    return round(flow_rate_lph * duration_minutes / 60.0, 2)


def _get_rainfall_forecast(db: Session, farm_id: str, reference_time: datetime) -> tuple[Optional[float], float]:
    from app.main import WeatherRecord, as_utc
    record = db.scalar(
        select(WeatherRecord)
        .where(WeatherRecord.farm_id == farm_id)
        .order_by(WeatherRecord.observed_at.desc())
    )
    if not record:
        return None, float("inf")
    observed_at = as_utc(record.observed_at)
    age_hours = (reference_time - observed_at).total_seconds() / 3600.0
    if age_hours > 3:
        return None, age_hours
    try:
        import json
        payload = json.loads(record.payload)
        rain_1h = payload.get("rain", {}).get("1h", 0.0)
        rain_3h = payload.get("rain", {}).get("3h", 0.0)
        return rain_1h or rain_3h or 0.0, age_hours
    except (json.JSONDecodeError, KeyError, TypeError):
        return None, age_hours


def _get_existing_schedules(db: Session, field_id: str, reference_time: datetime):
    from app.main import IrrigationSchedule
    return list(db.scalars(
        select(IrrigationSchedule)
        .where(
            IrrigationSchedule.field_id == field_id,
            IrrigationSchedule.start_at >= reference_time,
            IrrigationSchedule.status.in_(["scheduled", "pending"])
        )
        .order_by(IrrigationSchedule.start_at.asc())
    ))


def _has_schedule_conflict(new_start: datetime, new_end: datetime, existing_schedules: list, buffer_minutes: int = 30) -> bool:
    from app.main import as_utc
    buffer = timedelta(minutes=buffer_minutes)
    for sched in existing_schedules:
        existing_start = as_utc(sched.start_at)
        existing_end = existing_start + timedelta(minutes=sched.duration_minutes)
        if new_start - buffer < existing_end and new_end + buffer > existing_start:
            return True
    return False


def _default_constraints() -> SchedulingConstraints:
    return SchedulingConstraints()


# --------------------------------------------------------------------------- #
# Window / slot generation
# --------------------------------------------------------------------------- #

def _generate_candidate_slots(
    reference_time: datetime,
    total_duration_minutes: int,
    constraints: SchedulingConstraints,
    farm_tz: Optional[ZoneInfo],
    existing_schedules: list,
    rainfall_mm: Optional[float],
    max_lookahead_hours: int,
) -> list[ScheduleSlot]:
    """Split total duration into session slots across allowed windows."""
    if farm_tz is None:
        farm_tz = timezone.utc
    local_now = reference_time.astimezone(farm_tz)
    allowed_windows = constraints.allowed_windows or [(time(6, 0), time(10, 0)), (time(16, 0), time(20, 0))]
    slots: list[ScheduleSlot] = []
    remaining = total_duration_minutes

    for day_offset in range(3):
        if remaining <= 0:
            break
        check_date = (local_now + timedelta(days=day_offset)).date()
        for window_start, window_end in allowed_windows:
            if remaining <= 0:
                break
            window_start_dt = datetime.combine(check_date, window_start, tzinfo=farm_tz)
            window_end_dt = datetime.combine(check_date, window_end, tzinfo=farm_tz)
            window_start_utc = window_start_dt.astimezone(timezone.utc)
            window_end_utc = window_end_dt.astimezone(timezone.utc)

            if window_end_utc <= reference_time:
                continue
            if window_start_utc > reference_time + timedelta(hours=max_lookahead_hours):
                continue

            slot_start = max(window_start_utc, reference_time)
            session_len = min(remaining, constraints.max_session_minutes)
            slot_end = slot_start + timedelta(minutes=session_len)

            # Trim session to fit inside the window.
            if slot_end > window_end_utc:
                session_len = int((window_end_utc - slot_start).total_seconds() // 60)
                slot_end = slot_start + timedelta(minutes=session_len)
            if session_len <= 0:
                continue

            if _has_schedule_conflict(slot_start, slot_end, existing_schedules, constraints.buffer_minutes):
                continue

            confidence = "high"
            reason = "Optimal irrigation window"
            if rainfall_mm is not None and rainfall_mm >= 5:
                confidence = "low"
                reason = f"Rainfall forecast: {rainfall_mm}mm — consider delaying"
            elif rainfall_mm is not None and rainfall_mm >= 2:
                confidence = "medium"
                reason = f"Light rainfall forecast: {rainfall_mm}mm"

            slots.append(ScheduleSlot(
                start_at=slot_start,
                duration_minutes=session_len,
                end_at=slot_end,
                reason=reason,
                confidence=confidence,
            ))
            remaining -= session_len

    return slots


def _score_plan(plan: SchedulePlan, constraints: SchedulingConstraints, reference_time: datetime, rainfall_mm: Optional[float]) -> float:
    """Score a candidate plan; higher is better."""
    score = 100.0

    # Prefer earlier start (sooner irrigation when needed).
    if plan.first_slot_start is not None:
        delay_hours = (plan.first_slot_start - reference_time).total_seconds() / 3600.0
        score -= min(delay_hours * 2.0, 30.0)

    # Prefer fewer, longer sessions (less pump wear).
    if len(plan.slots) > 1:
        score -= (len(plan.slots) - 1) * 5.0

    # Penalize plans scheduled during forecast rain.
    if rainfall_mm is not None and rainfall_mm >= 2:
        score -= rainfall_mm * 3.0

    # Prefer early windows (cooler, less evaporation).
    if constraints.prefer_early_windows and plan.slots:
        first_hour = plan.slots[0].start_at.astimezone(timezone.utc).hour
        if 4 <= first_hour <= 10:
            score += 5.0

    return round(score, 2)


def _build_plans(
    reference_time: datetime,
    total_duration_minutes: int,
    constraints: SchedulingConstraints,
    farm_tz: Optional[ZoneInfo],
    existing_schedules: list,
    rainfall_mm: Optional[float],
    flow_rate_lph: Optional[float],
) -> list[SchedulePlan]:
    """Build and score multiple candidate plans using different strategies."""
    strategies = ["balanced", "water_efficient", "early_window", "late_window"]
    plans: list[SchedulePlan] = []

    for strategy in strategies:
        cs = SchedulingConstraints(
            allowed_windows=constraints.allowed_windows,
            max_session_minutes=constraints.max_session_minutes,
            buffer_minutes=constraints.buffer_minutes,
            daily_water_budget_liters=constraints.daily_water_budget_liters,
            max_lookahead_hours=constraints.max_lookahead_hours,
            prefer_early_windows=(strategy in ("balanced", "early_window")),
        )
        # For water-efficient, prefer shorter sessions across windows; for early/late, reorder windows.
        windows = list(cs.allowed_windows)
        if strategy == "late_window":
            windows = list(reversed(windows))
        cs.allowed_windows = windows

        slots = _generate_candidate_slots(
            reference_time, total_duration_minutes, cs, farm_tz, existing_schedules,
            rainfall_mm, cs.max_lookahead_hours,
        )
        if not slots:
            continue

        total_vol = None
        if flow_rate_lph:
            total_vol = _calculate_water_volume(sum(s.duration_minutes for s in slots), flow_rate_lph)

        # Apply water budget filter.
        if cs.daily_water_budget_liters is not None and total_vol is not None and total_vol > cs.daily_water_budget_liters:
            continue

        plan = SchedulePlan(
            slots=slots,
            total_duration_minutes=sum(s.duration_minutes for s in slots),
            total_water_volume_liters=total_vol,
            score=0.0,
            strategy=strategy,
            reason="",
        )
        plan.score = _score_plan(plan, cs, reference_time, rainfall_mm)
        plan.reason = f"{strategy} strategy — {len(slots)} slot(s), {plan.total_duration_minutes} min"
        plans.append(plan)

    plans.sort(key=lambda p: p.score, reverse=True)
    return plans


# --------------------------------------------------------------------------- #
# Status determination
# --------------------------------------------------------------------------- #

def _determine_scheduling_status(
    ml_result: MLInferenceResult,
    rainfall_mm: Optional[float],
    existing_schedules: list,
    sensor_age_hours: float,
) -> tuple[str, str, list[str]]:
    warnings = []
    if sensor_age_hours > 24:
        warnings.append(f"Soil moisture reading is {sensor_age_hours:.1f}h old (>24h threshold)")
    if ml_result.recommendation_source == "rule_based":
        warnings.append(f"Using rule-based fallback: {ml_result.fallback_reason or 'ML unavailable'}")
    if ml_result.irrigation_required_within_6h is False:
        return "not_required", "ML model predicts irrigation not required within 6 hours", warnings
    if existing_schedules:
        next_sched = existing_schedules[0]
        next_start = next_sched.start_at
        if hasattr(next_start, 'tzinfo') and next_start.tzinfo is not None:
            from app.main import as_utc
            next_start = as_utc(next_start)
        hours_until = (next_start - datetime.now(timezone.utc)).total_seconds() / 3600
        if hours_until < 6:
            return "deferred", f"Existing irrigation scheduled in {hours_until:.1f}h", warnings
    if rainfall_mm is not None and rainfall_mm >= 8:
        return "deferred", f"Significant rainfall forecast ({rainfall_mm}mm) — delaying irrigation", warnings
    if sensor_age_hours > 24:
        return "insufficient_data", "Sensor data too stale for reliable scheduling", warnings
    if ml_result.irrigation_required_within_6h is True:
        return "scheduled", "ML model recommends irrigation within 6 hours", warnings
    return "insufficient_data", "Unable to determine irrigation need", warnings


# --------------------------------------------------------------------------- #
# Public API
# --------------------------------------------------------------------------- #

def generate_irrigation_schedule(
    db: Session,
    field_id: str,
    reference_time: Optional[datetime] = None,
    constraints: Optional[SchedulingConstraints] = None,
) -> SchedulingResult:
    """Generate an optimized, time-slotted irrigation plan for a field.

    This is the main entry point. It runs ML inference, builds candidate
    schedules, selects the best plan, and returns a SchedulingResult.
    """
    from app.main import Field, Farm, SensorReading, IrrigationSchedule, as_utc
    from app.services.ml_inference import run_ml_inference, MLInferenceResult

    if reference_time is None:
        reference_time = datetime.now(timezone.utc)
    else:
        reference_time = as_utc(reference_time)
    generated_at = datetime.now(timezone.utc)

    field = db.get(Field, field_id)
    if not field:
        return SchedulingResult(field_id=field_id, generated_at=generated_at, recommendation_source="error", status="insufficient_data", reason=f"Field {field_id} not found")
    farm = db.get(Farm, field.farm_id)
    if not farm:
        return SchedulingResult(field_id=field_id, generated_at=generated_at, recommendation_source="error", status="insufficient_data", reason=f"Farm {field.farm_id} not found")

    farm_tz = _get_farm_timezone(db, farm.id)
    if farm_tz is None:
        log.warning(f"Farm {farm.id} has invalid timezone: {farm.timezone}")

    ml_result = run_ml_inference(db, field_id, reference_time)
    equipment = _get_equipment_info(db, field_id)
    rainfall_mm, weather_age_hours = _get_rainfall_forecast(db, farm.id, reference_time)
    if weather_age_hours > 3:
        ml_result.warnings = ml_result.warnings or []
        ml_result.warnings.append("Weather data is stale (more than 3h)")

    existing_schedules = _get_existing_schedules(db, field_id, reference_time)
    latest_reading = db.scalar(select(SensorReading).where(
        SensorReading.field_id == field_id,
        SensorReading.soil_moisture.is_not(None),
        SensorReading.quality_status == "valid",
    ).order_by(SensorReading.recorded_at.desc()))
    sensor_age_hours = 0.0
    if latest_reading:
        sensor_age_hours = (reference_time - as_utc(latest_reading.recorded_at)).total_seconds() / 3600.0

    status, reason, warnings = _determine_scheduling_status(ml_result, rainfall_mm, existing_schedules, sensor_age_hours)
    all_warnings = (ml_result.warnings or []) + warnings

    constraints = constraints or _default_constraints()
    result = SchedulingResult(
        field_id=field_id,
        generated_at=generated_at,
        recommendation_source=ml_result.recommendation_source,
        irrigation_probability=ml_result.irrigation_probability,
        irrigation_required_within_6h=ml_result.irrigation_required_within_6h,
        predicted_irrigation_minutes=ml_result.predicted_irrigation_minutes,
        model_version=ml_result.model_version,
        status=status,
        reason=reason,
        warnings=all_warnings,
        fallback_reason=ml_result.fallback_reason,
        safety_override=ml_result.safety_override,
        flow_rate_lph=equipment.flow_rate_lph,
        volume_calculation_note=equipment.notes,
        constraints_used={
            "allowed_windows": [[w[0].isoformat(), w[1].isoformat()] for w in constraints.allowed_windows],
            "max_session_minutes": constraints.max_session_minutes,
            "buffer_minutes": constraints.buffer_minutes,
            "daily_water_budget_liters": constraints.daily_water_budget_liters,
            "max_lookahead_hours": constraints.max_lookahead_hours,
        },
    )

    if status == "scheduled" and ml_result.predicted_irrigation_minutes and ml_result.predicted_irrigation_minutes > 0:
        total_duration = min(ml_result.predicted_irrigation_minutes, constraints.max_session_minutes * 3)
        plans = _build_plans(
            reference_time, total_duration, constraints, farm_tz, existing_schedules,
            rainfall_mm, equipment.flow_rate_lph,
        )
        if plans:
            best = plans[0]
            result.schedules_generated = best.slots
            result.selected_strategy = best.strategy
            result.water_volume_liters = best.total_water_volume_liters
            result.candidate_plans = plans
            result.status = "scheduled"
            result.reason = best.reason
        else:
            result.status = "deferred"
            result.reason = "No suitable irrigation window found (conflicts or outside allowed hours)"
    return result


def optimize_schedule(
    db: Session,
    field_id: str,
    reference_time: Optional[datetime] = None,
    constraints: Optional[SchedulingConstraints] = None,
) -> SchedulingResult:
    """Public alias for generate_irrigation_schedule (schedule optimization)."""
    return generate_irrigation_schedule(db, field_id, reference_time, constraints)


def confirm_schedule(db: Session, schedule_id: str, user_id: str):
    from app.main import IrrigationSchedule, Field, Farm
    schedule = db.scalar(select(IrrigationSchedule).join(Field).join(Farm).where(IrrigationSchedule.id == schedule_id, Farm.farmer_id == user_id))
    if not schedule:
        raise ValueError("Schedule not found or access denied")
    schedule.status = "confirmed"
    db.flush()
    return schedule


def cancel_schedule(db: Session, schedule_id: str, user_id: str):
    from app.main import IrrigationSchedule, Field, Farm
    schedule = db.scalar(select(IrrigationSchedule).join(Field).join(Farm).where(IrrigationSchedule.id == schedule_id, Farm.farmer_id == user_id))
    if not schedule:
        raise ValueError("Schedule not found or access denied")
    schedule.status = "cancelled"
    db.flush()
    return schedule


def complete_schedule(db: Session, schedule_id: str, user_id: str, actual_duration_minutes: Optional[int] = None, water_usage_liters: Optional[float] = None):
    from app.main import IrrigationSchedule, Field, Farm, IrrigationEvent
    schedule = db.scalar(select(IrrigationSchedule).join(Field).join(Farm).where(IrrigationSchedule.id == schedule_id, Farm.farmer_id == user_id))
    if not schedule:
        raise ValueError("Schedule not found or access denied")
    event = IrrigationEvent(
        field_id=schedule.field_id,
        mode=schedule.mode,
        start_at=schedule.start_at,
        end_at=datetime.now(timezone.utc),
        duration_minutes=actual_duration_minutes or schedule.duration_minutes,
        water_usage_liters=water_usage_liters,
        status="completed",
        source="farmer_confirmed",
    )
    db.add(event)
    schedule.status = "completed"
    db.flush()
    return event


def get_scheduling_recommendation(db: Session, field_id: str, user_id: str):
    from app.main import Field, Farm
    field = db.scalar(select(Field).join(Farm).where(Field.id == field_id, Farm.farmer_id == user_id))
    if not field:
        raise ValueError("Field not found or access denied")
    return generate_irrigation_schedule(db, field_id)
