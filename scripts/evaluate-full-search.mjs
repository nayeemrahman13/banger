import { readFile, writeFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { searchCatalog, selectCatalogMatch } from '../src/extract.mjs';

const FIXTURE = new URL('../test/fixtures/apple-search-evaluation.json', import.meta.url);

const SEED_QUERIES = [
  'Espresso Sabrina Carpenter',
  'Billie Jean Michael Jackson',
  'Rolling in the Deep Adele',
  'Blinding Lights The Weeknd',
  'Shape of You Ed Sheeran',
  'Uptown Funk Mark Ronson Bruno Mars',
  'Empire State of Mind JAY-Z Alicia Keys',
  'Stan Eminem Dido',
  'Fix You Coldplay',
  'Wonderwall Oasis',
  'Mr. Brightside The Killers',
  'Take On Me a-ha',
  'Levitating Dua Lipa',
  'Closer The Chainsmokers Halsey',
  'Stay Zedd Alessia Cara',
  'I Will Always Love You Whitney Houston',
  'Teenage Dream Katy Perry',
  'The Scientist Coldplay',
  'Hello Adele',
  'Lose Yourself Eminem',
];

function normalizeKey(value) {
  return String(value || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').trim();
}

function sameListing(result, title, artist) {
  return normalizeKey(result.trackName) === normalizeKey(title) && normalizeKey(result.artistName) === normalizeKey(artist);
}

async function collect() {
  const scenarios = [];
  const seen = new Set();
  for (const seed of SEED_QUERIES) {
    const seedResults = await searchCatalog(fetch, seed, 'US');
    const interesting = seedResults.filter((result, index) => (
      index === 0
      || /[[(].*(remix|live|acoustic|version|edit|remaster|instrumental|karaoke|demo|feat\.?|featuring)/i.test(result.trackName)
      || /\bfeat\.?|\bfeaturing\b|·/.test(result.artistName)
    )).slice(0, 4);
    for (const wanted of interesting) {
      const key = `${wanted.trackId}:${wanted.trackName}:${wanted.artistName}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const results = await searchCatalog(fetch, `${wanted.trackName} ${wanted.artistName}`, 'US');
      scenarios.push({
        query: { title: wanted.trackName, artist: wanted.artistName },
        correctTrackId: String(wanted.trackId),
        seed,
        results,
      });
      console.error(`collected ${scenarios.length}: ${wanted.trackName} — ${wanted.artistName}`);
    }
  }
  const fixture = {
    source: 'Apple Music public catalog search pages, collected for matcher evaluation; no user messages or Spotify data.',
    collectedAt: new Date().toISOString(),
    scenarios,
  };
  await writeFile(FIXTURE, `${JSON.stringify(fixture, null, 2)}\n`);
  console.error(`wrote ${scenarios.length} scenarios`);
}

function outcome(selection, scenario) {
  if (!selection) return 'missed';
  if (String(selection.result.trackId) === scenario.correctTrackId) return 'correct';
  return sameListing(selection.result, scenario.query.title, scenario.query.artist) ? 'correct' : 'wrong';
}

function movedFeatureCredit(scenario) {
  let title = scenario.query.title;
  let artist = scenario.query.artist;
  const match = title.match(/\s*[([]feat\.\s*([^\]()]+)[\])]/i);
  if (!match) return null;
  title = `${title.replace(match[0], '')}`.replace(/\s+/g, ' ').trim();
  artist = `${artist} feat. ${match[1].trim()}`;
  return { title, artist };
}

function plainSpelling(scenario) {
  const title = scenario.query.title
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[()\[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  const artist = scenario.query.artist.replace(/\s+/g, ' ').trim().toLowerCase();
  return { title, artist };
}

function withoutFeatureCredit(scenario) {
  const title = scenario.query.title.replace(/\s*[([]feat\.\s*[^\]()]+[\])]/ig, '').replace(/\s+/g, ' ').trim();
  if (title === scenario.query.title) return null;
  return { title, artist: scenario.query.artist };
}

function queryVariants(scenario) {
  const variants = [{ name: 'exact', query: scenario.query }];
  for (const [name, query] of [
    ['feature-in-artist', movedFeatureCredit(scenario)],
    ['plain-spelling', plainSpelling(scenario)],
    ['feature-omitted', withoutFeatureCredit(scenario)],
  ]) {
    if (query && (query.title !== scenario.query.title || query.artist !== scenario.query.artist)) variants.push({ name, query });
  }
  return variants;
}

function evaluateFixture(fixture) {
  const usable = [];
  let unavailable = 0;
  for (const scenario of fixture.scenarios) {
    const correct = scenario.results.find((result) => String(result.trackId) === scenario.correctTrackId && sameListing(result, scenario.query.title, scenario.query.artist));
    if (correct) usable.push(scenario);
    else unavailable += 1;
  }

  const systems = { legacy: {}, model: {} };
  const details = [];
  for (const [name, useModel] of [['legacy', false], ['model', true]]) {
    const counts = { correct: 0, wrong: 0, missed: 0 };
    const byVariant = {};
    let elapsedMs = 0;
    let comparisons = 0;
    let searches = 0;
    for (const scenario of usable) {
      for (const variant of queryVariants(scenario)) {
        searches += 1;
        const started = performance.now();
        const selection = selectCatalogMatch(variant.query, scenario.results, { useModel });
        elapsedMs += performance.now() - started;
        comparisons += scenario.results.length;
        const result = outcome(selection, scenario);
        counts[result] += 1;
        byVariant[variant.name] ||= { correct: 0, wrong: 0, missed: 0, total: 0 };
        byVariant[variant.name][result] += 1;
        byVariant[variant.name].total += 1;
        if (name === 'model' || result !== 'correct') {
          details.push({
            system: name,
            variant: variant.name,
            outcome: result,
            query: variant.query,
            target: scenario.query,
            correctTrackId: scenario.correctTrackId,
            selected: selection ? { trackId: String(selection.result.trackId), title: selection.result.trackName, artist: selection.result.artistName } : null,
          });
        }
      }
    }
    for (const variant of Object.values(byVariant)) {
      variant.correctRate = variant.correct / variant.total;
      variant.wrongRate = variant.wrong / variant.total;
      variant.missRate = variant.missed / variant.total;
    }
    systems[name] = {
      ...counts,
      total: searches,
      correctRate: counts.correct / searches,
      wrongRate: counts.wrong / searches,
      missRate: counts.missed / searches,
      byVariant,
      selectionMs: elapsedMs,
      avgMsPerSearch: elapsedMs / searches,
      avgMsPerCandidate: elapsedMs / comparisons,
      comparisons,
    };
  }
  const benchmark = {};
  for (const [name, useModel] of [['legacy', false], ['model', true]]) {
    const queries = usable.flatMap((scenario) => queryVariants(scenario).map((variant) => [variant.query, scenario.results]));
    for (const [query, results] of queries) selectCatalogMatch(query, results, { useModel });
    const repetitions = [];
    for (let repetition = 0; repetition < 5; repetition += 1) {
      const started = performance.now();
      let comparisons = 0;
      for (const [query, results] of queries) {
        selectCatalogMatch(query, results, { useModel });
        comparisons += results.length;
      }
      repetitions.push({ elapsedMs: performance.now() - started, comparisons });
    }
    repetitions.sort((a, b) => a.elapsedMs - b.elapsedMs);
    const median = repetitions[Math.floor(repetitions.length / 2)];
    benchmark[name] = {
      avgMsPerSearch: median.elapsedMs / queries.length,
      avgMsPerCandidate: median.elapsedMs / median.comparisons,
      benchmarkSearches: queries.length,
      benchmarkRepetitions: repetitions.length,
    };
  }
  return {
    fixtureScenarios: fixture.scenarios.length,
    evaluatedSearches: usable.length,
    unavailableCorrectRows: unavailable,
    systems,
    benchmark,
    addedDelayMsPerSearch: benchmark.model.avgMsPerSearch - benchmark.legacy.avgMsPerSearch,
    addedDelayMsPerCandidate: benchmark.model.avgMsPerCandidate - benchmark.legacy.avgMsPerCandidate,
    details,
  };
}

const collectMode = process.argv.includes('--collect');
if (collectMode) {
  await collect();
} else {
  const fixture = JSON.parse(await readFile(FIXTURE, 'utf8'));
  console.log(JSON.stringify(evaluateFixture(fixture), null, 2));
}
