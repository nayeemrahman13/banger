# Real catalog listing evaluation

MusicBrainz track appearances are real catalog listings. Positive pairs are different appearances of the same ISRC; negative pairs are recordings with disjoint ISRC sets clustered by the same normalized core title and primary artist. Labels come from MusicBrainz ISRC/recording identity, not from the training transformations. Because these pairs are unordered, the directional live Apple scorer is evaluated in both request/catalog orientations; its counts are directional evaluation cases.

Primary held-out rows: 10672 (6183 positive, 4489 negative). Train/validation/test splits are disjoint by connected ISRC/recording component; rows overlapping the synthetic train/validation catalog universe are excluded. Exact same-string different-recording controls are counted separately and excluded rather than scored as learnable binary cases.

Intervals are 95% cluster-bootstrap intervals over connected ISRC/recording components, accounting for repeated listings; synthetic rows without component metadata use Wilson intervals.

| system | accuracy [95% interval] | wrong version picked | right song missed |
|---|---:|---:|---:|
| trained_small_model | 0.7061 [0.6958, 0.7174] | 23 (0.0051) | 3114 (0.5036) |
| banger_live_apple_rules | 0.5024 [0.4890, 0.5150] | 5664 (0.6309) | 4956 (0.4008) |
| banger_live_spotify_rules_supplementary | 0.6212 [0.6094, 0.6319] | 2737 (0.6097) | 1306 (0.2112) |
| strict_documented_rules | 0.6079 [0.5950, 0.6210] | 188 (0.0419) | 3996 (0.6463) |

**Verdict:** The trained model is numerically best but still falls short as a production matcher because it misses over half of positive pairs; retraining is needed before Banger should use it. Accuracy ordering is trained 0.7061, strict 0.6079, live Apple 0.5024.

See `real_metrics.json` for case breakdowns and `real_error_examples.csv` for examples.
