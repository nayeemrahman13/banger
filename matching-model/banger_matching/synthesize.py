from __future__ import annotations

import random
import re
from dataclasses import dataclass
from pathlib import Path

import pandas as pd

from .text import canonical_dashes, normalize_text, parse_artist_credit, strip_version_segments, version_flags

CITIES = [
    "London", "Tokyo", "New York", "Los Angeles", "Berlin", "Paris", "Toronto", "Sydney",
    "Amsterdam", "Chicago", "Mexico City", "Seoul", "Manchester", "Glastonbury", "Oslo",
]
VENUES = ["Madison Square Garden", "Wembley Stadium", "The O2", "Red Rocks", "Roundhouse", "Radio City", "Brixton Academy"]
FEATURE_WORDS = ["feat.", "feat", "featuring", "ft."]

VARIANT_KINDS = [
    "remix", "live", "acoustic", "sped_up", "slowed", "remaster", "radio_edit",
    "extended", "instrumental", "karaoke", "demo",
]


@dataclass(frozen=True)
class Seed:
    recording_id: int
    title: str
    artist: str
    duration_ms: int | None = None


def split_catalog(df: pd.DataFrame) -> dict[str, pd.DataFrame]:
    buckets = df["recording_id"].astype("int64") % 100
    return {
        "train": df[buckets < 70].copy(),
        "validation": df[(buckets >= 70) & (buckets < 85)].copy(),
        "test": df[(buckets >= 85)].copy(),
    }


def credit_parts(artist: str) -> tuple[list[str], list[str]]:
    primaries, features = parse_artist_credit(artist)
    primaries = list(primaries) or [artist]
    return primaries, list(features)


def join_primary(names: list[str], rng: random.Random) -> str:
    if len(names) <= 1:
        return names[0] if names else ""
    delimiter = rng.choice([" & ", ", ", " x ", " and "])
    return delimiter.join(names)


def feature_clause(names: list[str], rng: random.Random) -> str:
    if not names:
        return ""
    word = rng.choice(FEATURE_WORDS)
    delimiter = rng.choice([", ", " & ", " and "])
    return f" {word} {delimiter.join(names)}"


def typography_variant(text: str, rng: random.Random) -> str:
    out = text
    if rng.random() < 0.45:
        out = out.replace("'", rng.choice(["’", "‘", "`"]))
    if rng.random() < 0.35:
        out = out.replace("-", rng.choice(["–", "—"]))
    if rng.random() < 0.20:
        out = re.sub(r"[.,!?]", "", out)
    if rng.random() < 0.15:
        out = out.lower()
    if rng.random() < 0.10:
        out = re.sub(r"\s+", "  ", out)
    return out.strip()


CONTROLLED_VERSION_WORDS = {
    "remix", "rework", "live", "acoustic", "unplugged", "sped", "slowed", "nightcore",
    "reverb", "remaster", "remastered", "radio", "single", "clean", "extended", "club",
    "instrumental", "karaoke", "cover", "demo", "deluxe", "version", "feat", "featuring",
}


def small_typo(text: str, rng: random.Random) -> str:
    if len(text) < 6 or rng.random() >= 0.05:
        return text
    words = [
        match for match in re.finditer(r"[A-Za-z]{5,}", text)
        if match.group(0).lower() not in CONTROLLED_VERSION_WORDS
    ]
    if not words:
        return text
    word = rng.choice(words)
    pos = rng.randrange(word.start() + 1, word.end() - 1)
    op = rng.choice(["delete", "transpose", "duplicate"])
    if op == "delete":
        return text[:pos] + text[pos + 1:]
    if op == "duplicate":
        return text[:pos] + text[pos] + text[pos:]
    if pos + 1 < len(text) and text[pos + 1].isalpha():
        return text[:pos] + text[pos + 1] + text[pos] + text[pos + 2:]
    return text


def base_title(title: str) -> str:
    stripped = strip_version_segments(title)
    return stripped if stripped else title


def render_listing(seed: Seed, rng: random.Random, *, force_feature_placement: str | None = None, reverse_primaries: bool = False) -> tuple[str, str]:
    primaries, features = credit_parts(seed.artist)
    if reverse_primaries and len(primaries) > 1:
        primaries = list(reversed(primaries))
    title = seed.title.strip()
    placement = force_feature_placement
    if placement is None:
        if features:
            placement = rng.choices(["artist", "title", "reordered"], weights=[0.58, 0.28, 0.14])[0]
        else:
            placement = "artist"
    if placement == "reordered" and len(features) > 1:
        features = list(reversed(features))
    elif placement == "reordered":
        placement = "artist"

    if placement == "title" and features:
        artist = join_primary(primaries, rng)
        word = rng.choice(FEATURE_WORDS)
        style = rng.choice(["paren", "dash"])
        joined = ", ".join(features)
        if style == "paren":
            title = f"{title} ({word} {joined})"
        else:
            title = f"{title} - {word} {joined}"
    else:
        artist = join_primary(primaries, rng) + feature_clause(features, rng)
    title = small_typo(typography_variant(title, rng), rng)
    artist = small_typo(typography_variant(artist, rng), rng)
    return title, artist


def add_version(title: str, kind: str, rng: random.Random, detail_artist: str = "Club Collective") -> str:
    city = rng.choice(CITIES)
    venue = rng.choice(VENUES)
    year = rng.choice(["2004", "2009", "2011", "2015", "2019", "2021", "2024"])
    phrases = {
        "remix": [f"{detail_artist} Remix", "Remix", f"{detail_artist} Rework"],
        "live": [f"Live at {venue}", f"Live in {city}", f"Live, {city} {year}"],
        "acoustic": ["Acoustic", "Acoustic Version", "Unplugged"],
        "sped_up": ["Sped Up", "Sped Up Version", "Nightcore Version"],
        "slowed": ["Slowed", "Slowed + Reverb", "Slowed and Reverb"],
        "remaster": [f"{year} Remaster", "Remastered", f"Remastered {year}"],
        "radio_edit": ["Radio Edit", "Single Edit", "Clean Edit"],
        "extended": ["Extended Mix", "Club Mix", "Extended Version"],
        "instrumental": ["Instrumental", "Instrumental Version"],
        "karaoke": ["Karaoke Version", "Karaoke"],
        "demo": ["Demo", "Demo Version"],
    }
    phrase = rng.choice(phrases[kind])
    if rng.random() < 0.78:
        return f"{title} ({phrase})"
    return f"{title} - {phrase}"


def choose_other_index(index: int, count: int, salt: int = 0) -> int:
    if count <= 1:
        return index
    return (index * 37 + 11 + salt * 19) % count if (index * 37 + 11 + salt * 19) % count != index else (index + 1) % count


def seed_from_row(row) -> Seed:
    return Seed(int(row.recording_id), str(row.title), str(row.artist), int(row.duration_ms) if pd.notna(row.duration_ms) else None)


def redundant_version_variant(title: str) -> str:
    title = canonical_dashes(title)
    pattern = r"([\(\[]\s*|\s+-\s+)(acoustic|unplugged|sped up|instrumental|karaoke|demo)\b(?!\s+version)(\s*\)|\s*$)"
    return re.sub(pattern, lambda match: f"{match.group(1)}{match.group(2)} Version{match.group(3)}", title, count=1, flags=re.IGNORECASE)


def positive_pair(seed: Seed, rng: random.Random, feature_source: Seed | None = None) -> tuple[tuple[str, str], tuple[str, str], str]:
    if feature_source is not None and rng.random() < 0.30:
        primaries, _features = credit_parts(seed.artist)
        other_primaries, _other_features = credit_parts(feature_source.artist)
        featured = detail_safe(other_primaries[0] if other_primaries else feature_source.artist)
        if normalize_text(featured) not in {normalize_text(person) for person in primaries}:
            augmented_artist = join_primary(primaries, rng) + feature_clause([featured], rng)
            seed = Seed(seed.recording_id, seed.title, augmented_artist, seed.duration_ms)
    if rng.random() < 0.32:
        kind = rng.choice(VARIANT_KINDS)
        variant_title = add_version(base_title(seed.title), kind, rng)
        variant_seed = Seed(seed.recording_id, variant_title, seed.artist, seed.duration_ms)
        reverse = rng.random() < 0.25
        a = render_listing(variant_seed, rng)
        b = render_listing(variant_seed, rng, reverse_primaries=reverse)
    else:
        reverse = rng.random() < 0.25
        a = render_listing(seed, rng)
        b = render_listing(seed, rng, reverse_primaries=reverse)
    if rng.random() < 0.12:
        if rng.random() < 0.5:
            a = (redundant_version_variant(a[0]), a[1])
        else:
            b = (redundant_version_variant(b[0]), b[1])
    return a, b, "same_recording_formatting"


def different_detail_titles(core: str, kind: str, rng: random.Random, artist_a: str, artist_b: str) -> tuple[str, str] | None:
    if kind == "remix":
        left_name = artist_a or "Club Collective"
        right_name = artist_b or "Afterhours Project"
        return f"{core} ({left_name} Remix)", f"{core} ({right_name} Remix)"
    if kind == "live":
        city_a, city_b = rng.sample(CITIES, 2)
        venue_a, venue_b = rng.sample(VENUES, 2)
        year_a, year_b = rng.sample(["2004", "2009", "2011", "2015", "2019", "2021", "2024"], 2)
        if rng.random() < 0.5:
            return f"{core} (Live at {venue_a})", f"{core} (Live at {venue_b})"
        return f"{core} (Live in {city_a}, {year_a})", f"{core} (Live in {city_b}, {year_b})"
    if kind == "remaster":
        year_a, year_b = rng.sample(["2004", "2009", "2011", "2015", "2019", "2021", "2024"], 2)
        return f"{core} ({year_a} Remaster)", f"{core} ({year_b} Remaster)"
    if kind == "version":
        if rng.random() < 0.5:
            number_a, number_b = rng.sample(["1", "2", "3"], 2)
            return f"{core} (Version {number_a})", f"{core} (Version {number_b})"
        detail_a, detail_b = rng.sample(["Nude", "Rude", "Original", "Alternate"], 2)
        return f"{core} ({detail_a} Version)", f"{core} ({detail_b} Version)"
    return None


def version_negative(seed: Seed, rng: random.Random, other_artist: str, other_artist_b: str = "") -> tuple[tuple[str, str], tuple[str, str], str]:
    core = base_title(seed.title)
    kind_a = rng.choice(VARIANT_KINDS)
    detail_roll = rng.random()
    if detail_roll < 0.28:
        detail_kind = rng.choice(["remix", "live", "remaster", "version"])
        first_artist = detail_safe(other_artist).split(",")[0].split("&")[0].strip()
        second_artist = detail_safe(other_artist_b).split(",")[0].split("&")[0].strip()
        if not second_artist or normalize_text(second_artist) == normalize_text(first_artist):
            second_artist = "Afterhours Project" if normalize_text(first_artist) != "afterhours project" else "Club Collective"
        pair = different_detail_titles(core, detail_kind, rng, first_artist, second_artist)
        if pair is not None:
            title_a, title_b = pair
            a = render_listing(Seed(seed.recording_id, title_a, seed.artist, seed.duration_ms), rng, force_feature_placement="artist")
            b = render_listing(Seed(seed.recording_id, title_b, seed.artist, seed.duration_ms), rng, force_feature_placement="artist")
            return a, b, f"different_{detail_kind}_details"
    if detail_roll >= 0.28 and rng.random() < 0.72:
        original = Seed(seed.recording_id, core, seed.artist, seed.duration_ms)
        a = render_listing(original, rng)
        remixer = other_artist.split(",")[0].split("&")[0].strip() or detail_safe(other_artist)
        mutated = add_version(core, kind_a, rng, remixer)
        b_seed = Seed(seed.recording_id, mutated, seed.artist, seed.duration_ms)
        b = render_listing(b_seed, rng, force_feature_placement="artist")
        case = f"original_vs_{kind_a}"
    else:
        kind_b = rng.choice([kind for kind in VARIANT_KINDS if kind != kind_a])
        remixer = other_artist.split(",")[0].split("&")[0].strip() or detail_safe(other_artist)
        title_a = add_version(core, kind_a, rng, remixer)
        title_b = add_version(core, kind_b, rng, remixer)
        a = render_listing(Seed(seed.recording_id, title_a, seed.artist, seed.duration_ms), rng, force_feature_placement="artist")
        b = render_listing(Seed(seed.recording_id, title_b, seed.artist, seed.duration_ms), rng, force_feature_placement="artist")
        case = f"{kind_a}_vs_{kind_b}"
    return a, b, case


def detail_safe(value: str) -> str:
    return str(value or "Club Collective").strip() or "Club Collective"


def credit_or_title_negative(seed: Seed, other: Seed, rng: random.Random) -> tuple[tuple[str, str], tuple[str, str], str]:
    primaries, features = credit_parts(seed.artist)
    other_primaries, _other_features = credit_parts(other.artist)
    case = rng.choice(["different_feature", "different_primary", "different_song_same_artist", "unrelated", "collaborator_substitution"])
    core = base_title(seed.title)

    if case == "different_feature" and primaries:
        existing_feature_norms = {normalize_text(person) for person in features}
        choices = [person for person in other_primaries if normalize_text(person) not in existing_feature_norms]
        if not choices:
            a = render_listing(seed, rng)
            b = render_listing(other, rng)
            case = "unrelated_pair"
            return a, b, case
        wrong_feature = detail_safe(choices[0])
        a_seed = Seed(seed.recording_id, core, seed.artist, seed.duration_ms)
        wrong_artist = join_primary(primaries, rng) + feature_clause([wrong_feature], rng)
        visible_placement = rng.choice(["artist", "title"])
        a = render_listing(a_seed, rng, force_feature_placement=visible_placement)
        b = render_listing(Seed(seed.recording_id, core, wrong_artist, seed.duration_ms), rng, force_feature_placement=visible_placement)
    elif case == "different_primary":
        wrong_artist = detail_safe(other.artist)
        if normalize_text(wrong_artist) == normalize_text(seed.artist):
            a = render_listing(seed, rng)
            b = render_listing(other, rng)
            case = "unrelated_pair"
            return a, b, case
        a = render_listing(Seed(seed.recording_id, core, seed.artist, seed.duration_ms), rng)
        b = render_listing(Seed(other.recording_id, core, wrong_artist, other.duration_ms), rng)
        case = "same_title_different_primary"
    elif case == "different_song_same_artist":
        other_core = base_title(other.title)
        if normalize_text(other_core) == normalize_text(core):
            other_core = f"{other_core} Again"
        a = render_listing(Seed(seed.recording_id, core, seed.artist, seed.duration_ms), rng)
        b = render_listing(Seed(other.recording_id, other_core, seed.artist, other.duration_ms), rng)
    elif case == "collaborator_substitution" and primaries:
        primary_norms = {normalize_text(person) for person in primaries}
        choices = [person for person in other_primaries if normalize_text(person) not in primary_norms]
        if not choices:
            a = render_listing(seed, rng)
            b = render_listing(other, rng)
            case = "unrelated_pair"
            return a, b, case
        replacement = detail_safe(choices[0])
        changed = list(primaries)
        changed[-1] = replacement
        wrong_artist = join_primary(changed, rng) + feature_clause(features, rng)
        a = render_listing(seed, rng)
        b = render_listing(Seed(seed.recording_id, seed.title, wrong_artist, seed.duration_ms), rng, force_feature_placement="artist")
        case = "collaborator_substitution"
    else:
        a = render_listing(seed, rng)
        b = render_listing(other, rng)
        case = "unrelated_pair"
    return a, b, case


def real_version_negative_rows(df: pd.DataFrame, *, split: str, max_rows: int) -> list[dict]:
    """Hard negatives from distinct MusicBrainz recording entities with visible version text.

    These are not message data and involve no Spotify/Apple metadata. They use only pairs
    where the version difference is visible in the listing title; invisible same-string
    duplicates are skipped because pairwise title/artist evidence cannot distinguish them.
    """
    groups: dict[tuple[str, str], list[tuple[int, str, str]]] = {}
    for row in df.itertuples(index=False):
        title = str(row.title).strip()
        artist = str(row.artist).strip()
        core = normalize_text(base_title(title))
        primaries, _ = credit_parts(artist)
        primary = normalize_text(primaries[0] if primaries else artist)
        if not core or not primary or len(core) < 2:
            continue
        key = (core, primary)
        groups.setdefault(key, []).append((int(row.recording_id), title, artist))

    rows: list[dict] = []
    seen_recording_pairs = set()
    for (core, primary), items in groups.items():
        unique = {}
        for recording_id, title, artist in items:
            unique[recording_id] = (title, artist)
        if len(unique) < 2:
            continue
        candidates = []
        for recording_id, (title, artist) in unique.items():
            flags = version_flags(title)
            candidates.append((recording_id, title, artist, flags, normalize_text(title)))
        if not any(flags for _, _, _, flags, _ in candidates):
            continue
        candidates.sort(key=lambda item: (len(item[3]), len(item[4])))
        made = 0
        for i, left in enumerate(candidates):
            for right in candidates[i + 1:]:
                if made >= 4:
                    break
                lid, ltitle, lartist, lflags, lnorm = left
                rid, rtitle, rartist, rflags, rnorm = right
                if lid == rid or lnorm == rnorm:
                    continue
                if not lflags and not rflags:
                    continue
                pair_key = tuple(sorted((lid, rid)))
                if pair_key in seen_recording_pairs:
                    continue
                seen_recording_pairs.add(pair_key)
                rows.append({
                    "split": split,
                    "seed_id": lid,
                    "case_type": "musicbrainz_visible_version_pair",
                    "title_a": ltitle,
                    "artist_a": lartist,
                    "title_b": rtitle,
                    "artist_b": rartist,
                    "label": 0,
                })
                made += 1
            if made >= 4:
                break
        if len(rows) >= max_rows:
            break
    return rows


def make_rows(df: pd.DataFrame, *, split: str, seed_count: int, random_seed: int) -> pd.DataFrame:
    full_df = df
    if len(df) > seed_count:
        df = df.sample(n=seed_count, random_state=random_seed).reset_index(drop=True)
    else:
        df = df.reset_index(drop=True)
    seeds = [seed_from_row(row) for row in df.itertuples(index=False)]
    rows = []
    for index, seed in enumerate(seeds):
        rng = random.Random((random_seed * 1_000_003) ^ (seed.recording_id * 97) ^ len(split))
        other = seeds[choose_other_index(index, len(seeds), salt=index % 5)]
        other2 = seeds[choose_other_index(index, len(seeds), salt=7 + index % 3)]
        for pair_builder in [positive_pair, version_negative, credit_or_title_negative]:
            if pair_builder is positive_pair:
                a, b, case = positive_pair(seed, rng, other2)
                label = 1
            elif pair_builder is version_negative:
                a, b, case = version_negative(seed, rng, detail_safe(other2.artist), detail_safe(other.artist))
                label = 0
            else:
                a, b, case = credit_or_title_negative(seed, other, rng)
                label = 0
            if label == 0 and normalize_text(a[0]) == normalize_text(b[0]) and normalize_text(a[1]) == normalize_text(b[1]):
                continue
            rows.append({
                "split": split,
                "seed_id": seed.recording_id,
                "case_type": case,
                "title_a": a[0],
                "artist_a": a[1],
                "title_b": b[0],
                "artist_b": b[1],
                "label": label,
            })
    real_cap = max(500, len(rows) // 5)
    rows.extend(real_version_negative_rows(full_df, split=split, max_rows=real_cap))
    return pd.DataFrame(rows)


def synthesize_datasets(catalog: pd.DataFrame, out_dir: Path, *, train_seeds: int = 42000, validation_seeds: int = 7000, test_seeds: int = 7000, random_seed: int = 20261228) -> dict[str, Path]:
    out_dir.mkdir(parents=True, exist_ok=True)
    paths: dict[str, Path] = {}
    splits = split_catalog(catalog)
    counts = {"train": train_seeds, "validation": validation_seeds, "test": test_seeds}
    salts = {"train": 11, "validation": 23, "test": 37}
    for split, df in splits.items():
        path = out_dir / f"{split}_pairs.parquet"
        rows = make_rows(df, split=split, seed_count=counts[split], random_seed=random_seed + salts[split])
        rows.to_parquet(path, index=False)
        paths[split] = path
    challenge = pd.DataFrame(CHALLENGE_CASES)
    challenge_path = out_dir / "challenge_pairs.parquet"
    challenge.to_parquet(challenge_path, index=False)
    paths["challenge"] = challenge_path
    return paths


def row(title_a, artist_a, title_b, artist_b, label, case_type):
    return {
        "split": "challenge",
        "seed_id": -1,
        "case_type": case_type,
        "title_a": title_a,
        "artist_a": artist_a,
        "title_b": title_b,
        "artist_b": artist_b,
        "label": label,
    }


CHALLENGE_CASES = [
    row("Anti-Hero", "Taylor Swift", "anti hero", "Taylor Swift", 1, "punctuation_case"),
    row("HUMBLE.", "Kendrick Lamar", "Humble", "Kendrick Lamar", 1, "trailing_period"),
    row("I Wanna Be Yours", "Arctic Monkeys", "I Wanna Be Yours", "arctic monkeys", 1, "artist_case"),
    row("Creep", "Radiohead", "Creep", "Radiohead", 1, "exact"),
    row("I Know ? ", "Lorde", "I Know?", "Lorde", 1, "whitespace_punctuation"),
    row("Die With A Smile", "Lady Gaga & Bruno Mars", "Die With A Smile", "Bruno Mars & Lady Gaga", 1, "collaborator_order"),
    row("Calm Down", "Rema feat. Selena Gomez", "Calm Down (feat. Selena Gomez)", "Rema", 1, "feature_moved_to_title"),
    row("Calm Down (Remix)", "Rema feat. Selena Gomez", "Calm Down (Remix)", "Rema featuring Selena Gomez", 1, "feature_synonym"),
    row("Calm Down", "Rema feat. Selena Gomez", "Calm Down", "Rema", 0, "feature_missing_in_metadata"),
    row("The Box", "Roddy Ricch", "The Box", "roddy ricch", 1, "case_only"),
    row("Blinding Lights (2019 Remaster)", "The Weeknd", "Blinding Lights - 2019 Remaster", "The Weeknd", 1, "same_remaster_formatting"),
    row("Billie Jean (Live at Wembley)", "Michael Jackson", "Billie Jean (Live at Wembley)", "michael jackson", 1, "same_live_formatting"),
    row("anti-hero", "Taylor Swift", "Anti-Hero (Roosevelt Remix)", "Taylor Swift", 0, "original_vs_remix"),
    row("Anti-Hero (Roosevelt Remix)", "Taylor Swift", "Anti-Hero (Kungs Remix)", "Taylor Swift", 0, "different_remixers"),
    row("Creep (Acoustic)", "Radiohead", "Creep", "Radiohead", 0, "acoustic_vs_original"),
    row("Billie Jean (Live at Wembley 1988)", "Michael Jackson", "Billie Jean", "Michael Jackson", 0, "live_vs_original"),
    row("Billie Jean (Live at Wembley 1988)", "Michael Jackson", "Billie Jean (Live in Tokyo 1987)", "Michael Jackson", 0, "different_live_shows"),
    row("Blinding Lights (Sped Up)", "The Weeknd", "Blinding Lights", "The Weeknd", 0, "sped_vs_original"),
    row("Blinding Lights (Sped Up)", "The Weeknd", "Blinding Lights (Slowed + Reverb)", "The Weeknd", 0, "sped_vs_slowed"),
    row("Heroes (2017 Remaster)", "David Bowie", "Heroes (1999 Remaster)", "David Bowie", 0, "different_remaster_years"),
    row("Heroes (2017 Remaster)", "David Bowie", "Heroes", "David Bowie", 0, "remaster_vs_original"),
    row("Levitating (Radio Edit)", "Dua Lipa", "Levitating (Extended Mix)", "Dua Lipa", 0, "radio_vs_extended"),
    row("Levitating (Instrumental)", "Dua Lipa", "Levitating", "Dua Lipa", 0, "instrumental_vs_original"),
    row("Levitating (Karaoke Version)", "Dua Lipa", "Levitating", "Dua Lipa", 0, "karaoke_vs_original"),
    row("Yesterday", "The Beatles", "Yesterday", "Paul McCartney", 0, "same_title_related_but_different_artist"),
    row("Yesterday", "The Beatles", "Yesterday (Cover)", "The Beatles Tribute Band", 0, "cover_by_tribute"),
    row("Calm Down", "Rema feat. Selena Gomez", "Calm Down", "Rema feat. Ozuna", 0, "wrong_featured_artist"),
    row("Calm Down (feat. Selena Gomez)", "Rema", "Calm Down (feat. Ozuna)", "Rema", 0, "wrong_feature_in_title"),
    row("Die With A Smile", "Lady Gaga & Bruno Mars", "Die With A Smile", "Lady Gaga", 0, "missing_primary_collaborator"),
    row("Shape of You", "Ed Sheeran", "Shape of My Heart", "Sting", 0, "similar_titles_different_songs"),
    row("Numb", "Linkin Park", "In the End", "Linkin Park", 0, "different_song_same_artist"),
    row("Madonna", "Drake", "Madonna", "Madonna", 0, "same_title_artist_name_collision"),
    row("I Know ? (Live)", "Lorde", "I Know ? (Acoustic)", "Lorde", 0, "two_different_versions"),
    row("Espresso", "Sabrina Carpenter", "Espresso (Demo)", "Sabrina Carpenter", 0, "demo_vs_original"),
    row("Espresso (Mark Ronson Remix)", "Sabrina Carpenter", "Espresso (Mark Ronson Remix)", "Sabrina Carpenter", 1, "same_remix"),
    row("Espresso (Mark Ronson Remix)", "Sabrina Carpenter", "Espresso (Mark Ronson Remix)", "sabrina carpenter", 1, "same_remix_case"),
    row("Song (Version 1)", "Artist", "Song (Version 2)", "Artist", 0, "different_version_numbers"),
    row("Song (Nude Version)", "Artist", "Song (Rude Version)", "Artist", 0, "different_named_versions"),
    row("Song (Acoustic)", "Artist", "Song (Acoustic Version)", "Artist", 1, "redundant_acoustic_version"),
    row("Song - Version 1", "Artist", "Song - Version 2", "Artist", 0, "different_dash_version_numbers"),
    row("Song — 2011 Remaster", "Artist", "Song - 2015 Remaster", "Artist", 0, "different_dash_remaster_years"),
    row("Get That Rhythm Right", "!!!", "Get That Rhythm Right", "!!!", 1, "symbol_only_artist"),
    row("Song - Live at Wembley feat. Guest", "Host", "Song - Live at Wembley", "Host feat. Guest", 1, "embedded_feature_moved_to_artist"),
    row("Theme - End Credit", "Artist", "Theme", "Artist", 0, "partial_keyword_subtitle"),
    row("Live Song", "Artist", "Live Song (Version)", "Artist", 0, "standalone_version_marker"),
    row("Song (feat. Guest) Live in Tokyo", "Host", "Song (feat. Guest) Live in London", "Host", 0, "feature_credit_before_live_venues"),
    row("Song - feat. Guest (Band)", "Host", "Song", "Host feat. Guest (Band)", 1, "parenthesized_guest_name"),
    row("Song (Club Mix)", "Artist", "Song (Club Mix Version)", "Artist", 1, "redundant_club_mix_version"),
    row("Song — Acoustic", "Artist", "Song - Acoustic Version", "Artist", 1, "typographic_dash_redundant_version"),
    row("Song (Live feat. Guest)", "Host", "Song (Live)", "Host feat. Guest", 1, "version_bracket_feature_moved"),
    row("&*)0(*& - featuring Schattenspiel", "🄭🆛🆟", "&*)0(*&", "🄭🆛🆟 feat. Schattenspiel", 1, "unclosed_parentheses_before_feature"),
    row("Song - feat. Guest One feat. Guest Two", "Host", "Song", "Host feat. Guest One & Guest Two", 1, "repeated_feature_markers"),
    row("Song (Club Mix Version 2)", "Artist", "Song (Club Mix) (Version 2)", "Artist", 1, "numbered_club_mix_version"),
    row("Song (Club Mix Version 2)", "Artist", "Song (Club Mix 2)", "Artist", 1, "compact_numbered_club_mix_version"),
    row("Flash Pipe (60 second version)", "Thomas Schneider", "Flash Pipe (30 second version)", "Thomas Schneider", 0, "different_duration_versions"),
    row("Live at Wembley Stadium Version 2 (Edit)", "Artist", "Live at Wembley Stadium 2", "Artist", 0, "explicit_edit_not_redundant_version"),
    row("Song", "Host feat.Selena Gomez", "Song", "Host feat. Selena Gomez", 1, "feature_marker_without_space"),
    row("Song", "Host fEaT. Selena Gomez", "Song", "Host feat. Selena Gomez", 1, "feature_marker_mixed_case"),
    row("Song (Club Collective Rework)", "Artist", "Song (Club Collectiev Rework)", "Artist", 1, "version_detail_typo"),
]
