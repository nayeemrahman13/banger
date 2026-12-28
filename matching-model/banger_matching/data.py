from __future__ import annotations

import json
import os
import stat
import subprocess
import tempfile
from pathlib import Path

import duckdb
import pandas as pd
import pyarrow.parquet as pq

MUSICBRAINZ_REVISION = "d53149c3f1764dd5161d974b367e9cf3415abb4b"
HF_BASE = f"https://huggingface.co/datasets/tompipe/musicbrainz/resolve/{MUSICBRAINZ_REVISION}"
RECORDING_URL = f"{HF_BASE}/data/recording/recording-00000.parquet"
ARTIST_CREDIT_URL = f"{HF_BASE}/data/artist_credit/artist_credit-00000.parquet"

LICENSE_NOTE = (
    "MusicBrainz core recording, track, ISRC, and artist-credit metadata is CC0/public-domain per "
    "https://musicbrainz.org/doc/MusicBrainz_Database#License. The Hugging Face mirror "
    "contains other supplementary tables under CC-BY-NC-SA, but this training pipeline "
    "downloads and uses only core MusicBrainz tables. No Spotify "
    "data or real user messages are used."
)


def ensure_private_dir(path: Path) -> Path:
    path = path.expanduser()
    if path.is_symlink() or (path.exists() and not path.is_dir()):
        raise RuntimeError(f"unsafe training cache path: {path}")
    path.mkdir(mode=0o700, parents=True, exist_ok=True)
    info = path.lstat()
    if info.st_uid != os.getuid():
        raise RuntimeError(f"training cache path is owned by another user: {path}")
    if stat.S_IMODE(info.st_mode) != 0o700:
        os.chmod(path, 0o700)
    return path


def _valid_parquet(path: Path) -> bool:
    try:
        return bool(path.stat().st_size > 1_000_000 and pq.ParquetFile(path).metadata.num_rows > 0)
    except Exception:
        return False


def _download_atomic(url: str, target: Path) -> None:
    fd, temporary_name = tempfile.mkstemp(prefix=f".{target.name}.", suffix=".download", dir=target.parent)
    os.close(fd)
    temporary = Path(temporary_name)
    try:
        subprocess.run(["wget", "-q", "-O", str(temporary), url], check=True)
        if not _valid_parquet(temporary):
            raise RuntimeError(f"downloaded parquet failed validation: {url}")
        os.replace(temporary, target)
    finally:
        temporary.unlink(missing_ok=True)


def download_core_tables(data_dir: Path) -> tuple[Path, Path]:
    raw = ensure_private_dir(data_dir) / "raw"
    raw = ensure_private_dir(raw)
    targets = {
        raw / "recording.parquet": RECORDING_URL,
        raw / "artist_credit.parquet": ARTIST_CREDIT_URL,
    }
    for target, url in targets.items():
        if target.exists() and _valid_parquet(target):
            continue
        _download_atomic(url, target)
    return raw / "recording.parquet", raw / "artist_credit.parquet"


def extract_catalog(data_dir: Path, *, sample_mod: int = 997, sample_lt: int = 15) -> Path:
    """Extract a deterministic compact slice of MusicBrainz core recordings."""
    data_dir = ensure_private_dir(data_dir)
    recording, artist_credit = download_core_tables(data_dir)
    out = data_dir / "catalog_sample.parquet"
    meta = data_dir / "catalog_sample_metadata.json"
    if out.exists() and meta.exists():
        return out
    query = f"""
    COPY (
      SELECT
        r.id AS recording_id,
        r.name AS title,
        ac.name AS artist,
        r.length AS duration_ms,
        r.comment AS comment,
        r.video AS video
      FROM read_parquet('{recording}') r
      JOIN read_parquet('{artist_credit}') ac ON ac.id = r.artist_credit
      WHERE r.id % {int(sample_mod)} < {int(sample_lt)}
        AND r.name IS NOT NULL
        AND ac.name IS NOT NULL
        AND length(r.name) BETWEEN 2 AND 120
        AND length(ac.name) BETWEEN 2 AND 140
      ORDER BY r.id
    ) TO '{out}' (FORMAT PARQUET, COMPRESSION ZSTD)
    """
    connection = duckdb.connect()
    try:
        connection.execute(query)
        count = connection.execute(f"SELECT count(*) FROM read_parquet('{out}')").fetchone()[0]
    finally:
        connection.close()
    meta.write_text(json.dumps({
        "source": "MusicBrainz core database mirror tompipe/musicbrainz",
        "revision": MUSICBRAINZ_REVISION,
        "recording_url": RECORDING_URL,
        "artist_credit_url": ARTIST_CREDIT_URL,
        "license_note": LICENSE_NOTE,
        "sample_mod": sample_mod,
        "sample_lt": sample_lt,
        "rows": count,
    }, indent=2))
    return out


def load_catalog(path: Path) -> pd.DataFrame:
    df = pd.read_parquet(path)
    df = df.dropna(subset=["recording_id", "title", "artist"]).copy()
    df["recording_id"] = df["recording_id"].astype("int64")
    df["title"] = df["title"].astype(str)
    df["artist"] = df["artist"].astype(str)
    return df.sort_values("recording_id").reset_index(drop=True)
