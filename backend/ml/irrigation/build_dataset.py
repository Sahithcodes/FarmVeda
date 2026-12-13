"""Build causal, leakage-safe dataset for irrigation recommendation using only features FarmVeda can supply.

Dataset source: Arnesano Apulia field trial (2025).
"""
from __future__ import annotations

import io
import math
import os
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

import numpy as np
import pandas as pd

ML_DIR = Path(__file__).resolve().parents[1]
DATA_DIR = ML_DIR / "data"
RAW_DIR = DATA_DIR / "raw"
PROCESSED_DIR = DATA_DIR / "processed"
ZIP_PATH = RAW_DIR / "Soil Moisture, Irrigation Actuator and Weather Dat.zip"
UNZIPPED_DIR = RAW_DIR / "Soil Moisture, Irrigation Actuator and Weather Dat" / "Soil Moisture, Irrigation Actuator and Weather Dat"

ZONE3_ZERO_FLATLINE_START = pd.Timestamp("2025-07-23 08:10:00")
ACTIVE_SEASON_END = pd.Timestamp("2025-08-31 23:59:59")

FEATURES = [
    "soil_moisture",
    "moisture_change_1h",
    "moisture_change_6h",
    "moisture_change_24h",
    "weather_temp",
    "weather_humidity",
    "weather_pressure",
    "weather_wind_speed",
    "weather_rain",
    "hour_sin",
    "hour_cos",
    "weekday_sin",
    "weekday_cos",
    "hours_since_last_irrigation",
    "irrigation_minutes_past_24h",
]

TARGET_CLASSIFICATION = "irrigate_within_6h"
TARGET_REGRESSION = "irrigation_minutes_next_24h"
TARGETS = [TARGET_CLASSIFICATION, TARGET_REGRESSION]

FORBIDDEN_FEATURES = {
    TARGET_CLASSIFICATION,
    TARGET_REGRESSION,
    "target_point_24h",
    "liters_total",
    "irrigation_duration_minutes",
    "soil_temperature_0-7cm",
    "soil_temperature_7-18cm",
    "weather_radiation",
    "inside_temperature",
    "outside_temperature",
    "inside_humidity",
    "outside_humidity",
    "ec",
    "ph",
    "zone",
}


def assert_no_leakage(features: list[str] | tuple[str, ...]) -> None:
    """Ensure no target, future-derived, or forbidden features are used."""
    bad = sorted(set(features) & FORBIDDEN_FEATURES)
    if bad:
        raise ValueError(f"Forbidden or future-derived feature(s) detected: {bad}")
    for name in features:
        if not isinstance(name, str):
            raise TypeError("Feature names must be strings")


def _read_zone_csv(zone: int) -> pd.DataFrame:
    """Read merged zone csv from unzipped dir or fallback to zip archive."""
    rel_path = f"02_processed_data/merged/dataset_zone_{zone}.csv"
    extracted_file = UNZIPPED_DIR / rel_path
    if extracted_file.exists():
        return pd.read_csv(extracted_file)
    if ZIP_PATH.exists():
        with zipfile.ZipFile(ZIP_PATH) as zf:
            prefix = "Soil Moisture, Irrigation Actuator and Weather Dat/"
            return pd.read_csv(zf.open(prefix + rel_path))
    raise FileNotFoundError(f"Could not find dataset for zone {zone} in {UNZIPPED_DIR} or {ZIP_PATH}")


def _nearest_valid_in_window(series: pd.Series, nominal_offset: int, min_offset: int, max_offset: int) -> pd.Series:
    """Find nearest valid (non-null) observation within an offset window, ordered by distance to nominal."""
    offsets = sorted(range(min_offset, max_offset + 1), key=lambda x: abs(x - nominal_offset))
    result = pd.Series(np.nan, index=series.index)
    for off in offsets:
        shifted = series.shift(off)
        result = result.combine_first(shifted)
    return result


def process_zone_data(raw_df: pd.DataFrame, zone: int) -> pd.DataFrame:
    """Process a single zone's regular 10-minute grid into causal features and targets."""
    df = raw_df.copy()
    df["ts"] = pd.to_datetime(df["ts"], errors="coerce")
    df = df.dropna(subset=["ts"]).sort_values("ts").drop_duplicates(subset=["ts"], keep="first").reset_index(drop=True)
    df["zone"] = zone

    # Clean soil moisture: valid range [0, 115], clipped at 100
    moisture = pd.to_numeric(df["soil_moisture"], errors="coerce")
    invalid_moist = moisture.notna() & ~moisture.between(0, 115)
    moisture.loc[invalid_moist] = np.nan
    moisture = moisture.clip(upper=100)

    # Zone 3 flatline correction: sensor SUT00003 failed from 2025-07-23 08:10:00 onwards
    if zone == 3:
        failed_mask = (df["ts"] >= ZONE3_ZERO_FLATLINE_START) & moisture.eq(0)
        moisture.loc[failed_mask] = np.nan
    df["soil_moisture"] = moisture

    # Nearest valid moisture in tolerance windows (NOT rigid lags)
    # 1h: nominal 6 bins (60m), window 4..8 bins (40m..80m)
    m1 = _nearest_valid_in_window(moisture, nominal_offset=6, min_offset=4, max_offset=8)
    # 6h: nominal 36 bins (6h), window 30..42 bins (5h..7h)
    m6 = _nearest_valid_in_window(moisture, nominal_offset=36, min_offset=30, max_offset=42)
    # 24h: nominal 144 bins (24h), window 132..156 bins (22h..26h)
    m24 = _nearest_valid_in_window(moisture, nominal_offset=144, min_offset=132, max_offset=156)

    df["moisture_change_1h"] = moisture - m1
    df["moisture_change_6h"] = moisture - m6
    df["moisture_change_24h"] = moisture - m24

    # Cyclical time features
    hour = df["ts"].dt.hour + df["ts"].dt.minute / 60.0
    wday = df["ts"].dt.dayofweek
    df["hour_sin"] = np.sin(2 * np.pi * hour / 24.0)
    df["hour_cos"] = np.cos(2 * np.pi * hour / 24.0)
    df["weekday_sin"] = np.sin(2 * np.pi * wday / 7.0)
    df["weekday_cos"] = np.cos(2 * np.pi * wday / 7.0)

    # Irrigation history features (strictly before t)
    dur = pd.to_numeric(df["irrigation_duration_minutes"], errors="coerce").fillna(0)
    dur_past = dur.shift(1).fillna(0)
    df["irrigation_minutes_past_24h"] = dur_past.rolling(144, min_periods=144).sum()

    irr_mask = dur > 0
    irr_ts = df["ts"].where(irr_mask).shift(1).ffill()
    hours_since = (df["ts"] - irr_ts).dt.total_seconds() / 3600.0
    df["hours_since_last_irrigation"] = hours_since.clip(upper=168.0)

    # Targets:
    # 1. irrigate_within_6h: any irrigation occurring in [t, t + 6h) i.e. next 36 bins
    next_6h_sum = dur.iloc[::-1].rolling(36, min_periods=36).sum().iloc[::-1]
    # 2. irrigation_minutes_next_24h: sum of duration in [t, t + 24h) i.e. next 144 bins
    next_24h_sum = dur.iloc[::-1].rolling(144, min_periods=144).sum().iloc[::-1]

    df[TARGET_CLASSIFICATION] = (next_6h_sum > 0).astype(float)
    df.loc[next_6h_sum.isna(), TARGET_CLASSIFICATION] = np.nan
    df[TARGET_REGRESSION] = next_24h_sum

    cols = ["ts", "zone"] + FEATURES + TARGETS
    # Drop rows where any input feature or target is missing (never impute)
    clean = df[cols].dropna().reset_index(drop=True)
    return clean


def build_full_dataset(active_season_only: bool = True) -> pd.DataFrame:
    """Build dataset across all 5 zones. If active_season_only is True, filters to irrigation season (<= 2025-08-31)."""
    assert_no_leakage(FEATURES)
    zone_dfs = []
    for z in range(1, 6):
        raw = _read_zone_csv(z)
        processed = process_zone_data(raw, z)
        if active_season_only:
            processed = processed[processed["ts"] <= ACTIVE_SEASON_END].reset_index(drop=True)
        zone_dfs.append(processed)
    full = pd.concat(zone_dfs, ignore_index=True).sort_values("ts").reset_index(drop=True)
    return full


def split_chronological_purged(
    df: pd.DataFrame,
    train_pct: float = 0.70,
    val_pct: float = 0.15,
    purge_gap_hours: int = 24,
) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """Split dataset chronologically with purged gaps between train, val, and test partitions."""
    sorted_df = df.sort_values("ts").reset_index(drop=True)
    n = len(sorted_df)

    train_cutoff_ts = sorted_df.iloc[int(n * train_pct)]["ts"]
    val_start_ts = train_cutoff_ts + pd.Timedelta(hours=purge_gap_hours)
    val_cutoff_ts = sorted_df.iloc[int(n * (train_pct + val_pct))]["ts"]
    test_start_ts = val_cutoff_ts + pd.Timedelta(hours=purge_gap_hours)

    train_df = sorted_df[sorted_df["ts"] <= train_cutoff_ts].reset_index(drop=True)
    val_df = sorted_df[(sorted_df["ts"] >= val_start_ts) & (sorted_df["ts"] <= val_cutoff_ts)].reset_index(drop=True)
    test_df = sorted_df[sorted_df["ts"] >= test_start_ts].reset_index(drop=True)
    return train_df, val_df, test_df


def save_processed_dataset() -> Path:
    """Save processed dataset to CSV."""
    PROCESSED_DIR.mkdir(parents=True, exist_ok=True)
    df = build_full_dataset(active_season_only=True)
    out_path = PROCESSED_DIR / "irrigation_feature_dataset.csv"
    df.to_csv(out_path, index=False)
    return out_path


if __name__ == "__main__":
    out = save_processed_dataset()
    print(f"Processed dataset saved to: {out}")

