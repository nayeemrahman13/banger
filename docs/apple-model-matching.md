# Apple song-version model matching

This integration runs the retrained song-version matcher inside the Cloudflare Worker's real text-candidate validation path. The worker still uses only public Apple Music catalog search results; no Spotify catalog data or user messages are used by the model.

## Runtime

- `src/song-model.mjs` ports the 43-feature Python extractor and histogram-gradient-boosting inference to JavaScript.
- `src/song-model-data.mjs` is generated from `matching-model/artifacts/song_version_matcher_real.joblib` with an operating threshold of 0.55.
- `scripts/export-song-model-data.py` regenerates the data module:
  ```sh
  python scripts/export-song-model-data.py matching-model/artifacts/song_version_matcher_real.joblib src/song-model-data.mjs --threshold 0.55
  ```
- The JavaScript port matches the Python feature extractor exactly on all 10,672 primary held-out real-listing rows (all 43 features bit-for-bit after float32 conversion); maximum model score difference is 1.11e-16 with zero threshold-decision differences.
- Product guardrails around the pairwise score reject continuous-mix mismatches, medleys with extra `/` songs, missing requested featured artists, and unrelated short-title fragments. Exact normalized catalog rows always outrank non-exact rows.

## Held-out real-listing test

The test is the same independent MusicBrainz real-listing test from the matcher evaluation: 10,672 rows, cluster-bootstrapped 95% intervals. Wrong-version picks and right-song misses are counted separately.

| System | Accuracy | Wrong-version picks | Right-song misses |
| --- | ---: | ---: | ---: |
| integrated production matcher | **0.8714 [0.8636, 0.8797]** | **176 / 4,489 (3.92% [2.99%, 4.89%])** | 1,196 / 6,183 (19.34% [18.27%, 20.48%]) |
| strict documented rules | 0.6079 [0.5950, 0.6210] | 188 / 4,489 (4.19%) | 3,996 / 6,183 (64.63%) |
| Banger live Apple rules | 0.5024 [0.4890, 0.5150] | 5,664 / 8,978 directional cases (63.09%) | 4,956 / 12,366 directional cases (40.08%) |

The integrated matcher is below the 4.2% strict-rule wrong-version ceiling while recovering about 45 points of right-song recall over strict rules. Within negatives, visible wrong-version acceptance is 26 / 4,242 (0.61%); most accepted negatives are ambiguous artist-credit/listing variants with no visible version marker (150 / 247, 60.73%).

## Full Apple catalog searches

`test/fixtures/apple-search-evaluation.json` is a snapshot of public Apple Music catalog search results collected on 2026-12-28. It contains 78 catalog scenarios; 71 were evaluated because the exact target row did not appear in the follow-up search snapshot for 7. Each scenario is evaluated as the exact catalog spelling plus realistic formatting variants where applicable: punctuation/case flattened, feature credit moved into the artist, and feature credit omitted. `node scripts/evaluate-full-search.mjs` reproduces the table.

| System | Correct version | Wrong version | Missed |
| --- | ---: | ---: | ---: |
| current rules | 156 / 170 (91.76%) | 0 / 170 (0.00%) | 14 / 170 (8.24%) |
| model matcher | **168 / 170 (98.82%)** | 2 / 170 (1.18%) | **0 / 170 (0.00%)** |

By query variant:

| Variant | Current correct | Model correct |
| --- | ---: | ---: |
| exact catalog spelling | 71 / 71 (100%) | 71 / 71 (100%) |
| punctuation/case flattened | 71 / 71 (100%) | 71 / 71 (100%) |
| feature credit moved into artist | 0 / 14 (0%) | 12 / 14 (85.71%) |
| feature credit omitted | 14 / 14 (100%) | 14 / 14 (100%) |

The two remaining wrong selections are conservatively counted catalog rows whose version and feature segments are ordered differently from the target; they may be duplicate appearances of the same recording, but the fixture does not prove that.

## Added delay

Median local worker-runtime selection time over five benchmark runs of all 170 fixture searches (each run itself uses the median of five repetitions):

- current rules: 0.306 ms/search
- model matcher: 0.748 ms/search
- added delay: **0.443 ms/search** on this fixture

Exact normalized catalog rows use a fast path, so this fixture average is lower than the worst case. Scoring a non-exact catalog pair costs about 0.48 ms; with ten non-exact catalog results, that is about **4.8 ms** of added CPU time. This is CPU time only. Apple catalog search network latency is unchanged and is normally much larger than the added CPU time.

## Verdict

**Worth shipping behind review.** The model matcher adds right versions more often than the current rules in full catalog searches (98.82% versus 91.76% correct), eliminates the fixture misses caused by moved feature credits, and stays below the strict-rule wrong-version ceiling on the real-listing test. It is not a complete correctness solution: ambiguous collaboration/credit negatives remain the largest residual precision risk, and 19.34% of right-song pairs are still rejected.
