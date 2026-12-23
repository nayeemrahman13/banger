# Banger design space: making capture easier

The target experience is: a friend sends songs in Messages; Banger notices them and adds them to the right playlist without the recipient doing work.

## Hard platform facts

- iOS Shortcuts cannot read historical Messages threads. There is no “get conversation with person” action exposed to shortcuts.
- iOS **can** trigger a Shortcut when a new message arrives. The trigger can filter by sender and/or message content and can run immediately. The message object is available as automation input, including its content and sender.
- iOS does not support Web Share Target in Safari/PWAs, so an installed web app cannot appear in the system share sheet on iPhone.
- Modern Shortcuts imports signed shortcut files. Verified on a clean macOS 26.6.2 VM: both `people-who-know-me` and `anyone` signing require iCloud, and unsigned files are refused. A Cloudflare Worker cannot sign one.
- Apple Music API user writes require Apple Developer Program credentials. For a free-tier shortcut prototype, Apple Music adds should happen with on-device Music/Shortcuts actions instead.
- Spotify user writes are practical in a Worker using Authorization Code with PKCE and refresh tokens.

## Ranked flows

### 1. Message automation → Banger

**User experience after setup:** zero taps for new matching texts.

Setup:

1. Build/install Banger once.
2. Create a Message automation.
3. Filter by the friend, or by `spotify.com` / `music.apple.com` / a broad text matcher.
4. Choose Run Immediately.
5. Run Banger with Shortcut Input → Content.

Pros:

- Closest to the requested product.
- Works with iMessage/SMS/RCS because the trigger is Messages-level.
- No screenshot or copy step.
- Can be sender-specific without reading old messages.

Cons:

- New messages only.
- iOS does not provide a one-click way to install automations; the user must create this automation manually.
- Broad matching can fire on unrelated texts. A sender-specific automation is the best version.
- Shortcuts automation reliability can vary by iOS version, battery state, and device unlock state.

**Recommendation:** this is the primary product flow.

### 2. Share screenshot/link/text → Banger

**User experience:** share sheet → Banger, usually two or three taps.

Pros:

- Works for existing threads.
- Screenshots capture Apple Music/Spotify preview cards even when links are not copied.
- Uses native OCR; no cloud vision dependency.
- Easy to understand and debug.

Cons:

- Not invisible.
- OCR can produce false positives, especially in dense conversations.
- Share-sheet ordering determines how fast it feels.

**Recommendation:** necessary as the fallback for existing threads and as the first demonstrable flow.

### 3. Copy text → Back Tap or manual run

**User experience:** copy messages, double/triple-tap phone back or open Banger.

Pros:

- Very little setup once Back Tap is enabled.
- Works for arbitrary copied text.
- Clipboard fallback is simple in Shortcuts.

Cons:

- Copying long iMessage conversations is awkward.
- Back Tap itself is another manual setup step.
- Clipboard access is privacy-sensitive and increasingly visible in iOS.

**Recommendation:** useful power-user path, not the primary one.

### 4. Music-link-specific automations

Create separate message automations with `Message Contains`:

- `open.spotify.com`
- `spotify.link`
- `music.apple.com`

**User experience:** zero taps for link-based shares, fewer false positives.

Pros:

- Much higher precision than OCR/text inference.
- No broad message scanning.
- Simple mental model.

Cons:

- Requires multiple automations or a sender-specific automation.
- Misses screenshots and songs typed as plain text.

**Recommendation:** best first automation preset to document.

### 5. Native iOS app with share extension

**User experience:** share screenshot/link/text → native Banger extension; potentially richer review UI and reliable local storage.

Pros:

- Best long-term UX control.
- Can use MusicKit natively for Apple Music with proper entitlements.
- Can implement local OCR, correction UI, history, undo, duplicate management, and playlist selection.
- Can sign/distribute through TestFlight or App Store rather than shortcut files.

Cons:

- No longer just a Cloudflare Worker + Shortcut.
- Apple Developer Program cost and app review.
- Still cannot read historical Messages threads or automatically see new iMessages unless Apple exposes a permitted pathway.

**Recommendation:** the real product endgame if the prototype proves the habit.

### 6. PWA share target

**User experience:** share directly to a web app.

Pros:

- Very elegant on Android/Chrome.

Cons:

- Unsupported in Safari/iOS, so irrelevant as the primary iPhone flow.

**Recommendation:** do not invest here for this prototype.

### 7. Server-side iMessage ingestion

Examples: Mac running Messages exporter, iCloud parsing, or unofficial APIs.

Pros:

- Could theoretically scan old threads.

Cons:

- Fragile, privacy-invasive, requires a always-on Mac or unsupported access.
- Not appropriate for a lightweight consumer prototype.

**Recommendation:** reject.

## Matching and review design

There are two correctness risks:

1. **Extraction false positives** — treating chat text as a song.
2. **Cross-service mismatches** — adding the wrong recording, remix, or cover.

A production-ready flow should use confidence tiers:

- **High confidence:** direct track links or exact title+artist matches. Add automatically.
- **Medium confidence:** OCR lines or fuzzy matches. Add to a review queue or ask once.
- **Low confidence:** ignore or only show as a suggestion.

The current prototype exposes confidence internally but is intentionally permissive. A better shortcut can show medium-confidence matches with `Choose from List` before adding, at the cost of one tap.

## Recommended v1 behavior

- Spotify destination: automatic add for direct links; automatic high-confidence cross-service matches; duplicates skipped.
- Apple Music destination: automatic on-device add for direct/high-confidence matches; create the target playlist ahead of time.
- Use sender-specific Message automation for the people who regularly send songs.
- Keep screenshot/share-sheet fallback visible in setup.
- Add a web-based “review and retry” page later for mistakes.

## Signing/distribution options

1. **Reusable signed installer:** generate one generic Spotify shortcut and one generic Apple Music shortcut, sign them once on an iCloud-signed-in Mac, and serve those token-free builds from the Worker. Spotify personalization moves into an import question asking for the listener's setup key; Apple Music needs no personal value. This is the best prototype path.
2. **iCloud shared link:** even better recipient UX once the canonical generic shortcut exists, but creating the link still requires an Apple device signed into iCloud. Banger supports canonical links through `SPOTIFY_SHORTCUT_URL` and `APPLE_SHORTCUT_URL`.
3. **Manual recipe:** fully inspectable but too slow and error-prone for normal setup.
4. **Unsigned template download:** useful as source material, but verified as rejected by modern Shortcuts.
5. **Remote signing service:** possible only for token-free generic artifacts, and only with supply-chain validation. The current prototype artifacts were signed this way, then checked with `shortcut-sign`: signature verification succeeded, extraction succeeded, and the extracted action lists matched the unsigned sources exactly (only `WFWorkflowClientVersion` changed). This does not make remote signing generally safe for personalized shortcuts.
6. **Native app:** expensive but the only robust long-term distribution path.

The repo implements 1's generation, export, serving path, and committed token-free signed installers. Creating equivalent installers for a different deployment still needs one signing event outside the Worker; that is an Apple platform requirement, not an implementation gap the Worker can remove.
