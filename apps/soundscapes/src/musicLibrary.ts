/**
 * THE MUSIC LIBRARY on Android, as two documents with one writer each, so
 * nothing two parties change at once can be lost:
 *
 * - The CATALOG is the page's: the songs found in the reader's music folders
 *   (each a MusicSongEntry like the desktop's, its `filePath` the document's
 *   content URI, its tags read natively), the SETS they are in, which sets
 *   are active and the pool filter. The page edits it and hands the whole of
 *   it to the native service, which stores it and gives it to the renderer.
 *   A song's LIKES (how much it is liked, set from the visualizer) and the
 *   PLAY MODE (priority, folder, or artist/album) are the catalog's too:
 *   only the reader changes them.
 * - The ROTATION is the renderer's: each song's DUE, its place in the mix,
 *   moved by what plays (packages/visualizer/shared/musicPool.ts's rules,
 *   the desktop's own). It changes while the page may be paused, so only the
 *   music renderer writes it; the page reads it to show the pool's order.
 *
 * A song the rotation does not know yet has no due: the renderer places it
 * (`settleRotation`), and until it has, the page shows it last.
 */
import { poolSourcesText, type LibraryChoice } from '@thockdown/visualizer/shared/poolSources';
import {
  advance,
  choose,
  clampLikes,
  oneEntryPerRecording,
  queueOrder,
  twinKeyOf,
  sanitizePlayMode,
  settleDues,
  stepBack,
  type DueChanges,
  type PlayMode,
  type QueueMove,
} from '@thockdown/visualizer/shared/musicPool';
import {
  createPoolMatcher,
  songArtistText,
  songAlbumText,
  songPathParts,
  isAudioFilePath,
  defaultMusicSetName,
  EMPTY_POOL_FILTER,
  sanitizePoolFilter,
  MAX_FACTORY_PLAYLIST_SLOT,
  type MusicPoolFilter,
  type MusicSet,
  type MusicSongEntry,
  type PlaylistSlot,
} from '@thockdown/visualizer/shared/audioPlayer';

import type { EmbeddedTags } from '@thockdown/visualizer/shared/audioTags';
import { sameTag, sanitizeTags, tagsIn, withTag } from '@thockdown/visualizer/shared/songTags';

export type TagKind = keyof EmbeddedTags | 'soundkeeper';
export type TagFilter = { kind: TagKind; name: string };
export type CatalogSong = Omit<MusicSongEntry, 'due'> & {
  /** The `AUDIO_TAGS_VERSION` its tags were read by; absent, read before tags were versioned. */
  tagsVersion?: number;
  embeddedTags?: EmbeddedTags;
};

export function matchesTags(song: CatalogSong, filters: readonly TagFilter[]): boolean {
  return filters.every(({ kind, name }) => {
    const values = kind === 'soundkeeper' ? song.customTags : song.embeddedTags?.[kind];
    return values?.some(value => sameTag(value, name)) ?? false;
  });
}

/**
 * A SOURCE a set's songs were added from, held for its read grant: a picked
 * folder's tree URI, or a single picked file's document URI (a file's grant
 * is its own). Released once no set holds it (`purgeSet`).
 */
export interface CatalogFolder {
  uri: string;
  setId: PlaylistSlot;
}

export interface MusicCatalog {
  songs: CatalogSong[];
  /**
   * The SETS, in display order, as the desktop's (MusicSet). The phone has no
   * factory sets: every set is the reader's, so ids start past the desktop's
   * factory slots and a set never borrows a factory set's icon.
   */
  sets: MusicSet[];
  folders: CatalogFolder[];
  /** The sets that play: a song is in the pool when it is in one of them and passes the filter. */
  activeSetIds: number[];
  /** Android Auto's selection within the active sets, separate from free-text search. */
  libraryChoice?: LibraryChoice;
  filter: MusicPoolFilter;
  tagFilters?: TagFilter[];
  tagRegistry?: Array<TagFilter & { icon?: string }>;
  /** How the pool plays: priority, natural folder order, or artist and album. */
  playMode: PlayMode;
  /**
   * The filter queries last used, newest first, at most RECENT_FILTER_LIMIT
   * (`withPoolFilter`): what Android Auto offers to pick from.
   */
  recentFilters: string[];
}

export const RECENT_FILTER_LIMIT = 10;

/** How the catalog's pool was built, in one line (poolSources.ts): the car's queue title and the phone's play order button. */
export function poolSourcesOf(catalog: MusicCatalog): string {
  return poolSourcesText({
    sets: catalog.sets,
    activeSetIds: catalog.activeSetIds,
    choice: catalog.libraryChoice,
    tags: catalog.tagFilters?.map(tag => tag.name),
    filter: catalog.filter,
  });
}

/**
 * The catalog without a library choice the pool list could not draw a
 * divider for, so a narrowing can always be seen and tapped back on the
 * phone (PoolSongList.tsx): a folder choice outside folder order, an artist
 * choice in folder order, and a choice no song of the active sets holds any
 * more (its songs removed, or a set change). Dropping one only widens the
 * pool, so it never takes away the song playing. Applied on every catalog
 * the phone writes (mobileMusicPlayer.ts's commit).
 */
export function withDrawableLibraryChoice(catalog: MusicCatalog): MusicCatalog {
  const choice = catalog.libraryChoice;
  if (!choice) return catalog;
  const fits = (choice[0] === 'folder') === (catalog.playMode === 'folder');
  if (fits) {
    const inSets = createPoolMatcher({ slots: catalog.activeSetIds, filter: EMPTY_POOL_FILTER });
    if (catalog.songs.some(song => inSets(song) && matchesLibraryChoice(song, choice))) return catalog;
  }
  return { ...catalog, libraryChoice: undefined };
}

/** Whether `song` is under `choice`: its artist (and album), or at or below its folder. */
export function matchesLibraryChoice(song: CatalogSong, choice: LibraryChoice): boolean {
  if (choice[0] === 'artist') {
    return songArtistText(song) === choice[1] && (choice[2] === undefined || songAlbumText(song) === choice[2]);
  }
  const folder = songPathParts(song.filePath).slice(0, -1).join('/');
  return folder === choice[1] || folder.startsWith(choice[1] + '/');
}

/** The catalog narrowed to `choice`, or widened back with null; the play mode, sets, tags and filter stay. */
export function withLibraryChoice(catalog: MusicCatalog, choice: LibraryChoice | null): MusicCatalog {
  return { ...catalog, libraryChoice: choice ?? undefined };
}


/** Rebuild the compact registry on catalog writes, preserving preferences only
 * while at least one library song still carries the tag. No removed-song history. */
export function withTagRegistry(catalog: MusicCatalog): MusicCatalog {
  const keyOf = (kind: TagKind, name: string) => kind + ':' + name.trim().toLowerCase();
  const existing = new Map((catalog.tagRegistry ?? []).map(tag => [keyOf(tag.kind, tag.name), tag]));
  const tags = new Map<string, TagFilter & { icon?: string }>();
  const collect = (kind: TagKind, names?: string[]) => {
    for (const name of names ?? []) {
      const key = keyOf(kind, name);
      if (name.trim() && !tags.has(key)) tags.set(key, existing.get(key) ?? { kind, name: name.trim() });
    }
  };
  for (const song of catalog.songs) {
    if (song.embeddedTags) {
      for (const kind of Object.keys(song.embeddedTags) as (keyof EmbeddedTags)[]) collect(kind, song.embeddedTags[kind]);
    }
    collect('soundkeeper', song.customTags);
  }
  const tagFilters = catalog.tagFilters?.filter(tag => tags.has(keyOf(tag.kind, tag.name)));
  return { ...catalog, tagRegistry: [...tags.values()], tagFilters: tagFilters?.length ? tagFilters : undefined };
}

/** The Thockdown Tags narrowing the pool: its tag filters of kind `soundkeeper` (songTags.ts). */
export function poolTagsOf(catalog: MusicCatalog): string[] {
  return (catalog.tagFilters ?? []).filter(tag => tag.kind === 'soundkeeper').map(tag => tag.name);
}

/**
 * The pool narrowed to the songs that also carry the Thockdown Tag `name`,
 * spelled as the library spells it. A tag already narrowing it changes nothing.
 */
export function withPoolTag(catalog: MusicCatalog, name: string): MusicCatalog {
  const picked = poolTagsOf(catalog);
  const added = withTag(picked, name, tagsIn(catalog.songs.map(song => song.customTags)));
  if (added.length === picked.length) return catalog;
  return { ...catalog, tagFilters: [...(catalog.tagFilters ?? []), { kind: 'soundkeeper', name: added[added.length - 1]! }] };
}

/** The pool without any tag narrowing it, of any kind (the car's genres too); the sets, the library choice and the filter stay. */
export function withoutPoolTags(catalog: MusicCatalog): MusicCatalog {
  return catalog.tagFilters ? { ...catalog, tagFilters: undefined } : catalog;
}

/** The catalog with song `id` carrying exactly `tags` (cleaned, `sanitizeTags`). */
export function withSongTags(catalog: MusicCatalog, id: number, tags: readonly string[]): MusicCatalog {
  const customTags = sanitizeTags(tags);
  let changed = false;
  const songs = catalog.songs.map(song => {
    if (song.id !== id) return song;
    const { customTags: before, ...rest } = song;
    if ((before ?? []).join('\n') === customTags.join('\n')) return song;
    changed = true;
    return customTags.length ? { ...rest, customTags } : rest;
  });
  return changed ? { ...catalog, songs } : catalog;
}

/**
 * The catalog with `filter` as its pool filter. A query switched on joins
 * the recent filters (moved to the front if it is there already), so every
 * route that sets a filter, the page's field or a voice search, keeps the
 * list the same way.
 */
export function withPoolFilter(catalog: MusicCatalog, filter: MusicPoolFilter): MusicCatalog {
  const query = filter.query.trim();
  if (!filter.enabled || query === '') return { ...catalog, filter };
  const recentFilters = [query, ...catalog.recentFilters.filter((entry) => entry !== query)].slice(0, RECENT_FILTER_LIMIT);
  return { ...catalog, filter, recentFilters };
}

/**
 * The catalog with WHICH SONGS PLAY, AND IN WHAT ORDER, replaced by
 * `selection` (ListeningPresets.java's `selection`): what a listening preset
 * or the car's library changes. A field it lacks is cleared; the songs are
 * not sent again and stay the same objects. No filter is added to the recent
 * ones: nothing was typed.
 */
export function withSelection(catalog: MusicCatalog, selection: unknown): MusicCatalog {
  const chosen = sanitizeCatalog(selection);
  return {
    ...catalog,
    activeSetIds: chosen.activeSetIds,
    filter: chosen.filter,
    tagFilters: chosen.tagFilters,
    libraryChoice: chosen.libraryChoice,
    playMode: chosen.playMode,
  };
}

/** Each song's place in the mix. */
export type MusicRotation = Array<{ id: number; due: number }>;

export const EMPTY_CATALOG: MusicCatalog = { songs: [], sets: [], folders: [], activeSetIds: [], filter: EMPTY_POOL_FILTER, playMode: 'mix', recentFilters: [] };

/**
 * A stored rotation; an entry without a due (written by the priority
 * rotation this replaced) is dropped, so its song is placed afresh.
 */
export function sanitizeRotation(input: unknown): MusicRotation {
  if (!Array.isArray(input)) return [];
  return input.filter((entry): entry is { id: number; due: number } =>
    !!entry && typeof entry === 'object' && Number.isInteger(entry.id) && Number.isFinite(entry.due),
  ).map(({ id, due }) => ({ id, due }));
}

/**
 * WHICH FILE a song path names. A song's path is a document URI built under
 * the TREE it was found through (`MusicFolders.java`'s
 * `buildDocumentUriUsingTree`: `content://<authority>/tree/<tree>/document/<id>`),
 * so one file reached through two picked folders (a folder and its parent, or
 * two sets sharing a folder) has two paths. The provider's document id is the
 * file's identity whatever tree reached it, so the key is the authority and
 * that id. A file picked on its own has a plain document URI
 * (`content://<authority>/document/<id>`), keyed the same way, so it is the
 * same song as when a folder reaches it. A path of any other shape is its own key.
 */
export function fileKeyOf(path: string): string {
  const match = /^content:\/\/([^/]+)\/(?:tree\/[^/]+\/)?document\/([^/?#]+)/.exec(path);
  return match ? `${match[1]}|${decodeURIComponent(match[2])}` : path;
}

/**
 * The library with one song per FILE (`fileKeyOf`): a catalog stored before
 * paths were compared by file holds a song once per folder that reached it.
 * The first-added entry stays (the lowest id, which the play history and
 * rotation most likely name; the others' places are simply dropped and
 * settled afresh), taking every set the duplicates were in and the strongest
 * like any of them carried.
 */
export function oneEntryPerFile(songs: readonly CatalogSong[]): CatalogSong[] {
  const byKey = new Map<string, CatalogSong>();
  for (const song of [...songs].sort((a, b) => a.id - b.id)) {
    const key = fileKeyOf(song.filePath);
    const kept = byKey.get(key);
    if (!kept) { byKey.set(key, song); continue; }
    byKey.set(key, {
      ...kept,
      setIds: [...new Set([...kept.setIds, ...song.setIds])],
      likes: Math.abs(song.likes) > Math.abs(kept.likes) ? song.likes : kept.likes,
    });
  }
  if (byKey.size === songs.length) return [...songs];
  const keep = new Set([...byKey.values()].map((song) => song.id));
  return songs.filter((song) => keep.has(song.id)).map((song) => byKey.get(fileKeyOf(song.filePath))!);
}

/**
 * A stored song. `fileSize` was the first marker of a song whose embedded
 * tags had been read (version 1 of the reader) and is read as that.
 */
function sanitizeSong(stored: CatalogSong & { fileSize?: number }): CatalogSong {
  const { fileSize, ...song } = stored;
  const tagsVersion = typeof song.tagsVersion === 'number' ? song.tagsVersion : fileSize !== undefined ? 1 : undefined;
  const { customTags: storedTags, ...rest } = song;
  const customTags = sanitizeTags(storedTags);
  return { ...rest, likes: clampLikes(song.likes ?? 0), ...(tagsVersion === undefined ? {} : { tagsVersion }), ...(customTags.length ? { customTags } : {}) };
}

/** A stored catalog, any field a catalog written before it existed lacks taken as empty. */
export function sanitizeCatalog(input: unknown): MusicCatalog {
  const stored = (input && typeof input === 'object' ? input : {}) as Partial<MusicCatalog>;
  return {
    // A song of a format the phone cannot decode (added before formats were checked) is dropped.
    songs: Array.isArray(stored.songs) ? sharedLikes(oneEntryPerFile(stored.songs.filter((song) => isAudioFilePath(song.filePath)).map(sanitizeSong))) : [],
    sets: Array.isArray(stored.sets) ? stored.sets : [],
    folders: Array.isArray(stored.folders) ? stored.folders : [],
    activeSetIds: Array.isArray(stored.activeSetIds) ? stored.activeSetIds : [],
    ...(Array.isArray(stored.libraryChoice) && stored.libraryChoice.every(value => typeof value === 'string') &&
      ((stored.libraryChoice[0] === 'folder' && stored.libraryChoice.length === 2) ||
       (stored.libraryChoice[0] === 'artist' && [2, 3].includes(stored.libraryChoice.length)))
      ? { libraryChoice: stored.libraryChoice } : {}),
    filter: sanitizePoolFilter(stored.filter),
    ...(Array.isArray(stored.tagFilters) ? { tagFilters: stored.tagFilters.filter(tag =>
      tag && ['genre', 'subgenre', 'mood', 'grouping', 'soundkeeper'].includes(tag.kind) && typeof tag.name === 'string' && tag.name.trim()) } : {}),
    ...(Array.isArray(stored.tagRegistry) ? { tagRegistry: stored.tagRegistry } : {}),
    playMode: sanitizePlayMode(stored.playMode),
    recentFilters: Array.isArray(stored.recentFilters)
      ? stored.recentFilters.filter((entry): entry is string => typeof entry === 'string' && entry.trim() !== '').slice(0, RECENT_FILTER_LIMIT)
      : [],
  };
}

/*
 * THE SET OPERATIONS, each a pure catalog -> catalog, the desktop's set rules
 * (electron's music library) restated over the phone's one document.
 */

/** A new set at the end of the list, named as the desktop names one; and its id. */
export function createSet(catalog: MusicCatalog): { catalog: MusicCatalog; slot: PlaylistSlot } {
  const slot = Math.max(MAX_FACTORY_PLAYLIST_SLOT, ...catalog.sets.map((set) => set.slot)) + 1;
  const set: MusicSet = { slot, name: defaultMusicSetName(catalog.sets), icon: null };
  // A new set is active at once: whatever is added to it plays (the desktop activates a set as it fills).
  return { catalog: { ...catalog, libraryChoice: undefined, tagFilters: undefined, sets: [...catalog.sets, set], activeSetIds: [...catalog.activeSetIds, slot] }, slot };
}

/** A set renamed; refused (unchanged) when another set has the name or it is blank. */
export function renameSet(catalog: MusicCatalog, slot: PlaylistSlot, name: string): MusicCatalog {
  const trimmed = name.trim();
  if (!trimmed || catalog.sets.some((set) => set.slot !== slot && set.name === trimmed)) return catalog;
  return { ...catalog, sets: catalog.sets.map((set) => (set.slot === slot ? { ...set, name: trimmed } : set)) };
}

export function setSetIcon(catalog: MusicCatalog, slot: PlaylistSlot, icon: string | null): MusicCatalog {
  return { ...catalog, sets: catalog.sets.map((set) => (set.slot === slot ? { ...set, icon } : set)) };
}

/** `dragged` moved onto `target`'s row, the rows between shifting. */
export function moveSet(catalog: MusicCatalog, dragged: PlaylistSlot, target: PlaylistSlot): MusicCatalog {
  const from = catalog.sets.findIndex((set) => set.slot === dragged);
  const to = catalog.sets.findIndex((set) => set.slot === target);
  if (from < 0 || to < 0 || from === to) return catalog;
  const sets = [...catalog.sets];
  const [moved] = sets.splice(from, 1);
  sets.splice(to, 0, moved);
  return { ...catalog, sets };
}

/** `songIds` taken out of `slot`; a song left in no set leaves the library. */
export function removeFromSet(catalog: MusicCatalog, slot: PlaylistSlot, songIds: readonly number[]): MusicCatalog {
  const removed = new Set(songIds);
  const songs = catalog.songs
    .map((song) => (removed.has(song.id) ? { ...song, setIds: song.setIds.filter((id) => id !== slot) } : song))
    .filter((song) => song.setIds.length > 0);
  return { ...catalog, songs };
}

/** Every song and folder taken out of `slot`, the set kept; and the folders no set holds any more, to release. */
export function purgeSet(catalog: MusicCatalog, slot: PlaylistSlot): { catalog: MusicCatalog; released: string[] } {
  const emptied = removeFromSet(catalog, slot, catalog.songs.map((song) => song.id));
  const folders = catalog.folders.filter((folder) => folder.setId !== slot);
  const kept = new Set(folders.map((folder) => folder.uri));
  const released = [...new Set(catalog.folders.filter((folder) => !kept.has(folder.uri)).map((folder) => folder.uri))];
  // An emptied set cannot play: it leaves the pool (another stays when it was not the only one).
  const activeSetIds = emptied.activeSetIds.filter((id) => id !== slot);
  const songs = released.length === 0 ? emptied.songs : emptied.songs.map((song) => rehomed(song, released, [...kept]));
  return { catalog: { ...emptied, songs, folders, libraryChoice: undefined, tagFilters: undefined, activeSetIds }, released };
}

/** Whether `path` was reached through the source `uri` (its tree, or the file itself). */
function reachedThrough(path: string, uri: string): boolean {
  return path === uri || path.startsWith(`${uri}/`);
}

/**
 * The song's path under a source still held, when the source its path was
 * reached through is released: a song stays in another set that reached the
 * same file another way (another folder, or the file picked on its own), and
 * a path under a released grant could no longer be read. The file picked on
 * its own is its own path; a tree reaches a document whose id lies inside the
 * tree's (the external storage provider's ids are paths: `primary:Music` holds
 * `primary:Music/a.mp3`). Left as it was when no held source reaches it.
 */
function rehomed(song: CatalogSong, released: readonly string[], held: readonly string[]): CatalogSong {
  if (!released.some((uri) => reachedThrough(song.filePath, uri))) return song;
  const key = fileKeyOf(song.filePath);
  const file = held.find((uri) => fileKeyOf(uri) === key);
  if (file !== undefined) return { ...song, filePath: file };
  const bar = key.indexOf('|');
  if (bar < 0) return song;
  const authority = key.slice(0, bar);
  const documentId = key.slice(bar + 1);
  for (const uri of held) {
    const tree = /^content:\/\/([^/]+)\/tree\/([^/?#]+)$/.exec(uri);
    if (!tree || tree[1] !== authority) continue;
    const treeId = decodeURIComponent(tree[2]!);
    if (documentId.startsWith(treeId.endsWith(':') ? treeId : `${treeId}/`)) {
      return { ...song, filePath: `${uri}/document/${encodeURIComponent(documentId)}` };
    }
  }
  return song;
}

/** A set deleted with its songs and folders. */
export function deleteSet(catalog: MusicCatalog, slot: PlaylistSlot): { catalog: MusicCatalog; released: string[] } {
  const purged = purgeSet(catalog, slot);
  return { catalog: { ...purged.catalog, sets: purged.catalog.sets.filter((set) => set.slot !== slot) }, released: purged.released };
}

/**
 * A folder's scan joined to `slot`: songs already in the library join the
 * set, new ones are added with fresh ids, and the folder is recorded.
 */
export function addScanToSet(
  catalog: MusicCatalog,
  slot: PlaylistSlot,
  uri: string,
  paths: readonly string[],
  added: ReadonlyArray<Omit<CatalogSong, 'id' | 'setIds' | 'likes'>>,
): MusicCatalog {
  const inFolder = new Set(paths.map(fileKeyOf));
  let nextId = Math.max(0, ...catalog.songs.map((song) => song.id)) + 1;
  const songs = catalog.songs.map((song) =>
    inFolder.has(fileKeyOf(song.filePath)) && !song.setIds.includes(slot) ? { ...song, setIds: [...song.setIds, slot] } : song,
  );
  const known = new Set(songs.map((song) => fileKeyOf(song.filePath)));
  for (const song of added) {
    const key = fileKeyOf(song.filePath);
    if (known.has(key)) continue;
    known.add(key);
    // A copy of a recording the library holds shares its likes (`likeSong`).
    const twin = twinKeyOf(song);
    const likes = twin === null ? 0 : (songs.find((entry) => twinKeyOf(entry) === twin)?.likes ?? 0);
    songs.push({ ...song, id: nextId, setIds: [slot], likes });
    nextId += 1;
  }
  const folders = catalog.folders.some((folder) => folder.uri === uri && folder.setId === slot)
    ? catalog.folders
    : [...catalog.folders, { uri, setId: slot }];
  return { ...catalog, songs, folders };
}

/** How many songs each set holds. */
export function setCounts(catalog: MusicCatalog): Record<number, number> {
  const counts: Record<number, number> = {};
  for (const set of catalog.sets) counts[set.slot] = 0;
  for (const song of catalog.songs) for (const id of song.setIds) counts[id] = (counts[id] ?? 0) + 1;
  return counts;
}

/**
 * `songId` liked `steps` more (fewer when negative), held to the range
 * (`musicPool.ts`'s `clampLikes`). Likes belong to the RECORDING, so every
 * copy of it (`twinKeyOf`) takes the same value.
 */
export function likeSong(catalog: MusicCatalog, songId: number, steps: number): MusicCatalog {
  const song = catalog.songs.find((entry) => entry.id === songId);
  if (!song) return catalog;
  const likes = clampLikes(song.likes + steps);
  if (likes === song.likes) return catalog;
  const twin = twinKeyOf(song);
  const isCopy = (entry: CatalogSong) => entry.id === songId || (twin !== null && twinKeyOf(entry) === twin);
  return { ...catalog, songs: catalog.songs.map((entry) => (isCopy(entry) ? { ...entry, likes } : entry)) };
}

/*
 * COPIES: one recording kept as identical files in different folders. Folder
 * mode lists and plays every file; mix and artist modes show and queue the
 * recording ONCE, so a mix never plays it twice because it is stored twice.
 * Its likes are shared (`likeSong`). A copy is recognized by what was read
 * from the file when its folder was scanned (tags and length, `songFacts.ts`),
 * never by reading files at play time; a song with no title or no length is
 * never taken for a copy, since those are exactly the files nothing was read from.
 */

/** Likes made one value per recording in a stored catalog, the strongest copy's. */
function sharedLikes(songs: CatalogSong[]): CatalogSong[] {
  const strongest = new Map<string, number>();
  for (const song of songs) {
    const key = twinKeyOf(song);
    if (key !== null && Math.abs(song.likes) > Math.abs(strongest.get(key) ?? 0)) strongest.set(key, song.likes);
  }
  return songs.map((song) => {
    const key = twinKeyOf(song);
    const likes = key === null ? song.likes : (strongest.get(key) ?? song.likes);
    return likes === song.likes ? song : { ...song, likes };
  });
}

/** `songId` as the pool holds it: a copy left out of the pool stands as the copy that is in. */
function pooledId(pool: readonly MusicSongEntry[], catalog: MusicCatalog, songId: number | null): number | null {
  if (songId === null || pool.some((song) => song.id === songId)) return songId;
  const song = catalog.songs.find((entry) => entry.id === songId);
  const key = song ? twinKeyOf(song) : null;
  return (key !== null && pool.find((entry) => twinKeyOf(entry) === key)?.id) || songId;
}

/** Every catalog song with its place in the mix; a song not placed yet comes last. */
export function libraryOf(catalog: MusicCatalog, rotation: MusicRotation): MusicSongEntry[] {
  const dues = new Map(rotation.map((entry) => [entry.id, entry.due]));
  return catalog.songs.map((song) => ({ ...song, due: dues.get(song.id) ?? Number.POSITIVE_INFINITY }));
}

/**
 * The pool's MEMBERS, computed once per catalog (catalogs are never
 * mutated, every change is a new one): which songs the active sets and the
 * filter admit, one entry per recording outside folder order. Matching the
 * filter over a few thousand songs is the expensive part of a pool, and it
 * does not depend on the rotation, which changes on every song played.
 */
const poolMembers = new WeakMap<MusicCatalog, CatalogSong[]>();

function membersOf(catalog: MusicCatalog): CatalogSong[] {
  const cached = poolMembers.get(catalog);
  if (cached) return cached;
  const inPool = createPoolMatcher({ slots: catalog.activeSetIds, filter: catalog.filter });
  const choice = catalog.libraryChoice;
  const matches = catalog.songs.filter(song => {
    if (!inPool(song) || (catalog.tagFilters?.length && !matchesTags(song, catalog.tagFilters))) return false;
    return !choice || matchesLibraryChoice(song, choice);
  });
  const members = catalog.playMode === 'folder' ? matches : oneEntryPerRecording(matches);
  poolMembers.set(catalog, members);
  return members;
}

/** The last pool computed, for the same catalog and rotation asked again (several reads per song step). */
let lastPool: { catalog: MusicCatalog; rotation: MusicRotation; pool: MusicSongEntry[] } | null = null;

/** The pool in queue order: the active sets' songs that pass the filter, as the play mode orders them. */
export function poolOf(catalog: MusicCatalog, rotation: MusicRotation): MusicSongEntry[] {
  if (lastPool && lastPool.catalog === catalog && lastPool.rotation === rotation) return lastPool.pool;
  const dues = new Map(rotation.map((entry) => [entry.id, entry.due]));
  const pool = queueOrder(membersOf(catalog).map((song) => ({ ...song, due: dues.get(song.id) ?? Number.POSITIVE_INFINITY })), catalog.playMode);
  lastPool = { catalog, rotation, pool };
  return pool;
}

/**
 * The rotation for exactly the catalog's songs, every song placed
 * (`musicPool.ts`'s `settleDues`): songs gone from the catalog are dropped.
 */
export function settleRotation(catalog: MusicCatalog, rotation: MusicRotation, random: () => number = Math.random): MusicRotation {
  // Already settled (every song placed, nothing gone): the same rotation, so what was computed from it stays valid.
  if (rotation.length === catalog.songs.length && rotation.every((entry, index) => entry.id === catalog.songs[index].id && Number.isFinite(entry.due))) return rotation;
  const dues = new Map(rotation.map((entry) => [entry.id, entry.due]));
  const library = catalog.songs.map((song) => ({ id: song.id, likes: song.likes, due: dues.get(song.id) ?? null }));
  const placed = new Map(settleDues(library, random));
  return library.map((song) => ({ id: song.id, due: placed.get(song.id) ?? (song.due as number) }));
}

function withDues(rotation: MusicRotation, changes: DueChanges): MusicRotation {
  if (changes.length === 0) return rotation;
  const next = new Map(changes);
  return rotation.map((entry) => (next.has(entry.id) ? { id: entry.id, due: next.get(entry.id)! } : entry));
}

/** A queue move (`musicPool.ts`) over a settled rotation, and the rotation after it. */
export interface RotationMove {
  song: MusicSongEntry | null;
  rotation: MusicRotation;
}

function applied(move: QueueMove<MusicSongEntry>, rotation: MusicRotation): RotationMove {
  return { song: move.song, rotation: withDues(rotation, move.changes) };
}

/** NEXT: `currentId` (null at the start) is left and the queue's next song plays (`musicPool.ts`'s `advance`). */
export function nextSong(catalog: MusicCatalog, rotation: MusicRotation, currentId: number | null): RotationMove {
  const pool = poolOf(catalog, rotation);
  return applied(advance(pool, catalog.playMode, pooledId(pool, catalog, currentId)), rotation);
}

/** First track of each distinct group in queue order, including nested Android document paths. */
export function adjacentGroup(catalog: MusicCatalog, rotation: MusicRotation, currentId: number, direction: number): number | null {
  const pool = poolOf(catalog, rotation);
  const heard = pooledId(pool, catalog, currentId);
  // Each group's position, and its first song, in queue order.
  const groupOf = new Map<string, number>();
  const firsts: number[] = [];
  let index = -1;
  for (const song of pool) {
    const key = catalog.playMode === 'folder' ? songPathParts(song.filePath).slice(0, -1).join('/') : songArtistText(song);
    let group = groupOf.get(key);
    if (group === undefined) {
      group = firsts.length;
      groupOf.set(key, group);
      firsts.push(song.id);
    }
    if (song.id === heard) index = group;
  }
  if (index < 0 || firsts.length < 2) return null;
  return firsts[(index + direction + firsts.length) % firsts.length];
}

/** A song chosen from the list plays now (`musicPool.ts`'s `choose`); one the pool does not hold is played as given. */
export function chooseSong(catalog: MusicCatalog, rotation: MusicRotation, currentId: number | null, songId: number): RotationMove {
  const pool = poolOf(catalog, rotation);
  const move = applied(choose(pool, catalog.playMode, pooledId(pool, catalog, currentId), pooledId(pool, catalog, songId)!), rotation);
  return move.song ? move : { ...move, song: libraryOf(catalog, rotation).find((song) => song.id === songId) ?? null };
}

/** PREVIOUS: the rotation once `currentId` was interrupted to go back to `previousId` (`musicPool.ts`'s `stepBack`). */
export function stepBackRotation(catalog: MusicCatalog, rotation: MusicRotation, currentId: number | null, previousId: number): MusicRotation {
  const pool = poolOf(catalog, rotation);
  return withDues(rotation, stepBack(pool, catalog.playMode, pooledId(pool, catalog, currentId), pooledId(pool, catalog, previousId)!));
}
