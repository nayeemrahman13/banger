from __future__ import annotations

import argparse
import json
from pathlib import Path

import joblib
import numpy as np

from .features import feature_vector


def load_matcher(path: str | Path):
    return joblib.load(path)


def score_pair(artifact, title_a: str, artist_a: str, title_b: str, artist_b: str) -> float:
    x = np.asarray([feature_vector(title_a, artist_a, title_b, artist_b)], dtype=np.float32)
    return float(artifact["estimator"].predict_proba(x)[0, 1])


def main() -> None:
    parser = argparse.ArgumentParser(description="Score whether two structured song listings are the same recording/version.")
    parser.add_argument("model", type=Path)
    parser.add_argument("--title-a", required=True)
    parser.add_argument("--artist-a", required=True)
    parser.add_argument("--title-b", required=True)
    parser.add_argument("--artist-b", required=True)
    args = parser.parse_args()
    artifact = load_matcher(args.model)
    score = score_pair(artifact, args.title_a, args.artist_a, args.title_b, args.artist_b)
    print(json.dumps({
        "score": score,
        "threshold": artifact["threshold"],
        "same_recording": score >= artifact["threshold"],
    }))


if __name__ == "__main__":
    main()
