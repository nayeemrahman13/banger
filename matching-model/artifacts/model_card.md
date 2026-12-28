# Banger song-version matcher model card

## What it is

A small feature-based `hist_gradient_boosting` binary classifier. Input is two structured song listings (`title`, `artist`); output is whether they are the same recording/version. The artifact is `song_version_matcher.joblib` and contains the fitted estimator, feature order, and decision threshold.

## Data and license

MusicBrainz core recording and artist-credit metadata is CC0/public-domain per https://musicbrainz.org/doc/MusicBrainz_Database#License. The Hugging Face mirror contains other supplementary tables under CC-BY-NC-SA, but this training pipeline downloads and uses only the core recording and artist_credit tables. No Spotify data or real user messages are used.

Pairs are deterministic synthetic renderings and mutations of public catalog rows: formatting-positive pairs and hard negatives for remix, live, acoustic, sped-up/slowed, remaster, radio/extended edit, instrumental, karaoke, demo, primary artist, featured artist, and unrelated pairs. Train/validation/test are split by disjoint MusicBrainz recording IDs. No Spotify data and no real messages were used.

The held-out test rows use the same transformation families as training but disjoint seed recordings. They measure generalization to unseen catalog rows under this synthetic evaluation, not production traffic; no production-message evaluation exists. Because the labels and trained positives share those transformation families, the comparison with strict rules is partly circular: it is evidence of learned formatting/version generalization, not an independent production accuracy estimate.

## Held-out results

| Model | Test accuracy | Test F1 | Challenge accuracy | Speed |
|---|---:|---:|---:|---:|
| Trained small model | 0.999 | 0.999 | 1.000 | 1823.4 µs/pair single, 352.5 µs/pair batched end-to-end vs 6098.3 µs/pair for the existing cross-encoder |
| Banger live worker Apple scorer | 0.714 | 0.670 | 0.585 | see metrics.json |
| Banger live worker Spotify scorer | 0.619 | 0.611 | 0.698 | see metrics.json |
| Strict documented rules | 0.941 | 0.903 | 0.981 | see metrics.json |
| Existing cross-encoder (cross-encoder/ms-marco-MiniLM-L6-v2) | 0.715 | 0.574 | 0.755 | 6098.3 µs/pair batched |

## Baseline reference

The Apple and Spotify baselines are Python ports of the executable scorer logic on Banger live worker branch `devin/1766466040-banger-prototype` at commit `c3167e5e573f5b658a6854de66ed07c01b38a367`. The strict documented-rules baseline is a binary operationalization of the prose policy in `skills/banger-setup/references/matching-rules.md` on main.

## Intended use and limits

Use it as a candidate-pair reranker after catalog search, not as a replacement for exact track IDs from direct links. It is trained only on structured title/artist metadata. It cannot know that two listings are different recordings when both omit the distinguishing version text; conflicting visible version evidence is the signal it handles best. Missing or conflicting featured-artist evidence is treated as incompatible in this binary artifact: the model is conservative because title/artist text alone cannot distinguish incomplete metadata from a genuinely different solo/featured recording.

## Reproduce

```bash
python -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/pip install torch --index-url https://download.pytorch.org/whl/cpu
.venv/bin/pip install -r requirements-eval.txt
.venv/bin/python -m banger_matching.train --data-dir ~/.cache/banger-matching-data --output-dir artifacts
```

The script downloads pinned MusicBrainz mirror revision `d53149c3f1764dd5161d974b367e9cf3415abb4b`, regenerates deterministic pairs, trains both candidate estimators, selects on validation, evaluates on untouched test and challenge rows, and rewrites `metrics.json`. Small CSVs of validation/test/challenge mistakes are written beside the metrics.
