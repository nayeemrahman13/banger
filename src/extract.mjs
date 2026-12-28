import { featureVector, parseListing, scoreFeatureVector, scoreSongPair, versionFlags, SONG_MODEL_THRESHOLD } from './song-model.mjs';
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

export async function resolveSpotifyTrack(parsed) {
  // Do not scrape open.spotify.com pages. Spotify links carry enough information
  // to add the track for Spotify users; other services need user-supplied text.
  return {
    service: 'spotify',
    sourceUrl: parsed.url,
    spotifyId: parsed.spotifyId,
    confidence: 0.98,
  };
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
  if (/^(apple music|spotify|song|album|playlist|lyrics|share|queue|playing|paused|repeat|shuffle|explicit|done|close|now playing)$/i.test(value)) return true;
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

function stripOuterQuotes(value) {
  return String(value || '').trim().replace(/^["']+|["']+$/g, '').trim();
}

function stripIntentPrefix(value) {
  let result = stripOuterQuotes(value);
  const cue = result.match(/\b(?:listen to|hear|playing|play|check out|stream|add)\s+(.+)$/i);
  if (cue?.[1]) result = cue[1].trim();
  result = result.replace(/^(?:then|so|well|oh|hey|yo)[,\s]+/i, '');
  return result.replace(/^["']+|["']+$/g, '').trim();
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
      return { title: stripIntentPrefix(match[1]), artist: stripOuterQuotes(match[2]) };
    }
  }
  const dot = line.match(/^(.{2,80}?)\s+·\s+(.{2,80})$/);
  if (dot && plausiblePart(dot[1]) && plausiblePart(dot[2])) {
    // Streaming pages commonly render Artist · Title.
    return { title: stripIntentPrefix(dot[2]), artist: stripOuterQuotes(dot[1]) };
  }
  return null;
}

export function inferTextCandidates(text, { includeAdjacent = true } = {}) {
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

function hasFeaturedCredit(value) {
  return /[\[(][^\])]*\bfeat(?:uring)?\b[^\])]*[\])]/i.test(String(value || ''));
}

function stripVersionSuffix(value) {
  return String(value || '')
    .replace(/\s*[\[(][^\])]*(?:version|remix|edit|live|acoustic|vacation|radio|deluxe|remastered|feat\.?|featuring\b)[^\])]*[\])]/gi, ' ')
    .replace(/\s+-\s+(?:single|ep|remix|version|live|acoustic).*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a) return b.length;
  if (!b) return a.length;
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      current[j] = Math.min(
        previous[j] + 1,
        current[j - 1] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    previous = current;
  }
  return previous[b.length];
}

function textSimilarity(wanted, got) {
  const a = normalize(wanted);
  const b = normalize(got);
  if (!a || !b) return 0;
  if (a === b) return 1;
  const coreA = normalize(stripVersionSuffix(wanted));
  const coreB = normalize(stripVersionSuffix(got));
  let score = 0;
  const featureCoresComparable = !hasFeaturedCredit(wanted) || hasFeaturedCredit(got);
  if (featureCoresComparable && coreA && coreB && coreA === coreB) score = 0.97;
  const containmentScore = (left, right) => {
    if (!left || !right || (!left.includes(right) && !right.includes(left))) return 0;
    return 0.86 * (Math.min(left.length, right.length) / Math.max(left.length, right.length));
  };
  score = Math.max(score, containmentScore(a, b), featureCoresComparable ? containmentScore(coreA, coreB) : 0);
  const length = Math.max(a.length, b.length);
  const characterScore = length ? 1 - (levenshtein(a, b) / length) : 0;
  const wantedTokens = new Set(a.split(' ').filter(Boolean));
  const gotTokens = new Set(b.split(' ').filter(Boolean));
  const overlap = [...wantedTokens].filter((token) => gotTokens.has(token)).length;
  const tokenScore = overlap / Math.max(1, Math.max(wantedTokens.size, gotTokens.size));
  return Math.max(score, characterScore, tokenScore * 0.88);
}

function artistSimilarity(wanted, got) {
  const artistParts = String(got || '').split(/\s*(?:,|&|·|\bfeat\.?|\bfeaturing\b|\bwith\b)\s*/i).filter(Boolean);
  return Math.max(textSimilarity(wanted, got), ...artistParts.map((part) => textSimilarity(wanted, part)));
}

function featuredCreditText(value) {
  const match = String(value || '').match(/[\[(]([^\])]*\bfeat(?:uring)?\b[^\])]*)[\])]/i);
  return match ? match[1].replace(/^.*?\bfeat(?:uring)?\b\.?/i, ' ').trim() : '';
}

function splitArtistCredit(value) {
  return String(value || '').split(/\s*(?:,|[&＆+]|·|\bfeat\.?|\bfeaturing\b|\bwith\b|\band\b)\s*/i).map((part) => part.trim()).filter(Boolean);
}

function splitCatalogArtistCredit(value) {
  return String(value || '').split(/\s*(?:,|·|\bfeat\.?|\bfeaturing\b|\bwith\b)\s*/i).map((part) => part.trim()).filter(Boolean);
}

function normalizeCredit(value) {
  return normalize(value).replace(/\band\b/g, ' ').replace(/\s+/g, ' ').trim();
}

function creditTextIncludedInArtist(creditText, artist) {
  const creditParts = splitArtistCredit(creditText);
  if (!creditParts.length) return false;
  const catalogParts = splitCatalogArtistCredit(artist);
  const normalizePart = creditParts.length > 1 ? normalizeCredit : normalize;
  const expandedCatalogParts = catalogParts.flatMap((part) => part.split(/\s+&\s+/i).map((piece) => piece.trim()).filter(Boolean));
  const catalogExactParts = new Set(expandedCatalogParts.map((part) => normalizePart(part)));
  if (creditParts.every((part) => catalogExactParts.has(normalizePart(part)))) return true;
  const credit = normalizePart(creditText);
  return catalogParts.some((part) => normalizePart(part) === credit);
}

function artistIncludesFeaturedCredit(title, artist) {
  return creditTextIncludedInArtist(featuredCreditText(title), artist);
}

function stripFeaturedCredit(value) {
  return String(value || '').replace(/\s*[\[(]([^\])]*\b(?:feat(?:uring)?|ft)\b[^\])]*)[\])]/gi, (whole, inner) => {
    const remainder = inner.replace(/\b(?:feat(?:uring)?|ft)\b\.?\s*.*$/i, '').trim();
    return remainder ? ` ${remainder} ` : ' ';
  }).replace(/\s+(?:feat(?:uring)?|ft)\.?\s+(.+)$/i, (whole, tail) => {
    const preserved = [];
    let rest = tail;
    for (;;) {
      const trailing = rest.match(/\s*([\[(][^\])]*[\])])\s*$/);
      if (!trailing) break;
      const segment = trailing[1].slice(1, -1);
      if (!versionFlags(segment).size) break;
      preserved.unshift(trailing[1]);
      rest = rest.slice(0, trailing.index);
    }
    return preserved.length ? ` ${preserved.join(' ')} ` : ' ';
  }).replace(/\s+/g, ' ').trim();
}

function collapseLiveVersionDetails(value) {
  return String(value || '')
    .replace(/[\[(]\s*live\b[^\])]*[\])]/gi, ' live ')
    .replace(/\s+-\s+live\b.*$/i, ' live')
    .replace(/(.+\s)live\s+(?:at|from|in)\b.*$/i, '$1live')
    .replace(/\s+/g, ' ')
    .trim();
}

function catalogMatchScore(candidate, result) {
  const featureMovedToArtistCredit = hasFeaturedCredit(candidate.title)
    && !hasFeaturedCredit(result.trackName)
    && artistIncludesFeaturedCredit(candidate.title, result.artistName);
  const titleScore = Math.max(
    textSimilarity(candidate.title, result.trackName),
    textSimilarity(candidate.title, stripVersionSuffix(result.trackName)) * 0.93,
    featureMovedToArtistCredit ? textSimilarity(collapseLiveVersionDetails(stripFeaturedCredit(candidate.title)), collapseLiveVersionDetails(stripFeaturedCredit(result.trackName))) : 0,
  );
  const artistScore = artistSimilarity(candidate.artist, result.artistName);
  return {
    titleScore,
    artistScore,
    exactArtist: normalize(candidate.artist) === normalize(result.artistName),
    exactTitle: normalize(collapseLiveVersionDetails(stripFeaturedCredit(candidate.title))) === normalize(collapseLiveVersionDetails(stripFeaturedCredit(result.trackName))),
    detailedTitle: normalize(stripFeaturedCredit(candidate.title)) === normalize(stripFeaturedCredit(result.trackName)),
    score: (titleScore * 0.68) + (artistScore * 0.32),
  };
}

function personMatchesApproximately(person, catalogPerson) {
  if (normalize(person) === normalize(catalogPerson)) return true;
  return textSimilarity(person, catalogPerson) >= 0.8;
}

function requestedFeaturesSatisfied(candidate, result) {
  const requested = parseListing(candidate.title, candidate.artist);
  if (!requested.featuredArtists.length) return true;
  const catalog = parseListing(result.trackName, result.artistName);
  const requestedNames = requested.featuredArtists;
  const catalogFeatureNorms = new Set(catalog.featuredArtists.map((person) => normalize(person)));
  if (requestedNames.every((person) => catalogFeatureNorms.has(normalize(person)))) return true;
  if (creditTextIncludedInArtist(requestedNames.join(' & '), result.artistName)) return true;
  const catalogCreditParts = splitCatalogArtistCredit(result.artistName)
    .flatMap((part) => part.split(/\s+&\s+/i).map((piece) => piece.trim()).filter(Boolean));
  const catalogPeople = [...catalog.featuredArtists, ...catalogCreditParts];
  const uniqueRequestedNames = [...new Map(requestedNames.map((person) => [normalize(person), person])).values()];
  const memo = new Map();
  const canMatch = (index, usedMask) => {
    if (index === uniqueRequestedNames.length) return true;
    const key = `${index}:${usedMask}`;
    if (memo.has(key)) return memo.get(key);
    for (let catalogIndex = 0; catalogIndex < catalogPeople.length; catalogIndex += 1) {
      const mask = 1 << catalogIndex;
      if ((usedMask & mask) || !personMatchesApproximately(uniqueRequestedNames[index], catalogPeople[catalogIndex])) continue;
      if (canMatch(index + 1, usedMask | mask)) {
        memo.set(key, true);
        return true;
      }
    }
    memo.set(key, false);
    return false;
  };
  return canMatch(0, 0);
}

function guardCoreTitle(title, artist) {
  return parseListing(stripFeaturedCredit(title), artist).normCoreTitle;
}

function oneRepeatedLetterTypo(left, right) {
  const a = [...left];
  const b = [...right];
  if (Math.abs(a.length - b.length) !== 1) return false;
  const shorter = a.length < b.length ? a : b;
  const longer = a.length < b.length ? b : a;
  for (let index = 0; index < longer.length - 1; index += 1) {
    if (longer[index] !== longer[index + 1]) continue;
    const collapsed = [...longer.slice(0, index), ...longer.slice(index + 1)];
    if (collapsed.join('') === shorter.join('')) return true;
  }
  return false;
}

function sameShortTitleOrFuzzyEnough(vector, candidate, result) {
  if (vector[7] < 0.3) return false;
  const wanted = guardCoreTitle(candidate.title, candidate.artist);
  const catalog = guardCoreTitle(result.trackName, result.artistName);
  const shortest = Math.min([...wanted].length, [...catalog].length);
  const plausibleTypo = oneRepeatedLetterTypo(wanted, catalog);
  if (shortest > 4 || wanted === catalog || plausibleTypo) return true;
  const creditNames = catalogCreditNameSet(result);
  const wantedWithoutCredit = guardCoreTitle(stripCatalogArtistParentheses(candidate.title, creditNames), candidate.artist);
  const catalogWithoutCredit = guardCoreTitle(stripCatalogArtistParentheses(result.trackName, creditNames), result.artistName);
  return wantedWithoutCredit.length > 0 && wantedWithoutCredit === catalogWithoutCredit;
}

function hasMixedMarker(title) {
  return /[([]\s*mixed\s*[\])]|\bmixed\s*$/i.test(title);
}

function medleyParts(title) {
  const outsideBrackets = String(title || '').replace(/[([][^\])]*[\])]/g, ' ');
  if (!/\s+\/\s+/.test(outsideBrackets)) return [];
  return outsideBrackets.split(/\s+\/\s+/)
    .map((part) => normalize(part.replace(/\s+-\s+mixed\s*$/i, ' ').replace(/\s+mixed\s*$/i, ' ')))
    .filter(Boolean);
}

function medleyPartsMatch(wanted, catalog) {
  if (wanted.length !== catalog.length) return false;
  return wanted.every((part, index) => part === catalog[index] || textSimilarity(part, catalog[index]) >= 0.85);
}


function sameLengthOneTypo(left, right) {
  if (left.length !== right.length || !left.length) return false;
  const mismatches = [];
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) mismatches.push(index);
  }
  if (mismatches.length === 1) return true;
  return mismatches.length === 2
    && mismatches[1] === mismatches[0] + 1
    && left[mismatches[0]] === right[mismatches[1]]
    && left[mismatches[1]] === right[mismatches[0]];
}

const VERSION_TYPO_FLAGS = {
  live: 'live',
  remix: 'remix',
  acoustic: 'acoustic',
  unplugged: 'acoustic',
  slowed: 'slowed',
  remaster: 'remaster',
  instrumental: 'instrumental',
  karaoke: 'karaoke',
  cover: 'cover',
  demo: 'demo',
  deluxe: 'deluxe',
  extended: 'extended',
};

function catalogCreditNameSet(result) {
  const names = new Set([normalize(result.artistName)]);
  for (const part of splitCatalogArtistCredit(result.artistName)) {
    for (const person of part.split(/\s+&\s+/i).map((piece) => piece.trim()).filter(Boolean)) {
      names.add(normalize(person));
    }
  }
  return names;
}

function stripCatalogArtistParentheses(title, creditNames) {
  return String(title || '').replace(/[([]([^\])]+)[\])]/g, (whole, inner) => (
    creditNames.has(normalize(inner)) ? ' ' : whole
  ));
}

function intendedVersionTypoFlags(title, result) {
  const flags = new Set();
  const catalogTokens = new Set(normalize(`${result.trackName} ${result.artistName}`).split(' ').filter(Boolean));
  const catalogCreditNames = catalogCreditNameSet(result);
  for (const match of String(title || '').matchAll(/[([]([^\])]+)[\])]/g)) {
    const inner = match[1];
    if (catalogCreditNames.has(normalize(inner))) continue;
    const pieces = [];
    const feature = inner.match(/\b(?:feat(?:uring)?|ft)\b\.?\s*/i);
    if (feature) {
      pieces.push({ text: inner.slice(0, feature.index), credit: false });
      pieces.push({ text: inner.slice(feature.index + feature[0].length), credit: true });
    } else {
      const withCredit = inner.match(/^\s*with\s+/i);
      pieces.push(withCredit
        ? { text: inner.slice(withCredit[0].length), credit: true }
        : { text: inner, credit: false });
    }
    for (const piece of pieces) {
      for (const token of normalize(piece.text).split(' ').filter(Boolean)) {
        if (piece.credit && catalogTokens.has(token)) continue;
        for (const [versionWord, flag] of Object.entries(VERSION_TYPO_FLAGS)) {
          if (token !== versionWord && token.length >= 4 && sameLengthOneTypo(token, versionWord)) flags.add(flag);
        }
      }
    }
  }
  return flags;
}

export function adaptedModelScore(candidate, result) {
  if (normalize(candidate.title) === normalize(result.trackName) && normalize(candidate.artist) === normalize(result.artistName)) return 1;
  if (hasMixedMarker(candidate.title) !== hasMixedMarker(result.trackName)) return 0;
  const wantedMedley = medleyParts(candidate.title);
  const catalogMedley = medleyParts(result.trackName);
  if (!medleyPartsMatch(wantedMedley, catalogMedley)) return 0;
  const catalogParsed = parseListing(result.trackName, result.artistName);
  for (const flag of intendedVersionTypoFlags(candidate.title, result)) {
    if (!catalogParsed.flags.has(flag)) return 0;
  }
  const vector = featureVector(candidate.title, candidate.artist, result.trackName, result.artistName);
  if (!sameShortTitleOrFuzzyEnough(vector, candidate, result)) return 0;
  if (!requestedFeaturesSatisfied(candidate, result)) return 0;

  let modelScore = scoreFeatureVector(vector);
  const requested = parseListing(candidate.title, candidate.artist);
  const catalog = catalogParsed;
  if (catalog.featuredArtists.length) {
    modelScore = Math.max(modelScore, scoreSongPair(
      candidate.title,
      candidate.artist,
      stripFeaturedCredit(result.trackName),
      result.artistName,
    ));
  }
  if (hasFeaturedCredit(candidate.title) && artistIncludesFeaturedCredit(candidate.title, result.artistName)) {
    modelScore = Math.max(modelScore, scoreSongPair(
      stripFeaturedCredit(candidate.title),
      candidate.artist,
      stripFeaturedCredit(result.trackName),
      result.artistName,
    ));
  }
  if (requested.flags.has('live') && catalog.flags.has('live') && !requested.detailTokens.size && catalog.detailTokens.size) {
    modelScore = Math.max(modelScore, scoreSongPair(
      collapseLiveVersionDetails(candidate.title),
      candidate.artist,
      collapseLiveVersionDetails(result.trackName),
      result.artistName,
    ));
  }
  return modelScore;
}

function repairMojibake(value) {
  const input = String(value || '');
  if (!/[âÂ]/.test(input)) return input;
  const bytes = [];
  for (const char of input) {
    const code = char.charCodeAt(0);
    if (code > 255) return input;
    bytes.push(code);
  }
  try {
    return new TextDecoder().decode(new Uint8Array(bytes));
  } catch {
    return input;
  }
}

function appleSearchResults(htmlText) {
  const match = String(htmlText || '').match(/<script type="application\/json" id="serialized-server-data">([\s\S]*?)<\/script>/);
  if (!match) return [];
  let data;
  try {
    data = JSON.parse(decodeEntities(match[1]));
  } catch {
    return [];
  }
  const sections = data?.data?.[0]?.data?.sections || [];
  const seen = new Set();
  const results = [];
  for (const section of sections) {
    for (const item of section?.items || []) {
      const descriptor = item?.contentDescriptor || {};
      if (item?.itemKind !== 'songs' && descriptor.kind !== 'song') continue;
      const subtitle = repairMojibake(item?.subtitle);
      const parts = subtitle.split('·').map((part) => part.trim()).filter(Boolean);
      const linkedArtists = Array.isArray(item?.subtitleLinks)
        ? item.subtitleLinks.map((link) => repairMojibake(link?.title)).filter(Boolean)
        : [];
      const artistName = linkedArtists.length ? linkedArtists.join(' · ') : parts.slice(1).join(' · ');
      if (!artistName) continue;
      const id = descriptor.identifiers?.storeAdamID || item.id;
      if (!item.title || !id || seen.has(id)) continue;
      seen.add(id);
      results.push({
        trackName: item.title,
        artistName,
        trackId: id,
        trackViewUrl: descriptor.url,
      });
    }
  }
  return results.slice(0, 10);
}

export async function searchCatalog(fetchImpl, term, country) {
  const storefront = /^[a-z]{2}$/i.test(country || '') ? country.toLowerCase() : 'us';
  const params = new URLSearchParams({ term });
  try {
    const htmlText = await fetchText(fetchImpl, `https://music.apple.com/${storefront}/search?${params}`, {
      headers: { 'user-agent': 'Mozilla/5.0 Banger/0.1' },
    }, 8000);
    return appleSearchResults(htmlText);
  } catch {
    return [];
  }
}

export function selectCatalogMatch(candidate, results, { useModel = true } = {}) {
  if (useModel) {
    const exactResult = results.find((result) => result?.trackName && result?.artistName
      && normalize(candidate.title) === normalize(result.trackName)
      && normalize(candidate.artist) === normalize(result.artistName));
    if (exactResult) return { ...catalogMatchScore(candidate, exactResult), modelScore: 1, result: exactResult };
  }
  let best = null;
  for (const result of results) {
    if (!result?.trackName || !result?.artistName) continue;
    const heuristic = catalogMatchScore(candidate, result);
    const modelScore = useModel ? adaptedModelScore(candidate, result) : 0;
    const scored = { ...heuristic, modelScore, result };
    const tieBreak = scored.exactArtist === best?.exactArtist && scored.exactTitle === best?.exactTitle && scored.detailedTitle && !best?.detailedTitle;
    const better = useModel
      ? scored.modelScore > best?.modelScore || (scored.modelScore === best?.modelScore && (
        (scored.exactArtist && !best.exactArtist)
        || (scored.exactArtist === best.exactArtist && scored.exactTitle && !best.exactTitle)
        || tieBreak
      ))
      : scored.score > best?.score || (scored.score === best?.score && (
        (scored.exactArtist && !best.exactArtist)
        || (scored.exactArtist === best.exactArtist && scored.exactTitle && !best.exactTitle)
        || tieBreak
      ));
    if (!best || better) best = scored;
  }
  if (!best) return null;
  if (useModel ? best.modelScore < SONG_MODEL_THRESHOLD : (best.titleScore < 0.76 || best.artistScore < 0.62)) return null;
  return best;
}

async function validateTextCandidate(candidate, fetchImpl, country) {
  const results = await searchCatalog(fetchImpl, `${candidate.title} ${candidate.artist}`.trim(), country);
  const best = selectCatalogMatch(candidate, results);
  if (!best) return null;
  return {
    ...candidate,
    title: best.result.trackName,
    artist: best.result.artistName,
    album: best.result.collectionName,
    catalogId: best.result.trackId,
    storeUrl: best.result.trackViewUrl,
    confidence: Math.min(0.93, 0.68 + (best.score * 0.25)),
    matched: true,
  };
}

async function validateTextCandidates(candidates, fetchImpl, country) {
  const validated = await Promise.all(candidates.slice(0, 12).map((candidate) => validateTextCandidate(candidate, fetchImpl, country)));
  return validated.filter(Boolean);
}

function keyFor(song) {
  return `${(song.title || '').toLowerCase()}::${(song.artist || '').toLowerCase()}::${song.spotifyId || song.appleId || ''}`;
}

function normalize(value) {
  return String(value || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[\uFE00-\uFE0F\u200D]/g, '').replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').trim();
}

export async function extractSongs(text, { fetchImpl = fetch, resolveMetadata = true, country = 'US', target = '' } = {}) {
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

  const hasAppleDirect = direct.some((song) => song.service === 'apple');
  const needsTextForRestrictedSpotify = target === 'apple' && direct.some((song) => song.service === 'spotify') && !hasAppleDirect;
  const shouldInferText = !direct.length || needsTextForRestrictedSpotify;
  const inferenceText = direct.length ? String(text || '').replace(/https?:\/\/\S+/gi, ' ') : text;
  const textCandidates = shouldInferText
    ? await validateTextCandidates(inferTextCandidates(inferenceText, { includeAdjacent: true }), fetchImpl, country)
    : [];
  songs.push(...textCandidates);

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
  const actionable = target === 'apple' ? deduped.filter((song) => {
    const restricted = song.service === 'spotify' && !(song.title && song.artist);
    if (restricted) unsupported.push({ url: song.sourceUrl, service: 'spotify', kind: 'track', reason: 'spotify_transfer_restricted' });
    return !restricted;
  }) : deduped;
  const limited = actionable.slice(0, 20);
  const appleQueries = [...new Set(limited.filter((song) => song.title && song.artist).map((song) => `${song.title} ${song.artist}`))];
  return {
    songs: limited,
    urls,
    unsupported,
    appleQueries,
  };
}
