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
  libraryChoiceFitsPlayMode,
  matchesLibraryChoice,
  songArtistText,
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
import { carriesPoolTags, poolTagNames, sameTag, sanitizeTags, tagsIn, withPoolTag as withPickedTag, type PoolTag, type TagKind } from '@thockdown/visualizer/shared/songTags';

export type { TagKind } from '@thockdown/visualizer/shared/songTags';
/** A tag narrowing the pool: the catalog's `tagFilters` (the car's and the phone's alike), the shared `PoolTag`. */
export type TagFilter = PoolTag;
export type CatalogSong = Omit<MusicSongEntry, 'due'> & {
  /** The `AUDIO_TAGS_VERSION` its tags were read by; absent, read before tags were versioned. */
  tagsVersion?: number;
  embeddedTags?: EmbeddedTags;
  /** Its file name, kept only where `filePath` does not carry one (`namedSong`). */
  fileName?: string;
};

/**
 * `song`, described from a file named `name`. A provider's document ids need
 * not be paths (the system's Audio, Downloads and Recent views and Drive
 * name a file by number or key), so its path says neither what format it is
 * nor what it is called: the name is kept with it, and stands in for a
 * missing title. A song whose path ends in its file name is left as it is.
 */
export function namedSong<Song extends { filePath: string; fileName?: string; title: string }>(song: Song, name: string): Song {
  if (isAudioFilePath(song.filePath) || name === '') return song;
  return { ...song, fileName: name, title: song.title || name.replace(/\.[^.]*$/, '') };
}

/** Whether a song's file is of a format the phone plays, by its path or else the name kept with it. */
function isPlayable(song: { filePath: string; fileName?: string }): boolean {
  return isAudioFilePath(song.filePath) || (typeof song.fileName === 'string' && isAudioFilePath(song.fileName));
}

export function matchesTags(song: CatalogSong, filters: readonly TagFilter[]): boolean {
  return carriesPoolTags(song, filters);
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
    tags: poolTagNames(catalog.tagFilters),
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
  const fits = libraryChoiceFitsPlayMode(choice, catalog.playMode);
  if (fits) {
    const inSets = createPoolMatcher({ slots: catalog.activeSetIds, filter: EMPTY_POOL_FILTER });
    if (catalog.songs.some(song => inSets(song) && matchesLibraryChoice(song, choice))) return catalog;
  }
  return { ...catalog, libraryChoice: undefined };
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

/** The tags narrowing the pool, of every kind: the Thockdown Tags and the file's own (songTags.ts). */
export function poolTagsOf(catalog: MusicCatalog): PoolTag[] {
  return [...catalog.tagFilters ?? []];
}

/**
 * The pool narrowed to the songs that also carry `tag`, a Thockdown Tag
 * spelled as the library spells it. A tag already narrowing it changes nothing.
 */
export function withPoolTag(catalog: MusicCatalog, tag: PoolTag): MusicCatalog {
  const name = tag.kind === 'soundkeeper'
    ? tagsIn(catalog.songs.map(song => song.customTags)).find(each => sameTag(each, tag.name)) ?? tag.name
    : tag.name;
  const picked = catalog.tagFilters ?? [];
  const added = withPickedTag(picked, { kind: tag.kind, name });
  if (added.length === picked.length) return catalog;
  return { ...catalog, tagFilters: added };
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

/**
 * WHAT CHANGED between two states of the catalog, for the native side, which
 * holds the one before (mobileMusicPlayer.ts's writeCatalog): a set, a filter
 * or a like is a few hundred bytes where the catalog of a large library is
 * megabytes, stringified, sent, parsed and checked. Applied by
 * CatalogDocument.java's `change` and by `withCatalogChange`.
 */
export interface CatalogChange {
  /** The fields whose value differs, without `songs`. */
  fields: Partial<Omit<MusicCatalog, 'songs'>>;
  /** The fields there no longer are. */
  without: Array<keyof MusicCatalog>;
  /** The songs that differ, each with the id it had. */
  songs: CatalogSong[];
}

/** The change from `from` to `to`, or null when songs were added, removed or moved: that is a new catalog, sent whole. */
export function catalogChange(from: MusicCatalog, to: MusicCatalog): CatalogChange | null {
  if (from.songs.length !== to.songs.length || from.songs.some((song, at) => song.id !== to.songs[at].id)) return null;
  const change: CatalogChange = { fields: {}, without: [], songs: to.songs.filter((song, at) => song !== from.songs[at]) };
  for (const key of new Set([...Object.keys(from), ...Object.keys(to)]) as Set<keyof MusicCatalog>) {
    if (key === 'songs' || from[key] === to[key]) continue;
    if (to[key] === undefined) change.without.push(key);
    else if (JSON.stringify(from[key]) !== JSON.stringify(to[key])) Object.assign(change.fields, { [key]: to[key] });
  }
  return change;
}

export function withCatalogChange(catalog: MusicCatalog, change: CatalogChange): MusicCatalog {
  const next = { ...catalog, ...change.fields };
  // Only an optional field is ever absent.
  for (const key of change.without) delete (next as Partial<MusicCatalog>)[key];
  if (change.songs.length === 0) return next;
  const changed = new Map(change.songs.map((song) => [song.id, song]));
  return { ...next, songs: catalog.songs.map((song) => changed.get(song.id) ?? song) };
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
    songs: Array.isArray(stored.songs) ? sharedLikes(oneEntryPerFile(stored.songs.filter(isPlayable).map(sanitizeSong))) : [],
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

/**
 * `songIds` taken out of `slot`; a song left in no set leaves the library. A
 * folder or file none of the set's songs left is read from goes with them, and
 * is released once no set holds it: its permission is one of the few the
 * system keeps (`MusicPlugin.keepSources`). `readable`: see `mergeSources`.
 */
export function removeFromSet(catalog: MusicCatalog, slot: PlaylistSlot, songIds: readonly number[], readable: readonly string[]): { catalog: MusicCatalog; released: string[] } {
  const removed = new Set(songIds);
  const songs = catalog.songs
    .map((song) => (removed.has(song.id) ? { ...song, setIds: song.setIds.filter((id) => id !== slot) } : song))
    .filter((song) => song.setIds.length > 0);
  const reads = readsAnyOf(songs.filter((song) => song.setIds.includes(slot)));
  return withSources({ ...catalog, songs }, catalog.folders.filter((folder) => folder.setId !== slot || reads(folder.uri)), readable);
}

/** The sources `uris` recorded for `slot`: a set's, so that they are given back with it. */
export function holdSources(catalog: MusicCatalog, slot: PlaylistSlot, uris: readonly string[]): MusicCatalog {
  const known = new Set(catalog.folders.filter((folder) => folder.setId === slot).map((folder) => folder.uri));
  const added = [...new Set(uris)].filter((uri) => !known.has(uri));
  return added.length === 0 ? catalog : { ...catalog, folders: [...catalog.folders, ...added.map((uri) => ({ uri, setId: slot }))] };
}

/**
 * The catalog with every source that lies inside one of `readable` read
 * through that one: a whole folder added after songs or subfolders of it
 * gives their permissions back. And those no longer held, to release.
 * `readable` are the library's sources whose permission still stands: one
 * the system has dropped takes over nothing, and is itself taken over by a
 * folder around it.
 */
export function mergeSources(catalog: MusicCatalog, readable: readonly string[]): { catalog: MusicCatalog; released: string[] } {
  const index = indexSources(readable);
  return withSources(catalog, catalog.folders.map(({ uri, setId }) => ({ uri: reachPick(index, uri).source, setId })), readable);
}

/**
 * The catalog holding only the sources in `folders`; and those it held that
 * no set does any more, to release. A song whose own source is given up, was
 * never recorded, or cannot be read (`readable`) is read through a recorded
 * one that can be (`rehomed`). Where none reaches it, its own source stays,
 * held by the song's sets, unless that is lost already.
 */
function withSources(catalog: MusicCatalog, folders: readonly CatalogFolder[], readable: readonly string[]): { catalog: MusicCatalog; released: string[] } {
  const canBeRead = new Set(readable);
  const kept = new Set(folders.map((folder) => folder.uri));
  const held = new Set([...catalog.folders.map((folder) => folder.uri), ...readable]);
  const index = indexSources([...kept].filter((uri) => canBeRead.has(uri)));
  const entries = new Map(folders.map((folder) => [`${folder.setId}|${folder.uri}`, folder]));
  let moves = false;
  const songs = catalog.songs.map((song) => {
    const own = sourceOf(song.filePath);
    if (kept.has(own) && canBeRead.has(own)) return song;
    const moved = rehomed(song, index);
    if (moved !== song) moves = true;
    else if (held.has(own)) for (const setId of song.setIds) entries.set(`${setId}|${own}`, { uri: own, setId });
    return moved;
  });
  const recorded = [...entries.values()];
  const inUse = new Set(recorded.map((folder) => folder.uri));
  const released = [...new Set(catalog.folders.map((folder) => folder.uri))].filter((uri) => !inUse.has(uri));
  const same = !moves && recorded.length === catalog.folders.length && catalog.folders.every(({ uri, setId }) => entries.has(`${setId}|${uri}`));
  return { catalog: same ? catalog : { ...catalog, songs, folders: recorded }, released };
}

/** Every song and folder taken out of `slot`, the set kept; and the folders no set holds any more, to release. */
export function purgeSet(catalog: MusicCatalog, slot: PlaylistSlot, readable: readonly string[]): { catalog: MusicCatalog; released: string[] } {
  const songs = catalog.songs
    .map((song) => ({ ...song, setIds: song.setIds.filter((id) => id !== slot) }))
    .filter((song) => song.setIds.length > 0);
  const emptied = withSources({ ...catalog, songs }, catalog.folders.filter((folder) => folder.setId !== slot), readable);
  // An emptied set cannot play: it leaves the pool (another stays when it was not the only one).
  const activeSetIds = catalog.activeSetIds.filter((id) => id !== slot);
  return { catalog: { ...emptied.catalog, libraryChoice: undefined, tagFilters: undefined, activeSetIds }, released: emptied.released };
}

/** The one provider (the phone's storage and its cards) whose document ids are paths: `primary:Music` holds `primary:Music/a.mp3`. */
const PATH_IDS_AUTHORITY = 'com.android.externalstorage.documents';

/** What a picked folder names: its provider and its document id. Null for anything else. */
function treeOf(uri: string): { authority: string; id: string } | null {
  const match = /^content:\/\/([^/]+)\/tree\/([^/?#]+)$/.exec(uri);
  return match ? { authority: match[1]!, id: decodeURIComponent(match[2]!) } : null;
}

/** Whether the folder holds the document `id` of `authority` (or is it), at any depth. */
function treeHolds(tree: { authority: string; id: string }, authority: string, id: string): boolean {
  if (tree.authority !== authority) return false;
  if (tree.id === id) return true;
  return authority === PATH_IDS_AUTHORITY && id.startsWith(tree.id.endsWith(':') ? tree.id : `${tree.id}/`);
}

/** Sources made ready for looking up what reaches a file: a library may hold hundreds of them and thousands of songs. */
export interface SourceIndex {
  /** Outermost first. */
  trees: Array<{ uri: string; authority: string; id: string }>;
  /** The files picked on their own, by the file each names (`fileKeyOf`). */
  files: Map<string, string>;
}

export function indexSources(uris: readonly string[]): SourceIndex {
  const trees: SourceIndex['trees'] = [];
  const files: SourceIndex['files'] = new Map();
  for (const uri of new Set(uris)) {
    const tree = treeOf(uri);
    if (tree) trees.push({ uri, ...tree });
    else files.set(fileKeyOf(uri), uri);
  }
  return { trees: trees.sort((one, other) => one.id.length - other.id.length), files };
}

/** The outermost of the folders held that holds the document. */
function outermostHolding(held: SourceIndex, authority: string, id: string): string | undefined {
  return held.trees.find((tree) => treeHolds(tree, authority, id))?.uri;
}

/** A picked folder or file, and how it is reached: `source` is the one whose permission it is read by. */
export interface PickedSource {
  source: string;
  /** The picked file's path as a song's (`fileKeyOf`), or the picked folder's document id within `source`. */
  path: string;
  folder: string | null;
}

/**
 * HOW A PICK IS REACHED. The reader's permission for a folder covers all of
 * it, so a file or folder picked inside one the app may already read needs no
 * permission of its own: it is read through that one, whichever set it was
 * picked for. That matters because the system keeps few of them
 * (`MusicPlugin.keepSources`). `held` are the sources held; a pick none of
 * them holds is its own source.
 */
export function reachPick(held: SourceIndex, uri: string): PickedSource {
  const tree = treeOf(uri);
  if (tree) return { source: outermostHolding(held, tree.authority, tree.id) ?? uri, path: uri, folder: tree.id };
  const [authority, id] = splitKey(fileKeyOf(uri));
  const source = id === undefined ? undefined : outermostHolding(held, authority, id);
  return source === undefined ? { source: uri, path: uri, folder: null } : { source, path: documentWithin(source, id!), folder: null };
}

/** `fileKeyOf`'s authority and document id; no id for a path of any other shape. */
function splitKey(key: string): [string, string | undefined] {
  const bar = key.indexOf('|');
  return bar < 0 ? [key, undefined] : [key.slice(0, bar), key.slice(bar + 1)];
}

/** A document's path through the folder `tree`, as `MusicFolders.java`'s `buildDocumentUriUsingTree` writes it. */
function documentWithin(tree: string, id: string): string {
  return `${tree}/document/${encodeURIComponent(id)}`;
}

/** The source a song's path was reached through: its tree, or the file itself. */
function sourceOf(path: string): string {
  return /^content:\/\/[^/]+\/tree\/[^/]+(?=\/document\/)/.exec(path)?.[0] ?? path;
}

/** Whether a source can read any of `songs`, by whichever source each was found. */
function readsAnyOf(songs: readonly CatalogSong[]): (uri: string) => boolean {
  const sources = new Set(songs.map((song) => sourceOf(song.filePath)));
  const keys = new Set(songs.map((song) => fileKeyOf(song.filePath)));
  const documents = [...keys].map(splitKey);
  return (uri) => {
    if (sources.has(uri) || keys.has(fileKeyOf(uri))) return true;
    const tree = treeOf(uri);
    return tree !== null && documents.some(([authority, id]) => id !== undefined && treeHolds(tree, authority, id));
  };
}

/** The song's path under one of the sources `held`, once its own is given up; as it was when none of them reaches it. */
function rehomed(song: CatalogSong, held: SourceIndex): CatalogSong {
  const key = fileKeyOf(song.filePath);
  const [authority, id] = splitKey(key);
  const tree = id === undefined ? undefined : outermostHolding(held, authority, id);
  const filePath = tree !== undefined ? documentWithin(tree, id!) : held.files.get(key);
  return filePath === undefined ? song : { ...song, filePath };
}

/** A set deleted with its songs and folders. */
export function deleteSet(catalog: MusicCatalog, slot: PlaylistSlot, readable: readonly string[]): { catalog: MusicCatalog; released: string[] } {
  const purged = purgeSet(catalog, slot, readable);
  return { catalog: { ...purged.catalog, sets: purged.catalog.sets.filter((set) => set.slot !== slot) }, released: purged.released };
}

/**
 * Songs read through `sources` (a folder, or files each their own source)
 * joined to `slot`: songs already in the library join the set and take the
 * path they were just found at (the one they had may run through a folder
 * whose permission is gone), new ones are added with fresh ids, and the
 * sources are recorded. Walks the whole catalog, whatever is added, so songs
 * are joined many at a time.
 */
export function addScanToSet(
  catalog: MusicCatalog,
  slot: PlaylistSlot,
  sources: readonly string[],
  paths: readonly string[],
  added: ReadonlyArray<Omit<CatalogSong, 'id' | 'setIds' | 'likes'>>,
): MusicCatalog {
  const inFolder = new Map(paths.map((path) => [fileKeyOf(path), path]));
  let nextId = Math.max(0, ...catalog.songs.map((song) => song.id)) + 1;
  const songs = catalog.songs.map((song) => {
    const filePath = inFolder.size === 0 ? undefined : inFolder.get(fileKeyOf(song.filePath));
    if (filePath === undefined) return song;
    const joins = !song.setIds.includes(slot);
    return joins || filePath !== song.filePath ? { ...song, filePath, setIds: joins ? [...song.setIds, slot] : song.setIds } : song;
  });
  if (added.length === 0) return holdSources({ ...catalog, songs }, slot, sources);
  const known = new Set(songs.map((song) => fileKeyOf(song.filePath)));
  // Each recording's likes, as its first copy has them: a copy added shares them (`likeSong`).
  const likesOf = new Map<string, number>();
  for (const song of songs) {
    const twin = twinKeyOf(song);
    if (twin !== null && !likesOf.has(twin)) likesOf.set(twin, song.likes);
  }
  for (const song of added) {
    const key = fileKeyOf(song.filePath);
    if (known.has(key)) continue;
    known.add(key);
    const twin = twinKeyOf(song);
    const likes = twin === null ? 0 : likesOf.get(twin) ?? 0;
    songs.push({ ...song, id: nextId, setIds: [slot], likes });
    nextId += 1;
  }
  return holdSources({ ...catalog, songs }, slot, sources);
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
export function pooledId(pool: readonly MusicSongEntry[], catalog: MusicCatalog, songId: number | null): number | null {
  if (songId === null || pool.some((song) => song.id === songId)) return songId;
  const song = catalog.songs.find((entry) => entry.id === songId);
  const key = song ? twinKeyOf(song) : null;
  return (key !== null && pool.find((entry) => twinKeyOf(entry) === key)?.id) || songId;
}

/** `songs` with their places in the mix; a song not placed yet comes last. */
export function libraryOf(songs: readonly CatalogSong[], rotation: MusicRotation): MusicSongEntry[] {
  const dues = new Map(rotation.map((entry) => [entry.id, entry.due]));
  return songs.map((song) => ({ ...song, due: dues.get(song.id) ?? Number.POSITIVE_INFINITY }));
}

/** Whether the active sets, the filter, the tags and the library choice admit a song. */
function admits(catalog: MusicCatalog): (song: CatalogSong) => boolean {
  const inPool = createPoolMatcher({ slots: catalog.activeSetIds, filter: catalog.filter });
  const choice = catalog.libraryChoice;
  return song => {
    if (!inPool(song) || (catalog.tagFilters?.length && !matchesTags(song, catalog.tagFilters))) return false;
    return !choice || matchesLibraryChoice(song, choice);
  };
}

/** Every song the active sets, the filter, the tags and the library choice admit. */
function admittedBy(catalog: MusicCatalog): CatalogSong[] {
  return catalog.songs.filter(admits(catalog));
}

/**
 * Whether `songId` may go on playing: the pool admits that file. Not whether
 * `poolOf` lists it, since outside folder order the list names one copy of a
 * recording for all of them, and WHICH one depends on the filter: a copy
 * playing under a filter would leave the list as the filter is removed.
 */
export function poolAdmits(catalog: MusicCatalog, songId: number): boolean {
  const song = catalog.songs.find((entry) => entry.id === songId);
  return song !== undefined && admits(catalog)(song);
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
  const matches = admittedBy(catalog);
  const members = catalog.playMode === 'folder' ? matches : oneEntryPerRecording(matches);
  poolMembers.set(catalog, members);
  return members;
}

/** The last pool computed, for the same catalog and rotation asked again (several reads per song step). */
let lastPool: { catalog: MusicCatalog; rotation: MusicRotation; pool: MusicSongEntry[] } | null = null;

/** The pool in queue order: the active sets' songs that pass the filter, as the play mode orders them. */
export function poolOf(catalog: MusicCatalog, rotation: MusicRotation): MusicSongEntry[] {
  if (lastPool && lastPool.catalog === catalog && lastPool.rotation === rotation) return lastPool.pool;
  const pool = queueOrder(libraryOf(membersOf(catalog), rotation), catalog.playMode);
  lastPool = { catalog, rotation, pool };
  return pool;
}

/** The pool as `poolOf` orders it, with every copy of a recording (`MusicPoolQuery.everyCopy`). */
export function poolWithEveryCopy(catalog: MusicCatalog, rotation: MusicRotation): MusicSongEntry[] {
  return queueOrder(libraryOf(admittedBy(catalog), rotation), catalog.playMode);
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
  return move.song ? move : { ...move, song: libraryOf(catalog.songs.filter((song) => song.id === songId), rotation)[0] ?? null };
}

/** PREVIOUS: the rotation once `currentId` was interrupted to go back to `previousId` (`musicPool.ts`'s `stepBack`). */
export function stepBackRotation(catalog: MusicCatalog, rotation: MusicRotation, currentId: number | null, previousId: number): MusicRotation {
  const pool = poolOf(catalog, rotation);
  return withDues(rotation, stepBack(pool, catalog.playMode, pooledId(pool, catalog, currentId), pooledId(pool, catalog, previousId)!));
}
