# Banger

Banger turns songs people text you into playlist additions. It accepts Spotify links, Apple Music links, copied message text, and screenshot OCR, then targets either Spotify or Apple Music.

The prototype is intentionally small:

- a dependency-free Cloudflare Worker API and setup page (`src/worker.mjs`);
- Spotify Authorization Code with PKCE, playlist creation/lookup, cross-service search, duplicate checks, and playlist insertion;
- Apple Music handling inside the Shortcut with Apple's built-in iTunes/Music actions, so no paid Apple Developer account is needed;
- generated Apple Shortcut templates (`scripts/generate-shortcut-templates.mjs`) built with `shortcutkit`;
- a setup page that explains the exact iOS automation setup and includes a live extraction demo.

## Important iOS constraints

Two platform constraints shape the product:

1. **Shortcuts cannot retroactively read a Messages conversation.** The closest native flow is a *When I receive a message* automation that passes each new message into Banger. Existing threads require copy/paste or a screenshot.
2. **Modern iOS imports signed shortcuts.** This repo generates unsigned, inspectable shortcut templates. They can be signed on a Mac signed into iCloud with `shortcuts sign --mode anyone`; otherwise use the setup page's manual recipe. Signing requires iCloud and cannot be done by the Cloudflare Worker.

## Architecture

```text
Message automation / share sheet / clipboard / screenshot
        │
        ▼
Apple Shortcut (OCR + text normalization)
        │ POST text
        ▼
Cloudflare Worker
  ├─ extracts Spotify/Apple Music links
  ├─ resolves public metadata
  ├─ infers title/artist candidates from OCR/text
  ├─ Spotify path: refreshes user token, searches, deduplicates, adds
  └─ Apple path: returns canonical title/artist queries
        │
        ▼
Spotify playlist or Apple Music shortcut actions
```

Apple Music writes stay on-device because Apple Music API user writes require an Apple Developer Program MusicKit key. The Shortcut's `Find iTunes Store Items` and `Add to Playlist` actions avoid that requirement.

## Run locally

```bash
npm install
npm test
npm run dev
```

Open http://127.0.0.1:8787/.

Without a KV namespace the worker uses in-memory storage, which is fine for basic local extraction but not durable Spotify installs.

## Cloudflare deployment

Banger fits the Cloudflare free tier: one Worker, one small KV namespace, no database, no paid compute.

1. Install dependencies and authenticate Wrangler.

   ```bash
   npm install
   npx wrangler login    # or use CLOUDFLARE_API_TOKEN
   ```

2. Create production and preview KV namespaces.

   ```bash
   npx wrangler kv namespace create BANGER_KV
   npx wrangler kv namespace create BANGER_KV --preview
   ```

3. Put the returned IDs in `wrangler.jsonc` under the matching environment: production in `env.production.kv_namespaces[0].id`, preview in `env.dev.kv_namespaces[0].id`. Do not use the IDs committed for Nayeem's deployment in another Cloudflare account.

4. Create the token encryption secret for the production environment. Use a random value of at least 32 bytes.

   ```bash
   openssl rand -base64 48 | npx wrangler secret put TOKEN_SECRET --env production
   ```

5. Create a Spotify application at https://developer.spotify.com/dashboard:

   - redirect URI: `https://<your-worker>.workers.dev/auth/spotify/callback`
   - no client secret is needed because Banger uses PKCE
   - copy the client id

   Spotify Development Mode is limited to 5 authorized users per client ID, requires Premium, and allows one client ID per developer. That is enough for the current personal prototype, not a public launch.

6. Configure the public Spotify client ID for production. It is not a secret, so `vars` is the clearest option; using Wrangler secrets also works.

   ```bash
   npx wrangler secret put SPOTIFY_CLIENT_ID --env production
   ```

7. Deploy production.

   ```bash
   npm run deploy
   ```

8. Open `https://<your-worker>.workers.dev/` on the iPhone and follow setup.

## Using it

### Best invisible flow: new incoming texts

1. Install/build the Banger shortcut.
2. In Shortcuts, create an automation with trigger **When I receive a message**.
3. Pick a sender or use **Message Contains** with `spotify.com`, `music.apple.com`, or a broad matcher.
4. Select **Run Immediately**.
5. Run the Banger shortcut with **Shortcut Input → Content**.

This handles new incoming texts in the background. It cannot scan texts received before the automation existed.

### Existing threads

- Copy the relevant messages and run Banger; with no input it reads the clipboard.
- Or share a screenshot to Banger; the shortcut OCRs it before calling the Worker.

### Spotify destination

One Spotify sign-in creates or finds the chosen playlist and stores an encrypted refresh token in KV. The generated shortcut carries only a random install token. Each run can add songs without opening Spotify.

### Apple Music destination

No Apple sign-in or developer account is used. The Worker canonicalizes title/artist pairs, then the Shortcut searches Apple's catalog locally and adds the first match to the chosen playlist. Create the playlist in Music first.

## API

- `POST /api/extract` — `{ text }` → song candidates plus `appleQueriesText`.
- `POST /api/setup/start` — begin Spotify setup; returns an OAuth start URL.
- `GET /auth/spotify/callback` — completes PKCE OAuth, creates/finds playlist, stores encrypted refresh token.
- `POST /api/add` — Bearer install token + `{ text }`; extracts, resolves, deduplicates, and adds to Spotify.
- `POST /api/shortcut` — returns a personalized unsigned `.shortcut` XML plist.
- `GET /api/me` — non-secret install metadata.
- `GET /api/health`, `GET /api/config` — operational status.

## Development

```bash
npm test                    # regenerate shortcut templates and run Node tests
npm run build:shortcuts     # regenerate src/shortcut-templates.mjs
```

Do not commit real API keys, OAuth tokens, or a signed shortcut containing an install token.

## Design space

See [docs/design-space.md](docs/design-space.md) for the easier-flow analysis and product tradeoffs.
