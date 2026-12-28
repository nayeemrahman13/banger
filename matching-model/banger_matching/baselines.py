from __future__ import annotations

import math
import re
import time
from dataclasses import dataclass

from rapidfuzz import fuzz

from .text import (
    normalize_text,
    parse_listing,
    strip_version_segments,
    version_years,
)


def documented_rules_match(title_a: object, artist_a: object, title_b: object, artist_b: object) -> bool:
    """Binary operationalization of the strict version-preservation policy in main.

    The policy prose is not executable code. This baseline keeps exact normalized matches
    positive and requires identical visible version flags and compatible primary/featured
    credits for normalized core matches.
    """
    a = parse_listing(title_a, artist_a)
    b = parse_listing(title_b, artist_b)
    if a.norm_title == b.norm_title and a.norm_artist == b.norm_artist:
        return True
    if not a.norm_core_title or a.norm_core_title != b.norm_core_title:
        return False
    primary_a = {normalize_text(x) for x in a.primary_artists}
    primary_b = {normalize_text(x) for x in b.primary_artists}
    if not primary_a or not primary_b or primary_a.isdisjoint(primary_b):
        return False
    features_a = {normalize_text(x) for x in a.featured_artists}
    features_b = {normalize_text(x) for x in b.featured_artists}
    if features_a != features_b:
        return False
    years_a = set(version_years(a.title))
    years_b = set(version_years(b.title))
    if years_a and years_b and years_a.isdisjoint(years_b):
        return False
    return a.flags == b.flags and a.version_detail_tokens == b.version_detail_tokens


def _containment_score(left: str, right: str) -> float:
    if not left or not right or (left not in right and right not in left):
        return 0.0
    return 0.86 * min(len(left), len(right)) / max(len(left), len(right))


def _text_similarity(wanted: object, got: object) -> float:
    a = normalize_text(wanted)
    b = normalize_text(got)
    if not a or not b:
        return 0.0
    if a == b:
        return 1.0
    core_a = normalize_text(strip_version_segments(wanted))
    core_b = normalize_text(strip_version_segments(got))
    score = 0.97 if core_a and core_a == core_b else 0.0
    score = max(score, _containment_score(a, b), _containment_score(core_a, core_b))
    score = max(score, fuzz.ratio(a, b) / 100.0)
    tokens_a = set(a.split())
    tokens_b = set(b.split())
    overlap = len(tokens_a & tokens_b) / max(1, max(len(tokens_a), len(tokens_b)))
    return max(score, overlap * 0.88)


def _artist_similarity(wanted: object, got: object) -> float:
    parts = re.split(r"\s*(?:,|&|·|\bfeat\.?|\bfeaturing\b|\bwith\b)\s*", str(got or ""), flags=re.IGNORECASE)
    return max([_text_similarity(wanted, got), *[_text_similarity(wanted, part) for part in parts if part]] or [0.0])


def prototype_catalog_match(title_a: object, artist_a: object, title_b: object, artist_b: object) -> tuple[bool, float, float, float]:
    """Approximate the prototype branch's Apple catalog scorer and acceptance gates.

    The prototype scored a requested candidate against a catalog result. Here the first
    listing is the request and the second is the catalog candidate. This intentionally
    retains that baseline's version-collapsing behavior so the evaluation measures the
    gap described in the audit.
    """
    title_score = max(
        _text_similarity(title_a, title_b),
        _text_similarity(title_a, strip_version_segments(title_b)) * 0.93,
    )
    artist_score = _artist_similarity(artist_a, artist_b)
    score = title_score * 0.68 + artist_score * 0.32
    accepted = title_score >= 0.76 and artist_score >= 0.62
    return accepted, score, title_score, artist_score


def prototype_spotify_match(title_a: object, artist_a: object, title_b: object, artist_b: object) -> tuple[bool, int]:
    """Binary form of the prototype branch's additive Spotify substring scorer."""
    wanted_title = normalize_text(title_a)
    wanted_artist = normalize_text(artist_a)
    got_title = normalize_text(title_b)
    got_artists = normalize_text(artist_b)
    score = 0
    if got_title == wanted_title:
        score += 5
    elif wanted_title and got_title and (wanted_title in got_title or got_title in wanted_title):
        score += 3
    if score == 0:
        return False, 0
    if not wanted_artist:
        score += 1
    elif got_artists == wanted_artist:
        score += 5
    elif wanted_artist in got_artists or got_artists in wanted_artist:
        score += 3
    return score > 0, score


@dataclass
class CrossEncoderBaseline:
    model_name: str = "cross-encoder/ms-marco-MiniLM-L6-v2"
    threshold: float = 0.5
    _model: object | None = None

    def load(self) -> None:
        if self._model is None:
            from sentence_transformers import CrossEncoder

            self._model = CrossEncoder(self.model_name, device="cpu")

    @staticmethod
    def pair_text(title: object, artist: object) -> str:
        return f"{title} by {artist}"

    def scores(self, rows: list[dict], batch_size: int = 16) -> list[float]:
        self.load()
        pairs = [
            [self.pair_text(row["title_a"], row["artist_a"]), self.pair_text(row["title_b"], row["artist_b"])]
            for row in rows
        ]
        raw = self._model.predict(pairs, batch_size=batch_size, show_progress_bar=False)  # type: ignore[union-attr]
        return [1.0 / (1.0 + math.exp(-float(value))) for value in raw]

    def predict_rows(self, rows: list[dict]) -> list[bool]:
        return [score >= self.threshold for score in self.scores(rows)]


def tune_threshold(scores: list[float], labels: list[int]) -> tuple[float, float]:
    if not scores:
        return 0.5, 0.0
    order = sorted(zip((float(score) for score in scores), (int(label) for label in labels)), key=lambda item: item[0])
    positive_total = sum(label for _, label in order)
    negative_total = len(order) - positive_total
    positive_suffix = positive_total
    negative_prefix = 0
    best_correct = negative_total
    best_threshold = order[-1][0] + 1e-12
    index = 0
    while index < len(order):
        threshold = order[index][0]
        correct = positive_suffix + negative_prefix
        if correct > best_correct:
            best_correct = correct
            best_threshold = threshold
        while index < len(order) and order[index][0] == threshold:
            if order[index][1]:
                positive_suffix -= 1
            else:
                negative_prefix += 1
            index += 1
    return best_threshold, best_correct / len(order)


def binary_metrics(labels: list[int], predictions: list[int | bool]) -> dict[str, float]:
    tp = sum(bool(y) and bool(p) for y, p in zip(labels, predictions))
    tn = sum((not bool(y)) and (not bool(p)) for y, p in zip(labels, predictions))
    fp = sum((not bool(y)) and bool(p) for y, p in zip(labels, predictions))
    fn = sum(bool(y) and (not bool(p)) for y, p in zip(labels, predictions))
    total = max(1, len(labels))
    precision = tp / max(1, tp + fp)
    recall = tp / max(1, tp + fn)
    f1 = 2 * precision * recall / max(1e-9, precision + recall)
    return {
        "accuracy": (tp + tn) / total,
        "precision": precision,
        "recall": recall,
        "f1": f1,
        "tp": tp,
        "tn": tn,
        "fp": fp,
        "fn": fn,
    }


def time_callable(fn, rows: list[dict], *, repeat: int = 1) -> dict[str, float]:
    start = time.perf_counter()
    count = 0
    for _ in range(repeat):
        for row in rows:
            fn(row)
            count += 1
    elapsed = time.perf_counter() - start
    return {"pairs": count, "seconds": elapsed, "microseconds_per_pair": elapsed * 1e6 / max(1, count)}
