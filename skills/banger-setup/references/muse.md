# Muse setup path

Muse is the strongest fit when the person already uses Muse's Spotify connector or is willing to enable it. Meta's own documentation describes Muse skills as built-in, so do not claim this package is a formally installed custom skill. Use it as a reusable playbook, remember the durable setup, and rely on Muse's built-in Spotify, Messages, image/file, and scheduled-task capabilities.

## Baseline manual setup

1. Ask the person to connect Spotify in Muse (`Settings → Connectors`, or by asking Muse to connect Spotify).
2. Create or find a writable playlist named `Banger` using the Spotify connector. Make it private when Muse exposes visibility control; otherwise tell the person what visibility was created.
3. Test with one track and verify that the playlist contains it once.
4. Tell the person the manual flow: share or paste a screenshot, copied message, Spotify link, or Apple Music link into this chat, and Muse will add matching songs.
5. Save the workflow and playlist details in memory.

## Automatic Messages scanning on macOS

Offer this only when the person uses Muse on a Mac and explicitly wants it. Explain that Messages access is opt-in and may require Full Disk Access plus the Messages connector. Never present it as silent or automatic before those permissions are granted.

Ask for:

- approved conversations or senders;
- scan interval, recommending 15 minutes as a balance between latency and task usage;
- whether unattended adds may happen for high-confidence matches or every add needs approval.

Muse documents recurring scheduled tasks, but unattended connector actions still depend on the person's permission settings. Test the exact Messages read and Spotify write path before calling the automation complete.

Create a recurring scheduled task with self-contained instructions like this, customized to the person's choices:

```text
Run Banger capture every 15 minutes.
Read only new Apple Messages in these approved conversations/senders: [LIST]. Do not read unrelated threads.
Use the last-processed message watermark saved for this task. Process only messages after it, then update the watermark.
Extract direct Spotify track links, Apple Music song links, and clear song title/artist pairs. Ignore ordinary conversation.
For direct Spotify track links or URIs, add the linked track ID/URI exactly; do not replace it with a title-and-artist search. For other high-confidence songs, search Spotify first. In either case, check duplicates and add missing tracks only to the configured playlist: [PLAYLIST NAME/URL].
Do not remove, reorder, or modify any other Spotify data. Do not send messages to anyone.
Stay silent if nothing was added. Otherwise report only additions, duplicates, items needing review, and errors.
```

Store the watermark in durable memory or a task-specific note rather than in chat-only context. If the platform cannot persist the watermark reliably, say so and prefer manual capture.

## First run and test

- Set the watermark to the current time before enabling automation so old conversations are not backfilled.
- Ask the person to send or receive one new test music link in an approved conversation.
- Verify the resulting playlist write. Do not treat the mere fact that a scheduled task ran as success.

## Failure handling

- If Messages permission is missing, explain the exact macOS permission/connector that is missing and stop; do not work around it by scanning the screen or disk covertly.
- If Spotify approval is required for writes, ask the person to approve the narrow playlist action or adjust Muse permission settings themselves.
- If attachments/screenshots inside Messages are not accessible, use direct links/text for automatic capture and reserve screenshot OCR for manual shares.
