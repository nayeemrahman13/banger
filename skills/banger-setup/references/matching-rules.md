# Matching rules

Use these rules before writing anything to Spotify.

## Input types

Accept:

- `open.spotify.com/track/...` and `spotify:track:...` links;
- `spotify.link` short links, after resolving the redirect;
- `music.apple.com` and `itunes.apple.com` song links, including album links with a track `i=` parameter;
- copied text containing a clear song title and artist;
- screenshots or image cards containing a clear song title and artist.

Validate link forms before resolving them: accept `spotify:track:` URIs directly; for HTTP(S) links use only `open.spotify.com`, `spotify.com`, `spotify.link`, `music.apple.com`, `itunes.apple.com`, or legitimate subdomains of those Apple hosts. Do not follow lookalike domains, arbitrary shorteners, or tracking links merely because their text mentions Spotify or Apple Music.

Ignore album, artist, playlist, podcast, and generic music-homepage links unless the person explicitly asks to import more than one song. Do not turn ordinary conversation into songs merely because it contains capitalized words.

## Confidence

High confidence, eligible for automatic add:

- a direct track/song link resolved to title and artist;
- a clear title-plus-artist pair that exactly matches one Spotify result;
- a screenshot card whose title and artist are legible and match one Spotify result.

Needs review:

- multiple plausible Spotify results with the same title but different artists or versions;
- OCR/text where either title or artist is uncertain;
- live, remix, cover, sped-up, slowed, acoustic, or deluxe variants when the requested version is unclear;
- an album link with no track identifier.

Low confidence, ignore:

- bare artist names;
- bare common words or sentence fragments;
- links to profiles, playlists, or homepages;
- unrelated chat text.

## Version choice

Preserve version distinctions when they are visible: remix, live, acoustic, sped up, slowed, remastered, deluxe, radio edit, explicit/clean, and featured artists. Do not collapse a specifically requested variant into the canonical original. If no variant is requested, prefer the original or most canonical recording by the requested artist.

Featured-artist credits matter. Prefer a result whose artist credits contain the requested primary artist; do not accept a song merely because the artist name appears somewhere in metadata.

## Spotify search and dedupe

1. For a direct Spotify track link or `spotify:track:` URI, use the embedded track ID/URI directly. Do not re-search by title and artist; the listener already chose that exact recording. If the integration cannot look up or add by ID/URI, report that capability gap instead of substituting a fuzzy match.
2. For cross-service links, copied text, and screenshots, search with title plus artist first. If that fails, search title alone and apply the confidence rules.
3. Require meaningful title overlap. Never add a result only because the artist matches.
4. Before adding, read the configured playlist and compare Spotify track ID/URI.
5. Use normalized title plus normalized artist only as a fallback when stable IDs are unavailable. Normalize case, accents, punctuation, and extra whitespace for duplicate comparison only; do not use the normalized form to choose a different recording or collapse visibly different versions.
6. Add each track at most once per input batch.

## Write safety

- Write only to the configured playlist.
- Do not remove, reorder, replace, or delete playlist items.
- Do not follow/unfollow artists or playlists, save library items, control playback, or touch any other part of Spotify unless the person separately asks.
- If the integration reports partial success, say exactly which items were added and which were not.

## Compact result format

Interactive response:

```text
Added: Title — Artist
Already there: Title — Artist
Needs review: Title — Artist (two close versions)
```

Unattended automation should send no message when nothing was added, unless the person explicitly asked for a heartbeat or error reports.
