# Real-listing evaluation and retrained matcher

## Verdict

Banger should use the **retrained small model** for candidate-pair reranking on this evaluation, rather than the strict documented rules or the current live rules. The retrained model is not a precision-only matcher: it trades a higher wrong-version rate for much better coverage of real listing variation. If Banger later decides that even a few wrong-version merges are worse than missing most equivalents, it should use a higher operating threshold rather than the strict rules, because strict rules miss 64.6% of positive real-listing pairs.

## Held-out real catalog result

The test set has 10,647 primary held-out pairs: 6,161 positives and 4,486 negatives. Positive pairs are distinct real MusicBrainz track appearances of one ISRC. Negative pairs are distinct ISRCs with the same normalized core title and primary artist. Labels come from ISRC/recording identity, not from the training transformations. Connected ISRC/recording components are split train/validation/test, and rows overlapping the synthetic train/validation catalog universe are excluded. The generated split has zero ISRC or recording-id overlap between train, validation, and test.

| system | accuracy [95% Wilson] | wrong version picked | right song missed |
|---|---:|---:|---:|
| original small model | 0.7061 [0.6974, 0.7147] | 23 / 4,486 (0.51%) | 3,106 / 6,161 (50.41%) |
| retrained small model | **0.9048 [0.8990, 0.9102]** | 303 / 4,486 (6.75%) | 711 / 6,161 (11.54%) |
| Banger live Apple rules | 0.5063 [0.4968, 0.5158] | 2,860 / 4,486 (63.75%) | 2,396 / 6,161 (38.89%) |
| strict documented rules | 0.6085 [0.5992, 0.6178] | 188 / 4,486 (4.19%) | 3,980 / 6,161 (64.60%) |
| live Spotify rules (supplementary) | 0.6169 [0.6076, 0.6261] | 2,734 / 4,486 (60.95%) | 1,345 / 6,161 (21.83%) |

The original model fell short: it was very conservative but missed over half of right-song pairs. Retraining on entity-disjoint real train pairs plus the synthetic data raised real-test accuracy from 70.61% to 90.48% and positive recall from 49.59% to 88.46%, at the cost of wrong-version acceptance rising from 0.51% to 6.75%.

## Model and speed

- Artifact: `song_version_matcher_real.joblib`, 275,023 bytes (about 269 KB)
- Validation-selected threshold: 0.19635899138264698
- Boat default-machine speed: 2.84 ms/pair single-threaded end-to-end, 0.383 ms/pair batched end-to-end
- Strict documented rules: 0.233 ms/pair; live Apple scorer port: 0.107 ms/pair
- Validation accuracy: 0.9026; synthetic challenge guard: 0.8983 accuracy (27 TP, 26 TN, 6 FP, 0 FN on 59 fixed cases)

The synthetic challenge guard is included because it contains especially hard conservative-policy cases. The retrained model still makes six false-positive decisions there, so the real-data gain is not free; those examples are visible in `../banger_matching/synthesize.py` and the guard metrics are in `real_retrained_metrics.json`.

## Caveats

- MusicBrainz ISRC/recording metadata is real but crowd-maintained. Same-ISRC pairs occasionally carry visible version text that product policy would normally distrust, so some positives are inherently in tension with wrong-version negatives when only title and artist are available.
- Exact same-string different-recording controls are not learnable from `(title, artist)` alone and are excluded from primary scoring; their counts are in the JSON metrics.
- The Spotify scorer is supplementary context only. No Spotify data was used for training or testing.
- Full pair rows are reproducible with the commands in `../README.md`; they are not committed because the parquet is several megabytes.
