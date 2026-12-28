# Real catalog listing evaluation

MusicBrainz track appearances are real catalog listings. Positive pairs are different appearances of the same ISRC; negative pairs are different ISRCs with the same normalized core title and primary artist. Labels come from MusicBrainz ISRC/recording identity, not from the training transformations.

Primary held-out rows: 10647 (6161 positive, 4486 negative). Train/validation/test splits are disjoint by connected ISRC/recording component; rows overlapping the synthetic train/validation catalog universe are excluded. Exact same-string different-recording controls are reported separately rather than scored as learnable binary cases.

| system | accuracy [95% Wilson] | wrong version picked | right song missed |
|---|---:|---:|---:|
| banger_live_apple_rules | 0.5063 [0.4968, 0.5158] | 2860 (0.6375) | 2396 (0.3889) |
| banger_live_spotify_rules_supplementary | 0.6169 [0.6076, 0.6261] | 2734 (0.6095) | 1345 (0.2183) |
| strict_documented_rules | 0.6085 [0.5992, 0.6178] | 188 (0.0419) | 3980 (0.6460) |
| retrained_small_model | 0.9048 [0.8990, 0.9102] | 303 (0.0675) | 711 (0.1154) |

**Verdict:** Banger should use the trained model for candidate-pair reranking on this real-listing evaluation. Accuracy ordering is trained 0.9048, strict 0.6085, live Apple 0.5063.

See `real_retrained_metrics.json` for case breakdowns and `real_retrained_error_examples.csv` for examples.
