from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass

APOSTROPHES = "’‘`´"
DASHES = "‐‑‒–—―−"

VERSION_PATTERNS: dict[str, tuple[str, ...]] = {
    "remix": (r"\bremix\b", r"\brmx\b", r"\brework\b", r"\bflip\b"),
    "live": (r"\blive\b", r"\bin concert\b", r"\btour version\b"),
    "acoustic": (r"\bacoustic\b", r"\bunplugged\b"),
    "sped_up": (r"\bsped\s*up\b", r"\bspeed\s*up\b", r"\bnightcore\b"),
    "slowed": (r"\bslowed\b", r"\bslowed\s*(?:\+|and)?\s*reverb\b"),
    "remaster": (r"\bremaster(?:ed)?\b",),
    "radio_edit": (r"\bradio\s+edit\b", r"\bsingle\s+edit\b", r"\bclean\s+edit\b"),
    "extended": (r"\bextended\b", r"\bclub\s+mix\b", r"\b12\s*inch\b"),
    "instrumental": (r"\binstrumental\b",),
    "karaoke": (r"\bkaraoke\b",),
    "cover": (r"\bcover\b", r"\btribute\b"),
    "demo": (r"\bdemo\b",),
    "deluxe": (r"\bdeluxe\b",),
    "edit": (r"\bedit\b", r"\bversion\b"),
}

VERSION_STOPWORDS = {
    "the", "a", "an", "version", "mix", "edit", "remaster", "remastered", "live", "at",
    "from", "in", "acoustic", "unplugged", "remix", "rmx", "sped", "up", "slowed", "reverb",
    "radio", "extended", "club", "instrumental", "karaoke", "cover", "demo", "deluxe", "single",
    "original", "official", "explicit", "clean", "feat", "featuring", "ft", "with", "and", "of",
}

REDUNDANT_VERSION_RE = re.compile(
    r"\b(?:(?:remix|rework|live|acoustic|unplugged|sped\s+up|nightcore|slowed|remaster(?:ed)?|instrumental|karaoke|demo|extended)\s+version|(?:club|extended)\s+mix\s+version|slowed\s*(?:\+|and)?\s*reverb\s+version)(?!\s+(?:\d+|nude|rude|original|alternate)\b)\b",
    re.IGNORECASE,
)

FEATURE_RE = re.compile(r"(?<!\w)(?:feat\.?|featuring|ft\.?|Feat\.?|Featuring|Ft\.?|FEAT\.?|FEATURING|FT\.?)(?!\w)(?=\s+\S)")
BRACKET_RE = re.compile(r"[\(\[]([^\]\)]+)[\]\)]")
FEATURE_SPLIT_RE = re.compile(r"\s*(?:,|;|·|\+|&|＆|\bx\b|\band\b|\bwith\b)\s*", re.IGNORECASE)
REPEATED_FEATURE_SPLIT_RE = re.compile(r"\s*(?<!\w)(?:feat\.?|featuring|ft\.?|Feat\.?|Featuring|Ft\.?|FEAT\.?|FEATURING|FT\.?)(?!\w)(?=\s+\S)\s*")


def canonical_dashes(value: object) -> str:
    text = str(value or "")
    for char in DASHES:
        text = text.replace(char, "-")
    return text


def normalize_text(value: object) -> str:
    text = str(value or "")
    for char in APOSTROPHES:
        text = text.replace(char, "'")
    for char in DASHES:
        text = text.replace(char, "-")
    text = unicodedata.normalize("NFKD", text.lower())
    text = "".join(char for char in text if unicodedata.category(char) != "Mn")
    symbol_text = text
    text = re.sub(r"[^\w\s&+]", " ", text, flags=re.UNICODE)
    text = re.sub(r"[_]+", " ", text)
    normalized = re.sub(r"\s+", " ", text).strip()
    if normalized:
        return normalized
    return re.sub(r"\s+", "", symbol_text)


def compact_text(value: object) -> str:
    return re.sub(r"[^\w]+", "", normalize_text(value), flags=re.UNICODE)


def bracket_segments(title: object) -> list[str]:
    return [match.group(1).strip() for match in BRACKET_RE.finditer(str(title or ""))]


def has_feature_marker(value: object) -> bool:
    return bool(FEATURE_RE.search(str(value or "")))


def version_flags(value: object) -> frozenset[str]:
    text = normalize_text(value)
    flags = set()
    for flag, patterns in VERSION_PATTERNS.items():
        if any(re.search(pattern, text) for pattern in patterns):
            flags.add(flag)
    if "edit" in flags and not re.search(r"\bedit\b", text) and REDUNDANT_VERSION_RE.search(text):
        flags.remove("edit")
    if "edit" in flags and len(flags) > 1 and not re.search(r"\bedit\b", text) and re.search(r"\bversion\s+\d+\b", text):
        flags.remove("edit")
    return frozenset(flags)


def _versionish(segment: str) -> bool:
    return bool(version_flags(segment)) or has_feature_marker(segment)


def strip_version_segments(title: object, *, strip_features: bool = True) -> str:
    text = canonical_dashes(title)

    def replace_bracket(match: re.Match[str]) -> str:
        inner = match.group(1)
        if _versionish(inner) and (strip_features or not has_feature_marker(inner)):
            return " "
        return match.group(0)

    text = BRACKET_RE.sub(replace_bracket, text)
    text = re.sub(
        r"\s+-\s+(?=[^\-]*\b(?:remix|live|acoustic|unplugged|sped\s+up|slowed|remaster|radio edit|extended|instrumental|karaoke|cover|demo|version|edit|deluxe)\b).*$",
        " ",
        text,
        flags=re.IGNORECASE,
    )
    if strip_features:
        text = re.sub(r"\s+-\s+(?:feat\.?|featuring|ft\.?)\s+.*$", " ", text, flags=re.IGNORECASE)
    return re.sub(r"\s+", " ", text).strip()


def _inside_brackets(text: str, position: int) -> bool:
    return any(match.start() < position < match.end() for match in BRACKET_RE.finditer(text))


def _feature_outside_brackets(text: str) -> re.Match[str] | None:
    for match in FEATURE_RE.finditer(text):
        if not _inside_brackets(text, match.start()):
            return match
    return None


def feature_texts(title: object, artist: object) -> list[str]:
    chunks: list[str] = []
    for segment in bracket_segments(title):
        if has_feature_marker(segment):
            chunks.append(FEATURE_RE.split(segment, maxsplit=1)[1])
    title_text = str(title or "")
    embedded_feature = _feature_outside_brackets(title_text)
    if embedded_feature:
        tail = title_text[embedded_feature.end():]
        tail = BRACKET_RE.sub(lambda match: " " if version_flags(match.group(1)) else match.group(0), tail)
        chunks.append(tail)
    artist_text = str(artist or "")
    parts = FEATURE_RE.split(artist_text, maxsplit=1)
    if len(parts) == 2:
        chunks.append(parts[1])
    return chunks


def split_people(value: object) -> list[str]:
    parts = []
    for piece in FEATURE_SPLIT_RE.split(str(value or "")):
        parts.extend(REPEATED_FEATURE_SPLIT_RE.split(piece))
    return [part.strip() for part in parts if part.strip()]


@dataclass(frozen=True)
class Listing:
    title: str
    artist: str

    @property
    def parsed(self) -> "ParsedListing":
        return parse_listing(self.title, self.artist)


@dataclass(frozen=True)
class ParsedListing:
    title: str
    artist: str
    norm_title: str
    norm_artist: str
    core_title: str
    norm_core_title: str
    primary_artists: tuple[str, ...]
    featured_artists: tuple[str, ...]
    flags: frozenset[str]
    version_detail_tokens: frozenset[str]


def parse_artist_credit(artist: object) -> tuple[tuple[str, ...], tuple[str, ...]]:
    text = str(artist or "").strip()
    if not text:
        return (), ()
    split = FEATURE_RE.split(text, maxsplit=1)
    primary_part = split[0]
    feature_part = split[1] if len(split) == 2 else ""
    primaries = split_people(primary_part)
    features = split_people(feature_part)
    return tuple(primaries), tuple(features)




def version_years(title: object) -> frozenset[str]:
    years: set[str] = set()
    chunks = [segment for segment in bracket_segments(title) if version_flags(segment)]
    dashed = canonical_dashes(title)
    dash = re.search(
        r"\s+-\s+([^\-]*\b(?:remix|live|acoustic|unplugged|sped\s+up|slowed|remaster|radio edit|extended|instrumental|karaoke|cover|demo|version|edit|deluxe)\b.*)$",
        dashed,
        flags=re.IGNORECASE,
    )
    if dash and version_flags(dash.group(1)):
        chunks.append(dash.group(1))
    for chunk in chunks:
        years.update(re.findall(r"\b(?:19|20)\d{2}\b", chunk))
    return frozenset(years)


def version_detail_tokens(title: object) -> frozenset[str]:
    tokens: set[str] = set()
    chunks = []
    for segment in bracket_segments(title):
        if version_flags(segment):
            chunks.append(segment)
    dashed = canonical_dashes(title)
    dash = re.search(
        r"\s+-\s+([^\-]*\b(?:remix|live|acoustic|unplugged|sped\s+up|slowed|remaster|radio edit|extended|instrumental|karaoke|cover|demo|version|edit|deluxe)\b.*)$",
        dashed,
        flags=re.IGNORECASE,
    )
    if dash and version_flags(dash.group(1)):
        chunks.append(dash.group(1))
    for chunk in chunks:
        chunk = FEATURE_RE.split(chunk, maxsplit=1)[0]
        for token in normalize_text(chunk).split():
            if token not in VERSION_STOPWORDS and ((token.isdigit() and len(token) <= 2) or (not token.isdigit() and len(token) > 1)):
                tokens.add(token)
    def replace_feature_bracket(match: re.Match[str]) -> str:
        inner = match.group(1)
        if not has_feature_marker(inner):
            return match.group(0)
        version_part = FEATURE_RE.split(inner, maxsplit=1)[0].strip()
        return f"({version_part})" if version_part else " "

    featureless_title = BRACKET_RE.sub(replace_feature_bracket, str(title or ""))
    featureless_title = FEATURE_RE.split(featureless_title, maxsplit=1)[0]
    text = normalize_text(featureless_title)
    live_detail = re.search(r"\blive\s+(?:at|from|in)\s+(.+)$", text)
    if live_detail:
        for token in live_detail.group(1).split():
            if token not in VERSION_STOPWORDS and ((token.isdigit() and len(token) <= 2) or (not token.isdigit() and len(token) > 1)):
                tokens.add(token)
    return frozenset(tokens)


def parse_listing(title: object, artist: object) -> ParsedListing:
    title = canonical_dashes(title).strip()
    artist = canonical_dashes(artist).strip()
    primaries, features = parse_artist_credit(artist)
    title_features: list[str] = []
    for chunk in feature_texts(title, ""):
        title_features.extend(split_people(chunk))
    if title_features:
        seen = {normalize_text(person) for person in features}
        for person in title_features:
            if normalize_text(person) not in seen:
                features = tuple(features) + (person,)
                seen.add(normalize_text(person))
    core = strip_version_segments(title, strip_features=True)
    flags = version_flags(title)
    return ParsedListing(
        title=title,
        artist=artist,
        norm_title=normalize_text(title),
        norm_artist=normalize_text(artist),
        core_title=core,
        norm_core_title=normalize_text(core),
        primary_artists=tuple(primaries),
        featured_artists=tuple(features),
        flags=flags,
        version_detail_tokens=version_detail_tokens(title),
    )


def token_jaccard(left: object, right: object) -> float:
    a = set(normalize_text(left).split())
    b = set(normalize_text(right).split())
    if not a or not b:
        return 0.0
    return len(a & b) / len(a | b)
