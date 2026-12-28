#!/usr/bin/env python3
"""Export the trained song-version matcher as a compact JavaScript data module."""

import argparse
import json
from pathlib import Path

import joblib


def export_float(value):
    return float(value)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("artifact", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--threshold", type=float, default=0.55)
    args = parser.parse_args()

    artifact = joblib.load(args.artifact)
    estimator = artifact["estimator"]
    if len(estimator._predictors[0]) != 1:
        raise ValueError("expected a binary classifier with one tree per iteration")

    trees = []
    for iteration in estimator._predictors:
        nodes = []
        for node in iteration[0].nodes:
            nodes.append([
                export_float(node["value"]),
                int(node["feature_idx"]),
                int(node["bin_threshold"]),
                int(node["left"]),
                int(node["right"]),
                int(node["is_leaf"]),
            ])
        trees.append(nodes)

    payload = {
        "threshold": args.threshold,
        "baseline": export_float(estimator._baseline_prediction.reshape(-1)[0]),
        "binThresholds": [
            [export_float(value) for value in thresholds]
            for thresholds in estimator._bin_mapper.bin_thresholds_
        ],
        "trees": trees,
    }
    source = str(args.artifact).replace("\\", "/")
    module = (
        f"// Generated from {source}.\n"
        "// The operating threshold is intentionally higher than the research threshold to cap wrong-version picks.\n"
        f"export const SONG_MODEL = {json.dumps(payload, separators=(',', ':'))};\n"
    )
    args.output.write_text(module)


if __name__ == "__main__":
    main()
