# Song-version matching model

This directory trains and evaluates a small pairwise model for Banger's recording/version matching decision: given two structured song listings (`title`, `artist`), decide whether they refer to the same recording/version while preserving remix, live, acoustic, sped-up, remaster, edit, and featured-artist distinctions. The binary policy is conservative: missing or conflicting featured-artist evidence is not treated as proof of the same recording.

## Data boundaries

- MusicBrainz **core** `recording` and `artist_credit` metadata only; MusicBrainz states core data is CC0/public domain.
- Pinned mirror: `tompipe/musicbrainz` revision `d53149c3f1764dd5161d974b367e9cf3415abb4b`.
- Deterministic synthetic positive and hard-negative pair renderings.
- No Spotify data, no Apple catalog training data, and no real user messages.

The comparison baselines are Python ports of the executable Apple and Spotify scorers on Banger live worker branch `devin/1766466040-banger-prototype` at commit `c3167e5e573f5b658a6854de66ed07c01b38a367`; no Spotify API data is downloaded or used for training.

## Reproduce

```bash
cd matching-model
python -m venv .venv
.venv/bin/pip install -r requirements.txt
# Required only for the ms-marco comparison baseline. On CPU Linux install torch first:
.venv/bin/pip install torch --index-url https://download.pytorch.org/whl/cpu
.venv/bin/pip install -r requirements-eval.txt
.venv/bin/python -m banger_matching.train \
  --data-dir ~/.cache/banger-matching-data \
  --output-dir artifacts
```

On Boat, use a labeled default-size machine and stop/delete it when finished, for example:

```bash
boat new --type default --name banger-song-match-train \
  --label project=banger-song-matching --label purpose=train-eval
boat scp -r ./matching-model <sandbox>:matching-model
boat exec --timeout 600 <sandbox> -- bash -lc \
  'python3 -m venv venv && venv/bin/pip install -r matching-model/requirements.txt && venv/bin/pip install torch --index-url https://download.pytorch.org/whl/cpu && venv/bin/pip install -r matching-model/requirements-eval.txt && cd matching-model && ../venv/bin/python -m banger_matching.train --data-dir ~/.cache/banger-matching-data --output-dir artifacts'
boat stop <sandbox>
```

The exact run used for the committed artifacts is described in `artifacts/metrics.json` and `artifacts/model_card.md`. After training, verify the artifact with:

```bash
.venv/bin/python scripts/smoke_check.py
```

## Use the model

```bash
python -m banger_matching.predict artifacts/song_version_matcher.joblib \
  --title-a 'Anti-Hero' --artist-a 'Taylor Swift' \
  --title-b 'Anti-Hero (Roosevelt Remix)' --artist-b 'Taylor Swift'
```

The output includes a probability-like score, the tuned threshold, and the binary decision.
