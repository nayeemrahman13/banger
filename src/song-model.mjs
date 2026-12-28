import { SONG_MODEL } from './song-model-data.mjs';

const APOSTROPHES = '’‘`´';
const DASHES = '‐‑‒–—―−';
const WORD_CHAR = '\\p{L}\\p{N}\\p{M}_';
const NON_WORD_OR_SPACE_RE = new RegExp(`[^${WORD_CHAR}\\s&+]`, 'gu');
const NON_WORD_RE = new RegExp(`[^${WORD_CHAR}]`, 'gu');
const MARK_RE = /\p{Mn}/gu;

const VERSION_PATTERNS = {
  remix: [/\bremix\b/, /\brmx\b/, /\brework\b/, /\bflip\b/],
  live: [/\blive\b/, /\bin concert\b/, /\btour version\b/],
  acoustic: [/\bacoustic\b/, /\bunplugged\b/],
  sped_up: [/\bsped\s*up\b/, /\bspeed\s*up\b/, /\bnightcore\b/],
  slowed: [/\bslowed\b/, /\bslowed\s*(?:\+|and)?\s*reverb\b/],
  remaster: [/\bremaster(?:ed)?\b/],
  radio_edit: [/\bradio\s+edit\b/, /\bsingle\s+edit\b/, /\bclean\s+edit\b/],
  extended: [/\bextended\b/, /\bclub\s+mix\b/, /\b12\s*inch\b/],
  instrumental: [/\binstrumental\b/],
  karaoke: [/\bkaraoke\b/],
  cover: [/\bcover\b/, /\btribute\b/],
  demo: [/\bdemo\b/],
  deluxe: [/\bdeluxe\b/],
  edit: [/\bedit\b/, /\bversion\b/],
};

const VERSION_STOPWORDS = new Set([
  'the', 'a', 'an', 'version', 'mix', 'edit', 'remaster', 'remastered', 'live', 'at',
  'from', 'in', 'acoustic', 'unplugged', 'remix', 'rmx', 'sped', 'up', 'slowed', 'reverb',
  'radio', 'extended', 'club', 'instrumental', 'karaoke', 'cover', 'demo', 'deluxe', 'single',
  'original', 'official', 'explicit', 'clean', 'feat', 'featuring', 'ft', 'with', 'and', 'of',
]);

const REDUNDANT_VERSION_RE = /\b(?:(?:remix|rework|live|acoustic|unplugged|sped\s+up|nightcore|slowed|remaster(?:ed)?|instrumental|karaoke|demo|extended)\s+version|(?:club|extended)\s+mix\s+version|slowed\s*(?:\+|and)?\s*reverb\s+version)(?!\s+(?:\d+|nude|rude|original|alternate)\b)\b/i;
const FEATURE_SOURCE = '(?:(?:feat|ft)\\.|feat(?![\\p{L}\\p{N}\\p{M}_])|featuring(?![\\p{L}\\p{N}\\p{M}_])|ft(?![\\p{L}\\p{N}\\p{M}_]))(?=\\s*\\S)';
const FEATURE_RE = new RegExp(`(?<![${WORD_CHAR}])${FEATURE_SOURCE}`, 'iu');
const FEATURE_RE_GLOBAL = new RegExp(`(?<![${WORD_CHAR}])${FEATURE_SOURCE}`, 'giu');
const BRACKET_RE = /[([]([^\])]+)[\])]/g;
const PERSON_SEPARATOR_SOURCE = String.raw`(?:,|;|·|\+|&|＆|(?<![${WORD_CHAR}])(?:x|and|with)(?![${WORD_CHAR}]))`;
const FEATURE_SPLIT_RE = new RegExp(String.raw`\s*${PERSON_SEPARATOR_SOURCE}\s*`, 'iu');
const FEATURE_SPLIT_RE_GLOBAL = new RegExp(String.raw`\s*${PERSON_SEPARATOR_SOURCE}\s*`, 'giu');
const REPEATED_FEATURE_SPLIT_RE = new RegExp(`\\s*(?<![${WORD_CHAR}])${FEATURE_SOURCE}\\s*`, 'giu');
const BIN_THRESHOLDS = SONG_MODEL.binThresholds;
const DASH_VERSION_RE = /\s+-\s+([^-]*\b(?:remix|live|acoustic|unplugged|sped\s+up|slowed|remaster|radio edit|extended|instrumental|karaoke|cover|demo|version|edit|deluxe)\b.*)$/i;
const TRAILING_DASH_VERSION_RE = /\s+-\s+(?=[^-]*\b(?:remix|live|acoustic|unplugged|sped\s+up|slowed|remaster|radio edit|extended|instrumental|karaoke|cover|demo|version|edit|deluxe)\b).*$/i;
const FEATURE_DASH_RE = /\s+-\s+(?:feat\.?|featuring|ft\.?)\s+.*$/i;

function text(value) {
  return String(value ?? '');
}

export function canonicalDashes(value) {
  let result = text(value);
  for (const char of DASHES) result = result.replaceAll(char, '-');
  return result;
}

export function normalizeText(value) {
  let result = text(value);
  for (const char of APOSTROPHES) result = result.replaceAll(char, "'");
  for (const char of DASHES) result = result.replaceAll(char, '-');
  result = result.toLowerCase().normalize('NFKD').replace(MARK_RE, '');
  const symbolText = result;
  result = result.replace(NON_WORD_OR_SPACE_RE, ' ').replace(/_+/g, ' ').replace(/\s+/g, ' ').trim();
  if (result) return result;
  return symbolText.replace(/\s+/g, '');
}

export function compactText(value) {
  return normalizeText(value).replace(NON_WORD_RE, '');
}

function bracketMatches(title) {
  return [...text(title).matchAll(BRACKET_RE)];
}

function bracketSegments(title) {
  return bracketMatches(title).map((match) => match[1].trim());
}

function hasFeatureMarker(value) {
  return FEATURE_RE.test(text(value));
}

export function versionFlags(value) {
  const normalized = normalizeText(value);
  const flags = new Set();
  for (const [flag, patterns] of Object.entries(VERSION_PATTERNS)) {
    if (patterns.some((pattern) => pattern.test(normalized))) flags.add(flag);
  }
  if (flags.has('edit') && !/\bedit\b/.test(normalized) && REDUNDANT_VERSION_RE.test(normalized)) flags.delete('edit');
  if (flags.has('edit') && flags.size > 1 && !/\bedit\b/.test(normalized) && /\bversion\s+\d+\b/.test(normalized)) flags.delete('edit');
  return flags;
}

function versionish(segment) {
  return versionFlags(segment).size > 0 || hasFeatureMarker(segment);
}

export function stripVersionSegments(title, { stripFeatures = true } = {}) {
  let result = canonicalDashes(title);
  result = result.replace(BRACKET_RE, (whole, inner) => (
    versionish(inner) && (stripFeatures || !hasFeatureMarker(inner)) ? ' ' : whole
  ));
  result = result.replace(TRAILING_DASH_VERSION_RE, ' ');
  if (stripFeatures) result = result.replace(FEATURE_DASH_RE, ' ');
  return result.replace(/\s+/g, ' ').trim();
}

function insideBrackets(value, position) {
  return bracketMatches(value).some((match) => match.index < position && position < match.index + match[0].length);
}

function featureOutsideBrackets(value) {
  FEATURE_RE_GLOBAL.lastIndex = 0;
  for (const match of value.matchAll(FEATURE_RE_GLOBAL)) {
    if (!insideBrackets(value, match.index)) return match;
  }
  return null;
}

function splitFirst(value, regex) {
  const match = regex.exec(value);
  if (!match) return [value];
  return [value.slice(0, match.index), value.slice(match.index + match[0].length)];
}

function featureTexts(title, artist) {
  const chunks = [];
  for (const segment of bracketSegments(title)) {
    if (hasFeatureMarker(segment)) chunks.push(splitFirst(segment, FEATURE_RE)[1]);
  }
  const titleText = text(title);
  const embeddedFeature = featureOutsideBrackets(titleText);
  if (embeddedFeature) {
    const tail = titleText.slice(embeddedFeature.index + embeddedFeature[0].length)
      .replace(BRACKET_RE, (whole, inner) => (versionFlags(inner).size ? ' ' : whole));
    chunks.push(tail);
  }
  const artistParts = splitFirst(text(artist), FEATURE_RE);
  if (artistParts.length === 2) chunks.push(artistParts[1]);
  return chunks;
}

function splitPeople(value) {
  const parts = [];
  for (const piece of text(value).split(FEATURE_SPLIT_RE_GLOBAL)) {
    parts.push(...piece.split(REPEATED_FEATURE_SPLIT_RE));
  }
  return parts.map((part) => part.trim()).filter(Boolean);
}

function parseArtistCredit(artist) {
  const value = text(artist).trim();
  if (!value) return [[], []];
  const split = splitFirst(value, FEATURE_RE);
  return [splitPeople(split[0]), split.length === 2 ? splitPeople(split[1]) : []];
}

function versionDashChunk(title) {
  return canonicalDashes(title).match(DASH_VERSION_RE)?.[1] || '';
}

export function versionYears(title) {
  const years = new Set();
  const chunks = bracketSegments(title).filter((segment) => versionFlags(segment).size > 0);
  const dash = versionDashChunk(title);
  if (dash && versionFlags(dash).size > 0) chunks.push(dash);
  for (const chunk of chunks) {
    for (const match of chunk.matchAll(/\b(?:19|20)\d{2}\b/g)) years.add(match[0]);
  }
  return years;
}

function usefulDetailToken(token) {
  const digits = /^\p{Nd}+$/u.test(token);
  return !VERSION_STOPWORDS.has(token) && ((digits && [...token].length <= 2) || (!digits && [...token].length > 1));
}

export function versionDetailTokens(title) {
  const tokens = new Set();
  const chunks = bracketSegments(title).filter((segment) => versionFlags(segment).size > 0);
  const dash = versionDashChunk(title);
  if (dash && versionFlags(dash).size > 0) chunks.push(dash);
  for (let chunk of chunks) {
    chunk = splitFirst(chunk, FEATURE_RE)[0];
    for (const token of normalizeText(chunk).split(' ').filter(Boolean)) {
      if (usefulDetailToken(token)) tokens.add(token);
    }
  }
  const featurelessTitle = text(title).replace(BRACKET_RE, (whole, inner) => {
    if (!hasFeatureMarker(inner)) return whole;
    const versionPart = splitFirst(inner, FEATURE_RE)[0].trim();
    return versionPart ? `(${versionPart})` : ' ';
  });
  const beforeFeature = splitFirst(featurelessTitle, FEATURE_RE)[0];
  const liveDetail = normalizeText(beforeFeature).match(/\blive\s+(?:at|from|in)\s+(.+)$/);
  if (liveDetail) {
    for (const token of liveDetail[1].split(' ').filter(Boolean)) {
      if (usefulDetailToken(token)) tokens.add(token);
    }
  }
  return tokens;
}

export function parseListing(title, artist) {
  const cleanTitle = canonicalDashes(title).trim();
  const cleanArtist = canonicalDashes(artist).trim();
  const [primaries, artistFeatures] = parseArtistCredit(cleanArtist);
  const features = [...artistFeatures];
  const titleFeatures = [];
  for (const chunk of featureTexts(cleanTitle, '')) titleFeatures.push(...splitPeople(chunk));
  if (titleFeatures.length) {
    const seen = new Set(features.map((person) => normalizeText(person)));
    for (const person of titleFeatures) {
      const normalized = normalizeText(person);
      if (!seen.has(normalized)) {
        features.push(person);
        seen.add(normalized);
      }
    }
  }
  const coreTitle = stripVersionSegments(cleanTitle, { stripFeatures: true });
  return {
    title: cleanTitle,
    artist: cleanArtist,
    normTitle: normalizeText(cleanTitle),
    normArtist: normalizeText(cleanArtist),
    coreTitle,
    normCoreTitle: normalizeText(coreTitle),
    primaryArtists: primaries,
    featuredArtists: features,
    flags: versionFlags(cleanTitle),
    detailTokens: versionDetailTokens(cleanTitle),
  };
}

function codePoints(value) {
  return [...text(value)];
}

function lcsLength(left, right) {
  const a = Array.isArray(left) ? left : codePoints(left);
  const b = Array.isArray(right) ? right : codePoints(right);
  if (!a.length || !b.length) return 0;
  const row = new Array(b.length + 1).fill(0);
  for (const ca of a) {
    let diagonal = 0;
    for (let j = 1; j <= b.length; j += 1) {
      const previous = row[j];
      row[j] = ca === b[j - 1] ? diagonal + 1 : Math.max(row[j], row[j - 1]);
      diagonal = previous;
    }
  }
  return row[b.length];
}

function fuzzyRatio(left, right) {
  if (!left || !right) return 0;
  const length = codePoints(left).length + codePoints(right).length;
  return (2 * lcsLength(left, right)) / length;
}

function partialRatioOneWay(shorter, longer) {
  let bestScore = 0;
  const consider = (candidate) => {
    if (!candidate.length) return;
    const similarity = (2 * lcsLength(shorter, candidate)) / (shorter.length + candidate.length);
    if (similarity > bestScore) bestScore = similarity;
  };

  for (const end of Array.from({ length: Math.min(shorter.length, longer.length) }, (_, index) => index + 1)) {
    consider(longer.slice(0, end));
  }
  for (let start = 1; start <= longer.length - shorter.length; start += 1) {
    consider(longer.slice(start, start + shorter.length));
  }
  for (let start = Math.max(1, longer.length - shorter.length + 1); start < longer.length; start += 1) {
    consider(longer.slice(start));
  }
  return bestScore;
}

function partialRatio(left, right) {
  if (!left || !right) return 0;
  let shorter = codePoints(left);
  let longer = codePoints(right);
  if (shorter.length > longer.length) [shorter, longer] = [longer, shorter];
  if (!shorter.length) return 0;
  const first = partialRatioOneWay(shorter, longer);
  if (shorter.length !== longer.length || first === 1) return first;
  return Math.max(first, partialRatioOneWay(longer, shorter));
}

function splitTokens(value) {
  return text(value).split(/\s+/).filter(Boolean);
}

function indelDistance(left, right) {
  const a = codePoints(left);
  const b = codePoints(right);
  return a.length + b.length - (2 * lcsLength(a, b));
}

function tokenSetRatio(left, right) {
  if (!left || !right) return 0;
  const tokensA = new Set(splitTokens(left));
  const tokensB = new Set(splitTokens(right));
  if (!tokensA.size || !tokensB.size) return 0;
  const intersect = new Set([...tokensA].filter((token) => tokensB.has(token)));
  const diffAb = [...tokensA].filter((token) => !tokensB.has(token)).sort();
  const diffBa = [...tokensB].filter((token) => !tokensA.has(token)).sort();
  if (intersect.size && (!diffAb.length || !diffBa.length)) return 1;

  const joinedAb = diffAb.join(' ');
  const joinedBa = diffBa.join(' ');
  const joinedIntersection = [...intersect].join(' ');
  const abLength = codePoints(joinedAb).length;
  const baLength = codePoints(joinedBa).length;
  const intersectionLength = codePoints(joinedIntersection).length;
  const sectAbLength = intersectionLength + (intersectionLength ? 1 : 0) + abLength;
  const sectBaLength = intersectionLength + (intersectionLength ? 1 : 0) + baLength;
  const result = sectAbLength + sectBaLength
    ? 1 - (indelDistance(joinedAb, joinedBa) / (sectAbLength + sectBaLength))
    : 1;
  if (!intersectionLength) return result;
  const abDistance = (intersectionLength ? 1 : 0) + abLength;
  const baDistance = (intersectionLength ? 1 : 0) + baLength;
  const abRatio = 1 - (abDistance / (intersectionLength + sectAbLength));
  const baRatio = 1 - (baDistance / (intersectionLength + sectBaLength));
  return Math.max(result, abRatio, baRatio);
}

function peopleNorms(people) {
  return new Set(people.map((person) => normalizeText(person)).filter(Boolean));
}

function jaccard(left, right) {
  if (!left.size && !right.size) return 1;
  if (!left.size || !right.size) return 0;
  const intersection = [...left].filter((item) => right.has(item)).length;
  return intersection / new Set([...left, ...right]).size;
}

function overlapRatio(left, right) {
  if (!left.size || !right.size) return 0;
  const intersection = [...left].filter((item) => right.has(item)).length;
  return intersection / Math.min(left.size, right.size);
}

function bestPersonRatio(left, right) {
  if (!left.size || !right.size) return 0;
  let best = 0;
  for (const a of left) for (const b of right) best = Math.max(best, fuzzyRatio(a, b));
  return best;
}

function fuzzyOverlapRatio(left, right, threshold = 0.84) {
  if (!left.size || !right.size) return 0;
  const matchedLeft = [...left].filter((a) => [...right].some((b) => fuzzyRatio(a, b) >= threshold)).length;
  const matchedRight = [...right].filter((b) => [...left].some((a) => fuzzyRatio(b, a) >= threshold)).length;
  return Math.min(matchedLeft / left.size, matchedRight / right.size);
}

function detailTokensConflict(left, right, threshold = 0.84) {
  if (setsEqual(left, right)) return false;
  if (!left.size || !right.size) return true;
  for (const token of [...left].filter((item) => !right.has(item))) {
    if (Math.max(0, ...[...right].map((other) => fuzzyRatio(token, other))) < threshold) return true;
  }
  for (const token of [...right].filter((item) => !left.has(item))) {
    if (Math.max(0, ...[...left].map((other) => fuzzyRatio(token, other))) < threshold) return true;
  }
  return false;
}

function setsEqual(left, right) {
  return left.size === right.size && [...left].every((item) => right.has(item));
}

function disjoint(left, right) {
  return ![...left].some((item) => right.has(item));
}

function tokenJaccard(left, right) {
  const a = new Set(normalizeText(left).split(' ').filter(Boolean));
  const b = new Set(normalizeText(right).split(' ').filter(Boolean));
  if (!a.size || !b.size) return 0;
  const intersection = [...a].filter((item) => b.has(item)).length;
  return intersection / new Set([...a, ...b]).size;
}

export function featureVector(titleA, artistA, titleB, artistB) {
  const a = parseListing(titleA, artistA);
  const b = parseListing(titleB, artistB);
  const primaryA = peopleNorms(a.primaryArtists);
  const primaryB = peopleNorms(b.primaryArtists);
  const featuresA = peopleNorms(a.featuredArtists);
  const featuresB = peopleNorms(b.featuredArtists);
  const detailA = new Set(a.detailTokens);
  const detailB = new Set(b.detailTokens);
  const yearsA = versionYears(a.title);
  const yearsB = versionYears(b.title);
  const flagsA = new Set(a.flags);
  const flagsB = new Set(b.flags);
  const bothVersions = Boolean(flagsA.size && flagsB.size);
  const flagsDiffer = !setsEqual(flagsA, flagsB);
  const detailConflict = Boolean(
    bothVersions
    && setsEqual(flagsA, flagsB)
    && (detailA.size || detailB.size)
    && !setsEqual(detailA, detailB)
    && detailTokensConflict(detailA, detailB),
  );
  const directVersionConflict = Boolean(
    (bothVersions && flagsDiffer)
    || detailConflict
    || (bothVersions && yearsA.size && yearsB.size && disjoint(yearsA, yearsB)),
  );
  const coreExact = Boolean(a.normCoreTitle && a.normCoreTitle === b.normCoreTitle);
  const featureConflict = Boolean(featuresA.size && featuresB.size && disjoint(featuresA, featuresB));
  const primaryFuzzyOverlap = fuzzyOverlapRatio(primaryA, primaryB);
  const featureFuzzyOverlap = fuzzyOverlapRatio(featuresA, featuresB);
  const featureFuzzyConflict = Boolean(featuresA.size && featuresB.size && featureFuzzyOverlap < 0.5);
  const featureMissing = Boolean((featuresA.size && !featuresB.size) || (featuresB.size && !featuresA.size));
  const featureMarkerA = /feat|featuring|ft /.test(a.normTitle);
  const featureMarkerB = /feat|featuring|ft /.test(b.normTitle);

  return [
    Number(Boolean(a.normTitle && a.normTitle === b.normTitle)),
    Number(Boolean(compactText(a.title) && compactText(a.title) === compactText(b.title))),
    fuzzyRatio(a.normTitle, b.normTitle),
    partialRatio(a.normTitle, b.normTitle),
    tokenSetRatio(a.normTitle, b.normTitle),
    Number(coreExact),
    Number(Boolean(compactText(a.coreTitle) && compactText(a.coreTitle) === compactText(b.coreTitle))),
    fuzzyRatio(a.normCoreTitle, b.normCoreTitle),
    tokenSetRatio(a.normCoreTitle, b.normCoreTitle),
    tokenJaccard(a.coreTitle, b.coreTitle),
    Number(Boolean(a.normCoreTitle && b.normCoreTitle && (a.normCoreTitle.includes(b.normCoreTitle) || b.normCoreTitle.includes(a.normCoreTitle)))),
    Number(Boolean(a.normArtist && a.normArtist === b.normArtist)),
    fuzzyRatio(a.normArtist, b.normArtist),
    Number(Boolean(primaryA.size && setsEqual(primaryA, primaryB))),
    overlapRatio(primaryA, primaryB),
    jaccard(primaryA, primaryB),
    bestPersonRatio(primaryA, primaryB),
    primaryFuzzyOverlap,
    Math.min(Math.abs(primaryA.size - primaryB.size), 4) / 4,
    Number(!featuresA.size && !featuresB.size),
    Number(Boolean(featuresA.size && setsEqual(featuresA, featuresB))),
    overlapRatio(featuresA, featuresB),
    jaccard(featuresA, featuresB),
    featureFuzzyOverlap,
    Number(featureFuzzyConflict),
    Number(featureMissing),
    Number(featureConflict),
    Number(featureMarkerA !== featureMarkerB),
    Number(setsEqual(flagsA, flagsB)),
    Number(!flagsA.size && !flagsB.size),
    jaccard(flagsA, flagsB),
    Math.min(Math.abs(flagsA.size - flagsB.size), 4) / 4,
    Number(Boolean(flagsA.size) !== Boolean(flagsB.size)),
    Number(directVersionConflict),
    Number(Boolean(detailA.size && setsEqual(detailA, detailB))),
    jaccard(detailA, detailB),
    Number(detailConflict),
    Number(Boolean(yearsA.size && yearsB.size && disjoint(yearsA, yearsB))),
    Number(coreExact && flagsDiffer),
    Number(coreExact && setsEqual(flagsA, flagsB)),
    Number(coreExact && primaryA.size && primaryB.size && !disjoint(primaryA, primaryB)),
    Math.min(codePoints(a.normTitle).length, codePoints(b.normTitle).length) / Math.max(1, Math.max(codePoints(a.normTitle).length, codePoints(b.normTitle).length)),
    Math.min(codePoints(a.normArtist).length, codePoints(b.normArtist).length) / Math.max(1, Math.max(codePoints(a.normArtist).length, codePoints(b.normArtist).length)),
  ];
}

function binIndex(value, thresholds) {
  let low = 0;
  let high = thresholds.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (value <= thresholds[middle]) high = middle;
    else low = middle + 1;
  }
  return low;
}

export function scoreFeatureVector(vector) {
  const binned = vector.map((value, index) => binIndex(Math.fround(value), BIN_THRESHOLDS[index]));
  let raw = SONG_MODEL.baseline;
  for (const nodes of SONG_MODEL.trees) {
    let nodeIndex = 0;
    while (!nodes[nodeIndex][5]) {
      const node = nodes[nodeIndex];
      nodeIndex = binned[node[1]] <= node[2] ? node[3] : node[4];
    }
    raw += nodes[nodeIndex][0];
  }
  return 1 / (1 + Math.exp(-raw));
}

export function scoreSongPair(titleA, artistA, titleB, artistB) {
  return scoreFeatureVector(featureVector(titleA, artistA, titleB, artistB));
}

export function sameRecording(titleA, artistA, titleB, artistB) {
  return scoreSongPair(titleA, artistA, titleB, artistB) >= SONG_MODEL.threshold;
}

export const SONG_MODEL_THRESHOLD = SONG_MODEL.threshold;
