#!/usr/bin/env python3
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import joblib

from banger_matching.predict import score_pair
from banger_matching.text import parse_listing

CASES = [
    ("Anti-Hero", "Taylor Swift", "anti hero", "Taylor Swift", True),
    ("Calm Down", "Rema feat. Selena Gomez", "Calm Down (feat. Selena Gomez)", "Rema", True),
    ("Espresso (Mark Ronson Remix)", "Sabrina Carpenter", "Espresso (Mark Ronson Remix)", "Sabrina Carpenter", True),
    ("Anti-Hero", "Taylor Swift", "Anti-Hero (Roosevelt Remix)", "Taylor Swift", False),
    ("Billie Jean (Live at Wembley 1988)", "Michael Jackson", "Billie Jean", "Michael Jackson", False),
    ("Blinding Lights (Sped Up)", "The Weeknd", "Blinding Lights", "The Weeknd", False),
    ("Calm Down", "Rema feat. Selena Gomez", "Calm Down", "Rema feat. Ozuna", False),
    ("Calm Down", "Rema feat. Selena Gomez", "Calm Down", "Rema", False),
    ("Song (Version 1)", "Artist", "Song (Version 2)", "Artist", False),
    ("Song (Acoustic)", "Artist", "Song (Acoustic Version)", "Artist", True),
    ("Song - Version 1", "Artist", "Song - Version 2", "Artist", False),
    ("Get That Rhythm Right", "!!!", "Get That Rhythm Right", "!!!", True),
    ("Song - Live at Wembley feat. Guest", "Host", "Song - Live at Wembley", "Host feat. Guest", True),
    ("Theme - End Credit", "Artist", "Theme", "Artist", False),
    ("Live Song", "Artist", "Live Song (Version)", "Artist", False),
    ("Song (feat. Guest) Live in Tokyo", "Host", "Song (feat. Guest) Live in London", "Host", False),
    ("Song - feat. Guest (Band)", "Host", "Song", "Host feat. Guest (Band)", True),
    ("Song (Club Mix)", "Artist", "Song (Club Mix Version)", "Artist", True),
    ("Song — Acoustic", "Artist", "Song - Acoustic Version", "Artist", True),
    ("Song (Live feat. Guest)", "Host", "Song (Live)", "Host feat. Guest", True),
    ("&*)0(*& - featuring Schattenspiel", "🄭🆛🆟", "&*)0(*&", "🄭🆛🆟 feat. Schattenspiel", True),
    ("Song - feat. Guest One feat. Guest Two", "Host", "Song", "Host feat. Guest One & Guest Two", True),
    ("Song (Club Mix Version 2)", "Artist", "Song (Club Mix) (Version 2)", "Artist", True),
    ("Song (Club Mix Version 2)", "Artist", "Song (Club Mix 2)", "Artist", True),
    ("Flash Pipe (60 second version)", "Thomas Schneider", "Flash Pipe (30 second version)", "Thomas Schneider", False),
    ("Live at Wembley Stadium Version 2 (Edit)", "Artist", "Live at Wembley Stadium 2", "Artist", False),
    ("Song", "Host feat.Selena Gomez", "Song", "Host feat. Selena Gomez", True),
    ("Song", "Host fEaT. Selena Gomez", "Song", "Host feat. Selena Gomez", True),
    ("Song (Club Collective Rework)", "Artist", "Song (Club Collectiev Rework)", "Artist", True),
]


def main() -> int:
    model_path = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "artifacts" / "song_version_matcher.joblib")
    artifact = joblib.load(model_path)
    parse_failures = []
    for artist, expected_features in [
        ("Host feat. Little Feat", ("Little Feat",)),
        ("Host feat. FT", ("FT",)),
    ]:
        parsed = parse_listing("Song", artist)
        if parsed.featured_artists != expected_features:
            parse_failures.append((artist, parsed.featured_artists, expected_features))
    if parse_failures:
        for failure in parse_failures:
            print("FAIL", failure)
        return 1
    failures = []
    for title_a, artist_a, title_b, artist_b, expected in CASES:
        score = score_pair(artifact, title_a, artist_a, title_b, artist_b)
        actual = score >= artifact["threshold"]
        if actual != expected:
            failures.append((title_a, title_b, score, expected, actual))
    if failures:
        for failure in failures:
            print("FAIL", failure)
        return 1
    print(f"smoke check passed: {len(CASES)} cases")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
