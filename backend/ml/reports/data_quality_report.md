# Data quality report

## Findings

- The archive contains five merged 10-minute zone files and five derived preprocessed files. Each merged file is 33,259 rows and 18 columns; all five have a unique timestamp grid and no exact duplicate rows.
- Soil-moisture gaps dominate: roughly 63–70% of the merged grid is missing by zone. Raw merged data includes impossible negative and above-range sensor readings; source preprocessing filters values outside 0–115 and clips accepted values above 100.
- Zone 3's published preprocessed series has 1,118 rows versus 9,531–12,676 in the other zones and ends on 2025-06-25. It contains pH up to about 76.75 and EC sentinel values such as −32256 and 31488. These are invalid sensor codes, not plausible measurements.
- Zone 5 also contains pH up to about 55.9 and EC sentinel values. The supplied documentation warns pH/EC filtering was not applied in the published preprocessing.
- The source docs describe Zone 3 sensor failure in late June. Raw `SUT00003` has varying nonzero readings through 2025-07-15 19:29:52, followed by a gap; the first subsequent raw record is 0 at 2025-07-23 08:12:00. All remaining 8,539 raw records through 2025-09-24 16:13:08 are exactly 0. The merged grid has 8,536 observed zero bins from 2025-07-23 08:10:00 onward and no nonzero readings in that interval. This is a terminal flatline, distinct from 2 isolated earlier raw zero readings.
- The correction is zone- and time-specific: set only Zone 3's observed zero values from 2025-07-23 08:10 onward missing. Preserve nonzero Zone 3 readings before that timestamp, isolated earlier zeros, and zero-valued measurements in other zones. Exact 24-hour labels that point to an invalid flatline reading are naturally excluded; no value is imputed.

## Raw soil-moisture zero/terminal-run check

| Node | Raw rows | All zero readings | Terminal run length | Terminal run start |
|---|---:|---:|---:|---|
| SUT00001 | 10,750 | 1 | 0 | n/a |
| SUT00002 | 10,487 | 1 | 0 | n/a |
| SUT00003 | 10,110 | 8,541 | 8,539 | 2025-07-23 08:12:00 |
| SUT00004 | 10,936 | 3 | 0 | n/a |
| SUT00005 | 12,170 | 556 | 16 | 2025-09-24 13:38:21 |

Other nodes do not show a Zone 3-sized terminal-zero run. SUT00001 has a negative terminal code (already removed by the 0–115 range rule); SUT00002 and SUT00004 have short nonzero terminal repeats; SUT00005 has 16 terminal zeros over about 2.5 hours, but also shows intermittent zeros during a gradual drying trend. That short pattern is not enough to establish sensor failure, so those values are retained.

- The exact 24-hour label requires valid cleaned soil-moisture readings at both t and exactly t+24 h. No target is interpolated or fabricated; rows without exact future readings are excluded from supervised training.
- Sensor timestamp semantics are local, naive Europe/Rome with no DST correction in source. Treat exact 24-hour matching as dataset-clock time, not guaranteed UTC elapsed time around DST transitions.

## Cleaning policy

1. Preserve zone and source archive path on every row.
2. Parse timestamps, remove exact duplicate records, sort each zone chronologically, and verify the 10-minute grid.
3. Set soil moisture outside 0–115 to missing; clip 100–115 to 100 following the source's stated procedure. Never interpolate the target.
4. Set pH outside 3–9 and EC outside 0–1000 to missing. These variables are omitted from the first model because invalid/sparse sensor data is widespread, especially in Zones 3 and 5.
5. For Zone 3 only, invalidate observed zeros from 2025-07-23 08:10 onward based on the raw terminal flatline evidence above; keep all other zero readings.
6. Exclude rows with absent current moisture or absent exact 24-hour future moisture; do not create labels from synthetic demo data.
7. Use published merged weather and measured rainfall/current weather at t only. Do not use future weather, irrigation duration in the current bin, or any water-volume columns.
8. Compute irrigation features from completed bins strictly before t. No missing measurements are imputed in source data; numeric model features may be median-imputed using training data only.

## Counts

Detailed per-file counts, dtypes, missingness and invalid sensor-value counts are in `dataset_inspection.md`. The cleaner's `cleaning_summary.json` records Zone 3 flatline values invalidated and eligible exact-horizon rows after correction.


## Applied correction output

The regenerated five-zone table contains 166,295 grid rows and 32,489 eligible exact-horizon examples. Zone 3 has 323 eligible examples after invalidating 8,536 terminal zero-flatline grid values. Grid rows and provenance are retained; invalid target values are not imputed.
