from __future__ import annotations

from typing import Iterable

from rapidfuzz import fuzz

from .text import compact_text, normalize_text, parse_listing, token_jaccard, version_years

FEATURE_NAMES = [
    "title_exact",
    "title_compact_exact",
    "title_ratio",
    "title_partial_ratio",
    "title_token_set_ratio",
    "core_exact",
    "core_compact_exact",
    "core_ratio",
    "core_token_set_ratio",
    "core_token_jaccard",
    "core_contains",
    "artist_exact",
    "artist_ratio",
    "primary_exact",
    "primary_overlap_ratio",
    "primary_jaccard",
    "primary_ratio",
    "primary_fuzzy_overlap_ratio",
    "primary_count_diff",
    "features_both_empty",
    "features_equal",
    "feature_overlap_ratio",
    "feature_jaccard",
    "feature_fuzzy_overlap_ratio",
    "feature_fuzzy_conflict",
    "feature_missing_on_one",
    "feature_conflict",
    "feature_in_title_on_one",
    "version_flags_equal",
    "version_flags_both_empty",
    "version_flag_jaccard",
    "version_flag_count_diff",
    "version_unspecified_on_one",
    "version_direct_conflict",
    "version_details_equal",
    "version_detail_jaccard",
    "version_detail_conflict",
    "version_year_conflict",
    "same_core_version_difference",
    "same_core_same_version",
    "same_primary_core_exact",
    "title_len_ratio",
    "artist_len_ratio",
]


def _ratio(left: str, right: str) -> float:
    if not left or not right:
        return 0.0
    return fuzz.ratio(left, right) / 100.0


def _partial_ratio(left: str, right: str) -> float:
    if not left or not right:
        return 0.0
    return fuzz.partial_ratio(left, right) / 100.0


def _token_set_ratio(left: str, right: str) -> float:
    if not left or not right:
        return 0.0
    return fuzz.token_set_ratio(left, right) / 100.0


def _people_norms(people: Iterable[str]) -> set[str]:
    return {normalize_text(person) for person in people if normalize_text(person)}


def _jaccard(left: set[str], right: set[str]) -> float:
    if not left and not right:
        return 1.0
    if not left or not right:
        return 0.0
    return len(left & right) / len(left | right)


def _overlap_ratio(left: set[str], right: set[str]) -> float:
    if not left or not right:
        return 0.0
    return len(left & right) / min(len(left), len(right))


def _best_person_ratio(left: set[str], right: set[str]) -> float:
    if not left or not right:
        return 0.0
    best = 0.0
    for a in left:
        for b in right:
            best = max(best, _ratio(a, b))
    return best


def _fuzzy_overlap_ratio(left: set[str], right: set[str], threshold: float = 0.84) -> float:
    if not left or not right:
        return 0.0
    matched_left = 0
    for a in left:
        if any(_ratio(a, b) >= threshold for b in right):
            matched_left += 1
    matched_right = 0
    for b in right:
        if any(_ratio(b, a) >= threshold for a in left):
            matched_right += 1
    return min(matched_left / len(left), matched_right / len(right))


def _detail_tokens_conflict(left: set[str], right: set[str], threshold: float = 0.84) -> bool:
    if left == right:
        return False
    if not left or not right:
        return True
    for token in left - right:
        if max((_ratio(token, other) for other in right), default=0.0) < threshold:
            return True
    for token in right - left:
        if max((_ratio(token, other) for other in left), default=0.0) < threshold:
            return True
    return False


def feature_dict(title_a: object, artist_a: object, title_b: object, artist_b: object) -> dict[str, float]:
    a = parse_listing(title_a, artist_a)
    b = parse_listing(title_b, artist_b)

    primary_a = _people_norms(a.primary_artists)
    primary_b = _people_norms(b.primary_artists)
    features_a = _people_norms(a.featured_artists)
    features_b = _people_norms(b.featured_artists)
    detail_a = set(a.version_detail_tokens)
    detail_b = set(b.version_detail_tokens)
    years_a = set(version_years(a.title))
    years_b = set(version_years(b.title))

    flags_a = set(a.flags)
    flags_b = set(b.flags)
    both_versions = bool(flags_a and flags_b)
    flags_differ = flags_a != flags_b
    detail_conflict = bool(
        both_versions
        and flags_a == flags_b
        and (detail_a or detail_b)
        and detail_a != detail_b
        and _detail_tokens_conflict(detail_a, detail_b)
    )
    direct_version_conflict = bool(
        (both_versions and flags_differ)
        or detail_conflict
        or (both_versions and years_a and years_b and years_a.isdisjoint(years_b))
    )
    core_exact = bool(a.norm_core_title and a.norm_core_title == b.norm_core_title)
    feature_conflict = bool(features_a and features_b and features_a.isdisjoint(features_b))
    primary_fuzzy_overlap = _fuzzy_overlap_ratio(primary_a, primary_b)
    feature_fuzzy_overlap = _fuzzy_overlap_ratio(features_a, features_b)
    feature_fuzzy_conflict = bool(features_a and features_b and feature_fuzzy_overlap < 0.5)
    feature_missing = bool((features_a and not features_b) or (features_b and not features_a))
    feature_in_title_on_one = bool(
        ("feat" in a.norm_title or "featuring" in a.norm_title or "ft " in a.norm_title)
        != ("feat" in b.norm_title or "featuring" in b.norm_title or "ft " in b.norm_title)
    )

    return {
        "title_exact": float(bool(a.norm_title and a.norm_title == b.norm_title)),
        "title_compact_exact": float(bool(compact_text(a.title) and compact_text(a.title) == compact_text(b.title))),
        "title_ratio": _ratio(a.norm_title, b.norm_title),
        "title_partial_ratio": _partial_ratio(a.norm_title, b.norm_title),
        "title_token_set_ratio": _token_set_ratio(a.norm_title, b.norm_title),
        "core_exact": float(core_exact),
        "core_compact_exact": float(bool(compact_text(a.core_title) and compact_text(a.core_title) == compact_text(b.core_title))),
        "core_ratio": _ratio(a.norm_core_title, b.norm_core_title),
        "core_token_set_ratio": _token_set_ratio(a.norm_core_title, b.norm_core_title),
        "core_token_jaccard": token_jaccard(a.core_title, b.core_title),
        "core_contains": float(bool(a.norm_core_title and b.norm_core_title and (a.norm_core_title in b.norm_core_title or b.norm_core_title in a.norm_core_title))),
        "artist_exact": float(bool(a.norm_artist and a.norm_artist == b.norm_artist)),
        "artist_ratio": _ratio(a.norm_artist, b.norm_artist),
        "primary_exact": float(bool(primary_a and primary_a == primary_b)),
        "primary_overlap_ratio": _overlap_ratio(primary_a, primary_b),
        "primary_jaccard": _jaccard(primary_a, primary_b),
        "primary_ratio": _best_person_ratio(primary_a, primary_b),
        "primary_fuzzy_overlap_ratio": primary_fuzzy_overlap,
        "primary_count_diff": min(abs(len(primary_a) - len(primary_b)), 4) / 4.0,
        "features_both_empty": float(not features_a and not features_b),
        "features_equal": float(bool(features_a and features_a == features_b)),
        "feature_overlap_ratio": _overlap_ratio(features_a, features_b),
        "feature_jaccard": _jaccard(features_a, features_b),
        "feature_fuzzy_overlap_ratio": feature_fuzzy_overlap,
        "feature_fuzzy_conflict": float(feature_fuzzy_conflict),
        "feature_missing_on_one": float(feature_missing),
        "feature_conflict": float(feature_conflict),
        "feature_in_title_on_one": float(feature_in_title_on_one),
        "version_flags_equal": float(flags_a == flags_b),
        "version_flags_both_empty": float(not flags_a and not flags_b),
        "version_flag_jaccard": _jaccard(flags_a, flags_b),
        "version_flag_count_diff": min(abs(len(flags_a) - len(flags_b)), 4) / 4.0,
        "version_unspecified_on_one": float(bool(flags_a) != bool(flags_b)),
        "version_direct_conflict": float(direct_version_conflict),
        "version_details_equal": float(bool(detail_a and detail_a == detail_b)),
        "version_detail_jaccard": _jaccard(detail_a, detail_b),
        "version_detail_conflict": float(detail_conflict),
        "version_year_conflict": float(bool(years_a and years_b and years_a.isdisjoint(years_b))),
        "same_core_version_difference": float(core_exact and flags_differ),
        "same_core_same_version": float(core_exact and flags_a == flags_b),
        "same_primary_core_exact": float(core_exact and bool(primary_a & primary_b)),
        "title_len_ratio": min(len(a.norm_title), len(b.norm_title)) / max(1, max(len(a.norm_title), len(b.norm_title))),
        "artist_len_ratio": min(len(a.norm_artist), len(b.norm_artist)) / max(1, max(len(a.norm_artist), len(b.norm_artist))),
    }


def feature_vector(title_a: object, artist_a: object, title_b: object, artist_b: object) -> list[float]:
    values = feature_dict(title_a, artist_a, title_b, artist_b)
    return [values[name] for name in FEATURE_NAMES]
