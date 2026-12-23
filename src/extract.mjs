const URL_RE = /https?:\/\/[^\s<>"'()\]]+/gi;
const SPOTIFY_TRACK_RE = /(?:open\.spotify\.com\/(?:[a-z-]+\/)?track\/|spotify:track:)([A-Za-z0-9]+)/i;
function isAppleMusicHost(host) {
  return host === 'music.apple.com' || host === 'itunes.apple.com' || host.endsWith('.music.apple.com') || host.endsWith('.itunes.apple.com');
}

export function normalizeWhitespace(value) {
  return String(value || '').replace(/\r/g, '\n').replace(/[\t\u00a0]+/g, ' ').trim();
}

export function extractUrls(text) {
  const urls = [];
  for (const match of normalizeWhitespace(text).matchAll(URL_RE)) {
    urls.push(match[0].replace(/[.,;!?]+$/g, ''));
  }
  return [...new Set(urls)];
}

function decodeEntities(value) {
  return String(value || '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
}

function cleanTitle(value) {
  return decodeEntities(value)
    .replace(/^‎/, '')
    .replace(/\s+on Apple\s*Music.*$/i, '')
    .replace(/\s+\| Spotify.*$/i, '')
    .trim();
}

async function fetchText(fetchImpl, url, options = {}, timeoutMs = 8000) {
  const response = await fetchImpl(url, { redirect: 'follow', ...options, signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok) throw new Error(`fetch_failed_${response.status}`);
  return response.text();
}

async function fetchJson(fetchImpl, url, options = {}, timeoutMs = 8000) {
  const response = await fetchImpl(url, { redirect: 'follow', ...options, signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok) throw new Error(`fetch_failed_${response.status}`);
  return response.json();
}

export function parseMusicUrl(rawUrl) {
  if (/^spotify:track:/i.test(rawUrl)) {
    const id = rawUrl.match(SPOTIFY_TRACK_RE)?.[1];
    return id ? { service: 'spotify', kind: 'track', spotifyId: id, url: rawUrl } : null;
  }
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (!/^https?:$/i.test(url.protocol)) return null;

  const host = url.hostname.replace(/^www\./, '');
  if (host === 'spotify.link') return { service: 'spotify', kind: 'short', url: url.toString(), short: true };
  if (host === 'open.spotify.com' || host === 'spotify.com') {
    const match = url.pathname.match(/(?:^|\/)track\/([A-Za-z0-9]+)(?:\/|$)/);
    if (match) return { service: 'spotify', kind: 'track', spotifyId: match[1], url: url.toString() };
    if (/^\/(?:[a-z-]+\/)?album\//i.test(url.pathname)) return { service: 'spotify', kind: 'album', url: url.toString() };
    return null;
  }
  if (isAppleMusicHost(host)) {
    const parts = url.pathname.split('/').filter(Boolean);
    const songIndex = parts.findIndex((part) => part === 'song');
    const albumIndex = parts.findIndex((part) => part === 'album');
    const idNumber = (value) => String(value || '').match(/^(?:id)?(\d+)$/)?.[1] || null;
    const numericLast = idNumber(parts[parts.length - 1]);
    const trackId = idNumber(url.searchParams.get('i')) || (songIndex >= 0 ? numericLast : null);
    const albumId = albumIndex >= 0 ? numericLast : null;
    if (trackId) {
      return { service: 'apple', kind: 'track', appleId: trackId, albumId, url: url.toString() };
    }
    if (albumId) return { service: 'apple', kind: 'album', appleId: albumId, url: url.toString() };
  }
  return null;
}

async function expandShortMusicLinks(fetchImpl, parsed) {
  if (!parsed?.short) return parsed;
  try {
    const response = await fetchImpl(parsed.url, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(6000) });
    const location = response.headers.get('location');
    if (!location) return parsed;
    return parseMusicUrl(new URL(location, parsed.url).toString()) || parsed;
  } catch {
    return parsed;
  }
}

function metaContent(html, key, attr = 'property') {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`<meta[^>]+${attr}=["']${escaped}["'][^>]+content=["']([^"']+)["']`, 'i');
  const reverse = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+${attr}=["']${escaped}["']`, 'i');
  return decodeEntities((html.match(re)?.[1] || html.match(reverse)?.[1] || '').trim());
}

export async function resolveSpotifyTrack(parsed, fetchImpl = fetch) {
  const song = {
    service: 'spotify',
    sourceUrl: parsed.url,
    spotifyId: parsed.spotifyId,
    confidence: 0.98,
  };
  if (!parsed.spotifyId) return song;
  try {
    const html = await fetchText(fetchImpl, `https://open.spotify.com/track/${parsed.spotifyId}`, {
      headers: { 'user-agent': 'Mozilla/5.0 Banger/0.1' },
    });
    song.title = cleanTitle(metaContent(html, 'og:title'));
    const description = metaContent(html, 'og:description');
    song.artist = decodeEntities(description.split('·')[0] || '').trim();
    if (!song.artist) {
      const pageTitle = html.match(/<title>(.*?)<\/title>/is)?.[1] || '';
      const by = decodeEntities(pageTitle).match(/\sby\s([^|]+)\s*\|/i);
      if (by) song.artist = by[1].trim();
    }
  } catch {
    song.warning = 'spotify_metadata_unavailable';
  }
  return song;
}

export async function resolveAppleTrack(parsed, fetchImpl = fetch, country = 'US') {
  const song = {
    service: 'apple',
    sourceUrl: parsed.url,
    appleId: parsed.appleId,
    confidence: 0.98,
  };
  if (!parsed.appleId) return song;
  try {
    const data = await fetchJson(fetchImpl, `https://itunes.apple.com/lookup?id=${encodeURIComponent(parsed.appleId)}&entity=song&country=${encodeURIComponent(country)}`);
    const result = data.results?.find((item) => item.kind === 'song' || item.wrapperType === 'track') || data.results?.[0];
    if (result) {
      song.title = result.trackName || result.collectionName;
      song.artist = result.artistName;
      song.album = result.collectionName;
      song.appleTrackId = result.trackId;
      song.storeUrl = result.trackViewUrl;
    }
  } catch {
    song.warning = 'apple_metadata_unavailable';
  }
  if (!song.title) {
    try {
      const html = await fetchText(fetchImpl, parsed.url, { headers: { 'user-agent': 'Mozilla/5.0 Banger/0.1' } });
      const og = cleanTitle(metaContent(html, 'og:title'));
      const by = og.match(/^(.+?)\s+by\s+(.+?)(?:\s+on Apple|$)/i);
      if (by) {
        song.title = by[1].trim();
        song.artist = song.artist || by[2].trim();
      } else if (og) song.title = og;
    } catch {
      song.warning = song.warning || 'apple_metadata_unavailable';
    }
  }
  return song;
}

function noiseLine(line) {
  const value = line.trim();
  if (!value) return true;
  if (/^(today|yesterday|delivered|read|sent|imessage|text message|sms|mms)\b/i.test(value)) return true;
  if (/^\d{1,2}:\d{2}(?:\s?[ap]m)?$/i.test(value)) return true;
  if (/^(mon|tue|wed|thu|fri|sat|sun)/i.test(value) && value.length < 35) return true;
  if (/^https?:\/\//i.test(value)) return true;
  if (/^(apple music|spotify|song|album|playlist)$/i.test(value)) return true;
  if (/^(open in|listen on)\b/i.test(value) && value.length < 45) return true;
  return false;
}

function cleanCandidateLine(line) {
  return line
    .replace(/^[-•*>\s]+/, '')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function plausiblePart(value) {
  if (!value || value.length < 2 || value.length > 90) return false;
  if (/^https?:\/\//i.test(value)) return false;
  if (/^\d+$/.test(value)) return false;
  return /[\p{L}]/u.test(value);
}

function splitDelimited(line) {
  const patterns = [
    /^(.{2,80}?)\s+[–—]\s+(.{2,80})$/,
    /^(.{2,80}?)\s+-\s+(.{2,80})$/,
    /^(.{2,80}?)\s+by\s+(.{2,80})$/i,
  ];
  for (const pattern of patterns) {
    const match = line.match(pattern);
    if (match && plausiblePart(match[1]) && plausiblePart(match[2])) {
      return { title: match[1].trim(), artist: match[2].trim() };
    }
  }
  const dot = line.match(/^(.{2,80}?)\s+·\s+(.{2,80})$/);
  if (dot && plausiblePart(dot[1]) && plausiblePart(dot[2])) {
    // Streaming pages commonly render Artist · Title.
    return { title: dot[2].trim(), artist: dot[1].trim() };
  }
  return null;
}

export function inferTextCandidates(text, { includeAdjacent = false } = {}) {
  const lines = normalizeWhitespace(text)
    .split('\n')
    .map(cleanCandidateLine)
    .filter(Boolean);
  const candidates = [];
  const cleaned = lines.filter((line) => !noiseLine(line));

  for (const line of cleaned) {
    const split = splitDelimited(line);
    if (split) candidates.push({ ...split, confidence: 0.72, source: 'text' });
  }

  if (includeAdjacent) {
    for (let i = 0; i < cleaned.length - 1; i += 1) {
      const title = cleaned[i];
      const artist = cleaned[i + 1];
      if (!plausiblePart(title) || !plausiblePart(artist)) continue;
      if (splitDelimited(title) || splitDelimited(artist)) continue;
      if (title.length > 70 || artist.length > 60) continue;
      if (/^(hey|hi|lol|ok|okay|thanks|thank you|yes|no|what|omg)\b/i.test(title)) continue;
      candidates.push({ title, artist, confidence: 0.42, source: 'text' });
    }
  }
  return candidates;
}

function keyFor(song) {
  return `${(song.title || '').toLowerCase()}::${(song.artist || '').toLowerCase()}::${song.spotifyId || song.appleId || ''}`;
}

function normalize(value) {
  return String(value || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}

export async function extractSongs(text, { fetchImpl = fetch, resolveMetadata = true, country = 'US' } = {}) {
  const urls = extractUrls(text);
  const direct = [];
  const unsupported = [];

  for (const raw of urls) {
    let parsed = parseMusicUrl(raw);
    parsed = await expandShortMusicLinks(fetchImpl, parsed);
    if (!parsed) continue;
    if (parsed.kind === 'track') {
      direct.push(parsed);
    } else {
      unsupported.push({ url: raw, service: parsed.service, kind: parsed.kind });
    }
  }

  const songs = [];
  if (resolveMetadata) {
    for (const parsed of direct) {
      songs.push(parsed.service === 'spotify'
        ? await resolveSpotifyTrack(parsed, fetchImpl)
        : await resolveAppleTrack(parsed, fetchImpl, country));
    }
  } else {
    songs.push(...direct.map((parsed) => ({ ...parsed, confidence: 0.95 })));
  }

  for (const candidate of inferTextCandidates(text)) {
    songs.push(candidate);
  }

  const seen = new Set();
  const canonicalSeen = new Set();
  const deduped = [];
  for (const song of songs) {
    if (!song.title && !song.spotifyId && !song.appleId) continue;
    const key = keyFor(song);
    if (seen.has(key)) continue;
    const canonical = song.title && song.artist ? `canonical:${normalize(song.title)}:${normalize(song.artist)}` : null;
    if (canonical && canonicalSeen.has(canonical)) continue;
    seen.add(key);
    if (canonical) canonicalSeen.add(canonical);
    deduped.push(song);
  }

  deduped.sort((a, b) => (b.confidence || 0) - (a.confidence || 0));
  const limited = deduped.slice(0, 20);
  const appleQueries = [...new Set(limited.filter((song) => song.title && song.artist).map((song) => `${song.title} ${song.artist}`))];
  return {
    songs: limited,
    urls,
    unsupported,
    appleQueries,
  };
}
