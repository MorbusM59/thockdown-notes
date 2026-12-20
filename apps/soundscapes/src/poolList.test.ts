import { describe, expect, it } from 'vitest';
import { poolOf, type MusicCatalog } from './musicLibrary';
import { publishNowPlaying, readNowPlaying } from '@thockdown/visualizer/sound/nowPlaying';
import { setMusicLibraryReads } from '@thockdown/visualizer/shared/musicLibraryReads';
import { readPoolQueue, subscribePoolQueue } from '@thockdown/visualizer/shared/poolQueue';

// The dashboard's song list (PoolSongList through poolQueue.ts) must list
// what plays. It once read every set while one set played: the phone
// published all its sets where the list read "the sets the pool is drawn
// from" (failure log, 2026-12-20).
const song = (id: number, setIds: number[]) => ({
  id, filePath: `Music/${id}.mp3`, setIds, title: `t${id}`, artist: '', album: '', durationSec: 0, likes: 0,
});
const catalog: MusicCatalog = {
  songs: [song(1, [1]), song(2, [2]), song(3, [1, 2]), song(4, [3])],
  sets: [{ slot: 1, name: 'A', icon: null }, { slot: 2, name: 'B', icon: null }, { slot: 3, name: 'C', icon: null }],
  folders: [], activeSetIds: [2], filter: { query: '', enabled: false }, playMode: 'folder', recentFilters: [],
};

describe('the pool list', () => {
  it('lists exactly the songs the pool plays', async () => {
    // As mobileMusicPlayer.ts reads the pool for the list.
    setMusicLibraryReads({
      getPlaylist: async () => [],
      getPool: async (query) => poolOf({ ...catalog, activeSetIds: query.slots, filter: query.filter }, []),
    });
    publishNowPlaying({
      ...readNowPlaying(),
      pool: { active: catalog.activeSetIds, counts: {} as never, filter: catalog.filter, playMode: catalog.playMode, playOrder: 'folder', tags: [] },
    });
    const unsubscribe = subscribePoolQueue(() => {});
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(readPoolQueue().songs?.map((entry) => entry.id)).toEqual(poolOf(catalog, []).map((entry) => entry.id));
    unsubscribe();
  });
});
