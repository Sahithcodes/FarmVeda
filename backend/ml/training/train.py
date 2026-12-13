"""Fit candidate regressors on the chronological training window."""
from __future__ import annotations

import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import sklearn
from sklearn.compose import ColumnTransformer
from sklearn.dummy import DummyRegressor
from sklearn.ensemble import RandomForestRegressor, HistGradientBoostingRegressor
from sklearn.impute import SimpleImputer
from sklearn.linear_model import Ridge
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

from ml.preprocessing.feature_engineering import CATEGORICAL_FEATURES, FEATURES, NUMERIC_FEATURES, TARGET, assert_no_leakage

ML_DIR = Path(__file__).resolve().parents[1]
DATASET = ML_DIR / "data" / "processed" / "irrigation_training_dataset.csv"
STATE = ML_DIR / "data" / "processed" / ".training_candidates.joblib"
CONFIG = ML_DIR / "data" / "processed" / ".training_config.json"
SEED = 42


def load_examples() -> pd.DataFrame:
    if not DATASET.exists():
        raise FileNotFoundError(f"Run the cleaner first: {DATASET}")
    df = pd.read_csv(DATASET, parse_dates=["ts"])
    df[TARGET] = pd.to_numeric(df[TARGET], errors="coerce")
    df = df.loc[df[TARGET].notna() & pd.to_numeric(df["soil_moisture"], errors="coerce").notna()].copy()
    assert_no_leakage(FEATURES)
    return df.sort_values(["ts", "zone"]).reset_index(drop=True)


def chronological_split(df: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame, dict[str, str]]:
    times = np.array(sorted(df["ts"].dropna().unique()))
    if len(times) < 100:
        raise ValueError(f"Only {len(times)} unique timestamps with labels; need at least 100 for a time split")
    first_cut = pd.Timestamp(times[int(len(times) * .70)])
    second_cut = pd.Timestamp(times[int(len(times) * .85)])
    # Purge a full target horizon before each boundary: labels cannot extend into the next split.
    train = df[df["ts"] < first_cut - pd.Timedelta(hours=24)]
    valid = df[(df["ts"] >= first_cut) & (df["ts"] < second_cut - pd.Timedelta(hours=24))]
    test = df[df["ts"] >= second_cut]
    if min(len(train), len(valid), len(test)) == 0:
        raise ValueError(f"Empty chronological split: train={len(train)}, validation={len(valid)}, test={len(test)}")
    return train, valid, test, {"train_end_exclusive": str(first_cut - pd.Timedelta(hours=24)),
                               "validation_start": str(first_cut), "validation_end_exclusive": str(second_cut - pd.Timedelta(hours=24)),
                               "test_start": str(second_cut), "purge_hours": "24"}


def make_preprocessor() -> ColumnTransformer:
    # All learned transformations are fit inside each training-only pipeline.
    num = Pipeline([("imputer", SimpleImputer(strategy="median", keep_empty_features=True)), ("scale", StandardScaler())])
    cat = Pipeline([("imputer", SimpleImputer(strategy="most_frequent")), ("onehot", OneHotEncoder(handle_unknown="ignore", sparse_output=False))])
    return ColumnTransformer([("numeric", num, NUMERIC_FEATURES), ("categorical", cat, CATEGORICAL_FEATURES)], remainder="drop")


def candidates() -> dict[str, Pipeline]:
    estimators = {
        "dummy_mean": DummyRegressor(strategy="mean"),
        "ridge": Ridge(alpha=10.0),
        "random_forest": RandomForestRegressor(n_estimators=250, min_samples_leaf=3, max_features=0.9, n_jobs=1, random_state=SEED),
        "hist_gradient_boosting": HistGradientBoostingRegressor(max_iter=180, learning_rate=0.06, max_leaf_nodes=15, l2_regularization=1.0, random_state=SEED),
    }
    return {name: Pipeline([("preprocessor", make_preprocessor()), ("regressor", model)]) for name, model in estimators.items()}


def fit_candidates() -> None:
    df = load_examples()
    train, valid, test, split = chronological_split(df)
    x_train, y_train = train[FEATURES], train[TARGET]
    x_valid, y_valid = valid[FEATURES], valid[TARGET]
    fitted = candidates()
    val_mae = {}
    for name, model in fitted.items():
        model.fit(x_train, y_train)
        val_mae[name] = float(np.mean(np.abs(y_valid.to_numpy() - model.predict(x_valid))))
        print(f"{name}: validation MAE={val_mae[name]:.4f} ({len(train):,} train, {len(valid):,} validation, {len(test):,} test rows)")
    STATE.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump(fitted, STATE, compress=3)
    CONFIG.write_text(json.dumps({"features": FEATURES, "numeric_features": NUMERIC_FEATURES,
                                  "categorical_features": CATEGORICAL_FEATURES, "target": TARGET,
                                  "seed": SEED, "split": split, "validation_mae": val_mae,
                                  "row_counts": {"train": len(train), "validation": len(valid), "test": len(test)},
                                  "sklearn_version": sklearn.__version__}, indent=2), encoding="utf-8")
    print(f"Saved candidate models and training configuration under {STATE.parent}")


if __name__ == "__main__":
    fit_candidates()
