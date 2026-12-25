const SPOTIFY_API = 'https://api.spotify.com/v1';
const SPOTIFY_ACCOUNTS = 'https://accounts.spotify.com';

export const SPOTIFY_SCOPES = [
  'playlist-read-private',
  'playlist-read-collaborative',
  'playlist-modify-private',
  'playlist-modify-public',
  'user-read-private',
].join(' ');

async function parseResponse(response) {
  if (response.status === 204) return null;
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }
  if (!response.ok) {
    const message = data?.error?.message || data?.error_description || data?.error || `spotify_http_${response.status}`;
    const error = new Error(message);
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data;
}

function formBody(fields) {
  return new URLSearchParams(Object.fromEntries(Object.entries(fields).filter(([, value]) => value != null))).toString();
}

export function spotifyAuthorizeUrl({ clientId, redirectUri, state, codeChallenge }) {
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: redirectUri,
    scope: SPOTIFY_SCOPES,
    state,
    code_challenge_method: 'S256',
    code_challenge: codeChallenge,
    show_dialog: 'false',
  });
  return `${SPOTIFY_ACCOUNTS}/authorize?${params}`;
}

export async function exchangeSpotifyCode({ clientId, redirectUri, code, codeVerifier, fetchImpl = fetch }) {
  const response = await fetchImpl(`${SPOTIFY_ACCOUNTS}/api/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: formBody({
      client_id: clientId,
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      code_verifier: codeVerifier,
    }),
  });
  return parseResponse(response);
}

export async function refreshSpotifyToken({ clientId, refreshToken, fetchImpl = fetch }) {
  const response = await fetchImpl(`${SPOTIFY_ACCOUNTS}/api/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: formBody({
      client_id: clientId,
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    }),
  });
  return parseResponse(response);
}

export async function spotifyRequest(path, accessToken, { method = 'GET', body, fetchImpl = fetch } = {}) {
  const response = await fetchImpl(`${SPOTIFY_API}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${accessToken}`,
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return parseResponse(response);
}

export async function getSpotifyProfile(accessToken, options) {
  return spotifyRequest('/me', accessToken, options);
}

export async function getSpotifyTrack(accessToken, trackId, options) {
  return spotifyRequest(`/tracks/${encodeURIComponent(trackId)}`, accessToken, options);
}

export async function listUserPlaylists(accessToken, options) {
  const items = [];
  let next = '/me/playlists?limit=50';
  for (let page = 0; page < 5 && next; page += 1) {
    const data = await spotifyRequest(next, accessToken, options);
    items.push(...(data?.items || []));
    next = data?.next ? data.next.replace(SPOTIFY_API, '') : null;
  }
  return items;
}

export async function ensurePlaylist(accessToken, playlistName, options, ownerId = '') {
  const wanted = (playlistName || 'Banger').trim() || 'Banger';
  const playlists = await listUserPlaylists(accessToken, options);
  const existing = playlists.find((playlist) => playlist.name?.toLowerCase() === wanted.toLowerCase()
    && (!ownerId || playlist.owner?.id === ownerId || playlist.collaborative));
  if (existing) return { playlist: existing, created: false };
  const playlist = await spotifyRequest('/me/playlists', accessToken, {
    ...options,
    method: 'POST',
    body: {
      name: wanted,
      public: false,
      collaborative: false,
      description: 'Songs captured by Banger.',
    },
  });
  return { playlist, created: true };
}

function normalize(value) {
  return String(value || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/['’‘`]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}

function scoreTrack(candidate, title, artist) {
  const wantedTitle = normalize(title);
  const wantedArtist = normalize(artist);
  const gotTitle = normalize(candidate?.name);
  const gotArtists = normalize((candidate?.artists || []).map((item) => item.name).join(' '));
  let score = 0;
  if (gotTitle === wantedTitle) score += 5;
  else if (gotTitle.includes(wantedTitle) || wantedTitle.includes(gotTitle)) score += 3;
  if (score === 0) return 0;
  if (!wantedArtist) score += 1;
  else if (gotArtists === wantedArtist) score += 5;
  else if (gotArtists.includes(wantedArtist) || wantedArtist.includes(gotArtists)) score += 3;
  return score;
}

export async function searchSpotifyTrack(accessToken, { title, artist }, options) {
  if (!title) return null;
  const strictQuery = `track:"${title.replace(/"/g, '')}"${artist ? ` artist:"${artist.replace(/"/g, '')}"` : ''}`;
  for (const q of [strictQuery, `${title} ${artist || ''}`.trim()]) {
    const data = await spotifyRequest(`/search?q=${encodeURIComponent(q)}&type=track&limit=5`, accessToken, options);
    const items = data?.tracks?.items || [];
    if (!items.length) continue;
    const best = items.map((item) => [scoreTrack(item, title, artist), item]).sort((a, b) => b[0] - a[0])[0];
    if (best && best[0] > 0) {
      return {
        spotifyId: best[1].id,
        uri: best[1].uri,
        title: best[1].name,
        artist: (best[1].artists || []).map((item) => item.name).join(', '),
        externalUrl: best[1].external_urls?.spotify,
        score: best[0],
      };
    }
  }
  return null;
}

export async function addTracksToPlaylist(accessToken, playlistId, uris, options) {
  return spotifyRequest(`/playlists/${encodeURIComponent(playlistId)}/items`, accessToken, {
    ...options,
    method: 'POST',
    body: { uris },
  });
}
