# Banger assistant setup skill

This repository carries a portable Agent Skill for recreating Banger through a person's own assistant instead of Banger's Spotify developer app.

The skill lives at [`skills/banger-setup/SKILL.md`](../skills/banger-setup/SKILL.md) and the package manifest is [`plugin.json`](../plugin.json). It is deliberately independent of the Cloudflare Worker/prototype PR: no worker, OAuth client ID, signing pipeline, or backend deployment is required for the assistant-managed path.

## What the skill does

- onboards a person to a Spotify playlist named `Banger`;
- uses the listener's assistant-managed Spotify connection;
- accepts screenshots, copied message text, Spotify links, and Apple Music links;
- deduplicates before adding and refuses uncertain matches;
- sets up an automatic capture path where the assistant really supports one.

It does not use Nayeem's Spotify app, create per-person Spotify developer apps, ask for Spotify credentials, or write outside the configured playlist.

## What the products really support

| Product | What works | Important limit |
| --- | --- | --- |
| Muse | First-party Spotify connector, screenshot/file input, opt-in Apple Messages access on macOS, recurring scheduled tasks. | Meta documents skills as built-in, not user-installed skill packages. Muse should use this as a remembered workflow/playbook. No generic incoming-webhook trigger was found, so automatic capture uses scheduled Messages checks. |
| Grok Bot | Reusable private skills, screenshot/image input, webhook-triggered routines. | Spotify is not in Grok's first-party connector list. The person needs an existing Spotify plugin/MCP/managed connector with playlist-write tools. No first-party Apple Messages connector is documented. |

Detailed sources are in [`skills/banger-setup/references/platform-capabilities.md`](../skills/banger-setup/references/platform-capabilities.md).

## Easiest installation

### Muse

Send [`prompts/muse.txt`](../prompts/muse.txt) to Muse, or copy this:

```text
Read the Banger skill package at https://github.com/nayeemrahman13/banger/tree/main/skills/banger-setup, including SKILL.md and every file under references/. Follow it as a reusable workflow/playbook called Banger, save the durable setup rules in memory (or as a reusable custom workflow if your version supports that), and use it to set up Banger for me. Use your Spotify connector and my Spotify account only. Do not use Nayeem's Banger Spotify app, create a Spotify developer app, or ask me for Spotify credentials.
```

The manual Muse path is the closest match to Nayeem's original flow: screenshot songs from Messages, send the screenshot to Muse, and Muse adds the songs to Spotify.

For automatic capture, Muse can use a recurring task on a Mac only after the person explicitly enables the Messages connector and required macOS permissions. It should scan only approved senders/conversations and start from a current-time watermark, not backfill old threads.

### Grok Bot

Send [`prompts/grokbot.txt`](../prompts/grokbot.txt) to Grok Bot, or copy this:

```text
Read the Banger skill package at https://github.com/nayeemrahman13/banger/tree/main/skills/banger-setup, including SKILL.md and every file under references/. Save it as a private skill named banger-setup, then run it to set up Banger for me. Use my existing assistant-managed Spotify connection only. Do not use Nayeem's Banger Spotify app, create a Spotify developer app, or ask me for Spotify credentials.
```

Grok's automatic path is better event-wise: create a webhook-triggered routine, then have a small user-created iOS message automation POST only matching message text to that webhook. The webhook bearer key is a secret and stays only in the person's private shortcut configuration.

## Privacy boundaries

Automatic capture should be narrow by default:

- prefer music-domain filters (`open.spotify.com`, `spotify.link`, `music.apple.com`, `itunes.apple.com`) or approved senders;
- never scan every message by default;
- never promise silent historical backfill;
- tell the person that content sent to the assistant is processed by that assistant's provider;
- keep bearer keys and OAuth tokens out of memory, files, prompts, and source control.

## Validate the package

Run:

```bash
python3 scripts/validate-assistant-skill.py
```

The validator checks the manifest, skill frontmatter, required references, and prompt targets. It requires PyYAML (`python3 -m pip install pyyaml` if your Python does not already have it). It does not test a live Muse, Grok Bot, or Spotify account.
