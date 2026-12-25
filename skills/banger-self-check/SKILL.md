---
name: banger-self-check
description: Verify a Banger change before it reaches Nayeem. Use before asking for review or calling work ready when the change touches the Cloudflare Worker, setup page, Apple Shortcuts, message automation, extraction or matching, Spotify/Apple Music playlist behavior, signing, or install flow.
compatibility: Requires the exact Banger revision under test. Automated gates need Node.js and network access; the final automation gate requires a real iPhone with the signed shortcut built from that revision.
metadata:
  author: nayeemrahman13
  version: "0.1"
---

# Banger self-check

Use this skill before any Banger work is presented to Nayeem as ready. The purpose is to catch regressions in the agent, not to create more work for Nayeem. If a gate fails, fix it or report the failure; do not ask Nayeem to review it as finished work.

A browser test, unit test, or static plist inspection is never proof that the Messages automation works. The real-iPhone gate in this skill is mandatory whenever the change could affect the shortcut, automation, setup handoff, or playlist write behavior.

## 0. Pin the exact test subject

1. Record the branch, commit SHA, and PR being tested.
2. Test the exact merge result or branch that will be shown to Nayeem. If the Worker, setup page, or shortcut implementation lives in another unmerged PR, test that branch or a local merge of it. Never test `main` and claim the prototype passed.
3. Record which surfaces exist in that revision:
   - Worker/API: `src/worker.mjs`, `src/extract.mjs`, `src/spotify.mjs`;
   - setup page: `src/page.mjs`;
   - shortcuts: `scripts/generate-shortcut-templates.mjs`, `src/shortcut-templates.mjs`;
   - assistant-managed skill: `skills/banger-setup/`.
4. If live installs are intentionally paused, preserve that state. Do not work around it by publishing unsigned or personally signed installers.

## 1. Run the automated baseline

From the repository root of the exact test subject:

```bash
set -e
npm ci
npm test
npm run build:shortcuts
git diff --exit-code -- src/shortcut-templates.mjs
```

Stop at the first failing command. Pass means the test suite passes and regenerated shortcut templates are deterministic; a clean generated-file diff never rescues a failed test run. If the revision has no Node/Worker implementation, say that this gate is not applicable instead of silently skipping it.

If `skills/banger-setup/` or `plugin.json` changed, also run:

```bash
python3 scripts/validate-assistant-skill.py
```

## 2. Black-box the Worker locally

When `src/worker.mjs` exists, start the exact revision locally:

```bash
npm run dev
```

Then probe it with `curl` or an equivalent HTTP client. Check response bodies, not only status codes:

1. `GET /api/health` returns `{ ok: true }` or the revision's documented healthy body.
2. `GET /api/config` exposes only booleans and non-secret configuration. It must not expose tokens, secrets, install keys, or signing material.
3. `POST /api/extract` with a typed song such as `Cut To The Feeling - Carly Rae Jepsen` returns at least one candidate and non-empty Apple query text.
4. `POST /api/extract` with ordinary non-music chat returns zero candidates or a clearly empty result.
5. `POST /api/add` without a bearer token returns `401`; it must not write or claim a write.
6. With no signed installer in KV, `GET /shortcut/spotify` and `GET /shortcut/apple` return the explicit unavailable response rather than an unsigned generated shortcut.
7. If signed installers are expected in the tested deployment, confirm the served bytes are signed shortcuts and are deployment-generic: no personal install token, setup key, cookie, or OAuth token embedded.

If the change affects the setup page, open the local page in a browser once and verify the first visible action matches the current install state. When signed shortcuts are unavailable or installs are paused, the page must not imply that installation is ready.

## 3. Inspect the shortcut contract statically

Regenerate or export the shortcuts, then inspect both the generator and the generated plist/XML. Do not treat XML presence as proof of behavior; trace what each output value means.

Required checks:

1. **Message text stays text.** The `WFMessageTrigger` path reads trigger output property `Content`; text/body/content branches are tried before image OCR; a text trigger or shared text is never routed into an image prompt or `extracttextfromimage`.
2. **Capture is narrow.** Trigger filters are limited to the intended music domains (`music.apple.com`, `itunes.apple.com`, `open.spotify.com`/`spotify.com`, `spotify.link`, or the current intentional equivalents). There is no broad every-message trigger.
3. **Automation shape is iOS 27-compatible.** The generated plist contains `WFMessageTrigger`, trigger `Property` `Message`, `Operator` `1`, `Values.Text` set to the filter, and minimum client version `5023` or newer.
4. **No personal secret is embedded.** The generic signed installer must not contain a personal `Banger Install Token`, setup key, OAuth token, cookie, or deployment owner's credential.
5. **Setup handoff terminates cleanly.** Storing `banger-setup:` content must not fall through into a normal song-add run in a way that produces a misleading add result.
6. **Spotify truthfulness.** The Spotify notification/output count comes from the Worker response, and the Worker marks a song `added` only after the playlist write succeeds. Duplicates and failed searches must not be counted as additions.
7. **Apple Music truthfulness.** In `buildApple` (or its successor), trace the first number in `banger-result:` and the notification text back to confirmed `Add to Playlist` successes. Extracted candidate count, search result count, or query count is not an add count. If an add action can fail or the playlist can be missing while the shortcut still says `Added`, `Finished adding`, or outputs the candidate count as adds, this gate fails.
8. **No false negative silence.** A no-match or failed run produces a visible failure/no-match result when the user initiated the run; unattended no-input exits may stay quiet.

A useful quick parse is:

```bash
python3 - <<'PY'
import json, plistlib, re
from pathlib import Path
text = Path('src/shortcut-templates.mjs').read_text()
match = re.search(r'export const SHORTCUT_TEMPLATES = (\{.*\});\s*$', text, re.S)
templates = json.loads(match.group(1))
for service, xml in templates.items():
    plist = plistlib.loads(xml.encode())
    triggers = plist.get('WFWorkflowTriggers', [])
    print(service, 'triggers=', len(triggers), 'inputs=', plist.get('WFWorkflowInputContentItemClasses'))
    assert triggers, f'{service}: missing message automation'
    assert any(t.get('WFTriggerIdentifier') == 'WFMessageTrigger' for t in triggers)
    assert '__BANGER_INSTALL_TOKEN__' not in xml
print('shortcut plist shape parseable')
PY
```

This parse is a smoke check only. The truthfulness and input-routing checks above still require reading the generator logic.

## 4. Run the real-iPhone gate when required

This gate is required for any change touching shortcut generation, trigger filters, input handling, setup handoff, notifications, result output, Apple Music writes, Spotify writes, or the install path. It must be done by a person holding a real iPhone. The agent may prepare exact steps and artifacts, but may not mark it passed without the person's observed results.

Before starting, the person needs the signed shortcut built from the exact revision under test, a test playlist, and a second device or sender that can text the iPhone. If the signed build is not available or installs are paused, record this gate as **blocked**, not passed.

Device script:

1. Install/open the exact signed build. Record iOS version, shortcut name, and build/commit. Open Banger's automation settings and turn its Automation switch on before testing; if it cannot be enabled, record the device gate as blocked rather than judging the shortcut's behavior.
2. Complete the target service's required setup before any write test: Spotify needs `Finish setup` and its install token; Apple Music needs the test playlist to exist. If setup itself changed, validate it here and record the result before continuing.
3. Send an ordinary non-music text. Expected: Banger does not run and no input, image, or permission prompt appears.
4. Send a text containing an Apple Music song link. Expected: the automation runs without asking for an image or manually choosing input; the completion state is truthful.
5. If Spotify capture, Spotify write behavior, or a shared trigger/filter changed, send a Spotify track link using each affected hostname form (`open.spotify.com`/`spotify.com` and `spotify.link` when either is in scope). A `spotify.link` change is not covered by an `open.spotify.com` test.
6. Open the target Apple Music or Spotify playlist and verify the actual track row for every positive music-link test. A notification, HTTP 200, shortcut completion, or `banger-result` output is not enough.
7. Send the same song again. Expected: duplicate handling matches the product contract and the playlist does not gain a second copy where duplicates are prohibited.
8. Force a failure appropriate to the service, such as a missing Apple Music playlist or a song with no high-confidence match. Expected: the shortcut must not say the song was added or emit an add count.
9. If screenshots/manual input changed, share a screenshot and paste copied text once; verify the same truthfulness rules.
10. If Spotify setup or the Spotify write path changed, verify the playlist exists and the test track appears exactly once.

Record pass/fail for each step, the exact wording of any prompt or notification, and before/after playlist evidence. If any step fails, the revision is not ready for Nayeem regardless of green automated tests.

## 5. Report the result

Report in this shape, keeping evidence links or command output nearby:

```text
Self-check for <branch/SHA>:
- Baseline: pass/fail/blocked — details
- Worker black-box: pass/fail/not applicable — details
- Shortcut static contract: pass/fail — details
- Real iPhone: pass/fail/blocked/not required — details
- Caught: <specific defects, or none>
- Verdict: ready / not ready / blocked before device gate
```

A failure is a successful self-check if it prevents bad work from reaching Nayeem. Do not convert a blocked or failed gate into a pass, and do not ask Nayeem to perform device verification as a favor when an earlier gate already failed.
