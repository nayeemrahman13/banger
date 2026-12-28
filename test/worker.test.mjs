import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import worker from '../src/worker.mjs';
import { encryptString, sha256Hex } from '../src/crypto.mjs';

function request(path, init = {}) {
  return new Request(`https://banger.test${path}`, init);
}

function postJson(path, body) {
  return request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

test('setup page and config render', async () => {
  const page = await worker.fetch(request('/'), {});
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /Songs from <em>texts<\/em>/);
  assert.ok(html.includes('^banger-result:(\\d+)'));
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1]);
  assert.equal(scripts.length, 2);
  for (const script of scripts) new vm.Script(script);
  const config = await worker.fetch(request('/api/config'), {});
  assert.equal(config.status, 200);
  assert.deepEqual(await config.json(), { spotifyClientIdConfigured: false, tokenSecretConfigured: false, storage: 'memory', signedShortcuts: { spotify: false, apple: false } });
  assert.ok(!html.includes('Demo mode'));
  assert.ok(!html.includes('manual setup'));
  assert.ok(!html.includes('OCR'));
  assert.ok(html.includes('function installReadyForShortcut()'));
  assert.ok(html.includes('!configurationReadyForTest()||!state.automationOn'));
  assert.ok(html.includes('Finish setup and turn on the Message automation before testing Banger.'));
});

test('signed shortcut route serves the signed installer from KV', async () => {
  const installer = new TextEncoder().encode('AEA1test').buffer;
  const env = { BANGER_KV: { async get(key, type) { return key === 'installer:spotify' && type === 'arrayBuffer' ? installer : null; } } };
  const response = await worker.fetch(request('/shortcut/spotify'), env);
  assert.equal(response.status, 200);
  const bytes = new Uint8Array(await response.arrayBuffer());
  assert.equal(String.fromCharCode(...bytes.slice(0, 4)), 'AEA1');
  assert.match(response.headers.get('content-disposition') || '', /Banger\.shortcut/);
});

test('signed shortcut route is explicit when no signed build exists', async () => {
  const response = await worker.fetch(request('/shortcut/spotify'), {});
  assert.equal(response.status, 404);
  assert.equal((await response.json()).error, 'signed_shortcut_unavailable');
});

test('extract endpoint returns candidates and Apple query text', async () => {
  const response = await worker.fetch(postJson('/api/extract', { text: 'Cut To The Feeling - Carly Rae Jepsen' }), {});
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.count > 0, true);
  assert.match(data.appleQueriesText, /Cut To The Feeling Carly Rae Jepsen/);
});

test('extract endpoint rejects non-object JSON as a client error', async () => {
  for (const body of ['null', '[]', '0', '"x"']) {
    const response = await worker.fetch(request('/api/extract', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
    }), {});
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error, 'text_required');
  }
});

test('Apple shortcut template carries extraction and Music actions', async () => {
  const { SHORTCUT_TEMPLATES } = await import('../src/shortcut-templates.mjs');
  const xml = SHORTCUT_TEMPLATES.apple;
  assert.match(xml, /__BANGER_API_URL__\/api\/extract/);
  assert.match(xml, /__BANGER_PLAYLIST_NAME__/);
  assert.match(xml, /is\.workflow\.actions\.searchitunes/);
  assert.match(xml, /No Apple Music match was found/);
});

test('shortcut templates embed iOS 27 message automations and stored setup', async () => {
  const { SHORTCUT_TEMPLATES } = await import('../src/shortcut-templates.mjs');
  const xml = SHORTCUT_TEMPLATES.spotify;
  assert.match(xml, /WFWorkflowTriggers/);
  assert.match(xml, /WFMessageTrigger/);
  assert.match(xml, /music\.apple\.com/);
  assert.ok(xml.includes('(^|[^A-Za-z0-9./-])'));
  assert.ok(xml.includes('(?:[A-Za-z0-9-]+\\.)'));
  assert.match(xml, /spotify\.com/);
  assert.match(xml, /WFMessageContains/);
  assert.doesNotMatch(xml, /ShowHeaders/);
  assert.match(xml, /<integer>5023<\/integer>/);
  assert.match(xml, /is\.workflow\.actions\.setstoredcontent/);
  assert.match(xml, /is\.workflow\.actions\.getstoredcontent/);
  assert.match(xml, /\^banger-setup:\[A-Za-z0-9_-\]\{20,128\}\$/);
  assert.match(xml, /is\.workflow\.actions\.output/);
  assert.match(xml, /banger-result:/);
  assert.doesNotMatch(xml, /Paste your Banger setup key/);
  assert.ok(!xml.includes('__BANGER_INSTALL_TOKEN__'));
  const appleXml = SHORTCUT_TEMPLATES.apple;
  assert.match(appleXml, /is\.workflow\.actions\.get\.playlist/);
  assert.match(appleXml, /is\.workflow\.actions\.count/);
  assert.match(appleXml, /Confirmed playlist additions/);
  const shortcutPattern = xml.match(/WFMatchTextPattern<\/key>\s*<string>([^<]+)/)?.[1];
  assert.ok(shortcutPattern);
  const shortcutRe = new RegExp(shortcutPattern, 'i');
  assert.ok(shortcutRe.test('look https://geo.itunes.apple.com/us/album/pink-pony-club/1675173434?i=1675173768'));
  assert.ok(shortcutRe.test('look https://music.apple.com/us/album/pink-pony-club/1675173434?i=1675173768'));
  assert.ok(shortcutRe.test('look https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC'));
  assert.ok(!shortcutRe.test('look https://evil.example/music.apple.com/us/album/x'));
  assert.ok(!shortcutRe.test('look https://notspotify.com/track/x'));
});

test('legacy unsigned shortcut generation endpoint is gone', async () => {
  const response = await worker.fetch(postJson('/api/shortcut', { service: 'spotify', installToken: 'bad-token' }), {});
  assert.equal(response.status, 404);
});

test('setup start explains missing Spotify client id', async () => {
  const response = await worker.fetch(postJson('/api/setup/start', { service: 'spotify', playlistName: 'Banger' }), {});
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, 'spotify_client_id_required');
});

test('setup start requires a browser nonce', async () => {
  const response = await worker.fetch(postJson('/api/setup/start', { service: 'spotify', playlistName: 'Banger', clientId: 'client-123' }), {});
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error, 'client_nonce_required');
});

test('production setup fails before OAuth when TOKEN_SECRET is missing', async () => {
  const response = await worker.fetch(postJson('/api/setup/start', {
    service: 'spotify',
    playlistName: 'Banger',
    clientId: 'client-123',
    clientNonce: 'nonce-12345678901234567890',
  }), { BANGER_KV: {}, REQUIRE_TOKEN_SECRET: 'true' });
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, 'token_secret_required');
});

test('Spotify OAuth cancellation renders a safe branded page', async () => {
  const response = await worker.fetch(request('/auth/spotify/callback?error=%3Cscript%3Ealert(1)%3C%2Fscript%3E'), {});
  assert.equal(response.status, 200);
  const body = await response.text();
  assert.ok(!body.includes('<script>alert'));
  assert.match(body, /Nothing was connected/);
  assert.match(body, /#f5f5f7/);
});

test('setup start and OAuth start create a Spotify authorize redirect', async () => {
  const start = await worker.fetch(postJson('/api/setup/start', { service: 'spotify', playlistName: 'Banger', clientId: 'client-123', clientNonce: 'nonce-12345678901234567890' }), {});
  assert.equal(start.status, 200);
  const { authUrl } = await start.json();
  const oauth = await worker.fetch(new Request(authUrl), {});
  assert.equal(oauth.status, 302);
  const location = oauth.headers.get('location');
  assert.match(location, /^https:\/\/accounts\.spotify\.com\/authorize\?/);
  assert.match(location, /client_id=client-123/);
  assert.match(location, /code_challenge_method=S256/);
});

test('mocked Spotify setup and add flow completes end to end', async () => {
  const backing = new Map();
  const env = {
    BANGER_KV: {
      async get(key, type) {
        const value = backing.get(key);
        if (value == null) return null;
        return type === 'json' ? JSON.parse(value) : value;
      },
      async put(key, value) { backing.set(key, value); },
      async delete(key) { backing.delete(key); },
    },
  };
  const realFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const value = String(url);
    calls.push([init.method || 'GET', value]);
    if (value === 'https://accounts.spotify.com/api/token') {
      const body = String(init.body || '');
      if (body.includes('grant_type=authorization_code')) {
        return Response.json({ access_token: 'access-1', refresh_token: 'refresh-1', expires_in: 3600 });
      }
      assert.match(body, /refresh_token=refresh-1/);
      return Response.json({ access_token: 'access-2', refresh_token: 'refresh-2', expires_in: 3600 });
    }
    if (value === 'https://api.spotify.com/v1/me') return Response.json({ id: 'user-1', display_name: 'Nayeem' });
    if (value.startsWith('https://api.spotify.com/v1/me/playlists') && (init.method || 'GET') === 'GET') return Response.json({ items: [] });
    if (value === 'https://api.spotify.com/v1/me/playlists' && init.method === 'POST') return Response.json({ id: 'playlist-1', name: 'Banger' });
    if (value.startsWith('https://api.spotify.com/v1/search?')) {
      return Response.json({ tracks: { items: [{ id: 'track-1', uri: 'spotify:track:track-1', name: 'Song One', artists: [{ name: 'Artist One' }], external_urls: { spotify: 'https://open.spotify.com/track/track-1' } }] } });
    }
    if (value.startsWith('https://music.apple.com/')) {
      const data = { data: [{ data: { sections: [{ items: [{ id: 'song-1', title: 'Song One', subtitle: 'Song · Artist One', itemKind: 'songs', contentDescriptor: { kind: 'song', identifiers: { storeAdamID: '1' }, url: 'https://music.apple.com/us/song/song-one/1' } }] }] } }] };
      return new Response(`<script type="application/json" id="serialized-server-data">${JSON.stringify(data)}</script>`, { status: 200 });
    }
    if (value.startsWith('https://api.spotify.com/v1/playlists/playlist-1/items') && (init.method || 'GET') === 'GET') return Response.json({ items: [] });
    if (value === 'https://api.spotify.com/v1/playlists/playlist-1/items' && init.method === 'POST') return Response.json({ snapshot_id: 'snapshot-1' });
    return new Response('unexpected fetch', { status: 500 });
  };

  try {
    const start = await worker.fetch(postJson('/api/setup/start', { service: 'spotify', playlistName: 'Banger', clientId: 'client-123', clientNonce: 'nonce-12345678901234567890' }), env);
    const { authUrl } = await start.json();
    const oauth = await worker.fetch(new Request(authUrl), env);
    const authorize = new URL(oauth.headers.get('location'));
    const state = authorize.searchParams.get('state');
    const callback = await worker.fetch(request(`/auth/spotify/callback?code=code-1&state=${encodeURIComponent(state)}`), env);
    assert.equal(callback.status, 302);
    const redirectUrl = new URL(callback.headers.get('location'));
    const setupId = redirectUrl.searchParams.get('setup');
    const fragment = new URLSearchParams(redirectUrl.hash.slice(1));
    const installToken = fragment.get('install');
    assert.ok(installToken);
    assert.equal(fragment.get('nonce'), 'nonce-12345678901234567890');
    const status = await worker.fetch(request(`/api/setup/status?id=${encodeURIComponent(setupId)}`), env);
    const setup = await status.json();
    assert.equal(setup.status, 'connected');
    assert.equal(setup.installToken, undefined);

    const add = await worker.fetch(request('/api/add', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${installToken}` },
      body: JSON.stringify({ text: 'Song One - Artist One' }),
    }), env);
    assert.equal(add.status, 200);
    const result = await add.json();
    assert.equal(result.added, 1);
    assert.equal(result.results[0].status, 'added');
    assert.ok(calls.some(([method, url]) => method === 'POST' && url === 'https://api.spotify.com/v1/playlists/playlist-1/items'));
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('Spotify duplicate detection reads the current item schema', async () => {
  const installToken = 'test-install-token-current-schema';
  globalThis.__BANGER_MEMORY_KV.set(`user:${await sha256Hex(installToken)}`, JSON.stringify({
    service: 'spotify',
    clientId: 'client-123',
    playlistId: 'playlist-1',
    playlistName: 'Banger',
    refreshTokenEncrypted: await encryptString('refresh-1', 'banger-local-development-secret'),
  }));
  const realFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const value = String(url);
    calls.push([init.method || 'GET', value]);
    if (value === 'https://accounts.spotify.com/api/token') return Response.json({ access_token: 'access-2', refresh_token: 'refresh-2', expires_in: 3600 });
    if (value.startsWith('https://api.spotify.com/v1/playlists/playlist-1/items') && (init.method || 'GET') === 'GET') {
      if (!new URL(value).searchParams.get('offset')) {
        return Response.json({ items: [], next: 'https://api.spotify.com/v1/playlists/playlist-1/items?offset=100&limit=100' });
      }
      return Response.json({ items: [{ item: { uri: 'spotify:track:existing', id: 'existing' } }], next: null });
    }
    if (value === 'https://api.spotify.com/v1/playlists/playlist-1/items' && init.method === 'POST') return Response.json({ snapshot_id: 'snapshot-1' });
    return new Response('unexpected fetch', { status: 500 });
  };
  try {
    const response = await worker.fetch(request('/api/add', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${installToken}` },
      body: JSON.stringify({ songs: [{ spotifyId: 'existing', title: 'Existing', artist: 'Artist' }] }),
    }), {});
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.duplicates, 1);
    assert.equal(result.added, 0);
    assert.ok(!calls.some(([method, url]) => method === 'POST' && url === 'https://api.spotify.com/v1/playlists/playlist-1/items'));
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('Spotify add performs only one user write after token rotation', async () => {
  const backing = new Map();
  const writes = new Map();
  const kv = {
    async get(key, type) {
      const value = backing.get(key);
      if (value == null) return null;
      return type === 'json' ? JSON.parse(value) : value;
    },
    async put(key, value) {
      const now = Date.now();
      if (writes.has(key) && now - writes.get(key) < 1000) throw new Error('KV write rate limit exceeded');
      writes.set(key, now);
      backing.set(key, String(value));
    },
    async delete(key) {
      backing.delete(key);
    },
  };
  const installToken = 'test-install-token-rate-limit';
  backing.set(`user:${await sha256Hex(installToken)}`, JSON.stringify({
    service: 'spotify',
    clientId: 'client-123',
    playlistId: 'playlist-1',
    playlistName: 'Banger',
    refreshTokenEncrypted: await encryptString('refresh-1', 'production-secret'),
  }));
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const value = String(url);
    if (value === 'https://accounts.spotify.com/api/token') return Response.json({ access_token: 'access-2', refresh_token: 'refresh-2', expires_in: 3600 });
    if (value.startsWith('https://api.spotify.com/v1/playlists/playlist-1/items') && (init.method || 'GET') === 'GET') return Response.json({ items: [], next: null });
    if (value === 'https://api.spotify.com/v1/playlists/playlist-1/items' && init.method === 'POST') return Response.json({ snapshot_id: 'snapshot-1' });
    return new Response('unexpected fetch', { status: 500 });
  };
  try {
    const response = await worker.fetch(request('/api/add', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${installToken}` },
      body: JSON.stringify({ songs: [{ spotifyId: 'new-song', title: 'New Song', artist: 'Artist' }] }),
    }), { BANGER_KV: kv, TOKEN_SECRET: 'production-secret' });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).added, 1);
  } finally {
    globalThis.fetch = realFetch;
  }
});
