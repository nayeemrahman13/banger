# Banger

Banger turns songs people text you into playlist additions. It accepts Spotify links, Apple Music links, copied message text, and screenshot OCR, then targets either Spotify or Apple Music.

The prototype is intentionally small:

- a dependency-free Cloudflare Worker API and setup page (`src/worker.mjs`);
- Spotify Authorization Code with PKCE, playlist creation/lookup, cross-service search, duplicate checks, and playlist insertion;
- Apple Music handling inside the Shortcut with Apple's built-in iTunes/Music actions, so no paid Apple Developer account is needed;
- generated Apple Shortcut templates (`scripts/generate-shortcut-templates.mjs`) built with `shortcutkit`;
- a guided iOS 27 setup page that reveals one service-specific step at a time and passes setup into the shortcut without copy/paste.

## Important iOS constraints

Three platform constraints shape the product:

1. **Shortcuts cannot retroactively read a Messages conversation.** On iOS 27, Banger ships its *When I receive a message* automation inside the signed shortcut, pre-filtered for Apple Music and Spotify links. It only sees new messages; existing threads require copy/paste or a screenshot.
2. **Shared automations arrive switched off.** Apple requires the listener to open Banger and turn on its Automation switch on each device. Nobody should build an automation, choose a Message variable, or type a filter.
3. **Modern iOS imports signed shortcuts.** A clean macOS 26.6.2 VM verified that both `people-who-know-me` and `anyone` signing require an iCloud sign-in, and that unsigned files are refused. A Cloudflare Worker therefore cannot produce installable shortcuts by itself. The distribution path is to sign the two generic shortcuts once on an iCloud-signed-in Mac and serve those deployment-specific, token-free builds from that deployment's KV namespace.

## Architecture

```text
Embedded iOS 27 message automation / share sheet / clipboard / screenshot
        │
        ▼
Apple Shortcut (message text, OCR + text normalization)
        │ POST text
        ▼
Cloudflare Worker
  ├─ extracts Spotify/Apple Music links
  ├─ resolves Apple metadata and Spotify tracks through approved API paths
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

7. Build the generic unsigned shortcuts, sign them once on a Mac signed into iCloud, then upload the signed builds to that deployment's KV namespace. Do not sign a file containing any personal install token or setup key.

   ```bash
   npm run build:shortcuts
   BANGER_API_URL=https://<your-worker>.workers.dev node scripts/export-shortcuts-for-signing.mjs
   # copy dist/signing/*.shortcut to the Mac, then on that Mac:
   plutil -convert binary1 "Banger for Spotify.shortcut"
   plutil -convert binary1 "Banger for Apple Music.shortcut"
   shortcuts sign -m anyone -i "Banger for Spotify.shortcut" -o "Banger for Spotify signed.shortcut"
   shortcuts sign -m anyone -i "Banger for Apple Music.shortcut" -o "Banger for Apple Music signed.shortcut"
   # copy the signed files back, then upload them to this deployment:
   npx wrangler kv key put installer:spotify --path "Banger for Spotify signed.shortcut" --binding BANGER_KV --env production --remote
   npx wrangler kv key put installer:apple --path "Banger for Apple Music signed.shortcut" --binding BANGER_KV --env production --remote
   ```

   Neither installer has a personal token or setup key embedded. Spotify setup is handed to the shortcut through an Apple-documented `shortcuts://` URL and stored in shortcut-scoped iOS 27 Stored Content. If canonical iCloud sharing links are created instead, configure `SPOTIFY_SHORTCUT_URL` and `APPLE_SHORTCUT_URL` and Banger will send installers there.

8. Deploy production.

   ```bash
   npm run deploy
   ```

9. Open `https://<your-worker>.workers.dev/` on the iPhone and follow setup.

## Using it

### Best invisible flow: new incoming texts on iOS 27

1. Choose Spotify or Apple Music on the setup page.
2. Add the signed Banger shortcut.
3. Spotify only: connect Spotify, then tap **Finish setup** so the page hands the install key to Banger. Nothing is copied or pasted.
4. Open Banger and turn on its prebuilt **Automation** switch. Keep **Confirm Before Run** off.
5. Run the test song and choose **Always Allow** when iOS asks permission.

The embedded automation catches new Apple Music and Spotify song links from anyone who texts the listener. Ordinary texts without those links do not contact Banger's server. When a link is present, that message text is sent to the Worker to identify the song.

This handles new incoming texts in the background. It cannot scan texts received before the automation was switched on, and Apple requires the switch on each device.

### Existing threads

- Copy the relevant messages and run Banger; with no input it reads the clipboard.
- Or share a screenshot to Banger; the shortcut OCRs it before calling the Worker.

### Spotify destination

One Spotify sign-in creates or finds the Banger playlist and stores an encrypted refresh token in KV. The device receives only a random install key through the setup handoff. Each run can add songs without opening Spotify.

### Apple Music destination

No Apple sign-in or developer account is used. The Worker canonicalizes title/artist pairs, then the Shortcut searches Apple's catalog locally and adds the first match to the chosen playlist. Create the playlist in Music first.

Spotify's platform policy effective January 7, 2027 says not to build an app that transfers Spotify data to another service, except for a user's personal data or metadata of the user's own playlists. A bare Spotify link texted by a friend is neither. Banger therefore treats bare Spotify links as restricted for Apple Music instead of scraping or using Spotify metadata to move them. Apple Music links, typed song details in the message, screenshots, and text shared intentionally can still match Apple's catalog. Spotify links to a Spotify playlist remain the supported direction.

## API

- `POST /api/extract` — `{ text }` → song candidates plus `appleQueriesText`.
- `POST /api/setup/start` — begin Spotify setup; returns an OAuth start URL.
- `GET /auth/spotify/callback` — completes PKCE OAuth, creates/finds playlist, stores encrypted refresh token.
- `POST /api/add` — Bearer install token + `{ text }`; extracts, resolves, deduplicates, and adds to Spotify.
- `GET /shortcut/spotify`, `GET /shortcut/apple` — serve the generic signed installers when present.
- `GET /api/me` — non-secret install metadata.
- `GET /api/health`, `GET /api/config` — operational status.

## Development

```bash
npm test                    # regenerate shortcut templates and run Node tests
npm run build:shortcuts     # regenerate src/shortcut-templates.mjs
```

Do not commit real API keys, OAuth tokens, a signed shortcut containing an install token, or a signed installer targeted at someone else's deployment. The legacy unsigned personalization endpoint is intentionally absent; ship only the token-free signed installers.

## Design space

See [docs/design-space.md](docs/design-space.md) for the easier-flow analysis and product tradeoffs.
