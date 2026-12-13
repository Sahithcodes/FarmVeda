"""Evaluate candidates on later observations and export the validation-selected model."""
from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

import joblib
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
import sklearn
from sklearn.base import clone
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score

from ml.preprocessing.feature_engineering import FEATURES, TARGET
from ml.training.train import CONFIG, DATASET, ML_DIR, STATE, chronological_split, load_examples

MODEL_DIR = ML_DIR / "models"
REPORT_DIR = ML_DIR / "reports"
PLOT_DIR = ML_DIR / "plots"
VERSION = "farmveda-soil-moisture-24h-v1.0.1"


def metrics(actual: np.ndarray, predicted: np.ndarray) -> dict[str, float]:
    return {"mae": float(mean_absolute_error(actual, predicted)),
            "rmse": float(np.sqrt(mean_squared_error(actual, predicted))),
            "r2": float(r2_score(actual, predicted)) if len(actual) > 1 else float("nan")}


def _score_row(name: str, split: str, actual: np.ndarray, predicted: np.ndarray, zone: str = "all") -> dict[str, object]:
    return {"model": name, "split": split, "zone": zone, "n": len(actual), **metrics(actual, predicted)}


def _cross_zone_diagnostics(df: pd.DataFrame, model, zone_ids: list[str]) -> list[dict[str, object]]:
    rows = []
    for zone in zone_ids:
        zone_df = df[df["zone"].astype(str) == zone].sort_values("ts")
        times = np.array(sorted(zone_df["ts"].unique()))
        if len(times) < 20:
            rows.append({"zone": zone, "n": 0, "note": "insufficient labeled timestamps"})
            continue
        cutoff = pd.Timestamp(times[int(len(times) * .85)])
        eval_start = cutoff
        train_cutoff = eval_start - pd.Timedelta(hours=24)
        other_train = df[(df["zone"].astype(str) != zone) & (df["ts"] < train_cutoff)]
        heldout = zone_df[zone_df["ts"] >= eval_start]
        if other_train.empty or heldout.empty:
            rows.append({"zone": zone, "n": 0, "note": "insufficient earlier other-zone training data or held-out labels"})
            continue
        fitted = clone(model).fit(other_train[FEATURES], other_train[TARGET])
        pred = fitted.predict(heldout[FEATURES])
        rows.append({"zone": zone, "n": len(heldout), "heldout_start": str(eval_start), **metrics(heldout[TARGET].to_numpy(), pred)})
    return rows


def evaluate_and_export() -> dict[str, object]:
    if not STATE.exists() or not CONFIG.exists():
        raise FileNotFoundError("Run `python -m ml.training.train` first")
    df = load_examples()
    train, valid, test, split = chronological_split(df)
    config = json.loads(CONFIG.read_text(encoding="utf-8"))
    fitted_candidates = joblib.load(STATE)
    selected_name = min(config["validation_mae"], key=config["validation_mae"].get)
    # Refit every candidate on train+validation only. The test period remains untouched until scoring.
    fit_df = pd.concat([train, valid]).sort_values(["ts", "zone"])
    results = []
    predictions: dict[str, np.ndarray] = {}
    best_model = None
    for name, candidate in fitted_candidates.items():
        final_candidate = clone(candidate).fit(fit_df[FEATURES], fit_df[TARGET])
        pred = final_candidate.predict(test[FEATURES])
        predictions[name] = pred
        results.append(_score_row(name, "test", test[TARGET].to_numpy(), pred))
        if name == selected_name:
            best_model = final_candidate
    if best_model is None:
        raise RuntimeError("Validation-selected model was not found among candidates")
    # Fixed persistence benchmark. It uses the same test rows and is not used
    # in validation-based selection among the ML candidates.
    persistence_pred = test["soil_moisture"].to_numpy(dtype=float)
    results.append(_score_row("persistence", "test", test[TARGET].to_numpy(), persistence_pred))
    # Add per-zone temporal test metrics for the validation-selected model.
    best_pred = predictions[selected_name]
    for zone in sorted(df["zone"].astype(str).unique()):
        mask = test["zone"].astype(str).to_numpy() == zone
        if mask.any():
            results.append(_score_row(selected_name, "test", test.loc[mask, TARGET].to_numpy(), best_pred[mask], zone))
            results.append(_score_row("persistence", "test", test.loc[mask, TARGET].to_numpy(), persistence_pred[mask], zone))
        else:
            for model_name in (selected_name, "persistence"):
                results.append({"model": model_name, "split": "test", "zone": zone, "n": 0,
                                "mae": float("nan"), "rmse": float("nan"), "r2": float("nan"),
                                "note": "no observations in pooled test window; zone ends before test begins"})
    cross_zone = _cross_zone_diagnostics(df, best_model, sorted(df["zone"].astype(str).unique()))
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    PLOT_DIR.mkdir(parents=True, exist_ok=True)
    REPORT_DIR.mkdir(parents=True, exist_ok=True)
    joblib.dump(best_model, MODEL_DIR / "best_model.joblib", compress=3)
    joblib.dump(best_model.named_steps["preprocessor"], MODEL_DIR / "preprocessing_pipeline.joblib", compress=3)
    pd.DataFrame(results).to_csv(REPORT_DIR / "model_metrics.csv", index=False)
    # Actual/predicted scatter and residual distribution for the selected model.
    actual = test[TARGET].to_numpy()
    fig, ax = plt.subplots(figsize=(7, 6))
    ax.scatter(actual, best_pred, s=12, alpha=.35)
    low, high = float(min(actual.min(), best_pred.min())), float(max(actual.max(), best_pred.max()))
    ax.plot([low, high], [low, high], linestyle="--", color="black", linewidth=1)
    ax.set(xlabel="Actual soil moisture at t + 24 h (%)", ylabel="Predicted soil moisture (%)", title=f"{selected_name}: chronological test")
    fig.tight_layout(); fig.savefig(PLOT_DIR / "actual_vs_predicted.png", dpi=160); plt.close(fig)
    residuals = actual - best_pred
    fig, ax = plt.subplots(figsize=(7, 4))
    ax.hist(residuals, bins=35, edgecolor="white")
    ax.axvline(0, linestyle="--", color="black", linewidth=1)
    ax.set(xlabel="Actual − predicted (%)", ylabel="Rows", title="Test residual distribution")
    fig.tight_layout(); fig.savefig(PLOT_DIR / "residual_distribution.png", dpi=160); plt.close(fig)
    selected_test = next(r for r in results if r["model"] == selected_name and r["zone"] == "all")
    baseline_test = next(r for r in results if r["model"] == "dummy_mean" and r["zone"] == "all")
    persistence_test = next(r for r in results if r["model"] == "persistence" and r["zone"] == "all")
    metadata = {
        "model_version": VERSION, "model_name": selected_name, "training_timestamp_utc": datetime.now(timezone.utc).isoformat(),
        "dataset": {"name": "Soil Moisture, Irrigation Actuator and Weather Dataset from a Multi-Sector Precision-Irrigation Field Trial (Arnesano, Italy, 2025)",
                    "source_archive": "data/raw/Soil Moisture, Irrigation Actuator and Weather Dat.zip",
                    "source_url": "https://data.mendeley.com/datasets/c837v6p8ph/1", "doi": "10.17632/c837v6p8ph.1", "license": "CC BY 4.0",
                    "derived_from": "five published merged zone CSVs; not FarmVeda synthetic demo data"},
        "target": TARGET, "target_horizon_hours": 24, "feature_names_and_order": FEATURES,
        "excluded_features": {"target_point_24h": "label", "target_mean_24h": "future target", "real_moisture_delta": "uses future moisture", "water_vol_to_24h": "future irrigation leakage and Zone 5 volume calculation is incorrect", "water_vol_past_4h": "excluded because published litres assume wrong Zone 5 flow", "liters_total": "reconstructed volume with Zone 5 nominal rate issue", "irrigation_duration_minutes": "current bin is incomplete at its left-edge prediction timestamp", "pH/ec": "excluded due widespread missingness and out-of-range sensor codes, especially zones 3 and 5", "outside/inside air sensors": "very sparse coverage"},
        "validation_selected_by": "lowest validation MAE; test data was not used for selection",
        "validation_mae": config["validation_mae"], "test_metrics": selected_test,
        "baseline_test_metrics": baseline_test, "test_beats_baseline_mae": selected_test["mae"] < baseline_test["mae"],
        "persistence_test_metrics": persistence_test,
        "selected_model_beats_persistence": {"mae": selected_test["mae"] < persistence_test["mae"],
                                              "rmse": selected_test["rmse"] < persistence_test["rmse"],
                                              "r2": selected_test["r2"] > persistence_test["r2"]},
        "persistence_definition": "predict current cleaned soil_moisture at t as target_point_24h at t+24h; scored on the same test rows",
        "chronological_split": split, "row_counts": config["row_counts"],
        "data_quality_corrections": {"zone3_terminal_zero_flatline_start": "2025-07-23 08:10:00",
                                      "zone3_zero_values_set_missing": json.loads((ML_DIR / "data" / "processed" / "cleaning_summary.json").read_text(encoding="utf-8"))["3"]["zone3_terminal_zero_flatline_values_set_missing"]},
        "cross_zone_holdout_diagnostics": cross_zone,
        "training_configuration": {"seed": config["seed"], "estimators": {"dummy_mean": "DummyRegressor(strategy=mean)", "ridge": "Ridge(alpha=10)", "random_forest": "250 trees; min_samples_leaf=3; max_features=0.9; seed=42", "hist_gradient_boosting": "180 iterations; learning_rate=0.06; max_leaf_nodes=15; l2=1.0; seed=42"}, "sklearn_version": sklearn.__version__},
        "interpretation": "Offline research baseline only. The target is exact dataset-clock t+24h; reported performance is not evidence of deployment accuracy."
    }
    (MODEL_DIR / "model_metadata.json").write_text(json.dumps(metadata, indent=2, allow_nan=False), encoding="utf-8")
    table = pd.DataFrame([r for r in results if r["zone"] == "all"]).sort_values("mae")
    lines = ["# Model comparison", "", "Validation is used to choose the model by MAE. Candidates are then refit on training plus validation and evaluated once on the later test period. A 24-hour purge separates the windows.", "", f"Selected by validation MAE: **{selected_name}** ({config['validation_mae'][selected_name]:.3f}%).", f"Test MAE vs dummy baseline: {selected_test['mae']:.3f}% vs {baseline_test['mae']:.3f}% ({'better' if selected_test['mae'] < baseline_test['mae'] else 'not better'} on this split).", "", "## Chronological test metrics", "", "| Model | N | MAE (%) | RMSE (%) | R² |", "|---|---:|---:|---:|---:|"]
    for r in table.to_dict("records"):
        lines.append(f"| {r['model']} | {r['n']:,} | {r['mae']:.3f} | {r['rmse']:.3f} | {r['r2']:.3f} |")
    lines += ["", f"Persistence predicts current cleaned moisture at t as moisture at t+24h and is scored on the same {persistence_test['n']:,} test rows. It is a fixed benchmark, not part of validation-based model selection.", f"Selected model versus persistence: MAE {selected_test['mae']:.3f}% vs {persistence_test['mae']:.3f}%; RMSE {selected_test['rmse']:.3f}% vs {persistence_test['rmse']:.3f}%; R² {selected_test['r2']:.3f} vs {persistence_test['r2']:.3f}."]
    lines += ["", "## Per-zone test metrics for selected model", "", "| Zone | N | MAE (%) | RMSE (%) | R² | Note |", "|---|---:|---:|---:|---:|---|"]
    for r in results:
        if r["model"] == selected_name and r["zone"] != "all":
            lines.append(f"| {r['zone']} | {r['n']:,} | {r['mae']:.3f} | {r['rmse']:.3f} | {r['r2']:.3f} | {r.get('note', '')} |")
    lines += ["", "## Persistence metrics by zone", "", "| Zone | N | MAE (%) | RMSE (%) | R² |", "|---|---:|---:|---:|---:|"]
    for zone in sorted(df["zone"].astype(str).unique()):
        row = next(r for r in results if r["model"] == "persistence" and str(r["zone"]) == zone)
        lines.append(f"| {zone} | {row['n']:,} | {row['mae']:.3f} | {row['rmse']:.3f} | {row['r2']:.3f} |")
    cleaning_summary = json.loads((ML_DIR / "data" / "processed" / "cleaning_summary.json").read_text(encoding="utf-8"))
    lines += ["", "## Corrected dataset counts", "", f"Processed grid rows: {sum(v['clean_grid_rows'] for v in cleaning_summary.values()):,}; eligible exact-horizon supervised rows: {sum(v['eligible_rows_current_and_exact_target'] for v in cleaning_summary.values()):,}. Zone 3 terminal flatline zero values set missing: {cleaning_summary['3']['zone3_terminal_zero_flatline_values_set_missing']:,}."]
    lines += ["", "## Leave-one-zone-out temporal diagnostic", "", "Each zone's latest 15% of labeled timestamps is held out; models train on the other zones strictly earlier than the held-out period, with a 24-hour purge. This is a supplementary transfer diagnostic, not the pooled test and not used for model selection.", "", "| Held-out zone | N | MAE (%) | RMSE (%) | R² | Note |", "|---|---:|---:|---:|---:|---|"]
    for r in cross_zone:
        lines.append(f"| {r['zone']} | {r.get('n', 0):,} | {r.get('mae', float('nan')):.3f} | {r.get('rmse', float('nan')):.3f} | {r.get('r2', float('nan')):.3f} | {r.get('note', '')} |")
    lines += ["", "## Plots", "", "- `../plots/actual_vs_predicted.png`", "- `../plots/residual_distribution.png`", "", "## Interpretation", "", "A lower test MAE than the dummy mean is necessary but not sufficient for a useful forecast. Per-zone and leave-one-zone-out variation matters; Zone 3 has much shorter coverage, and all zones belong to one site and one season. This model is a research baseline, not a production-validated irrigation controller.", ""]
    (REPORT_DIR / "model_comparison.md").write_text("\n".join(lines), encoding="utf-8")
    # The candidates are a short-lived handoff between training and evaluation.
    STATE.unlink(missing_ok=True)
    CONFIG.unlink(missing_ok=True)
    print((REPORT_DIR / "model_comparison.md").read_text(encoding="utf-8"))
    return metadata


if __name__ == "__main__":
    evaluate_and_export()
