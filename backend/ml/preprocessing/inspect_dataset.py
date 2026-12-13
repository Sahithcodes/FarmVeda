"""Inspect the supplied archive and write reproducible dataset reports."""
from __future__ import annotations

import json
import tempfile
import zipfile
from pathlib import Path

import numpy as np
import pandas as pd

ML_DIR = Path(__file__).resolve().parents[1]
ARCHIVE = ML_DIR / "data" / "raw" / "Soil Moisture, Irrigation Actuator and Weather Dat.zip"
REPORT_DIR = ML_DIR / "reports"
PREFIX = "Soil Moisture, Irrigation Actuator and Weather Dat/"


def _read_csv(zf: zipfile.ZipFile, relative: str) -> pd.DataFrame:
    return pd.read_csv(zf.open(PREFIX + relative), low_memory=False)


def _file_summary(df: pd.DataFrame, path: str) -> str:
    lines = [f"### `{path}`", "", f"- Rows / columns: {len(df):,} / {len(df.columns)}", f"- Exact duplicate rows: {int(df.duplicated().sum()):,}"]
    if "ts" in df:
        ts = pd.to_datetime(df["ts"], errors="coerce")
        diffs = ts.sort_values().diff().dropna().dt.total_seconds().div(60)
        lines += [f"- Timestamp coverage: {ts.min()} to {ts.max()}", f"- Duplicate timestamps: {int(ts.duplicated().sum()):,}", f"- Most common timestamp interval (minutes): {diffs.mode().iloc[0] if not diffs.empty else 'n/a'}"]
    lines += [f"- Columns / dtypes: `{', '.join(f'{c}: {df[c].dtype}' for c in df.columns)}`", f"- Missing values: `{ {c: int(n) for c, n in df.isna().sum().items() if n} }`"]
    for col, low, high in (("soil_moisture", 0, 115), ("ph", 3, 9), ("ec", 0, 1000)):
        if col in df:
            x = pd.to_numeric(df[col], errors="coerce")
            lines.append(f"- `{col}`: valid-range violations ({low}..{high}) = {int((x.notna() & ~x.between(low, high)).sum()):,}; observed min/max = {x.min()} / {x.max()}")
    return "\n".join(lines)


def inspect() -> tuple[str, str]:
    if not ARCHIVE.exists():
        raise FileNotFoundError(f"Dataset archive not found: {ARCHIVE}")
    zone_pre, zone_merged = [], []
    raw_stats: dict[str, dict[str, object]] = {}
    with tempfile.TemporaryDirectory(prefix="farmveda-dataset-inspect-") as extracted_dir:
        with zipfile.ZipFile(ARCHIVE) as zf:
            names = set(zf.namelist())
            selected = ["README.md", "DATA_DICTIONARY.md", "03_code/02_preprocessing.py", "03_code/config.py"]
            for zone in range(1, 6):
                selected += [f"02_processed_data/preprocessed/dataset_zone_{zone}_preprocessed.csv",
                             f"02_processed_data/merged/dataset_zone_{zone}.csv"]
            selected += [f"01_raw_data/raw_sensor/MEASUREMENT_{suffix}.csv" for suffix in ("sut", "ph", "ce")]
            extracted: dict[str, Path] = {}
            for rel in selected:
                archive_path = PREFIX + rel
                extracted[rel] = Path(zf.extract(archive_path, extracted_dir))
            readme = extracted["README.md"].read_text(encoding="utf-8", errors="replace")
            dictionary = extracted["DATA_DICTIONARY.md"].read_text(encoding="utf-8", errors="replace")
            source_code = extracted["03_code/02_preprocessing.py"].read_text(encoding="utf-8", errors="replace")
            source_config = extracted["03_code/config.py"].read_text(encoding="utf-8", errors="replace")
            for zone in range(1, 6):
                rel = f"02_processed_data/preprocessed/dataset_zone_{zone}_preprocessed.csv"
                zone_pre.append(_file_summary(pd.read_csv(extracted[rel], low_memory=False), rel))
                rel = f"02_processed_data/merged/dataset_zone_{zone}.csv"
                zone_merged.append(_file_summary(pd.read_csv(extracted[rel], low_memory=False), rel))
            # Inspect raw sensor exports in chunks from the temporary extraction.
            for suffix, label, value_col in (("sut", "soil_moisture", "humidity_percentage"), ("ph", "ph", "value"), ("ce", "ec", "value")):
                rel = f"01_raw_data/raw_sensor/MEASUREMENT_{suffix}.csv"
                rows = 0
                missing = 0
                minimum, maximum = np.inf, -np.inf
                bad = 0
                first_time, last_time = None, None
                for chunk in pd.read_csv(extracted[rel], chunksize=50000, low_memory=False):
                    values = pd.to_numeric(chunk[value_col], errors="coerce")
                    times = pd.to_datetime(chunk["measurement_date"], errors="coerce")
                    rows += len(chunk)
                    missing += int(values.isna().sum())
                    if times.notna().any():
                        chunk_first, chunk_last = times.min(), times.max()
                        first_time = chunk_first if first_time is None else min(first_time, chunk_first)
                        last_time = chunk_last if last_time is None else max(last_time, chunk_last)
                    if values.notna().any():
                        minimum = min(minimum, float(values.min()))
                        maximum = max(maximum, float(values.max()))
                    lo, hi = ((0, 115) if label == "soil_moisture" else (3, 9) if label == "ph" else (0, 1000))
                    bad += int((values.notna() & ~values.between(lo, hi)).sum())
                raw_stats[label] = {"file": rel, "rows": rows, "missing": missing, "invalid": bad, "min": minimum, "max": maximum,
                                    "first_time": str(first_time), "last_time": str(last_time)}
            raw_sut = pd.read_csv(extracted["01_raw_data/raw_sensor/MEASUREMENT_sut.csv"], low_memory=False)
            raw_sut["measurement_date"] = pd.to_datetime(raw_sut["measurement_date"], errors="coerce")
            raw_sut["humidity_percentage"] = pd.to_numeric(raw_sut["humidity_percentage"], errors="coerce")
            zone_sensor_stats: dict[str, dict[str, object]] = {}
            for zone in range(1, 6):
                sensor = raw_sut[raw_sut["fk_iot_node"].astype(str).eq(f"SUT0000{zone}")].sort_values("measurement_date")
                values = sensor["humidity_percentage"].reset_index(drop=True)
                terminal_run = 0
                if len(values) and values.iloc[-1] == 0:
                    terminal_run = 1
                    while terminal_run < len(values) and values.iloc[-terminal_run - 1] == 0:
                        terminal_run += 1
                last_nonzero_idx = values.index[values.ne(0)]
                last_nonzero_time = sensor.iloc[int(last_nonzero_idx[-1])]["measurement_date"] if len(last_nonzero_idx) else pd.NaT
                suffix = sensor[sensor["measurement_date"] > last_nonzero_time] if pd.notna(last_nonzero_time) else sensor.iloc[0:0]
                zone_sensor_stats[str(zone)] = {"sensor": f"SUT0000{zone}", "rows": len(sensor),
                                                "zero_count": int(values.eq(0).sum()), "last_nonzero": str(last_nonzero_time),
                                                "terminal_zero_run": terminal_run,
                                                "terminal_zero_start": str(sensor.iloc[len(sensor) - terminal_run]["measurement_date"]) if terminal_run else None,
                                                "post_last_nonzero_rows": len(suffix),
                                                "post_last_nonzero_all_zero": bool(len(suffix) and suffix["humidity_percentage"].eq(0).all())}
            z3_rows = raw_sut[raw_sut["fk_iot_node"].astype(str).eq("SUT00003")].sort_values("measurement_date")
            z3_last_nonzero = pd.to_datetime(zone_sensor_stats["3"]["last_nonzero"])
            z3_post = z3_rows[z3_rows["measurement_date"] > z3_last_nonzero]
            z3_flatline_start = z3_post["measurement_date"].min()
            # Merged timestamps are 10-minute left-edge bins; map the first raw flatline record to its bin.
            z3_cutoff = z3_flatline_start.floor("10min")
            merged_z3 = pd.read_csv(extracted["02_processed_data/merged/dataset_zone_3.csv"], parse_dates=["ts"], low_memory=False)
            z3_after_cutoff = merged_z3[merged_z3["ts"] >= z3_cutoff]
            z3_merged_zeros = int(z3_after_cutoff["soil_moisture"].eq(0).sum())
            z3_merged_nonzero = int((z3_after_cutoff["soil_moisture"].notna() & z3_after_cutoff["soil_moisture"].ne(0)).sum())
            z3_evidence = {"last_nonzero": str(z3_last_nonzero), "first_post_last_nonzero": str(z3_flatline_start),
                           "post_last_nonzero_rows": len(z3_post), "post_last_nonzero_all_zero": bool(len(z3_post) and z3_post["humidity_percentage"].eq(0).all()),
                           "cutoff": str(z3_cutoff), "merged_zeros_from_cutoff": z3_merged_zeros,
                           "merged_nonzero_from_cutoff": z3_merged_nonzero,
                           "isolated_zeros_before_flatline": int(z3_rows.loc[z3_rows["measurement_date"] < z3_flatline_start, "humidity_percentage"].eq(0).sum())}
            has_source_metadata = any(n.endswith(("CITATION.cff", "LICENSE.txt", "file_manifest.csv")) for n in names)
    metadata_note = ("The supplied archive includes one or more citation/license/manifest files." if has_source_metadata else
                     "The supplied archive has no embedded CITATION.cff, LICENSE.txt, or file manifest despite the README describing these items; see README for citation metadata limits.")
    report = ["# Dataset inspection report", "", "## Source and attribution", "", "The supplied archive describes **Soil Moisture, Irrigation Actuator and Weather Dataset from a Multi-Sector Precision-Irrigation Field Trial (Arnesano, Apulia, Italy, 2025)**, version 1, CC BY 4.0. Its README's citation authors and DOI are placeholders, so they are not inferred here. The dataset listing is [Mendeley Data, DOI 10.17632/c837v6p8ph.1](https://data.mendeley.com/datasets/c837v6p8ph/1). Weather is derived from Open-Meteo historical ERA5 data.", "", "The README, data dictionary, five merged zone tables, five preprocessed zone tables, relevant source code, and raw moisture/pH/EC tables were extracted to a temporary directory for inspection. The original ZIP is untouched; the temporary extraction is removed after report generation.", "", "## Dataset documentation findings", "", "- All CSV timestamps are naive local Europe/Rome timestamps; the published pipeline says no DST correction was applied.", "- Each merged zone contains a complete 10-minute grid (33,259 rows, 2025-02-09 00:00 through 2025-09-27 23:00).", "- Published preprocessed targets use 144 rows after cleaning, not necessarily timestamps exactly 24 hours apart. This pipeline rebuilds the label by exact `ts + 24 hours` matching on the merged 10-minute grid.", "- Published preprocessed EC and pH values are not range-filtered; documented valid bands are EC 0–1000 µS/cm and pH 3–9.", "- Published water-volume calculations use 1.1 L/min for all zones, while the documented Zone 5 nominal rate is 0.4 L/min. This pipeline excludes water-volume features and uses only lagged past valve duration.", f"- {metadata_note}", "", "## Raw sensor value checks", "", "| Sensor | Rows | Missing values | Invalid by documented band | Min | Max |", "|---|---:|---:|---:|---:|---:|"]
    for sensor, d in raw_stats.items():
        report.append(f"| {sensor} | {d['rows']:,} | {d['missing']:,} | {d['invalid']:,} | {d['min']} | {d['max']} |")
    report += ["", "Raw sensor timestamp coverage from inspected CSVs:", "", "| Sensor | First timestamp | Last timestamp | Sampling description |", "|---|---|---|---|"]
    for sensor, d in raw_stats.items():
        report.append(f"| {sensor} | {d['first_time']} | {d['last_time']} | Event-driven; sensor-dependent (per source data dictionary) |")
    report += ["", "## Published preprocessed zone CSVs", "", *[x for x in zone_pre], "", "## Merged zone CSVs", "", *[x for x in zone_merged], "", "## Source preprocessing rules relevant to this pipeline", "", "The dataset source code declares soil moisture plausible from 0 to 115 and clips 100–115 to 100; pH/EC bands are declared but not enforced. Its 24-hour windows are 144 samples in the cleaned sequence, and its water features are calculated using a generic flow rate that is wrong for Zone 5. The new pipeline validates soil moisture against 0–115 then clips to 100 as the source procedure specifies; pH/EC outside their stated ranges become missing and are excluded from model features because sparse sensor coverage and documented error codes make their use unreliable.", "", "The merged table's weather variables are historical reanalysis aligned to timestamps, not a forecast feed. At inference, current measured/available weather must be supplied; this model does not forecast weather.", "", "## Original documentation excerpts", "", "The complete README and data dictionary are included in the source ZIP. Dataset README sections describing 24-hour targets, interpolation and water-volume calculation were reviewed before defining the new processing rules."]
    other_sensor_rows = [f"| {v['sensor']} | {v['rows']:,} | {v['zero_count']:,} | {v['terminal_zero_run']:,} | {v['terminal_zero_start'] or 'n/a'} |" for z, v in zone_sensor_stats.items()]
    quality = ["# Data quality report", "", "## Findings", "", "- The archive contains five merged 10-minute zone files and five derived preprocessed files. Each merged file is 33,259 rows and 18 columns; all five have a unique timestamp grid and no exact duplicate rows.", "- Soil-moisture gaps dominate: roughly 63–70% of the merged grid is missing by zone. Raw merged data includes impossible negative and above-range sensor readings; source preprocessing filters values outside 0–115 and clips accepted values above 100.", "- Zone 3's published preprocessed series has 1,118 rows versus 9,531–12,676 in the other zones and ends on 2025-06-25. It contains pH up to about 76.75 and EC sentinel values such as −32256 and 31488. These are invalid sensor codes, not plausible measurements.", "- Zone 5 also contains pH up to about 55.9 and EC sentinel values. The supplied documentation warns pH/EC filtering was not applied in the published preprocessing.", f"- The source docs describe Zone 3 sensor failure in late June. Raw `SUT00003` has varying nonzero readings through 2025-07-15 19:29:52, followed by a gap; the first subsequent raw record is 0 at 2025-07-23 08:12:00. All remaining {zone_sensor_stats['3']['post_last_nonzero_rows']:,} raw records through 2025-09-24 16:13:08 are exactly 0. The merged grid has {z3_evidence['merged_zeros_from_cutoff']:,} observed zero bins from {z3_evidence['cutoff']} onward and no nonzero readings in that interval. This is a terminal flatline, distinct from {z3_evidence['isolated_zeros_before_flatline']} isolated earlier raw zero readings.", "- The correction is zone- and time-specific: set only Zone 3's observed zero values from 2025-07-23 08:10 onward missing. Preserve nonzero Zone 3 readings before that timestamp, isolated earlier zeros, and zero-valued measurements in other zones. Exact 24-hour labels that point to an invalid flatline reading are naturally excluded; no value is imputed.", "", "## Raw soil-moisture zero/terminal-run check", "", "| Node | Raw rows | All zero readings | Terminal run length | Terminal run start |", "|---|---:|---:|---:|---|"] + other_sensor_rows + ["", "Other nodes do not show a Zone 3-sized terminal-zero run. SUT00001 has a negative terminal code (already removed by the 0–115 range rule); SUT00002 and SUT00004 have short nonzero terminal repeats; SUT00005 has 16 terminal zeros over about 2.5 hours, but also shows intermittent zeros during a gradual drying trend. That short pattern is not enough to establish sensor failure, so those values are retained.", "", "- The exact 24-hour label requires valid cleaned soil-moisture readings at both t and exactly t+24 h. No target is interpolated or fabricated; rows without exact future readings are excluded from supervised training.", "- Sensor timestamp semantics are local, naive Europe/Rome with no DST correction in source. Treat exact 24-hour matching as dataset-clock time, not guaranteed UTC elapsed time around DST transitions.", "", "## Cleaning policy", "", "1. Preserve zone and source archive path on every row.", "2. Parse timestamps, remove exact duplicate records, sort each zone chronologically, and verify the 10-minute grid.", "3. Set soil moisture outside 0–115 to missing; clip 100–115 to 100 following the source's stated procedure. Never interpolate the target.", "4. Set pH outside 3–9 and EC outside 0–1000 to missing. These variables are omitted from the first model because invalid/sparse sensor data is widespread, especially in Zones 3 and 5.", "5. For Zone 3 only, invalidate observed zeros from 2025-07-23 08:10 onward based on the raw terminal flatline evidence above; keep all other zero readings.", "6. Exclude rows with absent current moisture or absent exact 24-hour future moisture; do not create labels from synthetic demo data.", "7. Use published merged weather and measured rainfall/current weather at t only. Do not use future weather, irrigation duration in the current bin, or any water-volume columns.", "8. Compute irrigation features from completed bins strictly before t. No missing measurements are imputed in source data; numeric model features may be median-imputed using training data only.", "", "## Counts", "", "Detailed per-file counts, dtypes, missingness and invalid sensor-value counts are in `dataset_inspection.md`. The cleaner's `cleaning_summary.json` records Zone 3 flatline values invalidated and eligible exact-horizon rows after correction."]
    return "\n".join(report) + "\n", "\n".join(quality) + "\n"


def main() -> None:
    REPORT_DIR.mkdir(parents=True, exist_ok=True)
    inspection, quality = inspect()
    cleaning_summary_path = ML_DIR / "data" / "processed" / "cleaning_summary.json"
    if cleaning_summary_path.exists():
        counts = json.loads(cleaning_summary_path.read_text(encoding="utf-8"))
        quality += ("\n\n## Applied correction output\n\n"
                    f"The regenerated five-zone table contains {sum(v['clean_grid_rows'] for v in counts.values()):,} grid rows and "
                    f"{sum(v['eligible_rows_current_and_exact_target'] for v in counts.values()):,} eligible exact-horizon examples. "
                    f"Zone 3 has {counts['3']['eligible_rows_current_and_exact_target']:,} eligible examples after invalidating "
                    f"{counts['3']['zone3_terminal_zero_flatline_values_set_missing']:,} terminal zero-flatline grid values. "
                    "Grid rows and provenance are retained; invalid target values are not imputed.\n")
    (REPORT_DIR / "dataset_inspection.md").write_text(inspection, encoding="utf-8")
    (REPORT_DIR / "data_quality_report.md").write_text(quality, encoding="utf-8")
    print(f"Wrote {REPORT_DIR / 'dataset_inspection.md'}")
    print(f"Wrote {REPORT_DIR / 'data_quality_report.md'}")


if __name__ == "__main__":
    main()
