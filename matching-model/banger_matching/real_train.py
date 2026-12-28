from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

import duckdb
import joblib
import numpy as np
import pandas as pd
import pyarrow
import rapidfuzz
import sklearn
from sklearn.ensemble import HistGradientBoostingClassifier

from .baselines import binary_metrics, tune_threshold
from .data import LICENSE_NOTE, extract_catalog, load_catalog
from .features import FEATURE_NAMES
from .real_eval import evaluate_dataframe, verdict_for, write_report
from .synthesize import synthesize_datasets
from .train import benchmark_fast_paths, predictions_at, predict_scores, rows_to_matrix


def stratified_sample(df: pd.DataFrame, n: int, seed: int = 17) -> pd.DataFrame:
    if len(df) <= n:
        return df.copy()
    parts = []
    for _label, part in df.groupby("label"):
        take = max(1, round(n * len(part) / len(df)))
        parts.append(part.sample(n=min(take, len(part)), random_state=seed))
    out = pd.concat(parts, ignore_index=True)
    if len(out) > n:
        out = out.sample(n=n, random_state=seed)
    return out.reset_index(drop=True)


def load_frame(path: Path) -> pd.DataFrame:
    df = pd.read_parquet(path)
    needed = {"title_a", "artist_a", "title_b", "artist_b", "label", "case_type"}
    missing = needed - set(df.columns)
    if missing:
        raise RuntimeError(f"missing columns in {path}: {sorted(missing)}")
    return df


def ensure_synthetic_pairs(data_dir: Path) -> dict[str, Path]:
    pair_dir = Path(data_dir).expanduser() / "pairs"
    paths = {
        "train": pair_dir / "train_pairs.parquet",
        "validation": pair_dir / "validation_pairs.parquet",
        "test": pair_dir / "test_pairs.parquet",
        "challenge": pair_dir / "challenge_pairs.parquet",
    }
    if all(path.exists() for path in paths.values()):
        return paths
    catalog = load_catalog(extract_catalog(Path(data_dir).expanduser(), sample_lt=15))
    return synthesize_datasets(catalog, pair_dir)


def train_real(args: argparse.Namespace) -> dict:
    started = time.perf_counter()
    output_dir = Path(args.output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    pairs = load_frame(Path(args.real_pairs))
    generated = None
    if not args.synthetic_train_pairs or not args.synthetic_challenge_pairs:
        generated = ensure_synthetic_pairs(Path(args.data_dir))
    synthetic_train_path = Path(args.synthetic_train_pairs) if args.synthetic_train_pairs else generated["train"]
    synthetic_challenge_path = Path(args.synthetic_challenge_pairs) if args.synthetic_challenge_pairs else generated["challenge"]
    synthetic_train = load_frame(synthetic_train_path)
    synthetic_challenge = load_frame(synthetic_challenge_path)

    real_train = pairs[(pairs["split"] == "train") & (pairs["in_primary"])].copy()
    real_validation = pairs[(pairs["split"] == "validation") & (pairs["in_primary"])].copy()
    real_test = pairs[(pairs["split"] == "test") & (pairs["in_primary"])].copy()
    if not len(real_train) or not len(real_validation) or not len(real_test):
        raise RuntimeError("real pair file must contain non-empty primary train/validation/test splits")

    synthetic_train_sample = stratified_sample(synthetic_train, args.synthetic_train_rows, seed=41)
    real_train = real_train.copy()
    real_train["case_type"] = "real_" + real_train["case_type"].astype(str)
    real_validation = real_validation.copy()
    real_validation["case_type"] = "real_" + real_validation["case_type"].astype(str)
    train_df = pd.concat([
        synthetic_train_sample.assign(source="synthetic"),
        real_train.assign(source="real_isrc"),
    ], ignore_index=True).sample(frac=1.0, random_state=43).reset_index(drop=True)

    X_train = rows_to_matrix(train_df)
    X_validation = rows_to_matrix(real_validation)
    y_train = train_df["label"].astype(int).to_numpy()
    y_validation = real_validation["label"].astype(int).to_numpy()
    sample_weight = np.asarray([
        args.real_train_weight if source == "real_isrc" else 1.0
        for source in train_df["source"]
    ], dtype=np.float32)

    candidates = {
        "hist_gradient_boosting": HistGradientBoostingClassifier(
            max_iter=args.max_iter,
            learning_rate=0.12,
            max_leaf_nodes=31,
            min_samples_leaf=30,
            random_state=args.random_seed,
        ),
    }
    fitted = {}
    validation_summary = {}
    for name, estimator in candidates.items():
        fit_start = time.perf_counter()
        estimator.fit(X_train, y_train, sample_weight=sample_weight)
        fit_seconds = time.perf_counter() - fit_start
        validation_scores = predict_scores(estimator, X_validation)
        threshold, validation_accuracy = tune_threshold(list(validation_scores), list(y_validation))
        validation_predictions = predictions_at(validation_scores, threshold)
        validation_summary[name] = {
            **binary_metrics(list(y_validation), validation_predictions),
            "threshold": threshold,
            "fit_seconds": fit_seconds,
        }
        fitted[name] = (estimator, threshold)

    selected_name = max(validation_summary, key=lambda name: (validation_summary[name]["accuracy"], validation_summary[name]["f1"]))
    estimator, threshold = fitted[selected_name]
    artifact = {
        "estimator": estimator,
        "threshold": threshold,
        "feature_names": FEATURE_NAMES,
        "model_kind": selected_name,
        "training_data": "MusicBrainz CC0 synthetic transformations plus real ISRC track-appearance train pairs",
        "license_note": LICENSE_NOTE,
        "environment": {
            "python": sys.version.split()[0],
            "duckdb": duckdb.__version__,
            "scikit-learn": sklearn.__version__,
            "pandas": pd.__version__,
            "pyarrow": pyarrow.__version__,
            "joblib": joblib.__version__,
            "rapidfuzz": rapidfuzz.__version__,
        },
        "version": 2,
    }
    model_path = output_dir / "song_version_matcher_real.joblib"
    joblib.dump(artifact, model_path, compress=3)

    systems, errors = evaluate_dataframe(real_test, artifact)
    systems["retrained_small_model"] = systems.pop("trained_small_model")
    verdict_systems = {"trained_small_model": systems["retrained_small_model"], **{name: result for name, result in systems.items() if name != "retrained_small_model"}}
    # Synthetic challenge is a guard that retraining did not erase the formatting/version behavior.
    X_challenge = rows_to_matrix(synthetic_challenge)
    challenge_scores = predict_scores(estimator, X_challenge)
    challenge_predictions = predictions_at(challenge_scores, threshold)
    challenge_metrics = binary_metrics([int(x) for x in synthetic_challenge["label"]], challenge_predictions)

    errors.head(300).to_csv(output_dir / "real_retrained_error_examples.csv", index=False)
    metrics = {
        "data": {
            "license_note": LICENSE_NOTE,
            "real_train_rows": len(real_train),
            "real_validation_rows": len(real_validation),
            "real_test_rows": len(real_test),
            "synthetic_train_rows": len(synthetic_train_sample),
            "real_train_weight": args.real_train_weight,
            "test_positive_rows": int(real_test["label"].sum()),
            "test_negative_rows": int(len(real_test) - real_test["label"].sum()),
            "case_counts": {str(key): int(value) for key, value in real_test["case_type"].value_counts().items()},
        },
        "systems": systems,
        "synthetic_challenge_guard": challenge_metrics,
        "speed": benchmark_fast_paths(real_test, artifact),
        "validation": validation_summary,
        "selected_model": selected_name,
        "model_file_bytes": model_path.stat().st_size,
        "seconds": time.perf_counter() - started,
    }
    metrics["verdict"] = verdict_for(verdict_systems)
    (output_dir / "real_retrained_metrics.json").write_text(json.dumps(metrics, indent=2))
    write_report(output_dir / "real_retrained_report.md", metrics, metrics_name="real_retrained_metrics.json", errors_name="real_retrained_error_examples.csv")
    return metrics


def main() -> None:
    parser = argparse.ArgumentParser(description="Retrain the matcher with real ISRC track-appearance pairs.")
    parser.add_argument("--real-pairs", required=True)
    parser.add_argument("--data-dir", default="~/.cache/banger-matching-data")
    parser.add_argument("--synthetic-train-pairs")
    parser.add_argument("--synthetic-challenge-pairs")
    parser.add_argument("--output-dir", default="real-trained-artifacts")
    parser.add_argument("--synthetic-train-rows", type=int, default=30000)
    parser.add_argument("--real-train-weight", type=float, default=1.0)
    parser.add_argument("--max-iter", type=int, default=180)
    parser.add_argument("--random-seed", type=int, default=20261228)
    args = parser.parse_args()
    metrics = train_real(args)
    print(json.dumps({
        "systems": {
            name: {
                "accuracy": result["accuracy"],
                "wrong_version_pick_rate": result["wrong_version_pick_rate"],
                "right_song_miss_rate": result["right_song_miss_rate"],
            }
            for name, result in metrics["systems"].items()
        },
        "synthetic_challenge_guard": metrics["synthetic_challenge_guard"],
        "model_file_bytes": metrics["model_file_bytes"],
        "verdict": metrics["verdict"],
    }, indent=2))


if __name__ == "__main__":
    main()
