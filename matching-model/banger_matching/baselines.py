from __future__ import annotations

import math
import re
import time
import unicodedata
from dataclasses import dataclass

from rapidfuzz import fuzz
from rapidfuzz.distance import Levenshtein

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


def live_normalize(value: object) -> str:
    """Python port of the live worker's Unicode-aware normalize() in src/extract.mjs."""
    text = unicodedata.normalize("NFKD", str(value or "").lower())
    chars = []
    for char in text:
        code = ord(char)
        if 0x0300 <= code <= 0x036F or 0xFE00 <= code <= 0xFE0F or code == 0x200D:
            continue
        category = unicodedata.category(char)
        chars.append(char if category.startswith(("L", "N", "M")) else " ")
    return re.sub(r"\s+", " ", "".join(chars)).strip()


def live_has_featured_credit(value: object) -> bool:
    return bool(re.search(r"[\[(][^\])]*\bfeat(?:uring)?\b[^\])]*[\])]", str(value or ""), flags=re.IGNORECASE))


def live_strip_version_suffix(value: object) -> str:
    text = str(value or "")
    text = re.sub(
        r"\s*[\[(][^\])]*(?:version|remix|edit|live|acoustic|vacation|radio|deluxe|remastered|feat\.?|featuring\b)[^\])]*[\])]",
        " ",
        text,
        flags=re.IGNORECASE,
    )
    text = re.sub(r"\s+-\s+(?:single|ep|remix|version|live|acoustic).*$", "", text, flags=re.IGNORECASE)
    return re.sub(r"\s+", " ", text).strip()


def _containment_score(left: str, right: str) -> float:
    if not left or not right or (left not in right and right not in left):
        return 0.0
    return 0.86 * min(len(left), len(right)) / max(len(left), len(right))


def live_text_similarity(wanted: object, got: object) -> float:
    """Port of textSimilarity() in the live worker, including its version collapsing."""
    a = live_normalize(wanted)
    b = live_normalize(got)
    if not a or not b:
        return 0.0
    if a == b:
        return 1.0
    core_a = live_normalize(live_strip_version_suffix(wanted))
    core_b = live_normalize(live_strip_version_suffix(got))
    score = 0.0
    feature_cores_comparable = not live_has_featured_credit(wanted) or live_has_featured_credit(got)
    if feature_cores_comparable and core_a and core_b and core_a == core_b:
        score = 0.97
    score = max(score, _containment_score(a, b), _containment_score(core_a, core_b) if feature_cores_comparable else 0.0)
    character_score = Levenshtein.normalized_similarity(a, b)
    wanted_tokens = set(a.split())
    got_tokens = set(b.split())
    overlap = len(wanted_tokens & got_tokens)
    token_score = overlap / max(1, max(len(wanted_tokens), len(got_tokens)))
    return max(score, character_score, token_score * 0.88)


def live_artist_similarity(wanted: object, got: object) -> float:
    artist_parts = [
        part for part in re.split(r"\s*(?:,|&|·|\bfeat\.?|\bfeaturing\b|\bwith\b)\s*", str(got or ""), flags=re.IGNORECASE)
        if part
    ]
    return max([live_text_similarity(wanted, got), *[live_text_similarity(wanted, part) for part in artist_parts]] or [0.0])


def live_featured_credit_text(value: object) -> str:
    match = re.search(r"[\[(]([^\])]*\bfeat(?:uring)?\b[^\])]*)[\])]", str(value or ""), flags=re.IGNORECASE)
    if not match:
        return ""
    return re.sub(r"^.*?\bfeat(?:uring)?\b\.?", " ", match.group(1), flags=re.IGNORECASE).strip()


def live_split_artist_credit(value: object) -> list[str]:
    return [
        part.strip()
        for part in re.split(r"\s*(?:,|[&＆+]|·|\bfeat\.?|\bfeaturing\b|\bwith\b|\band\b)\s*", str(value or ""), flags=re.IGNORECASE)
        if part.strip()
    ]


def live_split_catalog_artist_credit(value: object) -> list[str]:
    return [
        part.strip()
        for part in re.split(r"\s*(?:,|·|\bfeat\.?|\bfeaturing\b|\bwith\b)\s*", str(value or ""), flags=re.IGNORECASE)
        if part.strip()
    ]


def live_normalize_credit(value: object) -> str:
    return re.sub(r"\s+", " ", re.sub(r"\band\b", " ", live_normalize(value))).strip()


def live_artist_includes_featured_credit(title: object, artist: object) -> bool:
    credit_text = live_featured_credit_text(title)
    credit_parts = live_split_artist_credit(credit_text)
    if not credit_parts:
        return False
    catalog_parts = live_split_catalog_artist_credit(artist)
    normalize_part = live_normalize_credit if len(credit_parts) > 1 else live_normalize
    catalog_exact_parts = {normalize_part(part) for part in catalog_parts}
    if all(normalize_part(part) in catalog_exact_parts for part in credit_parts):
        return True
    credit = normalize_part(credit_text)
    return any(normalize_part(part) == credit for part in catalog_parts)


def live_strip_featured_credit(value: object) -> str:
    pattern = re.compile(r"\s*[\[(]([^\])]*\bfeat(?:uring)?\b[^\])]*)[\])]", flags=re.IGNORECASE)

    def replace(match: re.Match[str]) -> str:
        remainder = re.sub(r"\bfeat(?:uring)?\b\.?\s*.*$", "", match.group(1), flags=re.IGNORECASE).strip()
        return f" {remainder} " if remainder else " "

    return re.sub(r"\s+", " ", pattern.sub(replace, str(value or ""))).strip()


def live_collapse_live_version_details(value: object) -> str:
    text = re.sub(r"[\[(]\s*live\b[^\])]*[\])]", " live ", str(value or ""), flags=re.IGNORECASE)
    text = re.sub(r"\s+-\s+live\b.*$", " live", text, flags=re.IGNORECASE)
    text = re.sub(r"(.+\s)live\s+(?:at|from|in)\b.*$", r"\1live", text, flags=re.IGNORECASE)
    return re.sub(r"\s+", " ", text).strip()


def prototype_catalog_match(title_a: object, artist_a: object, title_b: object, artist_b: object) -> tuple[bool, float, float, float]:
    """Port of catalogMatchScore() plus acceptance gates in the live worker.

    The first listing is the request candidate and the second is the catalog result.
    This is the live PR branch implementation at c3167e5e573f5b658a6854de66ed07c01b38a367,
    including its intentional version collapsing and featured-credit movement handling.
    """
    feature_moved_to_artist_credit = bool(
        live_has_featured_credit(title_a)
        and not live_has_featured_credit(title_b)
        and live_artist_includes_featured_credit(title_a, artist_b)
    )
    moved_score = 0.0
    if feature_moved_to_artist_credit:
        moved_score = live_text_similarity(
            live_collapse_live_version_details(live_strip_featured_credit(title_a)),
            live_collapse_live_version_details(live_strip_featured_credit(title_b)),
        )
    title_score = max(
        live_text_similarity(title_a, title_b),
        live_text_similarity(title_a, live_strip_version_suffix(title_b)) * 0.93,
        moved_score,
    )
    artist_score = live_artist_similarity(artist_a, artist_b)
    score = title_score * 0.68 + artist_score * 0.32
    accepted = title_score >= 0.76 and artist_score >= 0.62
    return accepted, score, title_score, artist_score


def spotify_normalize(value: object) -> str:
    """Python port of normalize() in the live worker's src/spotify.mjs."""
    text = unicodedata.normalize("NFKD", str(value or "").lower())
    text = "".join(char for char in text if not 0x0300 <= ord(char) <= 0x036F)
    text = re.sub(r"['’‘`]", "", text)
    return re.sub(r"[^a-z0-9]+", " ", text).strip()


def prototype_spotify_match(title_a: object, artist_a: object, title_b: object, artist_b: object) -> tuple[bool, int]:
    """Binary form of the prototype branch's additive Spotify substring scorer."""
    wanted_title = spotify_normalize(title_a)
    wanted_artist = spotify_normalize(artist_a)
    got_title = spotify_normalize(title_b)
    got_artists = spotify_normalize(artist_b)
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
