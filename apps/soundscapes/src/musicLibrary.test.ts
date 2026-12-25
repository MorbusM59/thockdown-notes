import { describe, expect, it } from 'vitest';
import { catalogChange, withCatalogChange, namedSong, withTagRegistry, addScanToSet, fileKeyOf, chooseSong, createSet, deleteSet, likeSong, indexSources, mergeSources, reachPick, nextSong, poolOf, removeFromSet, sanitizeCatalog, sanitizeRotation, setCounts, withPoolFilter, withPoolTag, withoutPoolTags, withSongTags, poolTagsOf, RECENT_FILTER_LIMIT, settleRotation, stepBackRotation, type CatalogSong, type MusicCatalog } from './musicLibrary';

/** Every source the catalog records, as when all of them can be read. */
const sourcesOf = (catalog: MusicCatalog) => catalog.folders.map((folder) => folder.uri);

function song(id: number, setIds: number[], title = `Song ${id}`) {
  return { id, filePath: `content://music/${id}.ogg`, setIds, title, artist: '', album: '', durationSec: 0, likes: 0 };
}

const catalog: MusicCatalog = {
  songs: [song(1, [1]), song(2, [1]), song(3, [2]), song(4, [1, 2], 'Blue')],
  sets: [{ slot: 1, name: 'One', icon: null }, { slot: 2, name: 'Two', icon: null }],
  folders: [],
  activeSetIds: [1],
  filter: { query: '', enabled: true },
  playMode: 'mix',
  recentFilters: [],
};

const rotation = [{ id: 1, due: 0 }, { id: 2, due: 1 }, { id: 3, due: 2 }, { id: 4, due: 3 }];

describe('the Android music library', () => {
  it('pools the active sets, filtered, in queue order, unplaced songs last', () => {
    expect(poolOf(catalog, rotation).map((entry) => entry.id)).toEqual([1, 2, 4]);
    expect(poolOf({ ...catalog, filter: { query: 'blue', enabled: true } }, rotation).map((entry) => entry.id)).toEqual([4]);
    // Switched off, the query is kept and filters nothing.
    expect(poolOf({ ...catalog, filter: { query: 'blue', enabled: false } }, rotation).map((entry) => entry.id)).toEqual([1, 2, 4]);
    expect(poolOf(catalog, [{ id: 2, due: 0 }]).map((entry) => entry.id)).toEqual([2, 1, 4]);
  });

  it('places every song, drops the ones gone, and generates the mix on a first run', () => {
    expect(settleRotation(catalog, [{ id: 9, due: 0 }, { id: 1, due: 5 }], () => 0).map((entry) => entry.id)).toEqual([1, 2, 3, 4]);
    expect(new Set(settleRotation(catalog, [], Math.random).map((entry) => entry.due)).size).toBe(4);
  });

  it('plays through the pool without repeating until every song has played', () => {
    let current: number | null = null;
    let next = rotation;
    const played: number[] = [];
    for (let index = 0; index < 6; index += 1) {
      const move = nextSong(catalog, next, current);
      next = move.rotation;
      current = move.song!.id;
      played.push(current);
    }
    expect(played).toEqual([1, 2, 4, 1, 2, 4]);
  });

  it('plays in folder order when the mode says so', () => {
    const ordered = { ...catalog, playMode: 'folder' as const, songs: catalog.songs.map((entry) => ({ ...entry, filePath: `content://music/${5 - entry.id}.ogg` })) };
    expect(poolOf(ordered, rotation).map((entry) => entry.id)).toEqual([4, 2, 1]);
    expect(nextSong(ordered, rotation, 2)).toEqual({ song: expect.objectContaining({ id: 1 }), rotation });
  });

  it('plays in artist and album order without moving the mix rotation', () => {
    const ordered = {
      ...catalog,
      playMode: 'artist' as const,
      songs: [
        { ...song(1, [1]), artist: 'Zed', album: 'One' },
        { ...song(2, [1]), artist: 'Amy', album: 'Two' },
        { ...song(4, [1]), artist: 'Amy', album: 'One' },
      ],
    };
    expect(poolOf(ordered, rotation).map((entry) => entry.id)).toEqual([4, 2, 1]);
    expect(nextSong(ordered, rotation, 4)).toEqual({ song: expect.objectContaining({ id: 2 }), rotation });
  });

  it('plays a chosen song at once and goes back to the one before', () => {
    const chosen = chooseSong(catalog, rotation, 1, 4);
    expect(chosen.song?.id).toBe(4);
    expect(poolOf(catalog, chosen.rotation).map((entry) => entry.id)).toEqual([4, 2, 1]);
    const back = stepBackRotation(catalog, chosen.rotation, 4, 1);
    expect(poolOf(catalog, back).map((entry) => entry.id)).toEqual([1, 4, 2]);
    // A song the pool leaves out is played as given.
    expect(chooseSong(catalog, rotation, 1, 3).song?.id).toBe(3);
  });

  it('likes a song in steps, held to the range', () => {
    expect(likeSong(catalog, 1, 1).songs[0].likes).toBe(1);
    expect(likeSong(catalog, 1, -40).songs[0].likes).toBe(-10);
    expect(likeSong(catalog, 99, 1)).toBe(catalog);
  });

  it('reads catalogs and rotations stored before likes, play modes and dues', () => {
    const old = sanitizeCatalog({ songs: [{ ...song(1, [1]), likes: undefined }] });
    expect(old.songs[0].likes).toBe(0);
    expect(old.playMode).toBe('mix');
    expect(sanitizeCatalog({ ...catalog, playMode: 'order' }).playMode).toBe('folder');
    expect(sanitizeRotation([{ id: 1, priority: 3, favorability: 2 }, { id: 2, due: 4 }])).toEqual([{ id: 2, due: 4 }]);
  });

  it('adds a folder to a set, sharing songs already known, and deletes a set with its orphans', () => {
    const created = createSet(catalog);
    const slot = created.slot;
    expect(created.catalog.activeSetIds).toEqual([...catalog.activeSetIds, slot]);
    const scanned = addScanToSet(created.catalog, slot, ['tree://a'], ['content://music/3.ogg', 'content://new.ogg'], [
      { filePath: 'content://new.ogg', title: 'New', artist: '', album: '', durationSec: 1 },
    ]);
    expect(setCounts(scanned)[slot]).toBe(2);
    expect(scanned.songs.find((entry) => entry.filePath === 'content://new.ogg')?.id).toBe(5);
    const deleted = deleteSet(scanned, slot, sourcesOf(scanned));
    expect(deleted.released).toEqual(['tree://a']);
    expect(deleted.catalog.songs.map((entry) => entry.id)).toEqual([1, 2, 3, 4]);
    expect(removeFromSet(catalog, 2, [3], sourcesOf(catalog)).catalog.songs.map((entry) => entry.id)).toEqual([1, 2, 4]);
  });
});

describe('a song picked on its own and then removed', () => {
  const uri = 'content://com.android.externalstorage.documents/document/primary%3AMusic%2Fa.mp3';
  const facts = { filePath: uri, title: 'a', artist: '', album: '', durationSec: 1 };

  it('gives its permission back once no set holds it', () => {
    const once = addScanToSet(catalog, 1, [uri], [uri], [facts]);
    const id = once.songs.find((entry) => entry.filePath === uri)!.id;
    const twice = addScanToSet(once, 2, [uri], [uri], []);
    const first = removeFromSet(twice, 1, [id], sourcesOf(twice));
    expect(first.released).toEqual([]);
    const last = removeFromSet(first.catalog, 2, [id], sourcesOf(first.catalog));
    expect(last.released).toEqual([uri]);
    expect(last.catalog.folders).toEqual(catalog.folders);
  });

  it('is still read through a folder that reaches it, and a folder outlives a song taken out of it', () => {
    const tree = 'content://com.android.externalstorage.documents/tree/primary%3AMusic';
    const both = addScanToSet(addScanToSet(catalog, 1, [uri], [uri], [facts]), 2, [tree], [`${tree}/document/primary%3AMusic%2Fa.mp3`], []);
    const id = both.songs.at(-1)!.id;
    const removed = removeFromSet(both, 1, [id], sourcesOf(both));
    expect(removed.released).toEqual([uri]);
    expect(removed.catalog.songs.find((entry) => entry.id === id)?.filePath).toBe(`${tree}/document/primary%3AMusic%2Fa.mp3`);
    const more = addScanToSet(removed.catalog, 2, [tree], [], [{ ...facts, filePath: `${tree}/document/primary%3AMusic%2Fb.mp3`, title: 'b' }]);
    expect(removeFromSet(more, 2, [id], sourcesOf(more)).released).toEqual([]);
  });
});

describe('a pick inside a folder already held', () => {
  const at = 'content://com.android.externalstorage.documents';
  const music = `${at}/tree/primary%3AMusic`;
  const jazz = `${at}/tree/primary%3AMusic%2FJazz`;
  const a = `${at}/document/primary%3AMusic%2FJazz%2Fa.mp3`;
  const facts = (filePath: string) => ({ filePath, title: 'a', artist: '', album: '', durationSec: 1 });

  it('is read through that folder, the outermost one', () => {
    const viaMusic = `${music}/document/primary%3AMusic%2FJazz%2Fa.mp3`;
    expect(reachPick(indexSources([jazz, music]), a)).toEqual({ source: music, path: viaMusic, folder: null });
    expect(reachPick(indexSources([music]), jazz)).toEqual({ source: music, path: jazz, folder: 'primary:Music/Jazz' });
  });

  it('is its own source when no held folder holds it', () => {
    expect(reachPick(indexSources([jazz]), music)).toMatchObject({ source: music, folder: 'primary:Music' });
    expect(reachPick(indexSources([music]), `${at}/tree/primary%3AMusicVideos`).source).toBe(`${at}/tree/primary%3AMusicVideos`);
    const cloud = 'content://cloud.docs/document/primary%3AMusic%2Fa.mp3';
    expect(reachPick(indexSources([music, 'content://cloud.docs/tree/primary%3AMusic']), cloud)).toEqual({ source: cloud, path: cloud, folder: null });
  });

  it('keeps the folder held until the last set reading from it is gone', () => {
    const whole = addScanToSet(catalog, 1, [music], [], [facts(`${music}/document/primary%3AMusic%2FJazz%2Fa.mp3`)]);
    const pick = reachPick(indexSources([music]), a);
    const both = addScanToSet(whole, 2, [pick.source], [pick.path], []);
    const first = deleteSet(both, 1, sourcesOf(both));
    expect(first.released).toEqual([]);
    const song = first.catalog.songs.find((entry) => entry.filePath === pick.path)!;
    expect(song.setIds).toEqual([2]);
    expect(removeFromSet(first.catalog, 2, [song.id], sourcesOf(first.catalog)).released).toEqual([music]);
  });

  it('gives back the permissions a whole folder makes needless', () => {
    const one = addScanToSet(catalog, 1, [a], [a], [facts(a)]);
    const two = addScanToSet(one, 2, [jazz], [], []);
    const three = addScanToSet(two, 2, [music], [`${music}/document/primary%3AMusic%2FJazz%2Fa.mp3`], []);
    const merged = mergeSources(three, [music, jazz, a]);
    expect(merged.released.sort()).toEqual([a, jazz].sort());
    expect(merged.catalog.folders.slice(catalog.folders.length)).toEqual([{ uri: music, setId: 1 }, { uri: music, setId: 2 }]);
    expect(merged.catalog.songs.at(-1)?.filePath).toBe(`${music}/document/primary%3AMusic%2FJazz%2Fa.mp3`);
  });
});

describe('a source whose permission is gone', () => {
  const at = 'content://com.android.externalstorage.documents';
  const music = `${at}/tree/primary%3AMusic`;
  const jazz = `${at}/tree/primary%3AMusic%2FJazz`;
  const viaMusic = `${music}/document/primary%3AMusic%2FJazz%2Fa.mp3`;
  const viaJazz = `${jazz}/document/primary%3AMusic%2FJazz%2Fa.mp3`;
  const whole = addScanToSet(catalog, 1, [music], [], [{ filePath: viaMusic, title: 'a', artist: '', album: '', durationSec: 1 }]);

  it('takes over nothing, and a song in it is read where it was found again', () => {
    const again = addScanToSet(whole, 2, [jazz], [viaJazz], []);
    expect(again.songs.at(-1)).toMatchObject({ filePath: viaJazz, setIds: [1, 2] });
    const merged = mergeSources(again, [jazz]);
    expect(merged.released).toEqual([]);
    expect(merged.catalog.songs.at(-1)?.filePath).toBe(viaJazz);
  });

  it('is taken over by a folder around it', () => {
    const inner = addScanToSet(catalog, 1, [jazz], [], [{ filePath: viaJazz, title: 'a', artist: '', album: '', durationSec: 1 }]);
    const merged = mergeSources(addScanToSet(inner, 2, [music], [], []), [music]);
    expect(merged.released).toEqual([jazz]);
    expect(merged.catalog.songs.at(-1)?.filePath).toBe(viaMusic);
  });
});

it('keeps a folder another set still reads a song through, where no path tells that a held one reaches it', () => {
  const at = 'content://cloud.docs';
  const outer = `${at}/tree/17`;
  const inner = `${at}/tree/42`;
  const viaInner = `${inner}/document/99`;
  const first = addScanToSet(catalog, 1, [inner], [], [{ filePath: viaInner, title: 'a', artist: '', album: '', durationSec: 1 }]);
  const both = addScanToSet(first, 2, [outer], [`${outer}/document/99`], []);
  // Read through the outer folder now: the inner one goes with its set, and the outer one with its own only once nothing needs it.
  expect(deleteSet(both, 1, sourcesOf(both)).released).toEqual([inner]);
  const deleted = deleteSet(both, 2, sourcesOf(both));
  expect(deleted.released).toEqual([]);
  expect(deleted.catalog.folders).toContainEqual({ uri: outer, setId: 1 });
});

it('takes songs out of a library of thousands of files at once', () => {
  const uri = (i: number) => `content://com.android.externalstorage.documents/document/primary%3AMusic%2F${i}.mp3`;
  const songs = Array.from({ length: 5000 }, (_, i) => ({ id: i + 1, filePath: uri(i), title: `${i}`, artist: '', album: '', durationSec: 1, likes: 0, setIds: [1] }));
  const folders = Array.from({ length: 500 }, (_, i) => ({ uri: uri(i), setId: 1 }));
  const before = performance.now();
  const removed = removeFromSet({ ...catalog, songs, folders }, 1, [1], folders.map((folder) => folder.uri));
  expect(removed.released).toEqual([uri(0)]);
  // Every source against every song took seconds; the bound only tells the two apart.
  expect(performance.now() - before).toBeLessThan(500);
});

describe('what changed in the catalog', () => {
  const song = (id: number): CatalogSong => ({ id, filePath: `content://music/${id}.ogg`, setIds: [1], title: `Song ${id}`, artist: 'Ada', album: '', durationSec: 60 + id, likes: 0, embeddedTags: { genre: ['Jazz'] } });
  const base = withTagRegistry({ ...sanitizeCatalog({ songs: [song(1), song(2), song(3)], sets: [{ slot: 1, name: 'One', icon: null }], activeSetIds: [1] }) });
  const edits: Array<[string, (catalog: MusicCatalog) => MusicCatalog, number, string[]]> = [
    ['a like', (catalog) => likeSong(catalog, 2, 1), 1, []],
    ['a filter', (catalog) => withPoolFilter(catalog, { query: 'Song 2', enabled: true }), 0, ['filter', 'recentFilters']],
    ['a tag', (catalog) => withPoolTag(catalog, { kind: 'genre', name: 'Jazz' }), 0, ['tagFilters']],
    ['nothing', (catalog) => catalog, 0, []],
  ];
  it.each(edits)('is %s and no more, and makes the same catalog', (_, edit, songs, fields) => {
    const after = withTagRegistry(edit(base));
    const change = catalogChange(base, after)!;
    expect(change.songs).toHaveLength(songs);
    expect(Object.keys(change.fields).sort()).toEqual(fields);
    // As it arrives: through JSON, on the native side's own copy.
    const copy = JSON.parse(JSON.stringify(base)) as MusicCatalog;
    expect(JSON.parse(JSON.stringify(withCatalogChange(copy, JSON.parse(JSON.stringify(change)))))).toEqual(JSON.parse(JSON.stringify(after)));
    // And back again, a field that is no longer there included.
    expect(JSON.parse(JSON.stringify(withCatalogChange(after, catalogChange(after, base)!)))).toEqual(JSON.parse(JSON.stringify(base)));
  });

  it('is a new catalog when songs came, went or moved', () => {
    expect(catalogChange(base, { ...base, songs: base.songs.slice(1) })).toBeNull();
    expect(catalogChange(base, { ...base, songs: [...base.songs].reverse() })).toBeNull();
  });
});

describe('recent filters', () => {
  it('keeps each query switched on once, newest first, at most the limit', () => {
    let edited = catalog;
    for (let i = 0; i < RECENT_FILTER_LIMIT + 2; i++) edited = withPoolFilter(edited, { query: `q${i}`, enabled: true });
    edited = withPoolFilter(edited, { query: ' q5 ', enabled: true });
    expect(edited.recentFilters[0]).toBe('q5');
    expect(edited.recentFilters).toHaveLength(RECENT_FILTER_LIMIT);
    expect(new Set(edited.recentFilters).size).toBe(RECENT_FILTER_LIMIT);
  });

  it('leaves the list alone for a filter switched off or empty', () => {
    const used = withPoolFilter(catalog, { query: 'Blue', enabled: true });
    expect(withPoolFilter(used, { query: 'Blue', enabled: false }).recentFilters).toEqual(['Blue']);
    expect(withPoolFilter(used, { query: '  ', enabled: true }).recentFilters).toEqual(['Blue']);
  });

  it('survives storage', () => {
    expect(sanitizeCatalog(JSON.parse(JSON.stringify(withPoolFilter(catalog, { query: 'Blue', enabled: true })))).recentFilters).toEqual(['Blue']);
  });
});

describe('one entry per file', () => {
  const viaParent = 'content://com.android.externalstorage.documents/tree/primary%3AMusic/document/primary%3AMusic%2FA%2Fsong.mp3'
  const viaChild = 'content://com.android.externalstorage.documents/tree/primary%3AMusic%2FA/document/primary%3AMusic%2FA%2Fsong.mp3'
  const facts = { title: 's', artist: '', album: '', durationSec: 1 }

  it('keys one file reached through two trees alike', () => {
    expect(fileKeyOf(viaParent)).toBe(fileKeyOf(viaChild))
  })

  it('joins songs read through several sources at once, a copy taking its recording\'s likes', () => {
    const facts = { title: 'Tide', artist: 'A', album: 'B', durationSec: 200 }
    const catalog = { ...sanitizeCatalog({}), sets: [{ slot: 1, name: 'One', icon: null }] }
    const first = likeSong(addScanToSet(catalog, 1, ['f1'], [], [{ ...facts, filePath: 'f1' }]), 1, 2)
    const joined = addScanToSet(first, 1, ['f2', 'f3'], ['f2', 'f3'], [{ ...facts, filePath: 'f2' }, { ...facts, title: 'Other', filePath: 'f3' }])
    expect(joined.songs.map((song) => [song.id, song.filePath, song.likes])).toEqual([[1, 'f1', 2], [2, 'f2', 2], [3, 'f3', 0]])
    expect(joined.folders.map((folder) => folder.uri)).toEqual(['f1', 'f2', 'f3'])
  })

  it('joins a second folder reaching a known file to its set instead of adding it', () => {
    const base = sanitizeCatalog({ sets: [{ slot: 11, name: 'A', icon: null }, { slot: 12, name: 'B', icon: null }] })
    const one = addScanToSet(base, 11, ['u1'], [viaParent], [{ ...facts, filePath: viaParent }])
    const two = addScanToSet(one, 12, ['u2'], [viaChild], [{ ...facts, filePath: viaChild }])
    expect(two.songs).toHaveLength(1)
    expect(two.songs[0].setIds).toEqual([11, 12])
  })

  it('merges duplicates a stored catalog already holds', () => {
    const stored = sanitizeCatalog({ songs: [
      { ...facts, id: 1, filePath: viaParent, setIds: [11], likes: 1 },
      { ...facts, id: 2, filePath: viaChild, setIds: [12], likes: -3 },
    ] })
    expect(stored.songs).toHaveLength(1)
    expect(stored.songs[0]).toMatchObject({ id: 1, setIds: [11, 12], likes: -3 })
  })
})

describe('copies of one recording', () => {
  const copy = (id: number, setIds: number[], likes = 0) =>
    ({ ...song(id, setIds, 'Same'), artist: 'A', album: 'B', durationSec: 200.5, likes })
  const library = (playMode: 'mix' | 'folder' | 'artist') => sanitizeCatalog({
    ...catalog, playMode, activeSetIds: [11],
    songs: [copy(1, [11], 2), song(2, [11]), copy(3, [11], -1)],
  })

  it('lists every file in folder mode and the recording once otherwise', () => {
    expect(poolOf(library('folder'), []).map((entry) => entry.id)).toEqual([1, 2, 3])
    expect(poolOf(library('mix'), settleRotation(library('mix'), [])).map((entry) => entry.id).sort()).toEqual([1, 2])
    expect(poolOf(library('artist'), []).map((entry) => entry.id).sort()).toEqual([1, 2])
  })

  it('shares likes between copies', () => {
    expect(library('mix').songs.map((entry) => entry.likes)).toEqual([2, 0, 2])
    expect(likeSong(library('mix'), 3, 1).songs.map((entry) => entry.likes)).toEqual([3, 0, 3])
  })

  it('never plays a recording twice in a mix cycle', () => {
    const lib = library('mix')
    let rotation = settleRotation(lib, [], () => 0.5)
    let current: number | null = null
    const played: number[] = []
    for (let i = 0; i < 4; i += 1) {
      const move = nextSong(lib, rotation, current)
      rotation = move.rotation
      current = move.song!.id
      played.push(current)
    }
    expect(played).not.toContain(3)
    expect(nextSong(lib, rotation, 3).song!.id).not.toBe(1)
  })
})

describe('single files as sources', () => {
  const AUTH = 'com.android.externalstorage.documents';
  const tree = `content://${AUTH}/tree/primary%3AMusic`;
  const viaTree = `${tree}/document/primary%3AMusic%2Fa.mp3`;
  const file = `content://${AUTH}/document/primary%3AMusic%2Fa.mp3`;
  const base = (): MusicCatalog => ({ ...sanitizeCatalog({}), sets: [{ slot: 0, name: 'A' }, { slot: 1, name: 'B' }] as MusicCatalog['sets'] });

  it('keys a file picked alone as the same file a folder reaches', () => {
    expect(fileKeyOf(file)).toBe(fileKeyOf(viaTree));
  });

  it('moves a song still held elsewhere onto the picked file when its folder is released', () => {
    let catalog = addScanToSet(base(), 0, [tree], [], [{ filePath: viaTree, title: 'a', artist: '', album: '', durationSec: 1 }]);
    catalog = addScanToSet(catalog, 1, [file], [file], []);
    const deleted = deleteSet(catalog, 0, sourcesOf(catalog));
    expect(deleted.released).toEqual([tree]);
    expect(deleted.catalog.songs).toHaveLength(1);
    expect(deleted.catalog.songs[0]!.filePath).toBe(file);
  });

  it('moves a song onto a held folder when the file picked alone is released', () => {
    let catalog = addScanToSet(base(), 0, [file], [], [{ filePath: file, title: 'a', artist: '', album: '', durationSec: 1 }]);
    catalog = addScanToSet(catalog, 1, [tree], [viaTree], []);
    const deleted = deleteSet(catalog, 0, sourcesOf(catalog));
    expect(deleted.released).toEqual([file]);
    expect(deleted.catalog.songs[0]!.filePath).toBe(viaTree);
  });
});

describe('Android Auto Library selections', () => {
  const songs = [
    { ...song(1, [1]), artist: 'A', album: 'One', filePath: 'Music/Rock/a.mp3' },
    { ...song(2, [1]), artist: 'A', album: 'Two', filePath: 'content://music/tree/id/document/primary%3AMusic%2FRock%2FA%2Fb.mp3' },
    { ...song(3, [2]), artist: 'A', album: 'One', filePath: 'Music/Rock/c.mp3' },
    { ...song(4, [1]), artist: 'B', album: 'One', filePath: 'Music/Rock Live/d.mp3' },
  ];
  const ids = (libraryChoice: MusicCatalog['libraryChoice']) =>
    poolOf(sanitizeCatalog({ ...catalog, songs, libraryChoice }), rotation).map(entry => entry.id).sort();

  it('matches the whole artist or one album within the base sets', () => {
    expect(ids(['artist', 'A'])).toEqual([1, 2]);
    expect(ids(['artist', 'A', 'One'])).toEqual([1]);
    expect(ids(undefined)).toEqual([1, 2, 4]);
  });

  it('includes children but excludes similar names and tracks in other sets', () => {
    expect(ids(['folder', 'Music/Rock'])).toEqual([1, 2]);
    expect(ids(['folder', 'Music/Rock/A'])).toEqual([2]);
  });
});

it('combines sequential tag choices inside the pool and forgets personal tags with the song', () => {
  const songs = [
    { ...song(1, [1]), embeddedTags: { genre: ['Rock'], mood: ['Calm'] }, customTags: ['Night drive'], fileSize: 123 } as CatalogSong,
    { ...song(2, [1]), embeddedTags: { genre: ['Rock'], mood: ['Fast'] } },
    { ...song(3, [2]), embeddedTags: { genre: ['Rock'], mood: ['Calm'] } },
  ];
  const tagged = sanitizeCatalog({ ...catalog, songs, tagFilters: [{ kind: 'genre', name: 'rock' }] });
  expect(poolOf(tagged, rotation).map(s => s.id)).toEqual([1, 2]);
  const narrowed = sanitizeCatalog({ ...tagged, tagFilters: [...tagged.tagFilters!, { kind: 'mood', name: 'Calm' }, { kind: 'soundkeeper', name: 'Night drive' }] });
  expect(poolOf(narrowed, rotation).map(s => s.id)).toEqual([1]);
  // A song stored with the first marker of a tag read (fileSize) reads as version 1.
  expect(narrowed.songs[0]).toMatchObject({ tagsVersion: 1 });
  expect(narrowed.songs[0]).not.toHaveProperty('fileSize');
  const indexed = withTagRegistry(narrowed);
  expect(indexed.tagRegistry?.filter(tag => tag.kind === 'genre')).toHaveLength(1);
  expect(indexed.tagRegistry).toContainEqual({ kind: 'soundkeeper', name: 'Night drive' });
  const removed = withTagRegistry(removeFromSet(indexed, 1, [1], sourcesOf(indexed)).catalog);
  expect(removed.tagRegistry?.some(tag => tag.kind === 'soundkeeper')).toBe(false);
  expect(removed.tagFilters?.some(tag => tag.kind === 'soundkeeper')).toBe(false);
  expect(removed.songs.some(song => song.customTags?.length)).toBe(false);
});

describe('Thockdown Tags on the phone', () => {
  it('are a song\'s customTags and narrow the pool as the car\'s soundkeeper kind', () => {
    const base = sanitizeCatalog({ ...catalog, songs: [song(1, [1]), song(2, [1]), song(3, [1])], activeSetIds: [1] })
    let tagged = withSongTags(withSongTags(base, 1, ['Calm', 'calm', ' Night ']), 2, ['CALM'])
    expect(tagged.songs.find((entry) => entry.id === 1)?.customTags).toEqual(['Calm', 'Night'])
    tagged = withPoolTag(tagged, { kind: 'soundkeeper', name: 'calm' })
    expect(tagged.tagFilters).toEqual([{ kind: 'soundkeeper', name: 'Calm' }])
    expect(poolTagsOf(tagged)).toEqual([{ kind: 'soundkeeper', name: 'Calm' }])
    expect(poolOf(tagged, []).map((entry) => entry.id).sort()).toEqual([1, 2])
    expect(withPoolTag(tagged, { kind: 'soundkeeper', name: 'CALM' })).toBe(tagged)
    const genre = withPoolTag(tagged, { kind: 'genre', name: 'Rock' })
    expect(poolTagsOf(genre)).toEqual([{ kind: 'soundkeeper', name: 'Calm' }, { kind: 'genre', name: 'Rock' }])
    const cleared = withoutPoolTags({ ...genre, libraryChoice: ['folder', 'x'] })
    expect(cleared.tagFilters).toBeUndefined()
    expect(cleared.libraryChoice).toEqual(['folder', 'x'])
    expect(withSongTags(tagged, 1, []).songs.find((entry) => entry.id === 1)).not.toHaveProperty('customTags')
  })
})

describe("the file's own tags on the phone dashboard", () => {
  it('narrow the pool by kind, beside the Thockdown Tags', () => {
    const jazz = { ...song(1, [1]), embeddedTags: { genre: ['Jazz'], mood: ['Calm'] } }
    const base = sanitizeCatalog({ ...catalog, songs: [jazz, song(2, [1])], activeSetIds: [1] })
    const byGenre = withPoolTag(base, { kind: 'genre', name: 'jazz' })
    expect(poolOf(byGenre, []).map((entry) => entry.id)).toEqual([1])
    expect(poolOf(withPoolTag(base, { kind: 'genre', name: 'Calm' }), [])).toEqual([])
  })
})

describe('a song whose address carries no file name', () => {
  const numbered = 'content://com.android.providers.media.documents/document/audio%3A1000012345'
  const facts = { filePath: numbered, title: '', artist: '', album: '', durationSec: 1 }

  it('is kept by the name the picker gave when the catalog is stored and read back', () => {
    const catalog = addScanToSet({ ...sanitizeCatalog({}), sets: [{ slot: 20, name: 'A', icon: null }] }, 20, [numbered], [numbered], [namedSong(facts, 'Low Tide.flac')])
    const restored = sanitizeCatalog(JSON.parse(JSON.stringify(catalog)))
    expect(restored.songs).toHaveLength(1)
    expect(restored.songs[0]).toMatchObject({ fileName: 'Low Tide.flac', title: 'Low Tide' })
  })

  it('is dropped when its name is no format the phone plays, and never renamed when its path has one', () => {
    const stored = { ...facts, id: 1, setIds: [20], likes: 0, fileName: 'clip.mov' }
    expect(sanitizeCatalog({ songs: [stored] }).songs).toHaveLength(0)
    const path = { ...facts, filePath: 'content://x/document/primary%3AMusic%2Fa.mp3' }
    expect(namedSong(path, 'b.mp3')).toBe(path)
  })
})
