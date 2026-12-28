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
from sklearn.linear_model import LogisticRegression

from .baselines import (
    CrossEncoderBaseline,
    binary_metrics,
    documented_rules_match,
    prototype_catalog_match,
    prototype_spotify_match,
    time_callable,
    tune_threshold,
)
from .data import LICENSE_NOTE, extract_catalog, load_catalog
from .features import FEATURE_NAMES, feature_vector
from .synthesize import synthesize_datasets

ARTIFACT_MODEL = "song_version_matcher.joblib"


def rows_to_matrix(df: pd.DataFrame) -> np.ndarray:
    return np.asarray([
        feature_vector(row.title_a, row.artist_a, row.title_b, row.artist_b)
        for row in df.itertuples(index=False)
    ], dtype=np.float32)


def predict_scores(model, X: np.ndarray) -> np.ndarray:
    if hasattr(model, "predict_proba"):
        return model.predict_proba(X)[:, 1]
    return model.decision_function(X)


def predictions_at(scores: np.ndarray | list[float], threshold: float) -> list[int]:
    return [int(score >= threshold) for score in scores]


def subsample_rows(df: pd.DataFrame, n: int, seed: int = 17) -> pd.DataFrame:
    if len(df) <= n:
        return df.copy()
    return df.sample(n=n, random_state=seed).reset_index(drop=True)


def row_dicts(df: pd.DataFrame) -> list[dict]:
    return [row._asdict() for row in df.itertuples(index=False)]


def evaluate_fixed_baselines(test_df: pd.DataFrame, challenge_df: pd.DataFrame) -> dict:
    result = {}
    for name, df in [("test", test_df), ("challenge", challenge_df)]:
        rows = row_dicts(df)
        labels = [int(x) for x in df["label"]]

        documented = [documented_rules_match(r["title_a"], r["artist_a"], r["title_b"], r["artist_b"]) for r in rows]
        prototype = [prototype_catalog_match(r["title_a"], r["artist_a"], r["title_b"], r["artist_b"])[0] for r in rows]
        spotify = [prototype_spotify_match(r["title_a"], r["artist_a"], r["title_b"], r["artist_b"])[0] for r in rows]
        result[f"banger_documented_rules_{name}"] = binary_metrics(labels, documented)
        result[f"banger_prototype_apple_scorer_{name}"] = binary_metrics(labels, prototype)
        result[f"banger_prototype_spotify_scorer_{name}"] = binary_metrics(labels, spotify)
    return result


def benchmark_fast_paths(test_df: pd.DataFrame, artifact: dict) -> dict:
    rows = row_dicts(test_df.sample(n=min(1500, len(test_df)), random_state=41).reset_index(drop=True))
    estimator = artifact["estimator"]
    threshold = artifact["threshold"]

    def model_one(row):
        x = np.asarray([feature_vector(row["title_a"], row["artist_a"], row["title_b"], row["artist_b"])], dtype=np.float32)
        return int(predict_scores(estimator, x)[0] >= threshold)

    documented = lambda row: documented_rules_match(row["title_a"], row["artist_a"], row["title_b"], row["artist_b"])
    prototype = lambda row: prototype_catalog_match(row["title_a"], row["artist_a"], row["title_b"], row["artist_b"])[0]
    batch_rows = rows[:1000]
    batch_start = time.perf_counter()
    batch_X = np.asarray([
        feature_vector(row["title_a"], row["artist_a"], row["title_b"], row["artist_b"])
        for row in batch_rows
    ], dtype=np.float32)
    predict_scores(estimator, batch_X)
    batch_elapsed = time.perf_counter() - batch_start
    batch_speed = {
        "pairs": len(batch_rows),
        "seconds": batch_elapsed,
        "microseconds_per_pair": batch_elapsed * 1e6 / max(1, len(batch_rows)),
    }
    return {
        "trained_model_single_pair": time_callable(model_one, rows, repeat=3),
        "trained_model_batch_end_to_end": batch_speed,
        "documented_rules_single_pair": time_callable(documented, rows, repeat=2),
        "prototype_scorer_single_pair": time_callable(prototype, rows, repeat=2),
    }


def evaluate_cross_encoder(validation_df: pd.DataFrame, test_df: pd.DataFrame, challenge_df: pd.DataFrame, *, validation_n: int = 1800, test_n: int = 3000) -> dict:
    started = time.perf_counter()
    validation_rows = row_dicts(subsample_rows(validation_df, validation_n, seed=19))
    test_eval = subsample_rows(test_df, test_n, seed=23)
    test_rows = row_dicts(test_eval)
    challenge_rows = row_dicts(challenge_df)

    baseline = CrossEncoderBaseline()
    validation_scores = baseline.scores(validation_rows)
    validation_labels = [int(row["label"]) for row in validation_rows]
    threshold, validation_accuracy = tune_threshold(validation_scores, validation_labels)

    test_start = time.perf_counter()
    test_scores = baseline.scores(test_rows, batch_size=24)
    test_elapsed = time.perf_counter() - test_start
    test_labels = [int(row["label"]) for row in test_rows]
    test_predictions = predictions_at(test_scores, threshold)
    challenge_scores = baseline.scores(challenge_rows, batch_size=24)
    challenge_labels = [int(row["label"]) for row in challenge_rows]
    challenge_predictions = predictions_at(challenge_scores, threshold)

    return {
        "model_name": baseline.model_name,
        "threshold_tuned_on_validation": threshold,
        "validation_accuracy_at_threshold": validation_accuracy,
        "test_rows": len(test_rows),
        "test": binary_metrics(test_labels, test_predictions),
        "challenge": binary_metrics(challenge_labels, challenge_predictions),
        "batch_speed": {
            "pairs": len(test_rows),
            "seconds": test_elapsed,
            "microseconds_per_pair": test_elapsed * 1e6 / max(1, len(test_rows)),
            "batch_size": 24,
        },
        "total_eval_seconds_including_download_and_validation": time.perf_counter() - started,
    }


def case_breakdown(df: pd.DataFrame, predictions: list[int]) -> dict:
    scored = df.copy()
    scored["prediction"] = predictions
    out = {}
    for case, part in scored.groupby("case_type"):
        metrics = binary_metrics([int(x) for x in part["label"]], [int(x) for x in part["prediction"]])
        out[case] = {"rows": len(part), **metrics}
    return out



def write_error_examples(path: Path, df: pd.DataFrame, scores: np.ndarray, predictions: list[int], limit: int = 200) -> int:
    scored = df.copy()
    scored["score"] = scores
    scored["prediction"] = predictions
    errors = scored[scored["prediction"] != scored["label"]].head(limit)
    columns = ["case_type", "label", "prediction", "score", "title_a", "artist_a", "title_b", "artist_b"]
    errors[columns].to_csv(path, index=False)
    return int((scored["prediction"] != scored["label"]).sum())

def train(args: argparse.Namespace) -> dict:
    root = Path(args.output_dir)
    root.mkdir(parents=True, exist_ok=True)
    data_dir = Path(args.data_dir).expanduser()
    catalog_path = extract_catalog(data_dir, sample_lt=args.sample_lt)
    catalog = load_catalog(catalog_path)
    pair_paths = synthesize_datasets(
        catalog,
        data_dir / "pairs",
        train_seeds=args.train_seeds,
        validation_seeds=args.validation_seeds,
        test_seeds=args.test_seeds,
        random_seed=args.random_seed,
    )
    train_df = pd.read_parquet(pair_paths["train"])
    validation_df = pd.read_parquet(pair_paths["validation"])
    test_df = pd.read_parquet(pair_paths["test"])
    challenge_df = pd.read_parquet(pair_paths["challenge"])

    extract_start = time.perf_counter()
    X_train = rows_to_matrix(train_df)
    X_validation = rows_to_matrix(validation_df)
    X_test = rows_to_matrix(test_df)
    X_challenge = rows_to_matrix(challenge_df)
    feature_seconds = time.perf_counter() - extract_start
    y_train = train_df["label"].astype(int).to_numpy()
    y_validation = validation_df["label"].astype(int).to_numpy()
    y_test = test_df["label"].astype(int).to_numpy()
    y_challenge = challenge_df["label"].astype(int).to_numpy()

    candidates = {
        "hist_gradient_boosting": HistGradientBoostingClassifier(
            max_iter=180,
            learning_rate=0.12,
            max_leaf_nodes=31,
            min_samples_leaf=30,
            random_state=args.random_seed,
        ),
        "logistic_regression": LogisticRegression(max_iter=1200, random_state=args.random_seed),
    }
    fitted = {}
    validation_summary = {}
    train_start = time.perf_counter()
    for name, estimator in candidates.items():
        one_start = time.perf_counter()
        estimator.fit(X_train, y_train)
        fit_seconds = time.perf_counter() - one_start
        validation_scores = predict_scores(estimator, X_validation)
        threshold, validation_accuracy = tune_threshold(list(validation_scores), list(y_validation))
        validation_predictions = predictions_at(validation_scores, threshold)
        validation_summary[name] = {
            **binary_metrics(list(y_validation), validation_predictions),
            "threshold": threshold,
            "fit_seconds": fit_seconds,
        }
        fitted[name] = (estimator, threshold)
    train_seconds = time.perf_counter() - train_start

    selected_name = max(validation_summary, key=lambda name: (validation_summary[name]["accuracy"], validation_summary[name]["f1"]))
    estimator, threshold = fitted[selected_name]
    artifact = {
        "estimator": estimator,
        "threshold": threshold,
        "feature_names": FEATURE_NAMES,
        "model_kind": selected_name,
        "training_data": "MusicBrainz CC0 core metadata plus deterministic synthetic transformations",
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
        "version": 1,
    }
    model_path = root / ARTIFACT_MODEL
    joblib.dump(artifact, model_path, compress=3)

    validation_scores = predict_scores(estimator, X_validation)
    test_scores = predict_scores(estimator, X_test)
    challenge_scores = predict_scores(estimator, X_challenge)
    validation_predictions = predictions_at(validation_scores, threshold)
    test_predictions = predictions_at(test_scores, threshold)
    challenge_predictions = predictions_at(challenge_scores, threshold)
    validation_error_rows = write_error_examples(root / "validation_error_examples.csv", validation_df, validation_scores, validation_predictions)
    test_error_rows = write_error_examples(root / "test_error_examples.csv", test_df, test_scores, test_predictions)
    challenge_error_rows = write_error_examples(root / "challenge_error_examples.csv", challenge_df, challenge_scores, challenge_predictions)

    metrics = {
        "data": {
            "license_note": LICENSE_NOTE,
            "catalog_rows": len(catalog),
            "train_rows": len(train_df),
            "validation_rows": len(validation_df),
            "test_rows": len(test_df),
            "challenge_rows": len(challenge_df),
            "positive_rate_train": float(train_df["label"].mean()),
            "positive_rate_test": float(test_df["label"].mean()),
            "split_method": "recording_id modulo disjoint train/validation/test; no seed recording appears in more than one split",
            "baseline_reference": "Banger live worker branch devin/1766466040-banger-prototype at c3167e5e573f5b658a6854de66ed07c01b38a367 (src/extract.mjs Apple scorer and src/spotify.mjs substring scorer)",
        },
        "trained_model": {
            "selected": selected_name,
            "threshold": threshold,
            "validation": binary_metrics(list(y_validation), validation_predictions),
            "test": binary_metrics(list(y_test), test_predictions),
            "challenge": binary_metrics(list(y_challenge), challenge_predictions),
            "case_breakdown_test": case_breakdown(test_df, test_predictions),
            "case_breakdown_challenge": case_breakdown(challenge_df, challenge_predictions),
            "validation_error_rows": validation_error_rows,
            "test_error_rows": test_error_rows,
            "challenge_error_rows": challenge_error_rows,
            "error_example_files": ["validation_error_examples.csv", "test_error_examples.csv", "challenge_error_examples.csv"],
            "model_file_bytes": model_path.stat().st_size,
        },
        "candidate_validation": validation_summary,
        "fast_baselines": evaluate_fixed_baselines(test_df, challenge_df),
        "speed": benchmark_fast_paths(test_df, artifact),
        "training_seconds": {
            "feature_extraction": feature_seconds,
            "candidate_fitting": train_seconds,
        },
    }

    if not args.skip_cross_encoder:
        metrics["best_existing_model"] = evaluate_cross_encoder(validation_df, test_df, challenge_df)

    metrics_path = root / "metrics.json"
    metrics_path.write_text(json.dumps(metrics, indent=2, sort_keys=True))
    write_model_card(root, metrics)
    return metrics


def write_model_card(root: Path, metrics: dict) -> None:
    trained = metrics["trained_model"]
    existing = metrics.get("best_existing_model", {})
    prototype = metrics["fast_baselines"]["banger_prototype_apple_scorer_test"]
    spotify = metrics["fast_baselines"]["banger_prototype_spotify_scorer_test"]
    documented = metrics["fast_baselines"]["banger_documented_rules_test"]
    speed = metrics["speed"]["trained_model_single_pair"]["microseconds_per_pair"]
    existing_speed = existing.get("batch_speed", {}).get("microseconds_per_pair")
    batch_speed_value = metrics["speed"].get("trained_model_batch_end_to_end", {}).get("microseconds_per_pair")
    speed_line = f"{speed:.1f} µs/pair single"
    if batch_speed_value:
        speed_line += f", {batch_speed_value:.1f} µs/pair batched end-to-end"
    if existing_speed:
        speed_line += f" vs {existing_speed:.1f} µs/pair for the existing cross-encoder"
    text = f"""# Banger song-version matcher model card

## What it is

A small feature-based `{trained['selected']}` binary classifier. Input is two structured song listings (`title`, `artist`); output is whether they are the same recording/version. The artifact is `song_version_matcher.joblib` and contains the fitted estimator, feature order, and decision threshold.

## Data and license

{LICENSE_NOTE}

Pairs are deterministic synthetic renderings and mutations of public catalog rows: formatting-positive pairs and hard negatives for remix, live, acoustic, sped-up/slowed, remaster, radio/extended edit, instrumental, karaoke, demo, primary artist, featured artist, and unrelated pairs. Train/validation/test are split by disjoint MusicBrainz recording IDs. No Spotify data and no real messages were used.

The held-out test rows use the same transformation families as training but disjoint seed recordings. They measure generalization to unseen catalog rows under this synthetic evaluation, not production traffic; no production-message evaluation exists. Because the labels and trained positives share those transformation families, the comparison with strict rules is partly circular: it is evidence of learned formatting/version generalization, not an independent production accuracy estimate.

## Held-out results

| Model | Test accuracy | Test F1 | Challenge accuracy | Speed |
|---|---:|---:|---:|---:|
| Trained small model | {trained['test']['accuracy']:.3f} | {trained['test']['f1']:.3f} | {trained['challenge']['accuracy']:.3f} | {speed_line} |
| Banger live worker Apple scorer | {prototype['accuracy']:.3f} | {prototype['f1']:.3f} | {metrics['fast_baselines']['banger_prototype_apple_scorer_challenge']['accuracy']:.3f} | see metrics.json |
| Banger live worker Spotify scorer | {spotify['accuracy']:.3f} | {spotify['f1']:.3f} | {metrics['fast_baselines']['banger_prototype_spotify_scorer_challenge']['accuracy']:.3f} | see metrics.json |
| Strict documented rules | {documented['accuracy']:.3f} | {documented['f1']:.3f} | {metrics['fast_baselines']['banger_documented_rules_challenge']['accuracy']:.3f} | see metrics.json |
"""
    if existing:
        text += f"| Existing cross-encoder ({existing['model_name']}) | {existing['test']['accuracy']:.3f} | {existing['test']['f1']:.3f} | {existing['challenge']['accuracy']:.3f} | {existing['batch_speed']['microseconds_per_pair']:.1f} µs/pair batched |\n"
    text += """
## Baseline reference

The Apple and Spotify baselines are Python ports of the executable scorer logic on Banger live worker branch `devin/1766466040-banger-prototype` at commit `c3167e5e573f5b658a6854de66ed07c01b38a367`. The strict documented-rules baseline is a binary operationalization of the prose policy in `skills/banger-setup/references/matching-rules.md` on main.

## Intended use and limits

Use it as a candidate-pair reranker after catalog search, not as a replacement for exact track IDs from direct links. It is trained only on structured title/artist metadata. It cannot know that two listings are different recordings when both omit the distinguishing version text; conflicting visible version evidence is the signal it handles best. Missing or conflicting featured-artist evidence is treated as incompatible in this binary artifact: the model is conservative because title/artist text alone cannot distinguish incomplete metadata from a genuinely different solo/featured recording.

## Reproduce

```bash
python -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/pip install torch --index-url https://download.pytorch.org/whl/cpu
.venv/bin/pip install -r requirements-eval.txt
.venv/bin/python -m banger_matching.train --data-dir ~/.cache/banger-matching-data --output-dir artifacts
```

The script downloads pinned MusicBrainz mirror revision `d53149c3f1764dd5161d974b367e9cf3415abb4b`, regenerates deterministic pairs, trains both candidate estimators, selects on validation, evaluates on untouched test and challenge rows, and rewrites `metrics.json`. Small CSVs of validation/test/challenge mistakes are written beside the metrics.
"""
    (root / "model_card.md").write_text(text)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser()
    parser.add_argument("--data-dir", default="~/.cache/banger-matching-data")
    parser.add_argument("--output-dir", default="artifacts")
    parser.add_argument("--sample-lt", type=int, default=15)
    parser.add_argument("--train-seeds", type=int, default=42000)
    parser.add_argument("--validation-seeds", type=int, default=7000)
    parser.add_argument("--test-seeds", type=int, default=7000)
    parser.add_argument("--random-seed", type=int, default=20261228)
    parser.add_argument("--skip-cross-encoder", action="store_true")
    return parser


def main() -> None:
    args = build_parser().parse_args()
    metrics = train(args)
    print(json.dumps({
        "selected": metrics["trained_model"]["selected"],
        "test": metrics["trained_model"]["test"],
        "challenge": metrics["trained_model"]["challenge"],
        "model_file_bytes": metrics["trained_model"]["model_file_bytes"],
    }, indent=2))


if __name__ == "__main__":
    main()
