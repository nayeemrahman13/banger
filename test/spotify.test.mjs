import test from 'node:test';
import assert from 'node:assert/strict';
import { ensurePlaylist, searchSpotifyTrack } from '../src/spotify.mjs';

test('ensurePlaylist skips a same-name followed playlist and creates a writable one', async () => {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const value = String(url);
    calls.push([init.method || 'GET', value]);
    if (value.startsWith('https://api.spotify.com/v1/me/playlists?') && (init.method || 'GET') === 'GET') {
      return Response.json({ items: [{ id: 'read-only', name: 'Banger', owner: { id: 'someone-else' }, collaborative: false }], next: null });
    }
    if (value === 'https://api.spotify.com/v1/me/playlists' && init.method === 'POST') {
      return Response.json({ id: 'created', name: 'Banger' });
    }
    return new Response('unexpected', { status: 500 });
  };

  const result = await ensurePlaylist('token', 'Banger', { fetchImpl }, 'user-1');
  assert.equal(result.created, true);
  assert.equal(result.playlist.id, 'created');
  assert.ok(calls.some(([method, url]) => method === 'POST' && url === 'https://api.spotify.com/v1/me/playlists'));
});

test('searchSpotifyTrack rejects an artist match with an unrelated title', async () => {
  const fetchImpl = async () => Response.json({
    tracks: {
      items: [{ id: 'wrong', uri: 'spotify:track:wrong', name: 'Cut To The Feeling', artists: [{ name: 'Carly Rae Jepsen' }] }],
    },
  });
  const match = await searchSpotifyTrack('token', { title: 'A Totally Different Song', artist: 'Carly Rae Jepsen' }, { fetchImpl });
  assert.equal(match, null);
});

test('searchSpotifyTrack matches apostrophes dropped by OCR', async () => {
  const fetchImpl = async () => Response.json({
    tracks: {
      items: [{ id: 'queen', uri: 'spotify:track:queen', name: 'Don’t Stop Me Now', artists: [{ name: 'Queen' }] }],
    },
  });
  const match = await searchSpotifyTrack('token', { title: 'Dont Stop Me Now', artist: 'Queen' }, { fetchImpl });
  assert.equal(match?.spotifyId, 'queen');
});
