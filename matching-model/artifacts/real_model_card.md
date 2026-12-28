# Real-listing evaluation and retrained matcher

## Verdict

Banger should use the **retrained small model** for candidate-pair reranking on this evaluation, rather than the strict documented rules or the current live rules. The retrained model is not a precision-only matcher: it accepts 7.64% of negative pairs versus 4.19% for strict rules, but it finds 89.36% of positive pairs versus 35.37% for strict rules. If wrong-version merges are later priced as much worse than missed equivalents, Banger should raise the model's operating threshold rather than use the strict rules as-is; strict rules miss 64.63% of positive real-listing pairs.

## Held-out real catalog result

The test set has 10,672 primary held-out pairs: 6,183 positives and 4,489 negatives. Positive pairs are distinct real MusicBrainz track appearances of one ISRC. Negative pairs are recordings with disjoint ISRC sets clustered by the same normalized core title and primary artist. Labels come from ISRC/recording identity, not from the training transformations. Connected ISRC/recording components are split train/validation/test, and rows overlapping the synthetic train/validation catalog universe are excluded. The generated split has zero ISRC or recording-id overlap between train, validation, and test.

Intervals are 95% cluster-bootstrap intervals over connected ISRC/recording components, so repeated listings are not treated as independent trials. Because the pair rows are unordered, the directional live Apple scorer is evaluated in both request/catalog orientations; its counts below are directional evaluation cases.

| system | accuracy [95% interval] | wrong version picked | right song missed |
|---|---:|---:|---:|
| original small model | 0.7061 [0.6958, 0.7174] | 23 / 4,489 (0.51%) | 3,114 / 6,183 (50.36%) |
| retrained small model | **0.9062 [0.8990, 0.9134]** | 343 / 4,489 (7.64%) | 658 / 6,183 (10.64%) |
| Banger live Apple rules | 0.5024 [0.4890, 0.5150] | 5,664 / 8,978 directional cases (63.09%) | 4,956 / 12,366 directional cases (40.08%) |
| strict documented rules | 0.6079 [0.5950, 0.6210] | 188 / 4,489 (4.19%) | 3,996 / 6,183 (64.63%) |
| live Spotify rules (supplementary) | 0.6212 [0.6094, 0.6319] | 2,737 / 4,489 (60.97%) | 1,306 / 6,183 (21.12%) |

The original model fell short: it was very conservative but missed over half of right-song pairs. Retraining on entity-disjoint real train pairs plus the synthetic data raised real-test accuracy from 70.61% to 90.62% and positive recall from 49.64% to 89.36%, at the cost of negative acceptance rising from 0.51% to 7.64%.

The negative case breakdown matters. The retrained model accepts 123 / 4,242 visible wrong-version negatives (2.90%), but 220 / 247 ambiguous different-recording negatives (89.07%). Those ambiguous rows have no visible version marker and often differ mainly in artist-credit formatting, so some are unavoidable or noisy hard negatives for a `(title, artist)`-only matcher. Conversely, the model still misses 472 / 655 same-ISRC positives whose visible metadata differs (72.06%); those positives are themselves in tension with conservative version rules.

## Model and speed

- Artifact: `song_version_matcher_real.joblib`, 196,055 bytes (about 192 KB)
- Validation-selected threshold: 0.16117311143546648
- Boat default-machine speed: 1.83 ms/pair single-threaded end-to-end, 0.329 ms/pair batched end-to-end
- Strict documented rules: 0.223 ms/pair; live Apple scorer port: 0.105 ms/pair
- Validation accuracy: 0.9037; synthetic challenge guard: 0.8644 accuracy (27 TP, 24 TN, 8 FP, 0 FN on 59 fixed cases)

The synthetic challenge guard is included because it contains especially hard conservative-policy cases. The retrained model makes eight false-positive decisions there, so the real-data gain is not free; those examples are visible in `../banger_matching/synthesize.py` and the guard metrics are in `real_retrained_metrics.json`.

## Caveats

- MusicBrainz ISRC/recording metadata is real but crowd-maintained. Same-ISRC pairs occasionally carry visible version text that product policy would normally distrust, so some positives are inherently in tension with wrong-version negatives when only title and artist are available.
- Exact same-string different-recording controls are not learnable from `(title, artist)` alone and are excluded from primary scoring; their counts are in the JSON metrics.
- The Spotify scorer is supplementary context only. No Spotify data was used for training or testing.
- Full pair rows are reproducible with the commands in `../README.md`; they are not committed because the parquet is several megabytes.
