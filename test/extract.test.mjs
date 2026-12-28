import test from 'node:test';
import assert from 'node:assert/strict';
import { extractSongs, extractUrls, inferTextCandidates, parseMusicUrl } from '../src/extract.mjs';
const emptyFetch = async () => Response.json({ results: [] });
test('ordinary chat without music wording yields no songs', async () => {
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
test('explicit song wording beside a Spotify link can still match Apple Music without Spotify metadata', async () => {
  const fetchImpl = async (url) => {
    if (String(url).startsWith('https://music.apple.com/us/search')) {
      return new Response(appleSearchHtml([{ trackName: 'Pink Pony Club', artistName: 'Chappell Roan', trackId: 1675173768 }]), { status: 200 });
    }
    return new Response('not found', { status: 404 });
  };
  const result = await extractSongs('listen to Pink Pony Club by Chappell Roan\nhttps://open.spotify.com/track/abc', { fetchImpl, target: 'apple' });
  assert.equal(result.songs.length, 1);
  assert.equal(result.songs[0].title, 'Pink Pony Club');
  assert.equal(result.songs[0].artist, 'Chappell Roan');
  assert.deepEqual(result.appleQueries, ['Pink Pony Club Chappell Roan']);
});

test('separate title and artist beside a Spotify link can match Apple Music', async () => {
  const result = await extractSongs('Pink Pony Club\nChappell Roan\nhttps://open.spotify.com/track/abc', { fetchImpl: catalogFetch(), target: 'apple' });
  assert.ok(result.songs.some((song) => song.title === 'Pink Pony Club' && song.artist === 'Chappell Roan'));
});

test('direct Apple links do not send surrounding private text to Apple search', async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (String(url).startsWith('https://itunes.apple.com/lookup')) {
      return Response.json({ results: [{ kind: 'song', trackName: 'Apple Song', artistName: 'Artist Two', trackId: 1 }] });
    }
    return new Response('not found', { status: 404 });
  };
  await extractSongs('secret plan\nhttps://music.apple.com/us/song/x/1\nanother private line', { fetchImpl, target: 'apple' });
  assert.ok(!calls.some((url) => url.startsWith('https://music.apple.com/us/search')));
});

test('Spotify targets do not infer extra text beside direct links', async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    return new Response('not found', { status: 404 });
  };
  const result = await extractSongs('Pink Pony Club\nChappell Roan\nhttps://open.spotify.com/track/abc', { fetchImpl, target: 'spotify' });
  assert.equal(result.songs.length, 1);
  assert.equal(result.songs[0].spotifyId, 'abc');
  assert.ok(!calls.some((url) => url.startsWith('https://music.apple.com/us/search')));
});



test('extractSongs resolves direct links without scraping Spotify pages', async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    const value = String(url);
    calls.push(value);
    if (value.startsWith('https://itunes.apple.com/lookup')) {
      return Response.json({ results: [{ kind: 'song', trackName: 'Apple Song', artistName: 'Artist Two', trackId: 1445304939 }] });
    }
    return new Response('not found', { status: 404 });
  };
  const result = await extractSongs('https://open.spotify.com/track/abc\nhttps://music.apple.com/us/song/x/1445304939', { fetchImpl });
  const direct = result.songs.filter((song) => song.service);
  assert.equal(direct.length, 2);
  assert.equal(direct.find((song) => song.service === 'spotify').spotifyId, 'abc');
  assert.equal(direct.find((song) => song.service === 'spotify').title, undefined);
  assert.equal(direct.find((song) => song.service === 'apple').title, 'Apple Song');
  assert.deepEqual(result.appleQueries, ['Apple Song Artist Two']);
  assert.ok(!calls.some((url) => url.startsWith('https://open.spotify.com/track/')));
});

test('direct music links do not trigger text inference from the rest of the message', async () => {
  const result = await extractSongs('https://open.spotify.com/track/abc\nsecret plan\nanother private line', { fetchImpl: emptyFetch });
  assert.equal(result.songs.length, 1);
  assert.equal(result.songs[0].spotifyId, 'abc');
  assert.equal(result.songs[0].title, undefined);
});

test('Apple-targeted extraction treats bare Spotify links as restricted rather than scraping them', async () => {
  const result = await extractSongs('https://open.spotify.com/track/abc', { fetchImpl: emptyFetch, target: 'apple' });
  assert.equal(result.songs.length, 0);
  assert.equal(result.unsupported[0].reason, 'spotify_transfer_restricted');
});

test('Spotify-targeted extraction keeps direct track ids actionable', async () => {
  const result = await extractSongs('https://open.spotify.com/track/abc', { fetchImpl: emptyFetch, target: 'spotify' });
  assert.equal(result.songs.length, 1);
  assert.equal(result.songs[0].spotifyId, 'abc');
});


function appleSearchHtml(entries) {
  const items = entries.map((entry, index) => ({
    id: `top-search-section - top - ${entry.trackId || index + 1}`,
    title: entry.trackName,
    subtitle: `Song · ${entry.artistName}`,
    subtitleLinks: entry.subtitleLinks,
    itemKind: entry.itemKind || 'songs',
    contentDescriptor: {
      kind: 'song',
      identifiers: { storeAdamID: String(entry.trackId || index + 1) },
      url: entry.trackViewUrl,
    },
  }));
  const data = { data: [{ data: { sections: [{ items }] } }] };
  return `<script type="application/json" id="serialized-server-data">${JSON.stringify(data)}</script>`;
}

function catalogFetch() {
  return async (url) => {
    const term = new URL(String(url)).searchParams.get('term')?.toLowerCase() || '';
    const results = [];
    if (term.includes('espresso') || term.includes('expresso') || term.includes('sabrina') || term.includes('carpentar')) {
      results.push(
        { trackName: 'Espresso (On Vacation Version)', artistName: 'Sabrina Carpenter', trackId: 2 },
        { trackName: 'Espresso', artistName: 'Sabrina Carpenter', trackId: 1 },
      );
    }
    if (term.includes('pink') || term.includes('pony') || term.includes('chappell') || term.includes('roan')) {
      results.push({ trackName: 'Pink Pony Club', artistName: 'Chappell Roan', trackId: 3 });
    }
    return new Response(appleSearchHtml(results), { status: 200 });
  };
}


test('exact catalog rows beat continuous-mix duplicates', async () => {
  const html = appleSearchHtml([
    { trackName: 'Espresso (Mixed)', artistName: 'Sabrina Carpenter', trackId: 70 },
    { trackName: 'Espresso', artistName: 'Sabrina Carpenter', trackId: 71 },
  ]);
  const result = await extractSongs('Espresso - Sabrina Carpenter', { fetchImpl: async () => new Response(html, { status: 200 }) });
  assert.deepEqual(result.songs.map((song) => [song.title, song.catalogId]), [['Espresso', '71']]);
});

test('continuous-mix rows do not satisfy unmixed requests', async () => {
  const html = appleSearchHtml([{ trackName: 'Closer (feat. Halsey) [Mixed]', artistName: 'The Chainsmokers', trackId: 72 }]);
  const result = await extractSongs('Closer (feat. Halsey) - The Chainsmokers', { fetchImpl: async () => new Response(html, { status: 200 }) });
  assert.deepEqual(result.songs, []);
});

test('medley rows with extra songs are rejected', async () => {
  const html = appleSearchHtml([{ trackName: 'Stan (feat. Dido) / Babylon Boy (Mixed)', artistName: 'Cham & Eminem', trackId: 73 }]);
  const result = await extractSongs('Stan (feat. Dido) [Mixed] - Eminem', { fetchImpl: async () => new Response(html, { status: 200 }) });
  assert.deepEqual(result.songs, []);
});

test('feature credits moved into the artist still select the requested remix', async () => {
  const html = appleSearchHtml([
    { trackName: 'Uptown Funk (feat. Bruno Mars) [Dave Audé Remix] [Mixed]', artistName: 'Mark Ronson', trackId: 74 },
    { trackName: 'Uptown Funk (feat. Bruno Mars) [Dave Audé Remix]', artistName: 'Mark Ronson', trackId: 75 },
    { trackName: 'Uptown Funk (feat. Bruno Mars)', artistName: 'Mark Ronson', trackId: 76 },
  ]);
  const result = await extractSongs('Uptown Funk [Dave Audé Remix] - Mark Ronson feat. Bruno Mars', { fetchImpl: async () => new Response(html, { status: 200 }) });
  assert.deepEqual(result.songs.map((song) => [song.title, song.catalogId]), [['Uptown Funk (feat. Bruno Mars) [Dave Audé Remix]', '75']]);
});


test('version typos prefer the intended live recording', async () => {
  const html = appleSearchHtml([
    { trackName: 'Fix You', artistName: 'Coldplay', trackId: 80 },
    { trackName: 'Fix You (Live)', artistName: 'Coldplay', trackId: 81 },
  ]);
  const result = await extractSongs('Fix You (Lvie) - Coldplay', { fetchImpl: async () => new Response(html, { status: 200 }) });
  assert.deepEqual(result.songs.map((song) => [song.title, song.catalogId]), [['Fix You (Live)', '81']]);
});


test('different medley second songs do not match', async () => {
  const html = appleSearchHtml([{ trackName: 'Stan / Believe (Mixed)', artistName: 'Eminem', trackId: 82 }]);
  const result = await extractSongs('Stan / Babylon Boy (Mixed) - Eminem', { fetchImpl: async () => new Response(html, { status: 200 }) });
  assert.deepEqual(result.songs, []);
});

test('slashes inside live recording dates are not medleys', async () => {
  const html = appleSearchHtml([{ trackName: 'Mr. Brightside (Live at Connect / 2004)', artistName: 'The Killers', trackId: 83 }]);
  const result = await extractSongs('Mr. Brightside (Live) - The Killers', { fetchImpl: async () => new Response(html, { status: 200 }) });
  assert.deepEqual(result.songs.map((song) => [song.title, song.catalogId]), [['Mr. Brightside (Live at Connect / 2004)', '83']]);
});


test('short-title typos still canonicalize without accepting fragments', async () => {
  const typoHtml = appleSearchHtml([{ trackName: 'Stay', artistName: 'Zedd & Alessia Cara', trackId: 84 }]);
  const typo = await extractSongs('Stayy - Zedd & Alessia Cara', { fetchImpl: async () => new Response(typoHtml, { status: 200 }) });
  assert.deepEqual(typo.songs.map((song) => [song.title, song.catalogId]), [['Stay', '84']]);
  const fragmentHtml = appleSearchHtml([{ trackName: 'One', artistName: 'U2', trackId: 85 }]);
  const fragment = await extractSongs('One Tree Hill - U2', { fetchImpl: async () => new Response(fragmentHtml, { status: 200 }) });
  assert.deepEqual(fragment.songs, []);
});


test('unbracketed feature credits do not hide short songs', async () => {
  const html = appleSearchHtml([{ trackName: 'Stan (feat. Dido)', artistName: 'Eminem', trackId: 86 }]);
  const result = await extractSongs('Stan ft. Dido - Eminem', { fetchImpl: async () => new Response(html, { status: 200 }) });
  assert.deepEqual(result.songs.map((song) => [song.title, song.catalogId]), [['Stan (feat. Dido)', '86']]);
});


test('guest typos and split guest credits still validate', async () => {
  const typoHtml = appleSearchHtml([{ trackName: 'Closer (feat. Halsey)', artistName: 'The Chainsmokers', trackId: 87 }]);
  const typo = await extractSongs('Closer (feat. Halsay) - The Chainsmokers', { fetchImpl: async () => new Response(typoHtml, { status: 200 }) });
  assert.deepEqual(typo.songs.map((song) => [song.title, song.catalogId]), [['Closer (feat. Halsey)', '87']]);
  const splitHtml = appleSearchHtml([{ trackName: 'Base Song (feat. Guest One)', artistName: 'Main Artist · Guest Two', trackId: 88 }]);
  const split = await extractSongs('Base Song (feat. Guest One & Guest Two) - Main Artist', { fetchImpl: async () => new Response(splitHtml, { status: 200 }) });
  assert.deepEqual(split.songs.map((song) => [song.title, song.catalogId]), [['Base Song (feat. Guest One)', '88']]);
});


test('unbracketed feature stripping preserves following version markers', async () => {
  const html = appleSearchHtml([{ trackName: 'Base Song ft. Guest (Live)', artistName: 'Main Artist', trackId: 89 }]);
  const result = await extractSongs('Base Song ft. Guest - Main Artist', { fetchImpl: async () => new Response(html, { status: 200 }) });
  assert.deepEqual(result.songs, []);
});


test('one catalog guest cannot satisfy two similar requested guests', async () => {
  const html = appleSearchHtml([{ trackName: 'Base Song Title', artistName: 'Main Artist · Alyssa', trackId: 90 }]);
  const result = await extractSongs('Base Song Title (feat. Alyssa & Alissa) - Main Artist', { fetchImpl: async () => new Response(html, { status: 200 }) });
  assert.deepEqual(result.songs, []);
});


test('guest names resembling version words do not trigger version filters', async () => {
  const html = appleSearchHtml([{ trackName: 'Base Song', artistName: 'Main Artist · Love', trackId: 91 }]);
  const result = await extractSongs('Base Song (feat. Love) - Main Artist', { fetchImpl: async () => new Response(html, { status: 200 }) });
  assert.deepEqual(result.songs.map((song) => [song.title, song.catalogId]), [['Base Song', '91']]);
});


test('medley matching accepts minor typos and mixed spelling variants', async () => {
  const typoHtml = appleSearchHtml([{ trackName: 'Massive / Massive (Mixed)', artistName: 'Main Artist', trackId: 92 }]);
  const typo = await extractSongs('Massive / Masive (Mixed) - Main Artist', { fetchImpl: async () => new Response(typoHtml, { status: 200 }) });
  assert.deepEqual(typo.songs.map((song) => [song.title, song.catalogId]), [['Massive / Massive (Mixed)', '92']]);
  const dashHtml = appleSearchHtml([{ trackName: 'Massive / Attack - Mixed', artistName: 'Main Artist', trackId: 93 }]);
  const dash = await extractSongs('Massive / Attack (Mixed) - Main Artist', { fetchImpl: async () => new Response(dashHtml, { status: 200 }) });
  assert.deepEqual(dash.songs.map((song) => [song.title, song.catalogId]), [['Massive / Attack - Mixed', '93']]);
});


test('short title fragments with meaningful added letters do not match', async () => {
  const html = appleSearchHtml([{ trackName: 'Here', artistName: 'Same Artist', trackId: 94 }]);
  const result = await extractSongs('Her - Same Artist', { fetchImpl: async () => new Response(html, { status: 200 }) });
  assert.deepEqual(result.songs, []);
});


test('collaboration text does not hide typoed live requests', async () => {
  const studioHtml = appleSearchHtml([{ trackName: 'Base Song Title', artistName: 'Main Artist', trackId: 95 }]);
  const studio = await extractSongs('Base Song Title (with Orchestra, Lvie) - Main Artist', { fetchImpl: async () => new Response(studioHtml, { status: 200 }) });
  assert.deepEqual(studio.songs, []);
  const liveHtml = appleSearchHtml([{ trackName: 'Base Song Title (Live)', artistName: 'Main Artist', trackId: 96 }]);
  const live = await extractSongs('Base Song Title (with Orchestra, Lvie) - Main Artist', { fetchImpl: async () => new Response(liveHtml, { status: 200 }) });
  assert.deepEqual(live.songs.map((song) => [song.title, song.catalogId]), [['Base Song Title (Live)', '96']]);
});


test('title-only guest names do not trigger version typo filters', async () => {
  const html = appleSearchHtml([{ trackName: 'Solo (feat. Demi Lovato)', artistName: 'Main Artist', trackId: 97 }]);
  const result = await extractSongs('Solo (featuring Demi Lovato) - Main Artist', { fetchImpl: async () => new Response(html, { status: 200 }) });
  assert.deepEqual(result.songs.map((song) => [song.title, song.catalogId]), [['Solo (feat. Demi Lovato)', '97']]);
});

test('artist names outside guest credits do not hide version typos', async () => {
  const html = appleSearchHtml([{ trackName: 'Alone Again Or', artistName: 'Love', trackId: 98 }]);
  const result = await extractSongs('Alone Again Or (Love at the Fillmore) - Love', { fetchImpl: async () => new Response(html, { status: 200 }) });
  assert.deepEqual(result.songs, []);
});


test('parenthesized catalog artist names do not trigger version typo filters', async () => {
  const html = appleSearchHtml([{ trackName: 'Solo', artistName: 'Main Artist · Demi Lovato', trackId: 99 }]);
  const result = await extractSongs('Solo (Demi Lovato) - Main Artist', { fetchImpl: async () => new Response(html, { status: 200 }) });
  assert.deepEqual(result.songs.map((song) => [song.title, song.catalogId]), [['Solo', '99']]);
});


test('catalog-backed parentheses do not loosen short title matching', async () => {
  const html = appleSearchHtml([{ trackName: 'Her', artistName: 'Love', trackId: 100 }]);
  const result = await extractSongs('Hero (Love) - Love', { fetchImpl: async () => new Response(html, { status: 200 }) });
  assert.deepEqual(result.songs, []);
});


test('parenthesized artist credits do not inflate short titles', async () => {
  const html = appleSearchHtml([{ trackName: 'Fix You', artistName: 'Coldplay', trackId: 101 }]);
  const result = await extractSongs('Fix (Coldplay) - Coldplay', { fetchImpl: async () => new Response(html, { status: 200 }) });
  assert.deepEqual(result.songs, []);
});

test('parenthesized artist credits still allow repeated-letter typos', async () => {
  const html = appleSearchHtml([{ trackName: 'Stay', artistName: 'Zedd & Alessia Cara', trackId: 102 }]);
  const result = await extractSongs('Stayy (Zedd) - Zedd & Alessia Cara', { fetchImpl: async () => new Response(html, { status: 200 }) });
  assert.deepEqual(result.songs.map((song) => [song.title, song.catalogId]), [['Stay', '102']]);
});

test('non-Latin vowel marks distinguish different titles', async () => {
  const html = appleSearchHtml([{ trackName: 'दिल', artistName: 'Artist', trackId: 40 }]);
  const result = await extractSongs('दाल - Artist', { fetchImpl: async () => new Response(html, { status: 200 }) });
  assert.deepEqual(result.songs, []);
});

test('one named collaborator matches joined catalog artists', async () => {
  const html = appleSearchHtml([{ trackName: 'Collab Song', artistName: 'ignored', subtitleLinks: [{ title: 'First Artist' }, { title: 'Second Artist' }], trackId: 41 }]);
  const result = await extractSongs('Collab Song - Second Artist', { fetchImpl: async () => new Response(html, { status: 200 }) });
  assert.deepEqual(result.songs.map((song) => [song.title, song.artist]), [['Collab Song', 'First Artist · Second Artist']]);
});

test('requested collaborations do not validate as solo tracks', async () => {
  const html = appleSearchHtml([{ trackName: 'Base Song', artistName: 'Main Artist', trackId: 43 }]);
  const result = await extractSongs('Base Song (feat. Guest Artist) - Main Artist', { fetchImpl: async () => new Response(html, { status: 200 }) });
  assert.deepEqual(result.songs, []);
});

test('guests represented in artist credits still validate collaborations', async () => {
  const html = appleSearchHtml([{ trackName: 'Base Song', artistName: 'Main Artist · Guest Artist', trackId: 47 }]);
  const result = await extractSongs('Base Song (feat. Guest Artist) - Main Artist', { fetchImpl: async () => new Response(html, { status: 200 }) });
  assert.deepEqual(result.songs.map((song) => [song.title, song.artist]), [['Base Song', 'Main Artist · Guest Artist']]);
});

test('live collaborations beat earlier studio recordings', async () => {
  const html = appleSearchHtml([
    { trackName: 'Base Song', artistName: 'Main Artist · Guest Artist', trackId: 48 },
    { trackName: 'Base Song (Live)', artistName: 'Main Artist · Guest Artist', trackId: 49 },
  ]);
  const result = await extractSongs('Base Song (Live) (feat. Guest Artist) - Main Artist', { fetchImpl: async () => new Response(html, { status: 200 }) });
  assert.deepEqual(result.songs.map((song) => [song.title, song.artist]), [['Base Song (Live)', 'Main Artist · Guest Artist']]);
});

test('combined live feature credits do not make studio titles exact', async () => {
  const html = appleSearchHtml([
    { trackName: 'Base Song', artistName: 'Main Artist · Guest Artist', trackId: 51 },
    { trackName: 'Base Song (Live)', artistName: 'Main Artist · Guest Artist', trackId: 52 },
  ]);
  const result = await extractSongs('Base Song (Live feat. Guest Artist) - Main Artist', { fetchImpl: async () => new Response(html, { status: 200 }) });
  assert.deepEqual(result.songs.map((song) => [song.title, song.artist]), [['Base Song (Live)', 'Main Artist · Guest Artist']]);
});

test('full-width and plus separators join featured artist credits', async () => {
  for (const separator of ['＆', '+']) {
    const html = appleSearchHtml([{ trackName: 'Base Song', artistName: `Main Artist · Guest One ${separator} Guest Two`, trackId: 53 }]);
    const result = await extractSongs('Base Song (feat. Guest One & Guest Two) - Main Artist', { fetchImpl: async () => new Response(html, { status: 200 }) });
    assert.deepEqual(result.songs.map((song) => [song.title, song.artist]), [['Base Song', `Main Artist · Guest One ${separator} Guest Two`]]);
  }
});

test('and joins the same featured guests as ampersands', async () => {
  const html = appleSearchHtml([{ trackName: 'Base Song', artistName: 'Main Artist · Guest One and Guest Two', trackId: 58 }]);
  const result = await extractSongs('Base Song (feat. Guest One & Guest Two) - Main Artist', { fetchImpl: async () => new Response(html, { status: 200 }) });
  assert.deepEqual(result.songs.map((song) => [song.title, song.artist]), [['Base Song', 'Main Artist · Guest One and Guest Two']]);
});

test('requested live venues beat other venue recordings', async () => {
  const html = appleSearchHtml([
    { trackName: 'Base Song (Live at Other Venue)', artistName: 'Main Artist · Guest Artist', trackId: 60 },
    { trackName: 'Base Song (Live at Venue)', artistName: 'Main Artist · Guest Artist', trackId: 61 },
  ]);
  const result = await extractSongs('Base Song (Live at Venue) (feat. Guest Artist) - Main Artist', { fetchImpl: async () => new Response(html, { status: 200 }) });
  assert.deepEqual(result.songs.map((song) => [song.title, song.artist]), [['Base Song (Live at Venue)', 'Main Artist · Guest Artist']]);
});

test('venues sharing a feature parenthetical still match', async () => {
  const html = appleSearchHtml([{ trackName: 'Base Song (Live at Venue)', artistName: 'Main Artist · Guest Artist', trackId: 62 }]);
  const result = await extractSongs('Base Song (Live at Venue feat. Guest Artist) - Main Artist', { fetchImpl: async () => new Response(html, { status: 200 }) });
  assert.deepEqual(result.songs.map((song) => [song.title, song.artist]), [['Base Song (Live at Venue)', 'Main Artist · Guest Artist']]);
});

test('ordinary titles beginning with live are not collapsed', async () => {
  const html = appleSearchHtml([{ trackName: 'Live in the City', artistName: 'Main Artist · Guest Artist', trackId: 64 }]);
  const result = await extractSongs('Live in the Moment (feat. Guest Artist) - Main Artist', { fetchImpl: async () => new Response(html, { status: 200 }) });
  assert.deepEqual(result.songs, []);
});

test('artist names beginning with and stay distinct', async () => {
  const html = appleSearchHtml([{ trackName: 'Base Song', artistName: 'Main Artist · And One', trackId: 63 }]);
  const result = await extractSongs('Base Song (feat. One) - Main Artist', { fetchImpl: async () => new Response(html, { status: 200 }) });
  assert.deepEqual(result.songs, []);
});

test('live venue details still satisfy requested live versions', async () => {
  const html = appleSearchHtml([{ trackName: 'Base Song (Live at Venue)', artistName: 'Main Artist · Guest Artist', trackId: 59 }]);
  const result = await extractSongs('Base Song (Live feat. Guest Artist) - Main Artist', { fetchImpl: async () => new Response(html, { status: 200 }) });
  assert.deepEqual(result.songs.map((song) => [song.title, song.artist]), [['Base Song (Live at Venue)', 'Main Artist · Guest Artist']]);
});

test('studio collaborations do not satisfy requested live versions', async () => {
  const html = appleSearchHtml([{ trackName: 'Base Song', artistName: 'Main Artist · Guest Artist', trackId: 54 }]);
  const result = await extractSongs('Base Song (Live feat. Guest Artist) - Main Artist', { fetchImpl: async () => new Response(html, { status: 200 }) });
  assert.deepEqual(result.songs, []);
});

test('plus inside a band name is not a featured-artist separator', async () => {
  const html = appleSearchHtml([{ trackName: 'Base Song', artistName: 'Main Artist · Mike + The Mechanics', trackId: 55 }]);
  const result = await extractSongs('Base Song (feat. Mike) - Main Artist', { fetchImpl: async () => new Response(html, { status: 200 }) });
  assert.deepEqual(result.songs, []);
});

test('cramped feature credits keep exact-title precedence', async () => {
  const html = appleSearchHtml([
    { trackName: 'Base Song (Remix)', artistName: 'Main Artist · Guest Artist', trackId: 56 },
    { trackName: 'Base Song', artistName: 'Main Artist · Guest Artist', trackId: 57 },
  ]);
  const result = await extractSongs('Base Song (feat.Guest Artist) - Main Artist', { fetchImpl: async () => new Response(html, { status: 200 }) });
  assert.deepEqual(result.songs.map((song) => [song.title, song.artist]), [['Base Song', 'Main Artist · Guest Artist']]);
});

test('partial artist names do not validate wrong collaborations', async () => {
  const html = appleSearchHtml([{ trackName: 'Base Song', artistName: 'Main Artist · Future Islands', trackId: 50 }]);
  const result = await extractSongs('Base Song (feat. Future) - Main Artist', { fetchImpl: async () => new Response(html, { status: 200 }) });
  assert.deepEqual(result.songs, []);
});

test('exact artist credits beat earlier collaboration rows', async () => {
  const html = appleSearchHtml([
    { trackName: 'Same Title', artistName: 'Main Artist · Guest Artist', trackId: 44 },
    { trackName: 'Same Title', artistName: 'Main Artist', trackId: 45 },
  ]);
  const result = await extractSongs('Same Title - Main Artist', { fetchImpl: async () => new Response(html, { status: 200 }) });
  assert.deepEqual(result.songs.map((song) => [song.title, song.artist]), [['Same Title', 'Main Artist']]);
});

test('emoji variation selectors do not weaken exact short titles', async () => {
  const html = appleSearchHtml([{ trackName: 'Love', artistName: 'Artist', trackId: 46 }]);
  const result = await extractSongs('Love ❤️ - Artist', { fetchImpl: async () => new Response(html, { status: 200 }) });
  assert.deepEqual(result.songs.map((song) => [song.title, song.artist]), [['Love', 'Artist']]);
});

test('omitted featured credits still match the base song title', async () => {
  const html = appleSearchHtml([{ trackName: 'Base Song (feat. Guest Artist)', artistName: 'Main Artist', trackId: 42 }]);
  const result = await extractSongs('Base Song - Main Artist', { fetchImpl: async () => new Response(html, { status: 200 }) });
  assert.deepEqual(result.songs.map((song) => [song.title, song.artist]), [['Base Song (feat. Guest Artist)', 'Main Artist']]);
});

test('literal artist names are not truncated as chat wording', async () => {
  const html = appleSearchHtml([{ trackName: 'All We Do', artistName: 'Oh Wonder', trackId: 31 }]);
  const result = await extractSongs('All We Do - Oh Wonder', { fetchImpl: async () => new Response(html, { status: 200 }) });
  assert.deepEqual(result.songs.map((song) => [song.title, song.artist]), [['All We Do', 'Oh Wonder']]);
});

test('a song titled More is not mistaken for a screenshot control', async () => {
  const html = appleSearchHtml([{ trackName: 'More', artistName: 'Usher', trackId: 30 }]);
  const result = await extractSongs('More\nUsher', { fetchImpl: async () => new Response(html, { status: 200 }) });
  assert.deepEqual(result.songs.map((song) => [song.title, song.artist]), [['More', 'Usher']]);
});

test('five alternating screenshot rows are all validated', async () => {
  const pairs = [
    ['Alpha Song', 'Artist One'],
    ['Beta Song', 'Artist Two'],
    ['Gamma Song', 'Artist Three'],
    ['Delta Song', 'Artist Four'],
    ['Omega Song', 'Artist Five'],
  ];
  const fetchImpl = async (url) => {
    const term = new URL(String(url)).searchParams.get('term')?.toLowerCase() || '';
    const index = pairs.findIndex(([title, artist]) => term.includes(title.toLowerCase()) && term.includes(artist.toLowerCase()));
    return new Response(appleSearchHtml(index >= 0 ? [{ trackName: pairs[index][0], artistName: pairs[index][1], trackId: 20 + index }] : []), { status: 200 });
  };
  const text = pairs.flatMap((pair) => pair).join('\n');
  const result = await extractSongs(text, { fetchImpl });
  assert.deepEqual(result.songs.map((song) => [song.title, song.artist]), pairs);
});

test('short title fragments do not validate longer requested songs', async () => {
  const html = appleSearchHtml([{ trackName: 'One', artistName: 'U2', trackId: 11 }]);
  const result = await extractSongs('One Tree Hill - U2', { fetchImpl: async () => new Response(html, { status: 200 }) });
  assert.deepEqual(result.songs, []);
});

test('exact non-Latin catalog matches are accepted', async () => {
  const html = appleSearchHtml([{ trackName: '夜に駆ける', artistName: 'YOASOBI', trackId: 10 }]);
  const result = await extractSongs('夜に駆ける - YOASOBI', { fetchImpl: async () => new Response(html, { status: 200 }) });
  assert.deepEqual(result.songs.map((song) => [song.title, song.artist]), [['夜に駆ける', 'YOASOBI']]);
});

test('catalog parsing accepts localized labels and Songs-section subtitle links', async () => {
  const localized = appleSearchHtml([{ trackName: 'Espresso', artistName: 'Sabrina Carpenter', trackId: 8 }]).replace('Song', 'Chanson');
  const linked = appleSearchHtml([{ trackName: 'Espresso', artistName: 'ignored', subtitleLinks: [{ title: 'Sabrina Carpenter' }], itemKind: null, trackId: 9 }]);
  for (const html of [localized, linked]) {
    const result = await extractSongs('espresso - sabrina carpenter', { fetchImpl: async () => new Response(html, { status: 200 }) });
    assert.deepEqual(result.songs.map((song) => [song.title, song.artist]), [['Espresso', 'Sabrina Carpenter']]);
  }
});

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
