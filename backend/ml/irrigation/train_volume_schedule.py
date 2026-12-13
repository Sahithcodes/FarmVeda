"""Train Random Forest, LightGBM, and LSTM models for irrigation volume and schedule prediction.

Dataset: Arnesano Apulia Field Trial (2025).
Targets:
  - Classification: irrigate_within_6h (binary)
  - Regression: irrigation_minutes_next_24h (continuous minutes)
"""
from __future__ import annotations

import json
import os
import warnings
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import joblib
import lightgbm as lgb
import mlflow
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier, RandomForestRegressor
from sklearn.inspection import permutation_importance
from sklearn.linear_model import LogisticRegression, Ridge
from sklearn.metrics import (
    average_precision_score,
    f1_score,
    mean_absolute_error,
    precision_score,
    recall_score,
)
from sklearn.preprocessing import StandardScaler

import tensorflow as tf
from tensorflow.keras import layers, models, callbacks, optimizers

from ml.irrigation.build_dataset import (
    ACTIVE_SEASON_END,
    FEATURES,
    TARGET_CLASSIFICATION,
    TARGET_REGRESSION,
    assert_no_leakage,
    build_full_dataset,
    split_chronological_purged,
)

warnings.filterwarnings("ignore", category=UserWarning)

ML_DIR = Path(__file__).resolve().parents[1]
PROCESSED_FILE = ML_DIR / "data" / "processed" / "irrigation_feature_dataset.csv"
MODELS_DIR = ML_DIR / "models"
REPORTS_DIR = ML_DIR / "reports"
PLOTS_DIR = ML_DIR / "plots"

MODEL_VERSION = "2.0.0"
TRAINED_ON = "Arnesano field-trial dataset"

SEQUENCE_LENGTH = 24
BATCH_SIZE = 64
EPOCHS = 50
PATIENCE = 10


def load_dataset() -> pd.DataFrame:
    """Load dataset from processed CSV if available, or build it directly."""
    if PROCESSED_FILE.exists():
        df = pd.read_csv(PROCESSED_FILE)
        df["ts"] = pd.to_datetime(df["ts"])
        return df
    return build_full_dataset(active_season_only=True)


def fit_threshold_rule(X_train: pd.DataFrame, y_train: pd.Series) -> float:
    """Find optimal soil moisture threshold (tau) maximizing F1 score on training set."""
    best_tau = 25.0
    best_f1 = -1.0
    moisture = X_train["soil_moisture"]
    taus = np.linspace(10.0, 60.0, 101)
    for tau in taus:
        pred = (moisture <= tau).astype(int)
        score = f1_score(y_train, pred, zero_division=0)
        if score > best_f1:
            best_f1 = score
            best_tau = float(tau)
    return best_tau


def evaluate_classifier(y_true: np.ndarray, y_pred: np.ndarray, y_prob: np.ndarray) -> dict[str, float]:
    """Calculate classification metrics."""
    pos_count = int(np.sum(y_true))
    p = float(precision_score(y_true, y_pred, zero_division=0))
    r = float(recall_score(y_true, y_pred, zero_division=0))
    f1 = float(f1_score(y_true, y_pred, zero_division=0))
    pr_auc = float(average_precision_score(y_true, y_prob)) if pos_count > 0 else 0.0
    return {"precision": round(p, 4), "recall": round(r, 4), "f1": round(f1, 4), "pr_auc": round(pr_auc, 4)}


def evaluate_regressor(y_true: np.ndarray, y_pred: np.ndarray) -> dict[str, float]:
    """Calculate regression metrics."""
    mae = float(mean_absolute_error(y_true, y_pred))
    rmse = float(np.sqrt(np.mean((y_true - y_pred) ** 2)))
    r2 = float(1 - np.sum((y_true - y_pred) ** 2) / np.sum((y_true - np.mean(y_true)) ** 2)) if np.var(y_true) > 0 else 0.0
    return {"mae": round(mae, 2), "rmse": round(rmse, 2), "r2": round(r2, 4)}


def create_sequences(X: pd.DataFrame, y_cls: pd.Series, y_reg: pd.Series, sequence_length: int) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Create sequences for LSTM training from tabular data."""
    X_seq, y_cls_seq, y_reg_seq = [], [], []
    for i in range(len(X) - sequence_length):
        X_seq.append(X.iloc[i:i + sequence_length].values)
        y_cls_seq.append(y_cls.iloc[i + sequence_length])
        y_reg_seq.append(y_reg.iloc[i + sequence_length])
    return np.array(X_seq), np.array(y_cls_seq), np.array(y_reg_seq)


def build_lstm_model(input_shape: tuple[int, int]) -> models.Model:
    """Build LSTM model for multi-task learning (classification + regression)."""
    inputs = layers.Input(shape=input_shape)
    
    x = layers.LSTM(128, return_sequences=True, dropout=0.2)(inputs)
    x = layers.LSTM(64, return_sequences=False, dropout=0.2)(x)
    x = layers.Dense(64, activation="relu")(x)
    x = layers.Dropout(0.3)(x)
    x = layers.Dense(32, activation="relu")(x)
    
    cls_output = layers.Dense(1, activation="sigmoid", name="classification")(x)
    reg_output = layers.Dense(1, activation="relu", name="regression")(x)
    
    model = models.Model(inputs=inputs, outputs=[cls_output, reg_output])
    
    model.compile(
        optimizer=optimizers.Adam(learning_rate=0.001),
        loss={"classification": "binary_crossentropy", "regression": "mse"},
        loss_weights={"classification": 1.0, "regression": 0.5},
        metrics={"classification": ["accuracy", tf.keras.metrics.AUC(name="pr_auc", curve="PR")], "regression": ["mae"]},
    )
    return model


def train_sklearn_models(X_train: pd.DataFrame, y_train_cls: pd.Series, y_train_reg: pd.Series,
                         X_val: pd.DataFrame, y_val_cls: pd.Series, y_val_reg: pd.Series,
                         X_test: pd.DataFrame, y_test_cls: pd.Series, y_test_reg: pd.Series) -> dict[str, Any]:
    """Train Random Forest and LightGBM models."""
    results = {}
    
    scaler = StandardScaler()
    X_train_scaled = scaler.fit_transform(X_train)
    X_val_scaled = scaler.transform(X_val)
    X_test_scaled = scaler.transform(X_test)
    
    print("Training Random Forest Classifier...")
    rf_cls = RandomForestClassifier(
        n_estimators=200, max_depth=15, min_samples_leaf=20,
        class_weight="balanced", random_state=42, n_jobs=-1
    )
    rf_cls.fit(X_train, y_train_cls)
    rf_cls_val_prob = rf_cls.predict_proba(X_val)[:, 1]
    rf_cls_val_prauc = average_precision_score(y_val_cls, rf_cls_val_prob)
    
    print("Training Random Forest Regressor...")
    rf_reg = RandomForestRegressor(
        n_estimators=200, max_depth=15, min_samples_leaf=20,
        random_state=42, n_jobs=-1
    )
    rf_reg.fit(X_train, y_train_reg)
    rf_reg_val_pred = np.clip(rf_reg.predict(X_val), 0, None)
    rf_reg_val_mae = mean_absolute_error(y_val_reg, rf_reg_val_pred)
    
    print("Training LightGBM Classifier...")
    lgb_cls = lgb.LGBMClassifier(
        n_estimators=200, learning_rate=0.05, num_leaves=31,
        min_child_samples=30, class_weight="balanced", random_state=42,
        verbosity=-1, n_jobs=-1
    )
    lgb_cls.fit(X_train, y_train_cls)
    lgb_cls_val_prob = lgb_cls.predict_proba(X_val)[:, 1]
    lgb_cls_val_prauc = average_precision_score(y_val_cls, lgb_cls_val_prob)
    
    print("Training LightGBM Regressor...")
    lgb_reg = lgb.LGBMRegressor(
        n_estimators=200, learning_rate=0.05, num_leaves=31,
        min_child_samples=30, random_state=42, verbosity=-1, n_jobs=-1
    )
    lgb_reg.fit(X_train, y_train_reg)
    lgb_reg_val_pred = np.clip(lgb_reg.predict(X_val), 0, None)
    lgb_reg_val_mae = mean_absolute_error(y_val_reg, lgb_reg_val_pred)
    
    model_scores = {
        "rf_cls": (rf_cls, rf_cls_val_prauc),
        "rf_reg": (rf_reg, -rf_reg_val_mae),
        "lgb_cls": (lgb_cls, lgb_cls_val_prauc),
        "lgb_reg": (lgb_reg, -lgb_reg_val_mae),
    }
    
    best_cls_name = max(["rf_cls", "lgb_cls"], key=lambda k: model_scores[k][1])
    best_reg_name = max(["rf_reg", "lgb_reg"], key=lambda k: model_scores[k][1])
    
    print(f"Best classifier on validation: {best_cls_name} (PR-AUC: {model_scores[best_cls_name][1]:.4f})")
    print(f"Best regressor on validation: {best_reg_name} (MAE: {-model_scores[best_reg_name][1]:.2f})")
    
    best_cls_model = model_scores[best_cls_name][0]
    best_reg_model = model_scores[best_reg_name][0]
    
    y_test_arr = y_test_cls.to_numpy()
    rf_cls_test_prob = rf_cls.predict_proba(X_test)[:, 1]
    rf_cls_test_pred = (rf_cls_test_prob >= 0.5).astype(int)
    rf_cls_metrics = evaluate_classifier(y_test_arr, rf_cls_test_pred, rf_cls_test_prob)
    
    lgb_cls_test_prob = lgb_cls.predict_proba(X_test)[:, 1]
    lgb_cls_test_pred = (lgb_cls_test_prob >= 0.5).astype(int)
    lgb_cls_metrics = evaluate_classifier(y_test_arr, lgb_cls_test_pred, lgb_cls_test_prob)
    
    rf_reg_test_pred = np.clip(rf_reg.predict(X_test), 0, None)
    rf_reg_metrics = evaluate_regressor(y_test_reg.to_numpy(), rf_reg_test_pred)
    
    lgb_reg_test_pred = np.clip(lgb_reg.predict(X_test), 0, None)
    lgb_reg_metrics = evaluate_regressor(y_test_reg.to_numpy(), lgb_reg_test_pred)
    
    results["random_forest"] = {
        "classifier": rf_cls,
        "regressor": rf_reg,
        "cls_metrics": rf_cls_metrics,
        "reg_metrics": rf_reg_metrics,
        "val_prauc": rf_cls_val_prauc,
        "val_mae": rf_reg_val_mae,
        "scaler": scaler,
    }
    results["lightgbm"] = {
        "classifier": lgb_cls,
        "regressor": lgb_reg,
        "cls_metrics": lgb_cls_metrics,
        "reg_metrics": lgb_reg_metrics,
        "val_prauc": lgb_cls_val_prauc,
        "val_mae": lgb_reg_val_mae,
        "scaler": scaler,
    }
    
    results["best_cls_name"] = best_cls_name
    results["best_reg_name"] = best_reg_name
    results["best_cls_model"] = best_cls_model
    results["best_reg_model"] = best_reg_model
    results["scaler"] = scaler
    
    return results


def train_lstm_model(X_train: pd.DataFrame, y_train_cls: pd.Series, y_train_reg: pd.Series,
                     X_val: pd.DataFrame, y_val_cls: pd.Series, y_val_reg: pd.Series,
                     X_test: pd.DataFrame, y_test_cls: pd.Series, y_test_reg: pd.Series) -> dict[str, Any]:
    """Train LSTM model for sequence-based prediction."""
    print("Preparing sequences for LSTM...")
    
    scaler = StandardScaler()
    X_train_scaled = scaler.fit_transform(X_train)
    X_val_scaled = scaler.transform(X_val)
    X_test_scaled = scaler.transform(X_test)
    
    X_train_seq, y_train_cls_seq, y_train_reg_seq = create_sequences(
        pd.DataFrame(X_train_scaled, columns=X_train.columns), y_train_cls, y_train_reg, SEQUENCE_LENGTH
    )
    X_val_seq, y_val_cls_seq, y_val_reg_seq = create_sequences(
        pd.DataFrame(X_val_scaled, columns=X_val.columns), y_val_cls, y_val_reg, SEQUENCE_LENGTH
    )
    X_test_seq, y_test_cls_seq, y_test_reg_seq = create_sequences(
        pd.DataFrame(X_test_scaled, columns=X_test.columns), y_test_cls, y_test_reg, SEQUENCE_LENGTH
    )
    
    print(f"Sequence shapes - Train: {X_train_seq.shape}, Val: {X_val_seq.shape}, Test: {X_test_seq.shape}")
    
    if len(X_train_seq) == 0 or len(X_val_seq) == 0 or len(X_test_seq) == 0:
        print("WARNING: Not enough data for sequences. Skipping LSTM.")
        return {"skipped": True}
    
    print("Building LSTM model...")
    lstm_model = build_lstm_model((SEQUENCE_LENGTH, len(FEATURES)))
    
    early_stop = callbacks.EarlyStopping(
        monitor="val_loss", patience=PATIENCE, restore_best_weights=True, verbose=1
    )
    reduce_lr = callbacks.ReduceLROnPlateau(
        monitor="val_loss", factor=0.5, patience=5, min_lr=1e-6, verbose=1
    )
    
    print("Training LSTM...")
    history = lstm_model.fit(
        X_train_seq, {"classification": y_train_cls_seq, "regression": y_train_reg_seq},
        validation_data=(X_val_seq, {"classification": y_val_cls_seq, "regression": y_val_reg_seq}),
        epochs=EPOCHS, batch_size=BATCH_SIZE, callbacks=[early_stop, reduce_lr], verbose=1
    )
    
    print("Evaluating LSTM on test set...")
    test_preds = lstm_model.predict(X_test_seq, batch_size=BATCH_SIZE, verbose=0)
    lstm_cls_prob = test_preds[0].flatten()
    lstm_reg_pred = np.clip(test_preds[1].flatten(), 0, None)
    
    lstm_cls_pred = (lstm_cls_prob >= 0.5).astype(int)
    lstm_cls_metrics = evaluate_classifier(y_test_cls_seq, lstm_cls_pred, lstm_cls_prob)
    lstm_reg_metrics = evaluate_regressor(y_test_reg_seq, lstm_reg_pred)
    
    val_preds = lstm_model.predict(X_val_seq, batch_size=BATCH_SIZE, verbose=0)
    lstm_val_cls_prob = val_preds[0].flatten()
    lstm_val_prauc = average_precision_score(y_val_cls_seq, lstm_val_cls_prob)
    lstm_val_reg_pred = np.clip(val_preds[1].flatten(), 0, None)
    lstm_val_mae = mean_absolute_error(y_val_reg_seq, lstm_val_reg_pred)
    
    print(f"LSTM Validation PR-AUC: {lstm_val_prauc:.4f}, MAE: {lstm_val_mae:.2f}")
    print(f"LSTM Test PR-AUC: {lstm_cls_metrics['pr_auc']:.4f}, MAE: {lstm_reg_metrics['mae']:.2f}")
    
    return {
        "model": lstm_model,
        "scaler": scaler,
        "history": history.history,
        "cls_metrics": lstm_cls_metrics,
        "reg_metrics": lstm_reg_metrics,
        "val_prauc": lstm_val_prauc,
        "val_mae": lstm_val_mae,
        "test_sequences": (X_test_seq, y_test_cls_seq, y_test_reg_seq),
    }


def evaluate_per_zone(test_df: pd.DataFrame, X_test: pd.DataFrame, y_test_cls: pd.Series, y_test_reg: pd.Series,
                      models_dict: dict[str, Any], model_names: list[str]) -> dict[str, Any]:
    """Evaluate models per zone."""
    per_zone = {}
    crop_map = {1: "tomato (open field)", 2: "tomato (open field)", 3: "tomato (potted greenhouse)", 4: "zucchini", 5: "blueberry"}
    
    for zone in sorted(test_df["zone"].unique()):
        mask = (test_df["zone"] == zone).to_numpy()
        if mask.sum() == 0:
            continue
        y_z = y_test_cls.iloc[mask].to_numpy()
        pos_z = int(np.sum(y_z))
        
        zone_results = {"crop": crop_map.get(int(zone), "unknown"), "sample_count": int(mask.sum()), "positive_count": pos_z}
        
        for model_name in model_names:
            if model_name == "lstm" and models_dict.get("lstm", {}).get("skipped"):
                zone_results[model_name] = {"note": "LSTM skipped - insufficient sequence data"}
                continue
            
            if model_name == "lstm":
                X_test_seq, y_test_cls_seq, y_test_reg_seq = models_dict["lstm"]["test_sequences"]
                zone_start = test_df.index[mask][0] - SEQUENCE_LENGTH if test_df.index[mask][0] >= SEQUENCE_LENGTH else 0
                zone_end = test_df.index[mask][-1] - SEQUENCE_LENGTH + 1
                if zone_start < len(X_test_seq) and zone_end <= len(X_test_seq):
                    zone_seq_mask = slice(zone_start, zone_end)
                    prob_z = models_dict["lstm"]["model"].predict(X_test_seq[zone_seq_mask], batch_size=BATCH_SIZE, verbose=0)[0].flatten()
                    pred_z = (prob_z >= 0.5).astype(int)
                    reg_z = np.clip(models_dict["lstm"]["model"].predict(X_test_seq[zone_seq_mask], batch_size=BATCH_SIZE, verbose=0)[1].flatten(), 0, None)
                    true_z = y_test_cls_seq[zone_seq_mask]
                    true_reg_z = y_test_reg_seq[zone_seq_mask]
                else:
                    prob_z = np.array([])
                    pred_z = np.array([])
                    reg_z = np.array([])
                    true_z = np.array([])
                    true_reg_z = np.array([])
            else:
                model_data = models_dict[model_name]
                prob_z = model_data["classifier"].predict_proba(X_test.iloc[mask])[:, 1]
                pred_z = (prob_z >= 0.5).astype(int)
                reg_z = np.clip(model_data["regressor"].predict(X_test.iloc[mask]), 0, None)
                true_z = y_z
                true_reg_z = y_test_reg.iloc[mask].to_numpy()
            
            if len(true_z) > 0 and pos_z > 0:
                zone_results[model_name] = {
                    **evaluate_classifier(true_z, pred_z, prob_z),
                    "reg_mae_minutes": round(float(mean_absolute_error(true_reg_z, reg_z)), 2) if len(reg_z) == len(true_reg_z) else 0.0,
                }
            else:
                zone_results[model_name] = {
                    "precision": 0.0, "recall": 0.0, "f1": 0.0, "pr_auc": 0.0,
                    "reg_mae_minutes": round(float(mean_absolute_error(true_reg_z, reg_z)), 2) if len(reg_z) == len(true_reg_z) else 0.0,
                }
        
        per_zone[str(zone)] = zone_results
    
    return per_zone


def leave_one_zone_out(df: pd.DataFrame, models_dict: dict[str, Any]) -> dict[str, Any]:
    """Leave-one-zone-out cross-validation."""
    lozo_results = {}
    crop_map = {1: "tomato (open field)", 2: "tomato (open field)", 3: "tomato (potted greenhouse)", 4: "zucchini", 5: "blueberry"}
    
    for holdout_zone in range(1, 6):
        lozo_train = df[df["zone"] != holdout_zone]
        lozo_test = df[df["zone"] == holdout_zone]
        
        if len(lozo_train) < 100 or len(lozo_test) < 20:
            continue
        
        y_lozo_cls = lozo_test[TARGET_CLASSIFICATION].to_numpy()
        y_lozo_reg = lozo_test[TARGET_REGRESSION].to_numpy()
        pos_lozo = int(np.sum(y_lozo_cls))
        
        if pos_lozo == 0:
            continue
        
        zone_results = {"crop": crop_map.get(holdout_zone, "unknown"), "sample_count": len(lozo_test), "positive_count": pos_lozo}
        
        for model_name in ["random_forest", "lightgbm"]:
            if model_name not in models_dict:
                continue
            model_data = models_dict[model_name]
            clf = model_data["classifier"]
            reg = model_data["regressor"]
            
            lozo_clf = type(clf)(**clf.get_params())
            lozo_clf.fit(lozo_train[FEATURES], lozo_train[TARGET_CLASSIFICATION])
            
            lozo_prob = lozo_clf.predict_proba(lozo_test[FEATURES])[:, 1]
            lozo_pred = (lozo_prob >= 0.5).astype(int)
            
            lozo_reg = type(reg)(**reg.get_params())
            lozo_reg.fit(lozo_train[FEATURES], lozo_train[TARGET_REGRESSION])
            lozo_reg_pred = np.clip(lozo_reg.predict(lozo_test[FEATURES]), 0, None)
            
            zone_results[model_name] = {
                **evaluate_classifier(y_lozo_cls, lozo_pred, lozo_prob),
                "reg_mae_minutes": round(float(mean_absolute_error(y_lozo_reg, lozo_reg_pred)), 2),
            }
        
        lozo_results[str(holdout_zone)] = zone_results
    
    return lozo_results


def compute_feature_importance(model, X_val: pd.DataFrame, y_val: pd.Series) -> dict[str, float]:
    """Compute permutation importance for a classifier."""
    perm = permutation_importance(model, X_val, y_val, n_repeats=5, random_state=42, scoring="average_precision", n_jobs=-1)
    importances = {feat: round(float(imp), 4) for feat, imp in zip(FEATURES, perm.importances_mean)}
    return dict(sorted(importances.items(), key=lambda item: item[1], reverse=True))


def save_artifacts(models_dict: dict[str, Any], metadata: dict[str, Any]) -> None:
    """Save model artifacts and metadata."""
    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    PLOTS_DIR.mkdir(parents=True, exist_ok=True)
    
    for model_name in ["random_forest", "lightgbm"]:
        if model_name in models_dict:
            joblib.dump(models_dict[model_name]["classifier"], MODELS_DIR / f"irrigation_{model_name}_classifier.joblib")
            joblib.dump(models_dict[model_name]["regressor"], MODELS_DIR / f"irrigation_{model_name}_regressor.joblib")
    
    if "lstm" in models_dict and not models_dict["lstm"].get("skipped"):
        lstm_path = MODELS_DIR / "irrigation_lstm_model.keras"
        models_dict["lstm"]["model"].save(lstm_path)
        joblib.dump(models_dict["lstm"]["scaler"], MODELS_DIR / "irrigation_lstm_scaler.joblib")
    
    joblib.dump(models_dict["random_forest"]["scaler"], MODELS_DIR / "irrigation_sklearn_scaler.joblib")
    
    metadata_path = MODELS_DIR / "irrigation_volume_schedule_metadata.json"
    with open(metadata_path, "w", encoding="utf-8") as f:
        json.dump(metadata, f, indent=2)
    
    print(f"Artifacts saved to {MODELS_DIR}")


def generate_report(metadata: dict[str, Any]) -> Path:
    """Generate comprehensive markdown report."""
    report_file = REPORTS_DIR / "irrigation_volume_schedule_report.md"
    
    lines = [
        "# FarmVeda ML Irrigation Volume & Schedule Prediction Report",
        "",
        f"- **Model Version:** `{metadata['model_version']}`",
        f"- **Trained On:** `{metadata['trained_on']}` (Arnesano, Lecce, Apulia, Italy - 2025)",
        f"- **Training Date:** `{metadata['trained_at']}`",
        f"- **Target Horizon:** 6 hours for classification (`irrigate_within_6h`), 24 hours for duration (`irrigation_minutes_next_24h`)",
        "",
        "## 1. Executive Summary & Model Comparison",
        "",
        "Models evaluated on strictly held-out chronological test partition with 24-hour purged buffer.",
        "",
        "| Model | Type | Test PR-AUC (Cls) | Test F1 (Cls) | Test MAE (Reg, min) | Test RMSE (Reg, min) | Test R² (Reg) |",
        "|---|---|---|---|---|---|---|",
    ]
    
    for model_name in ["random_forest", "lightgbm", "lstm"]:
        if model_name in metadata["test_metrics"]:
            m = metadata["test_metrics"][model_name]
            cls = m["classifier"]
            reg = m["regressor"]
            model_display = model_name.replace("_", " ").title()
            if model_name == "lstm":
                model_display = "LSTM"
            lines.append(f"| {model_display} | Multi-task | {cls['pr_auc']:.4f} | {cls['f1']:.4f} | {reg['mae']:.2f} | {reg['rmse']:.2f} | {reg['r2']:.4f} |")
    
    lines.extend([
        "",
        "## 2. Dataset Partition & Chronological Purging",
        "",
        f"- **Total Active Season Examples:** {metadata['dataset']['total_samples']:,}",
        f"- **Train Partition:** {metadata['dataset']['train_samples']:,} examples (70%)",
        f"- **Validation Partition:** {metadata['dataset']['val_samples']:,} examples (15%) [24h purge gap]",
        f"- **Test Partition:** {metadata['dataset']['test_samples']:,} examples (15%) [24h purge gap]",
        f"- **Test Positive Labels:** {metadata['dataset']['test_positive_samples']} ({metadata['dataset']['test_positive_samples']/metadata['dataset']['test_samples']:.2%})",
        "",
        "## 3. Per-Zone Breakdown on Chronological Test Set",
        "",
        "| Zone | Crop | Total Rows | Positive Rows |",
    ])
    
    models_trained = [m for m in ["random_forest", "lightgbm", "lstm"] if m in metadata["test_metrics"]]
    for model_name in models_trained:
        lines[0] += f" {model_name.replace('_', ' ').title()} PR-AUC | {model_name.replace('_', ' ').title()} F1 | {model_name.replace('_', ' ').title()} MAE |"
    
    lines.append("|---|---|---|---|" + "|".join(["---|---|---|"] * len(models_trained)) + "|")
    
    for zone, zm in metadata["per_zone_test_metrics"].items():
        crop = zm.get("crop", "unknown")
        total = zm.get("sample_count", 0)
        pos = zm.get("positive_count", 0)
        row = f"| Zone {zone} | {crop} | {total} | {pos} |"
        for model_name in models_trained:
            if model_name in zm:
                m = zm[model_name]
                row += f" {m.get('pr_auc', 0):.4f} | {m.get('f1', 0):.4f} | {m.get('reg_mae_minutes', 0):.2f} |"
            else:
                row += " N/A | N/A | N/A |"
        lines.append(row)
    
    lines.extend([
        "",
        "## 4. Leave-One-Zone-Out (LOZO) Cross-Validation",
        "",
        "| Holdout Zone | Crop | Total Rows | Positive Rows |",
    ])
    
    for model_name in models_trained:
        lines[0] += f" {model_name.replace('_', ' ').title()} PR-AUC | {model_name.replace('_', ' ').title()} F1 |"
    
    lines.append("|---|---|---|---|" + "|".join(["---|---|"] * len(models_trained)) + "|")
    
    for zone, lm in metadata["leave_one_zone_out_metrics"].items():
        crop = lm.get("crop", "unknown")
        total = lm.get("sample_count", 0)
        pos = lm.get("positive_count", 0)
        row = f"| Zone {zone} | {crop} | {total:,} | {pos} ({pos/total:.1%}) |"
        for model_name in models_trained:
            if model_name in lm:
                m = lm[model_name]
                row += f" {m.get('pr_auc', 0):.4f} | {m.get('f1', 0):.4f} |"
            else:
                row += " N/A | N/A |"
        lines.append(row)
    
    lines.extend([
        "",
        "## 5. Feature Importances (Permutation Importance on Validation - Best Classifier)",
        "",
        "| Rank | Feature | Mean PR-AUC Delta |",
        "|---|---|---|",
    ])
    
    best_cls_name = metadata.get("best_classifier_model", "random_forest")
    if best_cls_name in metadata["feature_importances"]:
        for idx, (feat, delta) in enumerate(metadata["feature_importances"][best_cls_name].items()):
            lines.append(f"| {idx+1} | `{feat}` | {delta:+.4f} |")
    
    lines.extend([
        "",
        "## 6. LSTM Training History",
        "",
    ])
    
    if "lstm" in metadata["test_metrics"] and "history" in metadata["test_metrics"]["lstm"]:
        hist = metadata["test_metrics"]["lstm"]["history"]
        lines.append("| Epoch | Train Loss | Val Loss | Train Cls PR-AUC | Val Cls PR-AUC |")
        lines.append("|---|---|---|---|---|")
        for i in range(min(len(hist.get("loss", [])), 20)):
            lines.append(f"| {i+1} | {hist['loss'][i]:.4f} | {hist.get('val_loss', [0])[i]:.4f} | "
                         f"{hist.get('classification_pr_auc', [0])[i]:.4f} | {hist.get('val_classification_pr_auc', [0])[i]:.4f} |")
    
    lines.extend([
        "",
        "## 7. Constraints & Safety Adherence",
        "",
        "- **No Imputation with Zeros or Constants:** Rows with missing lag readings or missing weather were dropped during training; at inference, missing data triggers `limited_data` fallback with explicit warning.",
        "- **No Leakage:** Targets strictly look forward ($t$ to $t+6h$ / $t+24h$); all features strictly use completed prior observations ($< t$ or measured current state at $t$).",
        "- **Forbidden Features Omitted:** Soil temperatures, solar radiation, EC, pH, and zone identifiers were strictly excluded.",
        "- **LSTM Sequence Length:** 24 time steps (4 hours at 10-min resolution) to capture temporal dynamics.",
        "- **Disclaimer:** All outputs carry the explicit notification: *'ML-assisted, trained on public field-trial data from Italy; not yet calibrated to this field.'*",
    ])
    
    report_text = "\n".join(lines) + "\n"
    report_file.write_text(report_text, encoding="utf-8")
    return report_file


def tune_and_train() -> dict[str, Any]:
    """Main training pipeline."""
    assert_no_leakage(FEATURES)
    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    PLOTS_DIR.mkdir(parents=True, exist_ok=True)

    print("Loading dataset...")
    df = load_dataset()
    train_df, val_df, test_df = split_chronological_purged(df, train_pct=0.70, val_pct=0.15, purge_gap_hours=24)

    X_train, y_train_cls, y_train_reg = train_df[FEATURES], train_df[TARGET_CLASSIFICATION], train_df[TARGET_REGRESSION]
    X_val, y_val_cls, y_val_reg = val_df[FEATURES], val_df[TARGET_CLASSIFICATION], val_df[TARGET_REGRESSION]
    X_test, y_test_cls, y_test_reg = test_df[FEATURES], test_df[TARGET_CLASSIFICATION], test_df[TARGET_REGRESSION]

    print(f"Train: {len(X_train):,}, Val: {len(X_val):,}, Test: {len(X_test):,}")
    print(f"Test positive rate: {y_test_cls.mean():.2%}")

    # Baselines
    print("\n--- Computing Baselines ---")
    y_test_arr = y_test_cls.to_numpy()
    zero_pred = np.zeros(len(y_test_arr), dtype=int)
    zero_prob = np.zeros(len(y_test_arr), dtype=float)
    baseline_always_no = evaluate_classifier(y_test_arr, zero_pred, zero_prob)
    baseline_always_no["pr_auc"] = round(float(y_test_cls.mean()), 4)

    best_tau = fit_threshold_rule(X_train, y_train_cls)
    thresh_pred = (X_test["soil_moisture"] <= best_tau).astype(int).to_numpy()
    thresh_prob = thresh_pred.astype(float)
    baseline_threshold = evaluate_classifier(y_test_arr, thresh_pred, thresh_prob)

    scaler = StandardScaler()
    X_train_scaled = scaler.fit_transform(X_train)
    X_test_scaled = scaler.transform(X_test)
    lr = LogisticRegression(max_iter=1000, class_weight="balanced", random_state=42)
    lr.fit(X_train_scaled, y_train_cls)
    lr_prob = lr.predict_proba(X_test_scaled)[:, 1]
    lr_pred = (lr_prob >= 0.5).astype(int)
    baseline_lr = evaluate_classifier(y_test_arr, lr_pred, lr_prob)

    ridge = Ridge(alpha=1.0, random_state=42)
    ridge.fit(X_train_scaled, y_train_reg)
    ridge_pred = np.clip(ridge.predict(X_test_scaled), 0, None)
    baseline_ridge_mae = round(float(mean_absolute_error(y_test_reg, ridge_pred)), 2)
    zero_reg_mae = round(float(mean_absolute_error(y_test_reg, np.zeros(len(y_test_reg)))), 2)

    print(f"Baseline Always No: PR-AUC={baseline_always_no['pr_auc']:.4f}")
    print(f"Baseline Threshold (tau={best_tau}): PR-AUC={baseline_threshold['pr_auc']:.4f}")
    print(f"Baseline Logistic Regression: PR-AUC={baseline_lr['pr_auc']:.4f}")
    print(f"Baseline Ridge MAE: {baseline_ridge_mae:.2f} min")

    # Train sklearn models (RF + LightGBM)
    print("\n--- Training Random Forest & LightGBM ---")
    sklearn_results = train_sklearn_models(
        X_train, y_train_cls, y_train_reg,
        X_val, y_val_cls, y_val_reg,
        X_test, y_test_cls, y_test_reg
    )

    # Train LSTM
    print("\n--- Training LSTM ---")
    lstm_results = train_lstm_model(
        X_train, y_train_cls, y_train_reg,
        X_val, y_val_cls, y_val_reg,
        X_test, y_test_cls, y_test_reg
    )

    # Per-zone evaluation
    print("\n--- Per-Zone Evaluation ---")
    model_names = ["random_forest", "lightgbm"]
    if not lstm_results.get("skipped"):
        model_names.append("lstm")
    per_zone = evaluate_per_zone(test_df, X_test, y_test_cls, y_test_reg,
                                  {"random_forest": sklearn_results["random_forest"],
                                   "lightgbm": sklearn_results["lightgbm"],
                                   "lstm": lstm_results},
                                  model_names)

    # LOZO
    print("\n--- Leave-One-Zone-Out ---")
    lozo = leave_one_zone_out(df, {
        "random_forest": sklearn_results["random_forest"],
        "lightgbm": sklearn_results["lightgbm"],
    })

    # Feature importance (using best classifier)
    best_cls_name = sklearn_results["best_cls_name"]
    best_cls_model = sklearn_results["best_cls_model"]
    feature_importances = compute_feature_importance(best_cls_model, X_val, y_val_cls)

    # Prepare metadata
    metadata = {
        "model_version": MODEL_VERSION,
        "trained_on": TRAINED_ON,
        "trained_at": datetime.now(timezone.utc).isoformat(),
        "feature_names": FEATURES,
        "feature_count": len(FEATURES),
        "target_classification": TARGET_CLASSIFICATION,
        "target_regression": TARGET_REGRESSION,
        "sequence_length": SEQUENCE_LENGTH,
        "best_classifier_model": best_cls_name,
        "best_regressor_model": sklearn_results["best_reg_name"],
        "threshold_baseline_tau": best_tau,
        "dataset": {
            "total_samples": len(train_df) + len(val_df) + len(test_df),
            "train_samples": len(train_df),
            "val_samples": len(val_df),
            "test_samples": len(test_df),
            "test_positive_samples": int(np.sum(y_test_arr)),
        },
        "test_metrics": {
            "random_forest": {
                "classifier": sklearn_results["random_forest"]["cls_metrics"],
                "regressor": sklearn_results["random_forest"]["reg_metrics"],
            },
            "lightgbm": {
                "classifier": sklearn_results["lightgbm"]["cls_metrics"],
                "regressor": sklearn_results["lightgbm"]["reg_metrics"],
            },
            "baselines": {
                "always_no": baseline_always_no,
                "threshold_rule": baseline_threshold,
                "logistic_regression": baseline_lr,
                "ridge_mae": baseline_ridge_mae,
                "zero_reg_mae": zero_reg_mae,
            },
        },
        "per_zone_test_metrics": per_zone,
        "leave_one_zone_out_metrics": lozo,
        "feature_importances": {
            "random_forest": compute_feature_importance(sklearn_results["random_forest"]["classifier"], X_val, y_val_cls),
            "lightgbm": compute_feature_importance(sklearn_results["lightgbm"]["classifier"], X_val, y_val_cls),
        },
        "lstm_config": {
            "sequence_length": SEQUENCE_LENGTH,
            "batch_size": BATCH_SIZE,
            "epochs": EPOCHS,
            "patience": PATIENCE,
        } if not lstm_results.get("skipped") else {"skipped": True},
    }

    if not lstm_results.get("skipped"):
        metadata["test_metrics"]["lstm"] = {
            "classifier": lstm_results["cls_metrics"],
            "regressor": lstm_results["reg_metrics"],
            "history": lstm_results["history"],
        }
        metadata["feature_importances"]["lstm"] = {"note": "LSTM feature importance not directly available; use permutation on tabular inputs"}

    return metadata, {
        "random_forest": sklearn_results["random_forest"],
        "lightgbm": sklearn_results["lightgbm"],
        "lstm": lstm_results if not lstm_results.get("skipped") else None,
    }


def main():
    """Entry point."""
    print("=" * 60)
    print("FarmVeda Irrigation Volume & Schedule Prediction Training")
    print("=" * 60)
    
    metadata, trained_models = tune_and_train()
    
    print("\n--- Generating Report ---")
    report_path = generate_report(metadata)
    print(f"Report written to: {report_path}")
    
    print("\n--- Saving Artifacts ---")
    models_to_save = {
        "random_forest": trained_models["random_forest"],
        "lightgbm": trained_models["lightgbm"],
    }
    if trained_models["lstm"] is not None:
        models_to_save["lstm"] = trained_models["lstm"]
    save_artifacts(models_to_save, metadata)
    
    # MLflow Tracking
    mlflow_tracking_uri = os.getenv("MLFLOW_TRACKING_URI", "file:./mlruns")
    mlflow.set_tracking_uri(mlflow_tracking_uri)
    experiment_name = os.getenv("MLFLOW_EXPERIMENT_NAME", "farmveda-irrigation-volume-schedule")
    mlflow.set_experiment(experiment_name)
    
    with mlflow.start_run(run_name=f"train-v{MODEL_VERSION}-" + datetime.now(timezone.utc).strftime('%Y%m%d-%H%M%S')) as run:
        mlflow.log_param("model_version", MODEL_VERSION)
        mlflow.log_param("trained_on", TRAINED_ON)
        mlflow.log_param("train_samples", metadata["dataset"]["train_samples"])
        mlflow.log_param("val_samples", metadata["dataset"]["val_samples"])
        mlflow.log_param("test_samples", metadata["dataset"]["test_samples"])
        mlflow.log_param("test_positive_samples", metadata["dataset"]["test_positive_samples"])
        mlflow.log_param("purge_gap_hours", 24)
        mlflow.log_param("sequence_length", SEQUENCE_LENGTH)
        
        for model_name in ["random_forest", "lightgbm"]:
            if model_name in metadata["test_metrics"]:
                m = metadata["test_metrics"][model_name]
                for k, v in m["classifier"].items():
                    mlflow.log_metric(f"{model_name}_cls_test_{k}", v)
                for k, v in m["regressor"].items():
                    mlflow.log_metric(f"{model_name}_reg_test_{k}", v)
        
        if "lstm" in metadata["test_metrics"]:
            m = metadata["test_metrics"]["lstm"]
            for k, v in m["classifier"].items():
                mlflow.log_metric(f"lstm_cls_test_{k}", v)
            for k, v in m["regressor"].items():
                mlflow.log_metric(f"lstm_reg_test_{k}", v)
        
        mlflow.log_artifact(str(report_path), "reports")
        print(f"MLflow run ID: {run.info.run_id}")
    
    print("\n" + "=" * 60)
    print("Training Complete!")
    print("=" * 60)
    return metadata


if __name__ == "__main__":
    main()