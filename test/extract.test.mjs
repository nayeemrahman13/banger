import test from 'node:test';
import assert from 'node:assert/strict';
import { extractSongs, extractUrls, inferTextCandidates, parseMusicUrl } from '../src/extract.mjs';
test('ordinary chat without music wording yields no songs', async () => {
  const emptyFetch = async () => Response.json({ results: [] });
  const result = await extractSongs('happy birthday!\nhope you have the best day\nsee you next weekend', { fetchImpl: emptyFetch });
  assert.deepEqual(result.songs, []);
  assert.deepEqual(result.appleQueries, []);
});


test('extractUrls finds and trims music links', () => {
  assert.deepEqual(extractUrls('listen https://open.spotify.com/track/abc123, then https://music.apple.com/us/song/x/1445304939!'), [
    'https://open.spotify.com/track/abc123',
    'https://music.apple.com/us/song/x/1445304939',
  ]);
});

test('parseMusicUrl parses Spotify and Apple song links', () => {
  assert.equal(parseMusicUrl('https://open.spotify.com/track/11dFghVXANMlKmJXsNCbNl?si=x').spotifyId, '11dFghVXANMlKmJXsNCbNl');
  assert.equal(parseMusicUrl('spotify:track:abc123').spotifyId, 'abc123');
  assert.equal(parseMusicUrl('https://music.apple.com/us/song/cut-to-the-feeling/1445304939').appleId, '1445304939');
  assert.equal(parseMusicUrl('https://music.apple.com/us/album/kiss/1445304934?i=1445304939').appleId, '1445304939');
  assert.equal(parseMusicUrl('https://geo.itunes.apple.com/us/album/the-journey/id1023678446?i=1023678453&mt=1&app=music').appleId, '1023678453');
  assert.equal(parseMusicUrl('https://itunes.apple.com/us/album/monsieur-cousteau/id496076893?i=496076903').appleId, '496076903');
  assert.equal(parseMusicUrl('https://music.apple.com.evil.example/us/song/x/1445304939'), null);
});

test('inferTextCandidates handles delimited and adjacent song lines', () => {
  const candidates = inferTextCandidates('Cut To The Feeling - Carly Rae Jepsen\nPink Pony Club\nChappell Roan', { includeAdjacent: true });
  assert.ok(candidates.some((song) => song.title === 'Cut To The Feeling' && song.artist === 'Carly Rae Jepsen'));
  assert.ok(candidates.some((song) => song.title === 'Pink Pony Club' && song.artist === 'Chappell Roan'));
});

test('extractSongs resolves direct links with injected fetch', async () => {
  const fetchImpl = async (url) => {
    const value = String(url);
    if (value.startsWith('https://open.spotify.com/track/')) {
      return new Response('<meta property="og:title" content="Spotify Song"><meta property="og:description" content="Artist One · Spotify Song · Song · 2017">', { status: 200 });
    }
    if (value.startsWith('https://itunes.apple.com/lookup')) {
      return Response.json({ results: [{ kind: 'song', trackName: 'Apple Song', artistName: 'Artist Two', trackId: 1445304939 }] });
    }
    return new Response('not found', { status: 404 });
  };
  const result = await extractSongs('https://open.spotify.com/track/abc\nhttps://music.apple.com/us/song/x/1445304939', { fetchImpl });
  const direct = result.songs.filter((song) => song.service);
  assert.equal(direct.length, 2);
  assert.deepEqual(direct.map((song) => song.title).sort(), ['Apple Song', 'Spotify Song']);
  assert.deepEqual([...result.appleQueries].sort(), ['Apple Song Artist Two', 'Spotify Song Artist One']);
});

test('extractSongs dedupes direct-link metadata against matching text', async () => {
  const fetchImpl = async (url) => {
    if (String(url).startsWith('https://open.spotify.com/track/')) {
      return new Response('<meta property="og:title" content="Cut To The Feeling"><meta property="og:description" content="Carly Rae Jepsen · Cut To The Feeling · Song · 2017">', { status: 200 });
    }
    return new Response('not found', { status: 404 });
  };
  const result = await extractSongs('Cut To The Feeling - Carly Rae Jepsen\nhttps://open.spotify.com/track/abc', { fetchImpl });
  assert.equal(result.songs.length, 1);
  assert.equal(result.songs[0].service, 'spotify');
});


function catalogFetch() {
  return async (url) => {
    const term = new URL(String(url)).searchParams.get('term')?.toLowerCase() || '';
    const results = [];
    if (term.includes('espresso') || term.includes('expresso') || term.includes('sabrina') || term.includes('carpentar')) {
      results.push(
        { kind: 'song', trackName: 'Espresso (On Vacation Version)', artistName: 'Sabrina Carpenter', collectionName: 'Espresso', trackId: 2 },
        { kind: 'song', trackName: 'Espresso', artistName: 'Sabrina Carpenter', collectionName: "Short n' Sweet", trackId: 1 },
      );
    }
    if (term.includes('pink') || term.includes('pony') || term.includes('chappell') || term.includes('roan')) {
      results.push({ kind: 'song', trackName: 'Pink Pony Club', artistName: 'Chappell Roan', collectionName: 'The Rise and Fall of a Midwest Princess', trackId: 3 });
    }
    return Response.json({ results });
  };
}

test('text extraction validates, pairs, and corrects music candidates conservatively', async () => {
  const cases = [
    {
      name: 'screenshot UI noise',
      text: "9:41\nEspresso\nSabrina Carpenter\nShort n' Sweet\nLyrics\nShare",
      expected: [['Espresso', 'Sabrina Carpenter']],
    },
    {
      name: 'adjacent songs do not cross-pair',
      text: 'pink pony club\nchappell roan\nespresso\nsabrina carpenter',
      expected: [['Pink Pony Club', 'Chappell Roan'], ['Espresso', 'Sabrina Carpenter']],
    },
    {
      name: 'typos canonicalize',
      text: 'expresso - Sabrina Carpentar',
      expected: [['Espresso', 'Sabrina Carpenter']],
    },
    {
      name: 'chat wording is stripped',
      text: 'you have to listen to Pink Pony Club by Chappell Roan',
      expected: [['Pink Pony Club', 'Chappell Roan']],
    },
  ];
  for (const item of cases) {
    const result = await extractSongs(item.text, { fetchImpl: catalogFetch() });
    assert.deepEqual(result.songs.map((song) => [song.title, song.artist]), item.expected, item.name);
  }
});
