import { extractSongs } from './extract.mjs';
import { renderSetupPage } from './page.mjs';
import { SHORTCUT_TEMPLATES } from './shortcut-templates.mjs';
import { decryptString, encryptString, pkceChallenge, randomToken, sha256Hex } from './crypto.mjs';
import {
  ensurePlaylist,
  exchangeSpotifyCode,
  getSpotifyProfile,
  refreshSpotifyToken,
  searchSpotifyTrack,
  addTracksToPlaylist,
  spotifyAuthorizeUrl,
  spotifyRequest,
} from './spotify.mjs';

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8' };

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...JSON_HEADERS,
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'content-type,authorization',
      'access-control-allow-methods': 'GET,POST,OPTIONS',
      ...headers,
    },
  });
}

function html(body, status = 200) {
  return new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8' } });
}

function error(message, status = 400, extra = {}) {
  return json({ error: message, ...extra }, status);
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return {};
  }
}

function memoryKv() {
  if (!globalThis.__BANGER_MEMORY_KV) globalThis.__BANGER_MEMORY_KV = new Map();
  const map = globalThis.__BANGER_MEMORY_KV;
  return {
    async get(key, type) {
      const value = map.get(key);
      if (value == null) return null;
      if (type === 'json') return JSON.parse(value);
      return value;
    },
    async put(key, value) {
      map.set(key, typeof value === 'string' ? value : JSON.stringify(value));
    },
    async delete(key) {
      map.delete(key);
    },
  };
}

function kv(env) {
  return env.BANGER_KV || memoryKv();
}

function tokenSecret(env) {
  const secret = env.TOKEN_SECRET || env.BANGER_TOKEN_SECRET;
  if (secret) return secret;
  if (env.BANGER_KV) {
    if (env.REQUIRE_TOKEN_SECRET === 'true') throw new Error('TOKEN_SECRET must be configured before storing Spotify tokens');
    if (!globalThis.__BANGER_EPHEMERAL_TOKEN_SECRET) globalThis.__BANGER_EPHEMERAL_TOKEN_SECRET = randomToken(48);
    return globalThis.__BANGER_EPHEMERAL_TOKEN_SECRET;
  }
  return 'banger-local-development-secret';
}

function configuredSpotifyClientId(env) {
  return env.SPOTIFY_CLIENT_ID || '';
}

function xmlEscape(value) {
  return String(value ?? '').replace(/[&<>'"]/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    "'": '&apos;',
    '"': '&quot;',
  }[char]));
}

function playlistNameFrom(body) {
  return String(body.playlistName || 'Banger').replace(/[\r\n]+/g, ' ').trim().slice(0, 80) || 'Banger';
}

function setupKey(id) {
  return `setup:${id}`;
}

function setupResultKey(id) {
  return `setup-result:${id}`;
}

async function saveSetup(env, setup) {
  await kv(env).put(setupKey(setup.id), JSON.stringify(setup), { expirationTtl: 15 * 60 });
}

async function loadSetup(env, id) {
  if (!id || !/^[-A-Za-z0-9_]{10,100}$/.test(id)) return null;
  return kv(env).get(setupKey(id), 'json');
}

async function saveSetupResult(env, id, result) {
  await kv(env).put(setupResultKey(id), JSON.stringify(result), { expirationTtl: 15 * 60 });
}

async function loadSetupResult(env, id) {
  if (!id || !/^[-A-Za-z0-9_]{10,100}$/.test(id)) return null;
  return kv(env).get(setupResultKey(id), 'json');
}

async function putUser(env, installToken, record) {
  const key = `user:${await sha256Hex(installToken)}`;
  await kv(env).put(key, JSON.stringify(record));
}

async function getUser(env, installToken) {
  if (!installToken || installToken.length < 20) return null;
  return kv(env).get(`user:${await sha256Hex(installToken)}`, 'json');
}

async function decryptRefreshToken(env, user) {
  if (!user?.refreshTokenEncrypted) return null;
  try {
    return await decryptString(user.refreshTokenEncrypted, tokenSecret(env));
  } catch {
    return null;
  }
}

function setupPageUrl(origin, setupId, installToken = '', clientNonce = '') {
  const fragment = new URLSearchParams();
  if (installToken) fragment.set('install', installToken);
  if (clientNonce) fragment.set('nonce', clientNonce);
  const suffix = fragment.size ? `#${fragment}` : '';
  return `${origin}/?setup=${encodeURIComponent(setupId)}${suffix}`;
}

function renderOAuthResult(title, message, ok = false) {
  return html(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#f5f5f7"><title>${xmlEscape(title)}</title><body style="font-family:-apple-system,BlinkMacSystemFont,system-ui;background:#f5f5f7;color:#1d1d1f;display:grid;place-items:center;min-height:100vh;margin:0"><main style="max-width:520px;margin:16px;padding:28px;background:white;border:1px solid rgba(0,0,0,.09);border-radius:24px;box-shadow:0 16px 40px rgba(0,0,0,.045)"><h1 style="letter-spacing:-.025em">${xmlEscape(title)}</h1><p style="color:${ok ? '#008a45' : '#6e6e73'};line-height:1.45">${xmlEscape(message)}</p><p><a style="color:#0071e3;font-weight:650;text-decoration:none" href="/">Back to Banger</a></p></main>`);
}

async function handleSetupStart(request, env, origin) {
  const body = await readJson(request);
  const service = body.service === 'apple' ? 'apple' : 'spotify';
  if (service !== 'spotify') return error('Apple Music setup does not need OAuth', 400);
  const clientId = String(body.clientId || configuredSpotifyClientId(env) || '').trim();
  if (!clientId) {
    return error('spotify_client_id_required', 503, {
      detail: 'Set SPOTIFY_CLIENT_ID on the Worker or paste a Spotify app client ID in setup.',
    });
  }
  const clientNonce = String(body.clientNonce || '');
  if (!/^[A-Za-z0-9_-]{20,128}$/.test(clientNonce)) return error('client_nonce_required', 400);
  try {
    tokenSecret(env);
  } catch {
    return error('token_secret_required', 503, { detail: 'Set TOKEN_SECRET before connecting Spotify.' });
  }
  const setup = {
    id: randomToken(18),
    service,
    playlistName: playlistNameFrom(body),
    clientId,
    clientNonce,
    status: 'pending',
    createdAt: new Date().toISOString(),
  };
  await saveSetup(env, setup);
  return json({ setupId: setup.id, authUrl: `${origin}/auth/spotify/start?setup=${encodeURIComponent(setup.id)}` });
}

async function handleSpotifyStart(url, env, origin) {
  const setup = await loadSetup(env, url.searchParams.get('setup'));
  if (!setup) return renderOAuthResult('Setup expired', 'Start setup again from Banger.');
  const pkceVerifier = randomToken(48);
  const oauthState = randomToken(24);
  await kv(env).put(`spotify-state:${oauthState}`, JSON.stringify({
    setupId: setup.id,
    pkceVerifier,
    createdAt: new Date().toISOString(),
  }), { expirationTtl: 15 * 60 });
  const redirectUri = `${origin}/auth/spotify/callback`;
  const authUrl = spotifyAuthorizeUrl({
    clientId: setup.clientId,
    redirectUri,
    state: oauthState,
    codeChallenge: await pkceChallenge(pkceVerifier),
  });
  return Response.redirect(authUrl, 302);
}

async function handleSpotifyCallback(url, env, origin) {
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const oauthError = url.searchParams.get('error');
  if (oauthError) return renderOAuthResult('Spotify sign-in cancelled', 'Nothing was connected. Go back to Banger whenever you want to try again.');
  if (!code || !state) return renderOAuthResult('Spotify sign-in failed', 'Missing authorization code or state.');

  const oauth = await kv(env).get(`spotify-state:${state}`, 'json');
  const setup = oauth?.setupId ? await loadSetup(env, oauth.setupId) : null;
  if (!setup || !oauth?.pkceVerifier) {
    return renderOAuthResult('Spotify sign-in failed', 'The OAuth state did not match a pending setup. Try again.');
  }
  await kv(env).delete(`spotify-state:${state}`);
  try {
    const redirectUri = `${origin}/auth/spotify/callback`;
    const tokens = await exchangeSpotifyCode({
      clientId: setup.clientId,
      redirectUri,
      code,
      codeVerifier: oauth.pkceVerifier,
    });
    if (!tokens.refresh_token) throw new Error('Spotify did not return a refresh token. Revoke Banger in Spotify apps and try again.');
    const profile = await getSpotifyProfile(tokens.access_token);
    const ensured = await ensurePlaylist(tokens.access_token, setup.playlistName, undefined, profile.id);
    const installToken = randomToken(36);
    const user = {
      version: 1,
      service: 'spotify',
      clientId: setup.clientId,
      spotifyUserId: profile.id,
      displayName: profile.display_name || profile.id,
      playlistId: ensured.playlist.id,
      playlistName: ensured.playlist.name || setup.playlistName,
      refreshTokenEncrypted: await encryptString(tokens.refresh_token, tokenSecret(env)),
      createdAt: new Date().toISOString(),
    };
    await putUser(env, installToken, user);
    await saveSetupResult(env, setup.id, {
      status: 'connected',
      playlistId: user.playlistId,
      playlistName: user.playlistName,
      createdAt: new Date().toISOString(),
    });
    return Response.redirect(setupPageUrl(origin, setup.id, installToken, setup.clientNonce), 302);
  } catch (err) {
    await saveSetupResult(env, setup.id, {
      status: 'error',
      errorMessage: err.message || 'spotify_setup_failed',
      createdAt: new Date().toISOString(),
    });
    return renderOAuthResult('Spotify setup failed', err.message || 'spotify_setup_failed');
  }
}

async function handleSetupStatus(url, env) {
  const id = url.searchParams.get('id');
  const setup = await loadSetup(env, id);
  if (!setup) return error('setup_not_found', 404);
  const result = await loadSetupResult(env, id);
  return json({
    status: result?.status || 'pending',
    playlistName: result?.playlistName || setup.playlistName,
    playlistId: result?.playlistId,
    error: result?.errorMessage,
  });
}

async function handleExtract(request) {
  const body = await readJson(request);
  const text = String(body.text || '');
  if (!text.trim()) return error('text_required');
  if (text.length > 200_000) return error('text_too_large', 413);
  const result = await extractSongs(text, { country: body.country || 'US' });
  const queries = result.appleQueries.filter(Boolean);
  return json({
    ...result,
    appleQueriesText: queries.join('\n'),
    count: result.songs.length,
    summary: result.songs.length ? `Found ${result.songs.length} song${result.songs.length === 1 ? '' : 's'}.` : 'No songs found.',
  });
}

function bearerToken(request) {
  const header = request.headers.get('authorization') || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || '';
}

async function refreshUserAccessToken(env, user, installToken) {
  const refreshToken = await decryptRefreshToken(env, user);
  if (!refreshToken) throw new Error('stored_spotify_token_unavailable');
  const tokens = await refreshSpotifyToken({ clientId: user.clientId, refreshToken });
  if (tokens.refresh_token && tokens.refresh_token !== refreshToken) {
    user.refreshTokenEncrypted = await encryptString(tokens.refresh_token, tokenSecret(env));
    await kv(env).put(`user:${await sha256Hex(installToken)}`, JSON.stringify(user));
  }
  return { user, accessToken: tokens.access_token };
}

async function existingPlaylistUris(accessToken, playlistId) {
  const uris = new Set();
  try {
    let nextPath = `/playlists/${encodeURIComponent(playlistId)}/items?limit=100&fields=items(track(uri,id),item(uri,id)),next`;
    for (let page = 0; page < 20 && nextPath; page += 1) {
      const data = await spotifyRequest(nextPath, accessToken);
      for (const entry of data?.items || []) {
        const item = entry?.item || entry?.track;
        if (item?.uri) uris.add(item.uri);
        if (item?.id) uris.add(`spotify:track:${item.id}`);
      }
      nextPath = data?.next ? data.next.replace('https://api.spotify.com/v1', '') : null;
    }
  } catch {
    // Duplicate prevention is best-effort; adding should still proceed.
  }
  return uris;
}

async function handleAdd(request, env) {
  const installToken = bearerToken(request);
  let user = await getUser(env, installToken);
  if (!user) return error('invalid_install_token', 401);
  const body = await readJson(request);
  const text = String(body.text || '');
  if (!text.trim() && !Array.isArray(body.songs)) return error('text_or_songs_required');
  if (text.length > 200_000) return error('text_too_large', 413);

  const extracted = Array.isArray(body.songs) ? { songs: body.songs } : await extractSongs(text);
  const songs = extracted.songs || [];
  if (!songs.length) return json({ added: 0, skipped: 0, notFound: 0, results: [], summary: 'No songs found.' });

  try {
    const refreshed = await refreshUserAccessToken(env, user, installToken);
    user = refreshed.user;
    const accessToken = refreshed.accessToken;
    const existing = await existingPlaylistUris(accessToken, user.playlistId);
    const batch = new Set();
    const uris = [];
    const results = [];

    for (const song of songs.slice(0, 20)) {
      let match = null;
      if (song.spotifyId) {
        match = {
          spotifyId: song.spotifyId,
          uri: `spotify:track:${song.spotifyId}`,
          title: song.title,
          artist: song.artist,
        };
      } else if (song.title) {
        match = await searchSpotifyTrack(accessToken, song);
      }
      if (!match?.uri) {
        results.push({ title: song.title || 'Unknown', artist: song.artist || '', status: 'not_found' });
        continue;
      }
      if (existing.has(match.uri) || batch.has(match.uri)) {
        results.push({ title: match.title || song.title, artist: match.artist || song.artist, status: 'duplicate', uri: match.uri });
        continue;
      }
      batch.add(match.uri);
      uris.push(match.uri);
      results.push({ title: match.title || song.title, artist: match.artist || song.artist, status: 'queued', uri: match.uri });
    }

    if (uris.length) {
      await addTracksToPlaylist(accessToken, user.playlistId, uris);
      for (const result of results) if (result.status === 'queued') result.status = 'added';
    }
    const added = results.filter((item) => item.status === 'added').length;
    const duplicates = results.filter((item) => item.status === 'duplicate').length;
    const notFound = results.filter((item) => item.status === 'not_found').length;
    const parts = [];
    if (added) parts.push(`Added ${added} song${added === 1 ? '' : 's'} to ${user.playlistName}`);
    if (duplicates) parts.push(`${duplicates} duplicate${duplicates === 1 ? '' : 's'} skipped`);
    if (notFound) parts.push(`${notFound} not found`);
    return json({
      added,
      duplicates,
      notFound,
      results,
      playlistName: user.playlistName,
      playlistId: user.playlistId,
      summary: parts.length ? `${parts.join('; ')}.` : 'No songs could be added.',
    });
  } catch (err) {
    return error('spotify_add_failed', 502, { detail: err.message || String(err) });
  }
}

async function handleShortcut(request, env, origin) {
  const body = await readJson(request);
  const service = body.service === 'apple' ? 'apple' : 'spotify';
  const playlistName = playlistNameFrom(body);
  let installToken = String(body.installToken || '').trim();
  if (service === 'spotify') {
    const user = await getUser(env, installToken);
    if (!user) return error('connect_spotify_first', 401);
    installToken = installToken.replace(/[^\w-]/g, '');
  }
  const template = SHORTCUT_TEMPLATES[service];
  const xml = template
    .replaceAll('__BANGER_API_URL__', xmlEscape(origin))
    .replaceAll('__BANGER_INSTALL_TOKEN__', xmlEscape(installToken))
    .replaceAll('__BANGER_PLAYLIST_NAME__', xmlEscape(playlistName));
  const filename = 'Banger.shortcut';
  return new Response(xml, {
    headers: {
      'content-type': 'application/octet-stream',
      'content-disposition': `attachment; filename="${filename}"`,
      'cache-control': 'no-store',
    },
  });
}

async function signedShortcutData(service, env) {
  if (!env.BANGER_KV?.get) return null;
  return env.BANGER_KV.get(`installer:${service}`, 'arrayBuffer');
}

function signedShortcutUrl(service, env) {
  return service === 'spotify' ? env.SPOTIFY_SHORTCUT_URL || '' : env.APPLE_SHORTCUT_URL || '';
}

async function hasSignedShortcut(service, env) {
  if (signedShortcutUrl(service, env)) return true;
  if (!env.BANGER_KV?.get) return false;
  try {
    return Boolean(await env.BANGER_KV.get(`installer:${service}`));
  } catch {
    return false;
  }
}

async function handleSignedShortcut(service, env) {
  const externalUrl = signedShortcutUrl(service, env);
  if (externalUrl) return Response.redirect(externalUrl, 302);
  const bytes = await signedShortcutData(service, env);
  if (!bytes) return error('signed_shortcut_unavailable', 404);
  const filename = 'Banger.shortcut';
  return new Response(bytes, {
    headers: {
      'content-type': 'application/octet-stream',
      'content-disposition': `attachment; filename="${filename}"`,
      'cache-control': 'public, max-age=300',
    },
  });
}

async function handleMe(request, env) {
  const user = await getUser(env, bearerToken(request));
  if (!user) return error('invalid_install_token', 401);
  return json({
    service: user.service,
    displayName: user.displayName,
    playlistName: user.playlistName,
    playlistId: user.playlistId,
    createdAt: user.createdAt,
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = url.origin;
    if (request.method === 'OPTIONS') return json({});
    try {
      if (request.method === 'GET' && (url.pathname === '/' || url.pathname === '/setup')) return html(renderSetupPage(origin));
      if (request.method === 'GET' && url.pathname === '/api/health') return json({ ok: true, service: 'banger' });
      if (request.method === 'GET' && url.pathname === '/shortcut/spotify') return handleSignedShortcut('spotify', env);
      if (request.method === 'GET' && url.pathname === '/shortcut/apple') return handleSignedShortcut('apple', env);
      if (request.method === 'GET' && url.pathname === '/api/config') return json({ spotifyClientIdConfigured: Boolean(configuredSpotifyClientId(env)), tokenSecretConfigured: Boolean(env.TOKEN_SECRET || env.BANGER_TOKEN_SECRET), storage: env.BANGER_KV ? 'kv' : 'memory', signedShortcuts: { spotify: await hasSignedShortcut('spotify', env), apple: await hasSignedShortcut('apple', env) } });
      if (request.method === 'POST' && url.pathname === '/api/extract') return handleExtract(request);
      if (request.method === 'POST' && url.pathname === '/api/add') return handleAdd(request, env);
      if (request.method === 'POST' && url.pathname === '/api/setup/start') return handleSetupStart(request, env, origin);
      if (request.method === 'GET' && url.pathname === '/api/setup/status') return handleSetupStatus(url, env);
      if (request.method === 'GET' && url.pathname === '/auth/spotify/start') return handleSpotifyStart(url, env, origin);
      if (request.method === 'GET' && url.pathname === '/auth/spotify/callback') return handleSpotifyCallback(url, env, origin);
      if (request.method === 'POST' && url.pathname === '/api/shortcut') return handleShortcut(request, env, origin);
      if (request.method === 'GET' && url.pathname === '/api/me') return handleMe(request, env);
      return error('not_found', 404);
    } catch (err) {
      return error('internal_error', 500, { detail: err.message || String(err) });
    }
  },
};

