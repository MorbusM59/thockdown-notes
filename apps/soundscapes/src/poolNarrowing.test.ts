import { describe, expect, it } from 'vitest';
import { poolOf, poolSourcesOf, withLibraryChoice, type MusicCatalog } from './musicLibrary';
import { poolFromPlaying } from '@thockdown/visualizer/shared/poolQueue';
import {
  poolListGroups, poolSectionChoice, poolSectionText, poolSubsectionChoice, poolSubsectionText, SLICE_ALBUM_START, SLICE_ARTIST_START,
} from '@thockdown/visualizer/library/poolListGroups';
import { sameLibraryChoice, type LibraryChoice } from '@thockdown/visualizer/shared/poolSources';
import type { PlayMode } from '@thockdown/visualizer/shared/musicPool';

// A library deep enough that a folder narrowing shifts the folder list's
// grouping depth: Music/House/{Deep,Other}, Music/Jazz/Album, a song loose in Music.
const paths = [
  ['Music/House/Deep/a.mp3', 'Moby', 'Play'], ['Music/House/Deep/b.mp3', 'Moby', 'Play'],
  ['Music/House/Other/c.mp3', 'Moby', '18'], ['Music/House/Other/Sub/d.mp3', 'Air', 'Moon'],
  ['Music/Jazz/Album/e.mp3', 'Air', 'Moon'], ['Music/Jazz/f.mp3', '', ''], ['Music/g.mp3', 'Moby', 'Play'],
];
const catalog: MusicCatalog = {
  songs: paths.map(([filePath, artist, album], index) => ({
    id: index + 1, filePath, setIds: [1], title: `t${index}`, artist, album, durationSec: 0, likes: 0,
  })),
  sets: [{ slot: 1, name: 'One', icon: null }, { slot: 2, name: 'Two', icon: null }],
  folders: [], activeSetIds: [1], filter: { query: '', enabled: false }, playMode: 'folder', recentFilters: [],
};

/** Every divider the pool list draws: its label, its choice and how many songs it heads. */
function dividers(source: MusicCatalog, mode: PlayMode) {
  const songs = poolFromPlaying(poolOf(source, []), undefined, mode);
  const groups = poolListGroups(songs, mode, source.libraryChoice ?? null);
  const found: Array<{ label: string; choice: LibraryChoice; count: number }> = [];
  songs.forEach((song, index) => {
    const kind = groups.kinds[index];
    if (kind & SLICE_ARTIST_START) {
      const choice = poolSectionChoice(song, mode, groups.folderDepth);
      if (choice) found.push({ label: poolSectionText(song, mode, groups.folderDepth), choice, count: groups.artistCounts[index] });
    }
    if (kind & SLICE_ALBUM_START) {
      const choice = poolSubsectionChoice(song, mode, groups.folderDepth);
      if (choice) found.push({ label: poolSubsectionText(song, mode, groups.folderDepth), choice, count: groups.albumCounts[index] });
    }
  });
  return found;
}

describe('narrowing the pool from its dividers', () => {
  for (const mode of ['folder', 'artist', 'mix'] as PlayMode[]) {
    it(`${mode}: a divider's tap plays its songs, keeps it on screen to tap again, and that tap restores the pool`, () => {
      const whole = { ...catalog, playMode: mode };
      const all = poolOf(whole, []).map(song => song.id).sort();
      // Walk every divider down to the deepest, twice over (a tap on a divider of a narrowed list too).
      const visit = (source: MusicCatalog, depth: number) => {
        for (const divider of dividers(source, mode)) {
          const narrowed = withLibraryChoice(source, divider.choice);
          const pool = poolOf(narrowed, []);
          expect(pool.length).toBeGreaterThan(0);
          // Every song under the divider plays; a heading heads one adjacent
          // run, and the same artist or folder may come round again further down.
          expect(pool.length).toBeGreaterThanOrEqual(divider.count);
          const again = dividers(narrowed, mode).find(entry => sameLibraryChoice(entry.choice, divider.choice));
          expect(again?.label).toBe(divider.label);
          // The tap on it again (narrowFromPoolList) widens back with null.
          expect(poolOf(withLibraryChoice(narrowed, null), []).map(song => song.id).sort()).toEqual(all);
          if (depth < 2) visit(narrowed, depth + 1);
        }
      };
      visit(whole, 0);
    });
  }

  it('names how the pool was built', () => {
    expect(poolSourcesOf(withLibraryChoice({ ...catalog, tagFilters: [{ kind: 'genre', name: 'DnB' }] }, ['folder', 'Music/House'])))
      .toBe('One | /House | <DnB>');
  });
});
