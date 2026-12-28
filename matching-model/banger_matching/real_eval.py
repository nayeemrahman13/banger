from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import sys
import time
from itertools import combinations
from pathlib import Path

import duckdb
import joblib
import numpy as np
import pandas as pd
import pyarrow
import rapidfuzz
import sklearn
from rapidfuzz import fuzz

from .baselines import binary_metrics, documented_rules_match, prototype_catalog_match, prototype_spotify_match
from .data import LICENSE_NOTE, MUSICBRAINZ_REVISION, HF_BASE, download_core_tables, ensure_private_dir, _download_atomic, extract_catalog, load_catalog
from .features import feature_vector
from .text import normalize_text, parse_artist_credit, strip_version_segments, version_flags, version_years

TRACK_SHARDS = 7
TRACK_URLS = tuple(
    f"{HF_BASE}/data/track/track-{index:05d}.parquet"
    for index in range(TRACK_SHARDS)
)
ISRC_URL = f"{HF_BASE}/data/isrc/isrc-00000.parquet"


def core_title(value: object) -> str:
    stripped = strip_version_segments(value)
    return stripped if stripped else str(value or "")


def download_track_tables(data_dir: Path) -> tuple[list[Path], Path, Path]:
    raw = ensure_private_dir(ensure_private_dir(data_dir) / "raw")
    artist_target = raw / "artist_credit.parquet"
    # download_core_tables validates and fetches the artist table, but also fetches recording;
    # use it when the artist file is absent rather than duplicating the safety logic.
    if not artist_target.exists():
        download_core_tables(data_dir)
    targets = [raw / f"track-{index:05d}.parquet" for index in range(TRACK_SHARDS)]
    for target, url in zip(targets, TRACK_URLS):
        if target.exists() and target.stat().st_size > 1_000_000:
            continue
        _download_atomic(url, target)
    isrc_target = raw / "isrc.parquet"
    if not isrc_target.exists() or isrc_target.stat().st_size <= 1_000_000:
        _download_atomic(ISRC_URL, isrc_target)
    return targets, artist_target, isrc_target


def extract_track_appearances(data_dir: Path, *, sample_mod: int = 997, sample_lt: int = 15) -> Path:
    data_dir = ensure_private_dir(data_dir)
    out = data_dir / "track_appearances_isrc.parquet"
    meta = data_dir / "track_appearances_isrc_metadata.json"
    if out.exists() and meta.exists():
        try:
            info = json.loads(meta.read_text())
            if info.get("sample_mod") == sample_mod and info.get("sample_lt") == sample_lt and info.get("revision") == MUSICBRAINZ_REVISION:
                return out
        except (OSError, json.JSONDecodeError):
            pass
    track_paths, artist_credit, isrc_path = download_track_tables(data_dir)
    track_list = ", ".join("'" + str(path).replace("'", "''") + "'" for path in track_paths)
    artist = str(artist_credit).replace("'", "''")
    isrc = str(isrc_path).replace("'", "''")
    tmp = out.with_name(out.name + ".tmp")
    tmp.unlink(missing_ok=True)
    tmp_sql = str(tmp).replace("'", "''")
    out_sql = str(out).replace("'", "''")
    query = f"""
    COPY (
      SELECT
        t.id AS track_id,
        t.recording AS recording_id,
        i.isrc AS isrc,
        t.name AS title,
        ac.name AS artist,
        t.length AS duration_ms
      FROM read_parquet([{track_list}]) t
      JOIN read_parquet('{artist}') ac ON ac.id = t.artist_credit
      JOIN read_parquet('{isrc}') i ON i.recording = t.recording
      WHERE t.recording % {int(sample_mod)} < {int(sample_lt)}
        AND t.name IS NOT NULL
        AND ac.name IS NOT NULL
        AND length(t.name) BETWEEN 1 AND 160
        AND length(ac.name) BETWEEN 1 AND 180
      ORDER BY t.recording, t.id
    ) TO '{tmp_sql}' (FORMAT PARQUET, COMPRESSION ZSTD)
    """
    connection = duckdb.connect()
    try:
        connection.execute(query)
        os.replace(tmp, out)
        count = connection.execute(f"SELECT count(*) FROM read_parquet('{out_sql}')").fetchone()[0]
        isrc_count = connection.execute(f"SELECT count(DISTINCT isrc) FROM read_parquet('{out_sql}')").fetchone()[0]
    finally:
        connection.close()
    meta.write_text(json.dumps({
        "source": "MusicBrainz core database mirror tompipe/musicbrainz",
        "revision": MUSICBRAINZ_REVISION,
        "track_urls": list(TRACK_URLS),
        "isrc_url": ISRC_URL,
        "license_note": LICENSE_NOTE,
        "sample_mod": sample_mod,
        "sample_lt": sample_lt,
        "rows": count,
        "isrcs": isrc_count,
    }, indent=2))
    return out


def _stable_int(*values: object) -> int:
    text = "\x1f".join(str(value) for value in values)
    return int(hashlib.sha256(text.encode()).hexdigest()[:16], 16)


def _representation_key(title: object, artist: object) -> tuple[str, str]:
    return (str(title).strip(), str(artist).strip())


def title_candidate_plausible(title_a: object, title_b: object) -> bool:
    """Whether a title-keyed catalog search could plausibly surface this pair.

    MusicBrainz sometimes reuses one recording entity across translations, movement
    labels, or badly merged tracks with no usable title overlap. Those pairs are real
    database rows but are outside pairwise candidate reranking because a title search
    would never produce them as candidates.
    """
    left = normalize_text(core_title(title_a))
    right = normalize_text(core_title(title_b))
    if not left or not right:
        return False
    if left in right or right in left:
        return True
    return fuzz.token_set_ratio(left, right) >= 45.0


def _positive_rows(df: pd.DataFrame, *, split: str, max_pairs_per_recording: int = 2) -> list[dict]:
    rows: list[dict] = []
    ordered = df.sort_values(["isrc", "track_id"], kind="mergesort")

    def emit(isrc: object, appearances: list) -> None:
        if len(appearances) < 2:
            return
        candidate_indexes = [(0, len(appearances) - 1)]
        if max_pairs_per_recording > 1 and len(appearances) > 2:
            candidate_indexes.append((0, len(appearances) // 2))
        for left_index, right_index in candidate_indexes[:max_pairs_per_recording]:
            left = appearances[left_index]
            right = appearances[right_index]
            title_a, artist_a = _representation_key(left.title, left.artist)
            title_b, artist_b = _representation_key(right.title, right.artist)
            if (title_a, artist_a) == (title_b, artist_b):
                continue
            flags_equal = version_flags(title_a) == version_flags(title_b)
            normalized_same = normalize_text(title_a) == normalize_text(title_b) and normalize_text(artist_a) == normalize_text(artist_b)
            if normalized_same:
                case_type = "positive_formatting_only"
            elif not flags_equal:
                case_type = "positive_visible_metadata_difference"
            else:
                case_type = "positive_real_listing_variation"
            rows.append({
                "split": split,
                "case_type": case_type,
                "recording_key": int(_stable_int(isrc) % 2_000_000_000),
                "recording_id_a": int(left.recording_id),
                "recording_id_b": int(right.recording_id),
                "isrc_a": str(left.isrc),
                "isrc_b": str(right.isrc),
                "title_a": title_a,
                "artist_a": artist_a,
                "title_b": title_b,
                "artist_b": artist_b,
                "label": 1,
                "in_primary": bool(title_candidate_plausible(title_a, title_b)),
            })

    current_isrc = None
    current: dict[tuple[str, str], object] = {}
    for row in ordered.itertuples(index=False):
        if row.isrc != current_isrc:
            if current_isrc is not None:
                emit(current_isrc, list(current.values()))
            current_isrc = row.isrc
            current = {}
        key = (str(row.title).strip(), str(row.artist).strip())
        current.setdefault(key, row)
    if current_isrc is not None:
        emit(current_isrc, list(current.values()))
    return rows


def _primary_key(artist: object) -> str:
    primaries, _features = parse_artist_credit(str(artist or ""))
    return normalize_text(primaries[0] if primaries else artist)


def _negative_rows(df: pd.DataFrame, *, split: str, max_pairs_per_group: int = 8) -> list[dict]:
    groups: dict[tuple[str, str], dict[str, tuple[int, int, str, str]]] = {}
    recording_isrcs: dict[int, set[str]] = {}
    for row in df.itertuples(index=False):
        title = str(row.title).strip()
        artist = str(row.artist).strip()
        isrc = str(row.isrc)
        recording_isrcs.setdefault(int(row.recording_id), set()).add(isrc)
        core = normalize_text(core_title(title))
        primary = _primary_key(artist)
        if len(core) < 2 or not primary:
            continue
        key = (core, primary)
        by_isrc = groups.setdefault(key, {})
        # Keep the first real appearance deterministically for each ISRC.
        by_isrc.setdefault(isrc, (int(row.track_id), int(row.recording_id), title, artist))

    rows: list[dict] = []
    seen_recording_pairs = set()
    ordered_groups = sorted(groups.items(), key=lambda item: (_stable_int(item[0]), item[0]))
    for _key, by_isrc in ordered_groups:
        if len(by_isrc) < 2:
            continue
        appearances = sorted(by_isrc.items(), key=lambda item: item[0])[:14]
        made = 0
        for (left_id, left), (right_id, right) in combinations(appearances, 2):
            if made >= max_pairs_per_group:
                break
            if left[1] == right[1]:
                continue
            if recording_isrcs.get(int(left[1]), {str(left_id)}) & recording_isrcs.get(int(right[1]), {str(right_id)}):
                continue
            pair_key = tuple(sorted((left_id, right_id)))
            if pair_key in seen_recording_pairs:
                continue
            seen_recording_pairs.add(pair_key)
            _left_track, _left_recording, title_a, artist_a = left
            _right_track, _right_recording, title_b, artist_b = right
            flags_a = version_flags(title_a)
            flags_b = version_flags(title_b)
            detail_a = strip_version_segments(title_a) != title_a or bool(flags_a)
            detail_b = strip_version_segments(title_b) != title_b or bool(flags_b)
            years_a = set(version_years(title_a))
            years_b = set(version_years(title_b))
            years_conflict = bool(years_a and years_b and years_a.isdisjoint(years_b))
            exact_visible_same = normalize_text(title_a) == normalize_text(title_b) and normalize_text(artist_a) == normalize_text(artist_b)
            visible_difference = flags_a != flags_b or detail_a != detail_b or years_conflict or normalize_text(title_a) != normalize_text(title_b)
            if exact_visible_same:
                case_type = "negative_same_listing_different_recording"
            elif visible_difference:
                case_type = "negative_visible_wrong_version"
            else:
                case_type = "negative_ambiguous_different_recording"
            rows.append({
                "split": split,
                "case_type": case_type,
                "recording_key": -int(_stable_int(left_id, right_id) % 2_000_000_000),
                "recording_id_a": int(left[1]),
                "recording_id_b": int(right[1]),
                "isrc_a": str(left_id),
                "isrc_b": str(right_id),
                "title_a": title_a,
                "artist_a": artist_a,
                "title_b": title_b,
                "artist_b": artist_b,
                "label": 0,
                "in_primary": case_type != "negative_same_listing_different_recording",
            })
            made += 1
    return rows


def synthetic_training_seed_ids(data_dir: Path) -> set[int]:
    """Conservative recording-id exclusion for anything the synthetic trainer could use.

    The original trainer only reads the compact catalog sample. Its train and validation
    buckets are recording_id % 100 < 85; excluding that whole universe also covers the
    mined real-version negatives, whose right-hand recording id is not persisted in the
    synthetic pair rows. This is deliberately broader than the exact sampled seeds.
    """
    catalog_path = extract_catalog(Path(data_dir).expanduser(), sample_lt=15)
    catalog = load_catalog(catalog_path)
    return set(int(value) for value in catalog.loc[catalog["recording_id"] % 100 < 85, "recording_id"])


def build_real_pairs(
    appearances: pd.DataFrame,
    *,
    max_positive: int = 8000,
    max_negative: int = 8000,
    excluded_recording_ids: set[int] | None = None,
) -> pd.DataFrame:
    df = appearances.dropna(subset=["recording_id", "track_id", "title", "artist"]).copy()
    df["recording_id"] = df["recording_id"].astype("int64")
    df["track_id"] = df["track_id"].astype("int64")
    positive = _positive_rows(df, split="unsplit")
    negative = _negative_rows(df, split="unsplit")
    all_rows = pd.DataFrame(positive + negative)
    if not len(all_rows):
        raise RuntimeError("no real evaluation pairs could be built")

    if excluded_recording_ids:
        overlap = all_rows["recording_id_a"].isin(excluded_recording_ids) | all_rows["recording_id_b"].isin(excluded_recording_ids)
        all_rows.attrs["training_overlap_rows_excluded"] = int(overlap.sum())
        all_rows = all_rows[~overlap].copy()
    else:
        all_rows.attrs["training_overlap_rows_excluded"] = 0

    # Assign connected components rather than independent pairs. A component contains
    # every generated pair sharing an ISRC, so no listing entity appears in both the
    # retraining data and the held-out test data.
    parent: dict[str, str] = {}

    def find(value: str) -> str:
        parent.setdefault(value, value)
        while parent[value] != value:
            parent[value] = parent[parent[value]]
            value = parent[value]
        return value

    def union(left: str, right: str) -> None:
        left_root = find(left)
        right_root = find(right)
        if left_root != right_root:
            parent[right_root] = left_root

    for isrc_a, isrc_b, recording_a, recording_b in all_rows[["isrc_a", "isrc_b", "recording_id_a", "recording_id_b"]].itertuples(index=False, name=None):
        left_isrc = "isrc:" + str(isrc_a)
        right_isrc = "isrc:" + str(isrc_b)
        union(left_isrc, right_isrc)
        union(left_isrc, "recording:" + str(int(recording_a)))
        union(right_isrc, "recording:" + str(int(recording_b)))
    component_names: dict[str, str] = {}
    for value in parent:
        root = find(value)
        component_names[root] = min(component_names.get(root, value), value)
    component_keys = pd.Series([
        component_names[find("isrc:" + str(left))]
        for left in all_rows["isrc_a"]
    ], index=all_rows.index)
    all_rows["component_id"] = component_keys.astype(str)
    buckets = pd.Series([
        _stable_int(value) % 100
        for value in component_keys
    ], index=all_rows.index)
    all_rows["split"] = np.select(
        [buckets < 70, buckets < 85],
        ["train", "validation"],
        default="test",
    )
    balanced = []
    for split, part in all_rows.groupby("split", sort=False):
        positives = part[part["label"] == 1]
        negatives = part[part["label"] == 0]
        target = min(len(positives), len(negatives), max_positive, max_negative)
        if len(positives) > target:
            positives = positives.sample(n=target, random_state=31)
        if len(negatives) > target:
            negatives = negatives.sample(n=target, random_state=37)
        balanced.append(pd.concat([positives, negatives], ignore_index=True))
    out = pd.concat(balanced, ignore_index=True)
    out.attrs["training_overlap_rows_excluded"] = all_rows.attrs.get("training_overlap_rows_excluded", 0)
    out["row_id"] = [_stable_int(*values) for values in out[["split", "case_type", "recording_key", "title_a", "artist_a", "title_b", "artist_b"]].itertuples(index=False, name=None)]
    return out.sort_values("row_id").reset_index(drop=True)


def wilson_interval(correct: int, total: int, z: float = 1.96) -> tuple[float, float]:
    if total <= 0:
        return 0.0, 0.0
    p = correct / total
    denominator = 1 + z * z / total
    center = (p + z * z / (2 * total)) / denominator
    margin = z * math.sqrt((p * (1 - p) + z * z / (4 * total)) / total) / denominator
    return max(0.0, center - margin), min(1.0, center + margin)


def evaluation_component_ids(df: pd.DataFrame) -> list[str] | None:
    if "component_id" in df.columns:
        return [str(value) for value in df["component_id"]]
    needed = {"isrc_a", "isrc_b", "recording_id_a", "recording_id_b"}
    if not needed <= set(df.columns):
        return None

    parent: dict[str, str] = {}

    def find(value: str) -> str:
        parent.setdefault(value, value)
        while parent[value] != value:
            parent[value] = parent[parent[value]]
            value = parent[value]
        return value

    def union(left: str, right: str) -> None:
        left_root = find(left)
        right_root = find(right)
        if left_root != right_root:
            parent[right_root] = left_root

    left_nodes = []
    for isrc_a, isrc_b, recording_a, recording_b in df[["isrc_a", "isrc_b", "recording_id_a", "recording_id_b"]].itertuples(index=False, name=None):
        left_isrc = "isrc:" + str(isrc_a)
        right_isrc = "isrc:" + str(isrc_b)
        union(left_isrc, right_isrc)
        union(left_isrc, "recording:" + str(int(recording_a)))
        union(right_isrc, "recording:" + str(int(recording_b)))
        left_nodes.append(left_isrc)
    return [find(value) for value in left_nodes]


def cluster_bootstrap_intervals(
    labels: list[int],
    predictions: list[int],
    cluster_ids: list[str],
    *,
    bootstraps: int = 1000,
    seed: int = 20261228,
) -> dict[str, tuple[float | None, float | None]]:
    if not (len(labels) == len(predictions) == len(cluster_ids)):
        raise ValueError("labels, predictions, and cluster ids must have the same length")
    frame = pd.DataFrame({
        "cluster": cluster_ids,
        "label": np.asarray(labels, dtype=np.int8),
        "correct": np.asarray([int(label == prediction) for label, prediction in zip(labels, predictions)], dtype=np.int8),
    })
    frame["positive_correct"] = frame["correct"] * frame["label"]
    frame["negative_correct"] = frame["correct"] * (1 - frame["label"])
    grouped = frame.groupby("cluster", sort=False).agg(
        total=("label", "size"),
        correct=("correct", "sum"),
        positives=("label", "sum"),
        positive_correct=("positive_correct", "sum"),
        negative_correct=("negative_correct", "sum"),
    )
    cluster_stats = grouped[["total", "correct", "positives", "positive_correct", "negative_correct"]].to_numpy(dtype=np.float64)

    rng = np.random.default_rng(seed)
    cluster_count = len(grouped)
    resampled = np.empty((bootstraps, cluster_stats.shape[1]), dtype=np.float64)
    for index in range(bootstraps):
        draws = rng.integers(0, cluster_count, size=cluster_count)
        counts = np.bincount(draws, minlength=cluster_count)
        resampled[index] = counts @ cluster_stats
    totals = resampled[:, 0]
    correct = resampled[:, 1]
    positives = resampled[:, 2]
    positive_correct = resampled[:, 3]
    negative_correct = resampled[:, 4]
    negatives = totals - positives

    accuracy = correct / totals
    with np.errstate(invalid="ignore", divide="ignore"):
        miss = (positives - positive_correct) / positives
        pick = (negatives - negative_correct) / negatives

    positive_clusters = int((grouped["positives"] > 0).sum())
    negative_clusters = int(((grouped["total"] - grouped["positives"]) > 0).sum())

    def interval(values: np.ndarray, effective_clusters: int) -> tuple[float | None, float | None]:
        finite = values[np.isfinite(values)]
        if not len(finite) or effective_clusters <= 0:
            return None, None
        low, high = np.percentile(finite, [2.5, 97.5])
        # Percentile bootstrap degenerates at an observed boundary: no resample can
        # contain an event that was never observed. Use the exact two-sided
        # Clopper-Pearson boundary over independent clusters in that case.
        if float(low) == float(high):
            boundary = 0.025 ** (1.0 / effective_clusters)
            if float(high) >= 1.0:
                return float(boundary), 1.0
            if float(low) <= 0.0:
                return 0.0, float(1.0 - boundary)
        return float(low), float(high)

    with np.errstate(invalid="ignore", divide="ignore"):
        recall = positive_correct / positives
        rejection = negative_correct / negatives
    return {
        "accuracy": interval(accuracy, cluster_count),
        "right_song_miss": interval(miss, positive_clusters),
        "right_song_recall": interval(recall, positive_clusters),
        "wrong_version_pick": interval(pick, negative_clusters),
        "wrong_version_rejection": interval(rejection, negative_clusters),
    }


def system_metrics(labels: list[int], predictions: list[int], cluster_ids: list[str] | None = None) -> dict:
    total = len(labels)
    correct = sum(int(label == prediction) for label, prediction in zip(labels, predictions))
    positives = sum(labels)
    negatives = total - positives
    fn = sum(1 for label, prediction in zip(labels, predictions) if label == 1 and prediction == 0)
    fp = sum(1 for label, prediction in zip(labels, predictions) if label == 0 and prediction == 1)
    if cluster_ids is not None and len(set(cluster_ids)) > 1:
        intervals = cluster_bootstrap_intervals(labels, predictions, cluster_ids)
        interval_method = "cluster_bootstrap95"
    else:
        intervals = {
            "accuracy": wilson_interval(correct, total),
            "right_song_miss": wilson_interval(fn, positives) if positives else (None, None),
            "right_song_recall": wilson_interval(positives - fn, positives) if positives else (None, None),
            "wrong_version_pick": wilson_interval(fp, negatives) if negatives else (None, None),
            "wrong_version_rejection": wilson_interval(negatives - fp, negatives) if negatives else (None, None),
        }
        interval_method = "wilson95"
    return {
        **binary_metrics(labels, predictions),
        "rows": total,
        "correct": correct,
        "accuracy_interval95": list(intervals["accuracy"]),
        "right_song_missed": fn,
        "right_song_miss_rate": fn / max(1, positives),
        "right_song_miss_interval95": list(intervals["right_song_miss"]),
        "right_song_recall_interval95": list(intervals["right_song_recall"]),
        "wrong_version_picked": fp,
        "wrong_version_pick_rate": fp / max(1, negatives),
        "wrong_version_pick_interval95": list(intervals["wrong_version_pick"]),
        "wrong_version_rejection_interval95": list(intervals["wrong_version_rejection"]),
        "interval_method": interval_method,
    }


def evaluate_dataframe(df: pd.DataFrame, artifact: dict) -> tuple[dict, pd.DataFrame]:
    rows = [row._asdict() for row in df.itertuples(index=False)]
    labels = [int(row["label"]) for row in rows]
    x = np.asarray([
        feature_vector(row["title_a"], row["artist_a"], row["title_b"], row["artist_b"])
        for row in rows
    ], dtype=np.float32)
    trained_scores = artifact["estimator"].predict_proba(x)[:, 1]
    trained = [int(score >= artifact["threshold"]) for score in trained_scores]
    live_forward = [int(prototype_catalog_match(row["title_a"], row["artist_a"], row["title_b"], row["artist_b"])[0]) for row in rows]
    live_reverse = [int(prototype_catalog_match(row["title_b"], row["artist_b"], row["title_a"], row["artist_a"])[0]) for row in rows]
    spotify = [int(prototype_spotify_match(row["title_a"], row["artist_a"], row["title_b"], row["artist_b"])[0]) for row in rows]
    strict = [int(documented_rules_match(row["title_a"], row["artist_a"], row["title_b"], row["artist_b"])) for row in rows]
    live_labels = labels + labels
    live_predictions = live_forward + live_reverse
    base_cluster_ids = evaluation_component_ids(df)
    live_cluster_ids = base_cluster_ids + base_cluster_ids if base_cluster_ids is not None else None
    base_frame = df.copy().reset_index(drop=True)
    systems = {
        "trained_small_model": (labels, trained, base_frame.copy(), base_cluster_ids),
        "banger_live_apple_rules": (live_labels, live_predictions, pd.concat([base_frame, base_frame], ignore_index=True), live_cluster_ids),
        "banger_live_spotify_rules_supplementary": (labels, spotify, base_frame.copy(), base_cluster_ids),
        "strict_documented_rules": (labels, strict, base_frame.copy(), base_cluster_ids),
    }
    results = {}
    for name, (system_labels, predictions, system_rows, system_cluster_ids) in systems.items():
        results[name] = system_metrics(system_labels, predictions, system_cluster_ids)
        if name == "banger_live_apple_rules":
            results[name]["orientation_note"] = "the directional live scorer is evaluated in both request/catalog orientations because the real pairs are unordered"
        by_case = {}
        scored = system_rows.copy()
        scored["prediction"] = predictions
        for case_type, part in scored.groupby("case_type"):
            part_cluster_ids = [system_cluster_ids[index] for index in part.index] if system_cluster_ids is not None else None
            by_case[case_type] = {
                "rows": len(part),
                **system_metrics([int(x) for x in part["label"]], [int(x) for x in part["prediction"]], part_cluster_ids),
            }
        results[name]["case_breakdown"] = by_case
    errors = df.copy()
    errors["trained_score"] = trained_scores
    errors["trained_prediction"] = trained
    errors["live_apple_forward_prediction"] = live_forward
    errors["live_apple_reverse_prediction"] = live_reverse
    errors["strict_prediction"] = strict
    errors = errors[
        (errors["trained_prediction"] != errors["label"])
        | (errors["live_apple_forward_prediction"] != errors["label"])
        | (errors["live_apple_reverse_prediction"] != errors["label"])
        | (errors["strict_prediction"] != errors["label"])
    ]
    return results, errors


def write_report(path: Path, metrics: dict, *, metrics_name: str = "real_metrics.json", errors_name: str = "real_error_examples.csv") -> None:
    lines = [
        "# Real catalog listing evaluation",
        "",
        "MusicBrainz track appearances are real catalog listings. Positive pairs are different appearances of the same ISRC; negative pairs are recordings with disjoint ISRC sets clustered by the same normalized core title and primary artist. Labels come from MusicBrainz ISRC/recording identity, not from the training transformations. Because these pairs are unordered, the directional live Apple scorer is evaluated in both request/catalog orientations; its counts are directional evaluation cases.",
        "",
    ]
    data = metrics.get("data") or {}
    if data:
        lines.extend([
            f"Primary held-out rows: {data.get('real_test_rows', data.get('test_rows'))} "
            f"({data.get('test_positive_rows')} positive, {data.get('test_negative_rows')} negative). "
            "Train/validation/test splits are disjoint by connected ISRC/recording component; rows overlapping the synthetic train/validation catalog universe are excluded. Exact same-string different-recording controls are counted separately and excluded rather than scored as learnable binary cases.",
            "",
        ])
    lines.extend([
        "Intervals are 95% cluster-bootstrap intervals over connected ISRC/recording components, accounting for repeated listings; synthetic rows without component metadata use Wilson intervals.",
        "",
        "| system | accuracy [95% interval] | wrong version picked | right song missed |",
        "|---|---:|---:|---:|",
    ])
    for name, result in metrics["systems"].items():
        low, high = result["accuracy_interval95"]
        lines.append(
            f"| {name} | {result['accuracy']:.4f} [{low:.4f}, {high:.4f}] | "
            f"{result['wrong_version_picked']} ({result['wrong_version_pick_rate']:.4f}) | "
            f"{result['right_song_missed']} ({result['right_song_miss_rate']:.4f}) |"
        )
    lines.extend([
        "",
        metrics["verdict"],
        "",
        f"See `{metrics_name}` for case breakdowns and `{errors_name}` for examples.",
    ])
    path.write_text("\n".join(lines) + "\n")


def verdict_for(systems: dict) -> str:
    trained = systems["trained_small_model"]["accuracy"]
    live = systems["banger_live_apple_rules"]["accuracy"]
    strict = systems["strict_documented_rules"]["accuracy"]
    best_name, best_score = max(((name, result["accuracy"]) for name, result in systems.items() if not name.endswith("supplementary")), key=lambda item: item[1])
    trained_miss = systems["trained_small_model"]["right_song_miss_rate"]
    if trained >= live and trained >= strict and trained - max(live, strict) >= 0.01 and trained_miss > 0.5:
        decision = "The trained model is numerically best but still falls short as a production matcher because it misses over half of positive pairs; retraining is needed before Banger should use it."
    elif trained >= live and trained >= strict and trained - max(live, strict) >= 0.01:
        decision = "Banger should use the trained model for candidate-pair reranking on this real-listing evaluation."
    elif strict >= trained and strict >= live:
        decision = "Banger should prefer the strict documented rules over both the trained model and the live rules on this evaluation."
    elif live >= trained and live >= strict:
        decision = "Banger should keep its current live matching rules on this evaluation."
    else:
        decision = f"No system is clearly preferable; the numerically best is {best_name} at {best_score:.4f}, so Banger should use neither without further production validation."
    return (
        f"**Verdict:** {decision} Accuracy ordering is trained {trained:.4f}, "
        f"strict {strict:.4f}, live Apple {live:.4f}."
    )


def evaluate(args: argparse.Namespace) -> dict:
    started = time.perf_counter()
    data_dir = Path(args.data_dir).expanduser()
    output_dir = Path(args.output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    appearances_path = extract_track_appearances(data_dir, sample_lt=args.sample_lt)
    appearances = pd.read_parquet(appearances_path)
    excluded_seed_ids = synthetic_training_seed_ids(data_dir)
    pairs = build_real_pairs(appearances, max_positive=args.max_positive, max_negative=args.max_negative, excluded_recording_ids=excluded_seed_ids)
    pairs.to_parquet(output_dir / "real_pairs_all_splits.parquet", index=False)
    all_test = pairs[pairs["split"] == "test"].reset_index(drop=True)
    test = all_test[all_test["in_primary"]].reset_index(drop=True)
    artifact = joblib.load(args.model)
    systems, errors = evaluate_dataframe(test, artifact)
    error_limit = errors.head(300)
    error_limit.to_csv(output_dir / "real_error_examples.csv", index=False)
    metrics = {
        "data": {
            "license_note": LICENSE_NOTE,
            "revision": MUSICBRAINZ_REVISION,
            "track_appearances_rows": len(appearances),
            "pair_rows_all_splits": len(pairs),
            "synthetic_training_overlap_rows_excluded": int(pairs.attrs.get("training_overlap_rows_excluded", 0)),
            "test_rows": len(test),
            "test_positive_rows": int(test["label"].sum()),
            "test_negative_rows": int(len(test) - test["label"].sum()),
            "excluded_test_rows": int((~all_test["in_primary"]).sum()),
            "excluded_positive_rows": int(((~all_test["in_primary"]) & (all_test["label"] == 1)).sum()),
            "excluded_negative_rows": int(((~all_test["in_primary"]) & (all_test["label"] == 0)).sum()),
            "scope_note": "primary scoring excludes same-string different-recording pairs that are indistinguishable from title/artist alone and positive pairs without enough title overlap to be catalog-search candidates",
            "case_counts": {str(key): int(value) for key, value in test["case_type"].value_counts().items()},
            "split_note": "connected components of generated pairs and their ISRC/recording entities are assigned by stable component hash modulo 100: train <70, validation 70-84, test >=85; rows overlapping the synthetic train/validation catalog universe are excluded",
        },
        "systems": systems,
        "model_path": str(args.model),
        "model_threshold": artifact.get("threshold"),
        "environment": {
            "python": sys.version.split()[0],
            "duckdb": duckdb.__version__,
            "scikit-learn": sklearn.__version__,
            "pandas": pd.__version__,
            "pyarrow": pyarrow.__version__,
            "joblib": joblib.__version__,
            "rapidfuzz": rapidfuzz.__version__,
        },
        "seconds": time.perf_counter() - started,
    }
    metrics["verdict"] = verdict_for(systems)
    (output_dir / "real_metrics.json").write_text(json.dumps(metrics, indent=2))
    write_report(output_dir / "real_eval_report.md", metrics)
    all_test.to_parquet(output_dir / "real_test_pairs.parquet", index=False)
    return metrics


def main() -> None:
    parser = argparse.ArgumentParser(description="Evaluate song-version matching on real MusicBrainz track appearances.")
    parser.add_argument("--data-dir", default="~/.cache/banger-matching-data")
    parser.add_argument("--output-dir", default="real-eval-artifacts")
    parser.add_argument("--model", default="artifacts/song_version_matcher.joblib")
    parser.add_argument("--sample-lt", type=int, default=100)
    parser.add_argument("--max-positive", type=int, default=12000)
    parser.add_argument("--max-negative", type=int, default=12000)
    args = parser.parse_args()
    metrics = evaluate(args)
    print(json.dumps({
        "test_rows": metrics["data"]["test_rows"],
        "systems": {
            name: {
                "accuracy": result["accuracy"],
                "wrong_version_pick_rate": result["wrong_version_pick_rate"],
                "right_song_miss_rate": result["right_song_miss_rate"],
            }
            for name, result in metrics["systems"].items()
        },
        "verdict": metrics["verdict"],
    }, indent=2))


if __name__ == "__main__":
    main()
