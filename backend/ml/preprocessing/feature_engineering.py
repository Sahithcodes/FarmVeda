"""Leakage-safe causal feature construction on each zone's 10-minute grid."""
from __future__ import annotations

import numpy as np
import pandas as pd

TARGET = "target_point_24h"
HORIZON = pd.Timedelta(hours=24)
NUMERIC_FEATURES = [
    "soil_moisture", "soil_moisture_lag_1h", "soil_moisture_lag_6h",
    "soil_moisture_lag_24h", "soil_moisture_mean_past_1h",
    "soil_moisture_mean_past_6h", "soil_moisture_mean_past_24h",
    "soil_moisture_age_minutes", "soil_temperature_0-7cm",
    "soil_temperature_7-18cm", "weather_temp", "weather_humidity",
    "weather_rain", "weather_pressure", "weather_wind_speed",
    "weather_radiation", "irrigation_minutes_past_1h",
    "irrigation_minutes_past_4h", "irrigation_minutes_past_24h",
    "hour_sin", "hour_cos", "weekday_sin", "weekday_cos",
    "month_sin", "month_cos",
]
CATEGORICAL_FEATURES = ["zone"]
FEATURES = NUMERIC_FEATURES + CATEGORICAL_FEATURES


def add_features(zone_df: pd.DataFrame, zone: int, source: str) -> pd.DataFrame:
    """Add features using t and earlier rows, and target from exact t + 24 hours."""
    df = zone_df.copy()
    df["ts"] = pd.to_datetime(df["ts"], errors="coerce")
    df = df.dropna(subset=["ts"]).sort_values("ts").drop_duplicates(subset=["ts"], keep="first").reset_index(drop=True)
    df["zone"] = str(zone)
    df["source"] = source
    moisture = pd.to_numeric(df["soil_moisture"], errors="coerce")
    # Historical as-of state, bounded to 24 h; this carries only a measured past value.
    asof_moisture = moisture.ffill(limit=144)
    last_valid_ts = df["ts"].where(moisture.notna()).ffill(limit=144)
    df["soil_moisture_age_minutes"] = (df["ts"] - last_valid_ts).dt.total_seconds() / 60
    for hours in (1, 6, 24):
        df[f"soil_moisture_lag_{hours}h"] = asof_moisture.shift(hours * 6)
    past = asof_moisture.shift(1)
    for hours, samples in ((1, 6), (6, 36), (24, 144)):
        df[f"soil_moisture_mean_past_{hours}h"] = past.rolling(samples, min_periods=1).mean()
    # Current-bin duration is not fully known at its left-edge timestamp. Use completed bins only.
    duration = pd.to_numeric(df["irrigation_duration_minutes"], errors="coerce").fillna(0).shift(1)
    for hours, samples in ((1, 6), (4, 24), (24, 144)):
        df[f"irrigation_minutes_past_{hours}h"] = duration.rolling(samples, min_periods=1).sum()
    ts = df["ts"]
    hour = ts.dt.hour + ts.dt.minute / 60
    weekday = ts.dt.dayofweek
    month = ts.dt.month - 1
    df["hour_sin"], df["hour_cos"] = np.sin(2 * np.pi * hour / 24), np.cos(2 * np.pi * hour / 24)
    df["weekday_sin"], df["weekday_cos"] = np.sin(2 * np.pi * weekday / 7), np.cos(2 * np.pi * weekday / 7)
    df["month_sin"], df["month_cos"] = np.sin(2 * np.pi * month / 12), np.cos(2 * np.pi * month / 12)
    # Key each measured label at its prediction time, i.e. observed_at - 24 h.
    future = pd.DataFrame({"ts": ts - HORIZON, TARGET: moisture})
    df = df.merge(future, on="ts", how="left", validate="one_to_one")
    return df


def assert_no_leakage(features: list[str] | tuple[str, ...]) -> None:
    forbidden = {TARGET, "target_mean_24h", "real_moisture_delta", "water_vol_to_24h", "water_vol_past_4h", "liters_total", "irrigation_duration_minutes"}
    bad = sorted(set(features) & forbidden)
    if bad:
        raise ValueError(f"Forbidden or future-derived feature(s): {bad}")
    if not all(isinstance(name, str) for name in features):
        raise TypeError("Feature names must be strings")
