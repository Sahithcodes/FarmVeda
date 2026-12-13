"""MLflow tracking service — exposes experiments, runs, metrics, and model
versions for iterative model improvement as new seasonal data arrives."""
from __future__ import annotations

import logging
import os
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

try:  # mlflow is optional at import time so the app loads without it installed
    import mlflow
    from mlflow.tracking import MlflowClient
    from mlflow.entities import Experiment, Run
    _MLFLOW_AVAILABLE = True
except Exception:  # pragma: no cover - exercised only when mlflow is absent
    mlflow = None  # type: ignore[assignment]
    MlflowClient = None  # type: ignore[assignment]
    Experiment = None  # type: ignore[assignment]
    Run = None  # type: ignore[assignment]
    _MLFLOW_AVAILABLE = False

log = logging.getLogger(__name__)

ML_DIR = Path(__file__).resolve().parents[2]
DEFAULT_TRACKING_URI = f"file:{ML_DIR / 'mlruns'}"


def _require_mlflow() -> None:
    if not _MLFLOW_AVAILABLE:
        raise RuntimeError(
            "mlflow is not installed. Add it to backend/requirements.txt and run "
            "pip install -r backend/requirements.txt to use MLflow tracking endpoints."
        )


def _get_tracking_uri() -> str:
    return os.getenv("MLFLOW_TRACKING_URI", DEFAULT_TRACKING_URI)


def _get_client() -> MlflowClient:
    _require_mlflow()
    os.environ.setdefault("MLFLOW_ALLOW_FILE_STORE", "1")
    mlflow.set_tracking_uri(_get_tracking_uri())
    return MlflowClient(tracking_uri=_get_tracking_uri())


def _to_iso(ts_ms: Optional[int]) -> Optional[str]:
    if ts_ms is None:
        return None
    try:
        return datetime.fromtimestamp(ts_ms / 1000.0, tz=timezone.utc).isoformat()
    except (ValueError, OSError, OverflowError):
        return None


def list_experiments() -> list[dict[str, Any]]:
    """List all MLflow experiments with run counts."""
    client = _get_client()
    experiments = client.search_experiments()
    result: list[dict[str, Any]] = []
    for exp in experiments:
        try:
            runs = client.search_runs(experiment_ids=[exp.experiment_id])
            run_count = len(runs)
            latest_run = None
            if runs:
                latest = max(runs, key=lambda r: r.info.start_time or 0)
                latest_run = {
                    "run_id": latest.info.run_id,
                    "run_name": latest.info.run_name,
                    "status": latest.info.status,
                    "start_time": _to_iso(latest.info.start_time),
                }
        except Exception as exc:  # pragma: no cover - defensive
            log.warning("Could not count runs for experiment %s: %s", exp.experiment_id, exc)
            run_count = 0
            latest_run = None
        result.append(
            {
                "experiment_id": exp.experiment_id,
                "name": exp.name,
                "lifecycle_stage": exp.lifecycle_stage,
                "artifact_location": exp.artifact_location,
                "creation_time": _to_iso(exp.creation_time),
                "last_update_time": _to_iso(exp.last_update_time),
                "run_count": run_count,
                "latest_run": latest_run,
            }
        )
    result.sort(key=lambda e: (e["last_update_time"] or ""), reverse=True)
    return result


def list_runs(
    experiment_id: str,
    max_results: int = 100,
) -> list[dict[str, Any]]:
    """List runs within an experiment, newest first, with key metrics and params."""
    client = _get_client()
    try:
        runs = client.search_runs(
            experiment_ids=[experiment_id],
            max_results=max_results,
            order_by=["attributes.start_time DESC"],
        )
    except Exception as exc:  # pragma: no cover - defensive
        log.warning("Failed to list runs for experiment %s: %s", experiment_id, exc)
        return []

    result: list[dict[str, Any]] = []
    for run in runs:
        info = run.info
        data = run.data
        result.append(
            {
                "run_id": info.run_id,
                "experiment_id": info.experiment_id,
                "run_name": info.run_name,
                "status": info.status,
                "start_time": _to_iso(info.start_time),
                "end_time": _to_iso(info.end_time),
                "artifact_uri": info.artifact_uri,
                "lifecycle_stage": info.lifecycle_stage,
                "metrics": {k: round(v, 4) for k, v in data.metrics.items()},
                "params": dict(data.params),
                "tags": dict(data.tags),
                # Convenience: most relevant irrigation metrics
                "cls_pr_auc": data.metrics.get("random_forest_cls_test_pr_auc")
                or data.metrics.get("lightgbm_cls_test_pr_auc")
                or data.metrics.get("lstm_cls_test_pr_auc"),
                "cls_f1": data.metrics.get("random_forest_cls_test_f1")
                or data.metrics.get("lightgbm_cls_test_f1")
                or data.metrics.get("lstm_cls_test_f1"),
                "reg_mae": data.metrics.get("random_forest_reg_test_mae")
                or data.metrics.get("lightgbm_reg_test_mae")
                or data.metrics.get("lstm_reg_test_mae"),
            }
        )
    return result


def get_run(run_id: str) -> Optional[dict[str, Any]]:
    """Get full detail for a single run (metrics, params, tags, artifacts)."""
    client = _get_client()
    try:
        run = client.get_run(run_id)
    except Exception as exc:  # pragma: no cover - defensive
        log.warning("Failed to get run %s: %s", run_id, exc)
        return None
    info = run.info
    data = run.data
    artifacts: list[dict[str, Any]] = []
    try:
        for artifact in client.list_artifacts(run_id):
            artifacts.append(
                {
                    "key": artifact.path,
                    "is_dir": artifact.is_dir,
                    "file_size": artifact.file_size,
                }
            )
    except Exception as exc:  # pragma: no cover - defensive
        log.warning("Could not list artifacts for run %s: %s", run_id, exc)
    return {
        "run_id": info.run_id,
        "experiment_id": info.experiment_id,
        "run_name": info.run_name,
        "status": info.status,
        "start_time": _to_iso(info.start_time),
        "end_time": _to_iso(info.end_time),
        "artifact_uri": info.artifact_uri,
        "lifecycle_stage": info.lifecycle_stage,
        "metrics": {k: round(v, 4) for k, v in data.metrics.items()},
        "params": dict(data.params),
        "tags": dict(data.tags),
        "artifacts": artifacts,
    }


def list_model_versions() -> list[dict[str, Any]]:
    """List registered model versions (name, version, stage, run_id)."""
    client = _get_client()
    result: list[dict[str, Any]] = []
    try:
        registered_models = client.search_registered_models()
    except Exception as exc:  # pragma: no cover - defensive
        log.warning("Failed to list registered models: %s", exc)
        return result
    for rm in registered_models:
        name = rm.name
        try:
            versions = client.search_model_versions(f"name='{name}'")
        except Exception as exc:  # pragma: no cover - defensive
            log.warning("Failed to list versions for %s: %s", name, exc)
            continue
        for mv in versions:
            result.append(
                {
                    "name": name,
                    "version": mv.version,
                    "stage": mv.current_stage,
                    "run_id": mv.run_id,
                    "creation_time": _to_iso(mv.creation_timestamp),
                    "last_updated": _to_iso(mv.last_updated_timestamp),
                    "description": mv.description,
                    "source": mv.source,
                }
            )
    result.sort(key=lambda m: (m["last_updated"] or ""), reverse=True)
    return result


def compare_runs(run_ids: list[str]) -> list[dict[str, Any]]:
    """Compare selected runs side by side (metrics + params) for iteration."""
    client = _get_client()
    rows: list[dict[str, Any]] = []
    for run_id in run_ids:
        run = get_run(run_id)
        if not run:
            continue
        rows.append(
            {
                "run_id": run_id,
                "run_name": run["run_name"],
                "start_time": run["start_time"],
                "model_version": run["params"].get("model_version"),
                "metrics": run["metrics"],
                "params": run["params"],
            }
        )
    rows.sort(key=lambda r: (r["start_time"] or ""), reverse=True)
    return rows
