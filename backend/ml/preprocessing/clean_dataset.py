"""Read merged zone data from the immutable archive, validate, and build examples."""
from __future__ import annotations

import json
import zipfile
from pathlib import Path

import numpy as np
import pandas as pd

from ml.preprocessing.feature_engineering import FEATURES, TARGET, add_features, assert_no_leakage

ML_DIR = Path(__file__).resolve().parents[1]
ARCHIVE = ML_DIR / "data" / "raw" / "Soil Moisture, Irrigation Actuator and Weather Dat.zip"
OUTPUT_DIR = ML_DIR / "data" / "processed"
REPORT_DIR = ML_DIR / "reports"
PREFIX = "Soil Moisture, Irrigation Actuator and Weather Dat/"
ZONE3_ZERO_FLATLINE_START = pd.Timestamp("2025-07-23 08:10:00")


def validate_zone(df: pd.DataFrame, zone: int | str | None = None) -> tuple[pd.DataFrame, dict[str, int]]:
    before = len(df)
    df = df.copy()
    df["ts"] = pd.to_datetime(df["ts"], errors="coerce")
    invalid_ts = int(df["ts"].isna().sum())
    df = df.dropna(subset=["ts"]).drop_duplicates().sort_values("ts")
    duplicate_ts = int(df["ts"].duplicated(keep="first").sum())
    df = df.drop_duplicates(subset=["ts"], keep="first").reset_index(drop=True)
    for col in df.columns:
        if col != "ts":
            df[col] = pd.to_numeric(df[col], errors="coerce")
    moisture = df["soil_moisture"]
    invalid_moisture = int((moisture.notna() & ~moisture.between(0, 115)).sum())
    df.loc[moisture.notna() & ~moisture.between(0, 115), "soil_moisture"] = np.nan
    # Source-documented calibration ceiling: accept 100..115, then cap at 100.
    df["soil_moisture"] = df["soil_moisture"].clip(upper=100)
    zone3_flatline = 0
    if str(zone) == "3":
        # Raw SUT00003 records are nonzero and varying through July 15, then
        # resume after a seven-day gap as a continuous 0. The merged 10-min
        # grid's first affected bin is July 23 08:10. Earlier isolated zeros
        # and zeros in every other zone are retained.
        failed_probe = (df["ts"] >= ZONE3_ZERO_FLATLINE_START) & df["soil_moisture"].eq(0)
        zone3_flatline = int(failed_probe.sum())
        df.loc[failed_probe, "soil_moisture"] = np.nan
    invalid_ph = int((df["ph"].notna() & ~df["ph"].between(3, 9)).sum())
    invalid_ec = int((df["ec"].notna() & ~df["ec"].between(0, 1000)).sum())
    df.loc[~df["ph"].between(3, 9), "ph"] = np.nan
    df.loc[~df["ec"].between(0, 1000), "ec"] = np.nan
    # Ensure the expected grid is continuous. A gap is retained as a gap, never filled.
    grid_delta = df["ts"].diff().dt.total_seconds().div(60)
    non_10m_steps = int((grid_delta.notna() & grid_delta.ne(10)).sum())
    return df, {"input_rows": before, "invalid_timestamps": invalid_ts, "duplicate_timestamps_removed": duplicate_ts,
                "invalid_soil_moisture_values": invalid_moisture, "invalid_ph_values_set_missing": invalid_ph,
                "invalid_ec_values_set_missing": invalid_ec, "non_10_minute_steps": non_10m_steps,
                "zone3_terminal_zero_flatline_values_set_missing": zone3_flatline,
                "clean_grid_rows": len(df), "valid_moisture_rows": int(df["soil_moisture"].notna().sum())}


def load_and_clean() -> tuple[pd.DataFrame, dict[str, dict[str, int]]]:
    if not ARCHIVE.exists():
        raise FileNotFoundError(f"Dataset archive not found: {ARCHIVE}")
    examples, summaries = [], {}
    with zipfile.ZipFile(ARCHIVE) as zf:
        for zone in range(1, 6):
            rel = f"02_processed_data/merged/dataset_zone_{zone}.csv"
            raw = pd.read_csv(zf.open(PREFIX + rel), low_memory=False)
            clean, summary = validate_zone(raw, zone=zone)
            featured = add_features(clean, zone, rel)
            summary["exact_24h_target_rows"] = int(featured[TARGET].notna().sum())
            summary["eligible_rows_current_and_exact_target"] = int((featured["soil_moisture"].notna() & featured[TARGET].notna()).sum())
            summary["zone"] = zone
            summaries[str(zone)] = summary
            featured["source"] = rel
            examples.append(featured)
    result = pd.concat(examples, ignore_index=True).sort_values(["ts", "zone"]).reset_index(drop=True)
    assert_no_leakage(FEATURES)
    return result, summaries


def refresh_quality_summary(summary: dict[str, dict[str, int]]) -> None:
    report_path = REPORT_DIR / "data_quality_report.md"
    if not report_path.exists():
        return
    marker = "\n\n## Applied correction output\n"
    report = report_path.read_text(encoding="utf-8").split(marker, 1)[0]
    grid_rows = sum(item["clean_grid_rows"] for item in summary.values())
    eligible = sum(item["eligible_rows_current_and_exact_target"] for item in summary.values())
    z3 = summary["3"]
    report += (marker + "\n"
               f"The regenerated five-zone table contains {grid_rows:,} grid rows and {eligible:,} eligible exact-horizon examples. "
               f"Zone 3 has {z3['eligible_rows_current_and_exact_target']:,} eligible examples after invalidating "
               f"{z3['zone3_terminal_zero_flatline_values_set_missing']:,} terminal zero-flatline grid values. "
               "Grid rows and provenance are retained; invalid target values are not imputed.\n")
    report_path.write_text(report, encoding="utf-8")


def main() -> None:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    df, summary = load_and_clean()
    out = OUTPUT_DIR / "irrigation_training_dataset.csv"
    df.to_csv(out, index=False)
    summary_path = OUTPUT_DIR / "cleaning_summary.json"
    summary_path.write_text(json.dumps(summary, indent=2), encoding="utf-8")
    refresh_quality_summary(summary)
    print(f"Saved {len(df):,} causal feature rows to {out}")
    print(f"Saved per-zone cleaning counts to {summary_path}")
    for zone, counts in summary.items():
        print(f"Zone {zone}: {counts['eligible_rows_current_and_exact_target']:,} exact-horizon labeled rows; "
              f"{counts['invalid_soil_moisture_values']:,} invalid moisture, {counts['invalid_ph_values_set_missing']:,} pH and "
                  f"{counts['invalid_ec_values_set_missing']:,} EC readings invalidated; "
                  f"{counts['zone3_terminal_zero_flatline_values_set_missing']:,} Zone 3 flatline zeros invalidated")


if __name__ == "__main__":
    main()
