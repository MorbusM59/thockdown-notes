/**
 * THE PHONE'S MUSIC PLAYER as the shared music views see it: it publishes
 * NowPlaying (packages/visualizer/sound/nowPlaying.ts) and supplies the
 * library's reads (packages/visualizer/shared/musicLibraryReads.ts) from the
 * catalog and the native player, so the Songs panel and the visualizer run
 * here unchanged.
 *
 * The catalog is this page's document (musicLibrary.ts): every change to the
 * sets is a pure catalog operation, stored whole through the plugin. The
 * rotation is the native renderer's, re-read whenever the song heard changes
 * (every pick moves it, and only then).
 */
import { logPlayback } from './playbackLog'
import { createRecovery, reportFailure } from '@thockdown/audio/healthLog'
import { volumeGain } from '@thockdown/audio/volumeLaw'
import { AUDIO_TAGS_VERSION } from '@thockdown/visualizer/shared/audioTags'
import { frameEvent } from './frameLog'
import {
  getNextActiveSlotsForSelection,
  isAudioFilePath,
  type MusicPoolFilter,
  type MusicSongEntry,
  type PlaylistSlot,
} from '@thockdown/visualizer/shared/audioPlayer'
import type { LibraryChoice } from '@thockdown/visualizer/shared/poolSources'
import { setMusicLibraryReads } from '@thockdown/visualizer/shared/musicLibraryReads'
import { publishNowPlaying, type MusicAddSource, type NowPlaying, type SongTags, type SoundLevels } from '@thockdown/visualizer/sound/nowPlaying'
import { setMusicListening } from '@thockdown/visualizer/sound/musicListening'
import { publishMusicAddNotice, publishMusicIndexing } from '@thockdown/visualizer/sound/musicIndexing'
import { createNativeMusicListening } from './nativeMusicListening'
import { installNativeSoundscapeVisuals } from './nativeSoundscapeVisuals'
import { nativeSoundscape } from './backgroundAudioHost'
import {
  catalogChange,
  addScanToSet,
  fileKeyOf,
  createSet,
  deleteSet,
  EMPTY_CATALOG,
  libraryOf,
  likeSong,
  sanitizeCatalog,
  sanitizeRotation,
  moveSet,
  namedSong,
  poolOf,
  poolWithEveryCopy,
  purgeSet,
  removeFromSet,
  holdSources,
  indexSources,
  mergeSources,
  reachPick,
  renameSet,
  setCounts,
  setSetIcon,
  type MusicCatalog,
  withPoolFilter,
  withSelection,
  withTagRegistry,
  nextSong,
  type MusicRotation,
  poolSourcesOf,
  withLibraryChoice,
  withDrawableLibraryChoice,
  poolTagsOf,
  withPoolTag,
  withSongTags,
} from './musicLibrary'
import { tagsIn, type PoolTag } from '@thockdown/visualizer/shared/songTags'
import { loadMusicLibrary, type NativeMusicPlugin, type ScannedSong } from './nativeMusic'
import { scanFolder } from './folderScan'
import { createRestingWrite } from './restingWrite'
import { describeSongs } from './songFacts'
import { playOrderOf, type PlayMode } from '@thockdown/visualizer/shared/musicPool'

let catalog: MusicCatalog = EMPTY_CATALOG
let rotation: MusicRotation = []
let heardSongId: number | null = null
/**
 * The song a step or a choice made here goes to, shown at once: the native
 * side takes a moment to open and decode it, and the screen must not wait
 * for the audio. Cleared when the next song is heard, which is then shown
 * (normally this one; another if the native side passed over a song it
 * could not open). Only what is SHOWN: the heard clock, the visualizer and
 * the beat map follow the song heard (createNativeMusicListening).
 */
let steppedSongId: number | null = null
/**
 * The song the listener picked that could not be opened: the music stopped
 * for it, and it stays shown, said to be unopened, until something plays or
 * is asked to.
 */
let unopenedSongId: number | null = null

/** Something is asked to play, or does: the unopened song is no longer what is shown. */
function forgetUnopened(): void {
  if (unopenedSongId === null) return
  unopenedSongId = null
  steppedSongId = null
  publish()
}

/** The song shown as playing: a step's target until the next song is heard, else the song heard. */
function shownSongId(): number | null {
  return steppedSongId ?? heardSongId
}

/** Show `songId` as playing now, ahead of it being heard. */
function showStep(songId: number | null): void {
  if (songId === null || songId === shownSongId()) return
  steppedSongId = songId
  publish()
}
// The music's own levels. Reverb and room are the soundstage's on the phone
// (the Soundstages tab), so the visualizer's level bars move only the volume.
const VOLUME_KEY = 'thockdown:music-volume'
let levels: SoundLevels = { volume: loadVolume(), reverb: 0, room: 0 }

/** The slider is heard at every step and stored where it rests. */
const whenRested = createRestingWrite()

function storeVolume(): void {
  try {
    localStorage.setItem(VOLUME_KEY, String(levels.volume))
  } catch {
    // The session keeps the setting even if storage is unavailable.
  }
}

export function followCarVolume(percent: number): void {
  levels = { ...levels, volume: percent / 100 }
  storeVolume()
  if (plugin) publish()
}

/** The music volume last set (the slider's fraction), or full on a first launch. */
function loadVolume(): number {
  try {
    const stored = Number(localStorage.getItem(VOLUME_KEY))
    return localStorage.getItem(VOLUME_KEY) !== null && Number.isFinite(stored) ? Math.max(0, Math.min(1, stored)) : 1
  } catch {
    return 1
  }
}
/**
 * The music CHANNEL's switch (the dashboard's CD button): whether music is
 * part of the mix at all. Switched out, the music PAUSES (its position kept)
 * and nothing starts it, here or natively (MusicSession.setChannel: the
 * notification, the schedule), so no song is decoded, rendered or analysed
 * for a mix that leaves it out. The native session holds it, since the car
 * switches it with this page paused: this is its copy, adopted at start and
 * followed through `channel` events.
 */
let channelOn = true

/** The gain the native player is given: the slider's. */
function heardGain(): number {
  return volumeGain(levels.volume)
}

let plugin: NativeMusicPlugin | null = null
/** Drops a pending restart after a renderer failure (a pause means the reader wants it silent). */
let cancelMusicRecovery: () => void = () => {}
// Whether the music is heard playing (the native player's `heard` reports).
let playing = false
// The active soundstage as the native processing takes it (musicStageOf), sent with every start.
let stageJson: string | null = null

/** The active soundstage: kept for the next start, heard at once if music plays. */
export function setMusicStage(stage: string): void {
  stageJson = stage
  void plugin?.setStage({ stage })
}

/**
 * Starts the music if it is not playing (the native player picks from the
 * pool), and resolves once a renderer exists, so a `choose` after it lands.
 */
export async function startMusic(): Promise<void> {
  logPlayback(() => `startMusic (playing ${playing}, channel ${channelOn}, stage ${stageJson !== null})`)
  if (!plugin || playing || !channelOn || stageJson === null) return
  forgetUnopened()
  setPlaying(true)
  await plugin.play({ stage: stageJson })
}

/** Pauses the music if it plays. */
export function pauseMusic(): void {
  logPlayback(() => `pauseMusic (playing ${playing})`)
  cancelMusicRecovery()
  if (!plugin || !playing) return
  setPlaying(false)
  void plugin.pause()
}

/** Switch the music channel in or out of the mix: out, the music pauses. */
export function setMusicChannel(on: boolean): void {
  logPlayback(() => `setMusicChannel ${on} (was ${channelOn})`)
  if (on === channelOn) return
  // One path for every switch, the page's and the car's: followChannel notifies the readers.
  followChannel(on)
  void plugin?.setChannel({ on })
}

/** The channel as the native session reports it (the page's own switch, or the car's). */
function followChannel(on: boolean): void {
  if (on === channelOn) return
  channelOn = on
  if (!on) setPlaying(false)
  publish()
}

function setPlaying(next: boolean): void {
  if (next === playing) return
  playing = next
  publish()
}


/**
 * Plays `songId` (a song tapped in a list): a real start of playback, so the
 * music channel is switched in and the music plays, as the dashboard's
 * toggles then show. `play` is sent whatever this page last heard, since the
 * native side may have paused or stopped meanwhile (the notification, the
 * schedule) and it is a no-op on music already playing; it resolves once a
 * renderer exists, so the `choose` after it lands. `picked`: the listener
 * asked for this very song, so the music stops rather than play another if it
 * cannot be opened; false for the next in turn.
 */
async function playSong(songId: number, picked: boolean): Promise<void> {
  logPlayback(() => `playSong ${songId}`)
  frameEvent(() => `PRESS song ${songId}`, true)
  if (!plugin || stageJson === null) return
  forgetUnopened()
  setMusicChannel(true)
  setPlaying(true)
  showStep(songId)
  // choose alone starts playback natively (MusicSession.choose), silent until
  // the chosen song is heard: a play first would let the paused song be heard.
  await plugin.setStage({ stage: stageJson })
  await plugin.choose({ songId, picked })
}

function commit(next: MusicCatalog): void {
  next = withDrawableLibraryChoice(next)
  if (next === catalog) return
  catalog = next
  writeCatalog()
  publish()
}

/**
 * The catalog as the native side holds it, or null when that is not known for
 * certain: before the first write (what was loaded was put in order on the
 * way) and after a change made there, which may have crossed one made here.
 */
let nativeCatalog: MusicCatalog | null = null

/** The catalog to the native side, which plays from it and stores it: what changed in it, or all of it. */
function writeCatalog(): void {
  if (!plugin) return
  catalog = withTagRegistry(catalog)
  const change = nativeCatalog && catalogChange(nativeCatalog, catalog)
  nativeCatalog = catalog
  if (!change) {
    void plugin.setCatalog({ catalog: JSON.stringify(catalog) })
    return
  }
  void plugin.changeCatalog({ change: JSON.stringify(change) }).catch((error: unknown) => {
    console.error('[music] the catalog change was refused; writing it whole', error)
    nativeCatalog = null
    writeCatalog()
  })
}

/**
 * While a folder is read, its songs join the library as they are found,
 * shown at most every SCAN_SHOW_MS (each showing redraws every reader of
 * the library, the song lists included) and written to the native side at
 * most every SCAN_WRITE_MS (each write sends and stores the whole catalog);
 * the end of the read shows and writes it whole.
 */
const SCAN_SHOW_MS = 250
const SCAN_WRITE_MS = 1000

/** The entry last made, handed out again while the library and the queue are the same: the visualizer asks for the heard song every frame, and a new entry reads as a change of song. */
let lastEntry: { songs: MusicCatalog['songs']; rotation: MusicRotation; song: MusicCatalog['songs'][number]; entry: MusicSongEntry } | null = null

function entryOf(songId: number | null): MusicSongEntry | null {
  if (songId === null) return null
  if (lastEntry?.songs === catalog.songs && lastEntry.rotation === rotation && lastEntry.song.id === songId) return lastEntry.entry
  const song = catalog.songs.find((each) => each.id === songId)
  if (!song) return null
  const due = rotation.find((each) => each.id === songId)?.due ?? Number.POSITIVE_INFINITY
  const entry = lastEntry?.song === song && lastEntry.entry.due === due ? lastEntry.entry : { ...song, due }
  lastEntry = { songs: catalog.songs, rotation, song, entry }
  return lastEntry.entry
}

/** The folders and files the app may read, as the system last told (`keepSources`, the pickers). */
let permitted: string[] = []

/** The library's sources the app may still read; one whose permission was lost has to be picked again to be of use. */
function readableSources(): string[] {
  const readable = new Set(permitted)
  return [...new Set(catalog.folders.map((folder) => folder.uri))].filter((uri) => readable.has(uri))
}

/**
 * Songs being added to a set. While the read runs the library changes under
 * it: other adds end, and sets are deleted. So the sources it reads are
 * given back by nobody but itself, at its end (`endAdd`), and once its set is
 * deleted (`over`) it adds nothing more -- not even to a new set, which takes
 * the deleted one's number.
 */
interface SongAdd {
  slot: PlaylistSlot
  sources: readonly string[]
  over: boolean
}
const adds = new Set<SongAdd>()

function beginAdd(slot: PlaylistSlot, sources: readonly string[]): SongAdd {
  const add: SongAdd = { slot, sources, over: false }
  adds.add(add)
  return add
}

/** Whatever was read, the read ending early included, is shown and kept; and what the library has no use for goes back. */
function endAdd(add: SongAdd): void {
  adds.delete(add)
  settleSources(add.sources)
  writeCatalog()
  publish()
  publishMusicIndexing(null)
}

/** The library reading each song through as few sources as can be; those it has no use for, of its own and of `also`, given back. */
function settleSources(also: readonly string[]): void {
  const merged = mergeSources(catalog, permitted)
  catalog = merged.catalog
  const inUse = new Set(catalog.folders.map((folder) => folder.uri))
  release([...new Set([...merged.released, ...also])].filter((uri) => !inUse.has(uri)))
}

/** Sources given up: their permissions go back to the system, so there may be room again and the notice that there is none goes. */
function release(uris: readonly string[]): void {
  const reading = new Set([...adds].flatMap((add) => add.sources))
  const free = new Set(uris.filter((uri) => permitted.includes(uri) && !reading.has(uri)))
  if (free.size === 0) return
  publishMusicAddNotice(null)
  permitted = permitted.filter((uri) => !free.has(uri))
  for (const uri of free) void plugin?.releaseFolder({ uri })
}

/**
 * At start: permissions no set has a use for go back, such as those of an add
 * the app was closed in the middle of. Not with an empty library, which may
 * be one that could not be read.
 */
async function tidySources(native: NativeMusicPlugin): Promise<void> {
  const { held } = await native.keepSources({ uris: [] })
  permitted = held
  if (catalog.folders.length === 0 && catalog.songs.length === 0) return
  const before = catalog
  settleSources(held)
  if (catalog !== before) writeCatalog()
}

/** Keep the permission for `sources`, those not held already; the reader is told when the system had no room for all of them. */
async function keepSources(native: NativeMusicPlugin, sources: readonly string[], name: (leftOut: number) => string): Promise<void> {
  const wanted = [...new Set(sources)].filter((uri) => !permitted.includes(uri))
  if (wanted.length === 0) {
    publishMusicAddNotice(null)
    return
  }
  let result = await native.keepSources({ uris: wanted })
  if (result.leftOut > 0 && wanted.length === 1) {
    // A folder around sources held takes over all of them: one gives it its place.
    const around = indexSources(wanted)
    const inside = readableSources().find((uri) => reachPick(around, uri).source === wanted[0] && ![...adds].some((add) => add.sources.includes(uri)))
    if (inside !== undefined) {
      await native.releaseFolder({ uri: inside })
      result = await native.keepSources({ uris: wanted })
    }
  }
  permitted = result.held
  publishMusicAddNotice(result.leftOut > 0 ? sourceLimitNotice(name(result.leftOut), result.limit) : null)
}

/**
 * What the reader is told when the system has no room for a pick
 * (`MusicPlugin.keepSources`): what was left out, why, and the way on. A set
 * deleted gives back every source only it held.
 */
function sourceLimitNotice(what: string, limit: number): string {
  return `${what} not added: Android keeps at most ${limit} added songs and folders. Delete sets to make room. A whole folder counts as one.`
}

async function addFolderTo(slot: PlaylistSlot): Promise<boolean> {
  if (!plugin) return false
  const picked = await plugin.pickFolder()
  permitted = picked.held
  if (!picked.uri) return false
  const { source: uri, folder } = reachPick(indexSources(readableSources()), picked.uri)
  const add = beginAdd(slot, [uri])
  let shown = -Infinity
  let written = -Infinity
  // Songs read since the library last took them: joined a showing at a time, since each join walks the whole catalog.
  let waiting: ScannedSong[] = []
  const join = () => {
    if (!add.over && waiting.length > 0) catalog = addScanToSet(catalog, slot, [uri], [], waiting)
    waiting = []
  }
  try {
    await keepSources(plugin, [uri], () => 'Folder')
    if (!permitted.includes(uri)) return false
    // Recorded before the read, so that an app closed during it knows whose the permission is; and what lies inside the folder is read through it from now on.
    if (!add.over) catalog = holdSources(catalog, slot, [uri])
    settleSources([])
    writeCatalog()
    await scanFolder(plugin, uri, folder, new Set(catalog.songs.map((song) => fileKeyOf(song.filePath))), publishMusicIndexing, (paths, added) => {
      if (paths.length > 0 && !add.over) catalog = addScanToSet(catalog, slot, [uri], paths, [])
      waiting.push(...added)
      const now = performance.now()
      if (now - shown >= SCAN_SHOW_MS) {
        shown = now
        join()
        publish()
      }
      if (now - written >= SCAN_WRITE_MS) {
        written = now
        writeCatalog()
      }
    })
    return true
  } finally {
    join()
    endAdd(add)
  }
}

/**
 * Single files picked into `slot`, each its own source with a permission of
 * its own unless a folder already held reaches it (`reachPick`): the songs new
 * to the library are read as a folder's are (the indexing bar counts them),
 * those already in it join the set. A file whose name is no format the phone
 * plays is left out. A file from a provider whose document ids are not paths
 * keeps the file name the picker reported (`namedSong`).
 */
async function addFilesTo(slot: PlaylistSlot): Promise<boolean> {
  if (!plugin) return false
  const { files, held } = await plugin.pickFiles()
  permitted = held
  const readable = indexSources(readableSources())
  const picks = files
    .filter((file) => isAudioFilePath(file.name) || isAudioFilePath(file.uri))
    .map((file) => ({ name: file.name, ...reachPick(readable, file.uri) }))
  if (picks.length === 0) return false
  const add = beginAdd(slot, [...new Set(picks.map((pick) => pick.source))])
  // Songs read since the library last took them, joined a showing at a time as a folder's are.
  let waiting: ScannedSong[] = []
  const byPath = new Map(picks.map((file) => [file.path, file]))
  const join = () => {
    if (!add.over && waiting.length > 0) {
      catalog = addScanToSet(catalog, slot, waiting.map((song) => byPath.get(song.filePath)!.source), waiting.map((song) => song.filePath), waiting)
    }
    waiting = []
  }
  try {
    await keepSources(plugin, add.sources, (leftOut) => (leftOut === 1 ? '1 song' : `${leftOut} songs`))
    const kept = new Set(permitted)
    const songs = picks.filter((pick) => kept.has(pick.source))
    if (songs.length === 0) return false
    const known = new Set(catalog.songs.map((song) => fileKeyOf(song.filePath)))
    const fresh = songs.filter((file) => !known.has(fileKeyOf(file.path)))
    // Recorded before the read, as a folder is; the songs already in the library join the set with it.
    if (!add.over) {
      catalog = holdSources(catalog, slot, songs.map((song) => song.source))
      const owned = songs.filter((file) => known.has(fileKeyOf(file.path)))
      if (owned.length > 0) catalog = addScanToSet(catalog, slot, [], owned.map((file) => file.path), [])
    }
    writeCatalog()
    let shown = -Infinity
    const total = songs.length
    const alreadyKnown = total - fresh.length
    const scanning = { done: total, total }
    publishMusicIndexing({ scanning, indexing: { done: alreadyKnown, total } })
    await describeSongs(plugin, fresh.map((file) => file.path), (song, done) => {
      waiting.push(namedSong(song, byPath.get(song.filePath)!.name))
      publishMusicIndexing({ scanning, indexing: { done: alreadyKnown + done, total } })
      const now = performance.now()
      if (now - shown >= SCAN_SHOW_MS) {
        shown = now
        join()
        publish()
      }
    })
    return true
  } finally {
    join()
    endAdd(add)
  }
}

// The actions are made once: NowPlaying's readers compare them by identity.
const actions = {
  // Picked by the renderer, from the pool it plays and the song it last
  // started: this page's copy of the rotation is reloaded only when a new
  // song is heard, seconds after a step, so a step decided here could start
  // the same song again.
  jumpSong(direction: -1 | 1) {
    logPlayback(() => `jumpSong ${direction} (playing ${playing})`)
    if (!plugin) return
    // Before the renderer places new songs, their dues can all be Infinity.
    // Step directly through the displayed queue instead of advancing those dues.
    if (direction > 0 && entryOf(shownSongId()) === null) {
      if (!channelOn) return
      const pool = poolOf(catalog, rotation)
      const after = pool[1] ?? pool[0]
      if (after) {
        void playSong(after.id, false)
        return
      }
    }
    if (!playing) {
      void startMusic()
      return
    }
    // NEXT is shown at once: the same pick the renderer makes (musicSandbox.ts's
    // musicJump), from the rotation it reports on every move ('rotation').
    // PREVIOUS walks the renderer's history, which this page does not hold,
    // so it is shown when heard.
    if (direction > 0) showStep(nextSong(catalog, rotation, shownSongId()).song?.id ?? null)
    void plugin.jump({ direction })
  },
  playFromPool(id: number) {
    void playSong(id, true)
  },
  selectSlot(slot: PlaylistSlot, selection: Parameters<NowPlaying['selectSlot']>[1]) {
    commit({ ...catalog, libraryChoice: undefined, tagFilters: undefined, activeSetIds: getNextActiveSlotsForSelection(catalog.activeSetIds, slot, selection) })
  },
  narrowPool(choice: LibraryChoice | null) {
    commit(withLibraryChoice(catalog, choice))
  },
  clearPoolNarrowing() {
    commit({ ...catalog, libraryChoice: undefined, tagFilters: undefined })
  },
  addPoolTag(tag: PoolTag) {
    commit(withPoolTag(catalog, tag))
  },
  async createMusicSet() {
    const created = createSet(catalog)
    commit(created.catalog)
    return created.slot
  },
  async renameMusicSet(slot: PlaylistSlot, name: string) {
    commit(renameSet(catalog, slot, name))
  },
  moveMusicSet(dragged: PlaylistSlot, target: PlaylistSlot) {
    commit(moveSet(catalog, dragged, target))
  },
  async deleteMusicSet(slot: PlaylistSlot) {
    for (const add of adds) if (add.slot === slot) add.over = true
    const deleted = deleteSet(catalog, slot, readableSources())
    commit(deleted.catalog)
    release(deleted.released)
  },
  async setMusicSetIcon(slot: PlaylistSlot, icon: string | null) {
    commit(setSetIcon(catalog, slot, icon))
  },
  async purgeMusicSet(slot: PlaylistSlot) {
    const purged = purgeSet(catalog, slot, readableSources())
    commit(purged.catalog)
    release(purged.released)
  },
  async removeFromMusicSet(slot: PlaylistSlot, songIds: number[]) {
    const removed = removeFromSet(catalog, slot, songIds, readableSources())
    commit(removed.catalog)
    release(removed.released)
  },
  // Both through the system's pickers, which keeps the app free of storage
  // permissions: a folder is one grant for its whole tree, a file one grant
  // of its own (the system keeps at most 512 an app, MusicPlugin.keepSources).
  addToMusicSet: (slot: PlaylistSlot, source: MusicAddSource) => (source === 'files' ? addFilesTo(slot) : addFolderTo(slot)),
  addSources: ['files', 'folder'] as const,
  // Nothing is dropped from a file manager on a phone.
  addPathsToMusicSet: async () => false,
  setPoolFilter(filter: MusicPoolFilter) {
    commit(withPoolFilter(catalog, filter))
  },
  likeSong(id: number, steps: number) {
    commit(likeSong(catalog, id, steps))
  },
  setLevel(level: keyof SoundLevels, fraction: number) {
    if (level !== 'volume') return
    levels = { ...levels, volume: fraction }
    void plugin?.setVolume({ volume: heardGain() })
    whenRested('', storeVolume)
    publish()
  },
}

/** How the pool plays (musicPool.ts's PlayMode): the dashboard's play mode menu. */
export function setPlayMode(playMode: PlayMode): void {
  if (playMode !== catalog.playMode) commit({ ...catalog, playMode })
}

/**
 * The song shown: the one playing, or with none (nothing heard yet, or a song
 * no longer in the library) the top of the pool, which play starts. Null only
 * for an empty pool.
 */
function shownSongEntry(): MusicSongEntry | null {
  return entryOf(shownSongId()) ?? poolOf(catalog, rotation)[0] ?? null
}

/** Give song `id` exactly `tags` (its Thockdown Tags, musicLibrary.ts's withSongTags). */
function setSongTags(id: number, tags: readonly string[]): void {
  commit(withSongTags(catalog, id, tags))
}

/** NowPlaying's songTags for the catalog's songs, made again only when they change. */
let songTagsFor: { songs: MusicCatalog['songs']; tags: SongTags } | null = null
function songTagsOf(): SongTags {
  if (songTagsFor?.songs === catalog.songs) return songTagsFor.tags
  const bySong = new Map<number, readonly string[]>()
  for (const song of catalog.songs) if (song.customTags?.length) bySong.set(song.id, song.customTags)
  const tags: SongTags = { bySong, library: tagsIn(bySong.values()), setTags: setSongTags }
  songTagsFor = { songs: catalog.songs, tags }
  return tags
}

/** NowPlaying's pool, made again only when the library or the queue's order changes, so a volume step reads no list again. */
let poolFor: { catalog: MusicCatalog; rotation: MusicRotation; pool: NonNullable<NowPlaying['pool']> } | null = null
function publishedPool(): NonNullable<NowPlaying['pool']> {
  if (poolFor?.catalog === catalog && poolFor.rotation === rotation) return poolFor.pool
  const tags = poolTagsOf(catalog)
  const pool = { active: catalog.activeSetIds, counts: setCounts(catalog), filter: catalog.filter, playMode: catalog.playMode, playOrder: playOrderOf(catalog.playMode), tags,
    narrowing: { choice: catalog.libraryChoice ?? null, tags, sources: poolSourcesOf(catalog) } }
  poolFor = { catalog, rotation, pool }
  return pool
}

/** Whether the native state has been read: nothing is published before, so a start never shows another song or switch first. */
let started = false

function publish(): void {
  if (!started) return
  publishNowPlaying({
    ...actions,
    songTags: songTagsOf(),
    song: shownSongEntry(),
    songUnopened: unopenedSongId !== null && shownSongId() === unopenedSongId,
    pool: publishedPool(),
    musicSets: catalog.sets,
    levels,
    setPlayMode,
    musicChannel: channelOn,
    musicPlaying: playing,
    setMusicChannel,
    startMusic,
    pauseMusic,
  })
}

// Songs read by an older tag reader (AUDIO_TAGS_VERSION) are read again once, keeping
// the current catalog (including any changes made while these async reads were in flight).
async function backfillSongTags(native: NativeMusicPlugin, stopped: () => boolean): Promise<void> {
  const paths = catalog.songs.filter(song => (song.tagsVersion ?? 0) < AUDIO_TAGS_VERSION).map(song => song.filePath)
  const batchSize = 256
  for (let at = 0; at < paths.length && !stopped(); at += batchSize) {
    const facts = await describeSongs(native, paths.slice(at, at + batchSize), () => {}, true)
    if (stopped()) return
    const byPath = new Map(facts.map(song => [song.filePath, song]))
    let changed = false
    const songs = catalog.songs.map(song => {
      const match = byPath.get(song.filePath)
      if ((song.tagsVersion ?? 0) >= AUDIO_TAGS_VERSION || !match) return song
      changed = true
      return { ...song, tagsVersion: match.tagsVersion, embeddedTags: match.embeddedTags }
    })
    if (changed) commit({ ...catalog, songs })
  }
}

/**
 * Starts the player against the native plugin: reads the library, answers
 * the shared views' reads, and follows the song heard. Returns a stop.
 */
export async function startMobileMusicPlayer(native: NativeMusicPlugin): Promise<() => void> {
  plugin = native
  nativeCatalog = null
  const stored = await loadMusicLibrary(native)
  catalog = stored.catalog
  rotation = stored.rotation
  setMusicLibraryReads({
    getPlaylist: async (slot) => libraryOf(catalog.songs.filter((song) => song.setIds.includes(slot)), rotation),
    // The list asks for the pool the catalog names, under its filter or under none (poolQueue.ts).
    getPool: async (query) => (query.everyCopy ? poolWithEveryCopy({ ...catalog, filter: query.filter }, rotation) : poolOf(catalog, rotation)),
  })
  // The visualizer reads the native music (its clock, its file and its
  // spectrum, nativeMusicListening.ts) and the native soundscape (its
  // spectrum and signals, nativeSoundscapeVisuals.ts), each at the gain it is heard at.
  const soundscapeVisuals = nativeSoundscape && installNativeSoundscapeVisuals(nativeSoundscape)
  setMusicListening(createNativeMusicListening(native, (songId) => entryOf(songId), heardGain, soundscapeVisuals))
  const handle = await native.addListener('heard', (heard) => {
    if (heard.playing !== playing) logPlayback(() => `heard: playing ${heard.playing}`)
    if (heard.playing) forgetUnopened()
    setPlaying(heard.playing)
    if (heard.songId === heardSongId) return
    logPlayback(() => `heard: song ${heard.songId}`)
    heardSongId = heard.songId
    unopenedSongId = null
    steppedSongId = null
    publish()
  })
  // The song heard, or paused where it was left, is reported before this answers.
  const state = await native.getState()
  followChannel(state.channel)
  setPlaying(state.playing)
  void native.setVolume({ volume: heardGain() })
  started = true
  publish()
  // Every move of the renderer's rotation, as it happens: the queue the lists
  // show, and the pick a NEXT shown at once is made from.
  const rotated = await native.addListener('rotation', ({ rotation: json }) => {
    rotation = sanitizeRotation(JSON.parse(json || '[]'))
    publish()
  })
  // The renderer died (MusicRenderer's onFailure): logged, and the music
  // started again once, where the session left it. Nothing to play is logged
  // and left: starting again would find the same nothing.
  const recovery = createRecovery('music', async () => {
    setPlaying((await native.getState()).playing)
    await startMusic()
  })
  cancelMusicRecovery = () => recovery.cancel()
  // The car or a preset changed what plays: followed in this page's copy, and not written back.
  const edited = await native.addListener('catalog', (change) => {
    nativeCatalog = null
    catalog = 'selection' in change ? withSelection(catalog, JSON.parse(change.selection)) : sanitizeCatalog(JSON.parse(change.catalog))
    publish()
  })
  const switched = await native.addListener('channel', ({ on }) => followChannel(on))
  const failure = await native.addListener('failure', ({ message, unopenedSong }) => {
    if (unopenedSong !== undefined) {
      unopenedSongId = unopenedSong
      steppedSongId = unopenedSong
      setPlaying(false)
      publish()
    }
    // Restarted only if it was heard playing: a renderer that died while paused stays paused.
    if (playing && message.startsWith('Music renderer stopped')) recovery.fail(message)
    else reportFailure('music', message)
  })
  let stopped = false
  void tidySources(native).catch(error => console.warn('The library\'s permissions could not be read', error))
  void backfillSongTags(native, () => stopped).catch(error => console.warn('Song metadata scan interrupted', error))
  return () => {
    stopped = true
    recovery.cancel()
    cancelMusicRecovery = () => {}
    void handle.remove()
    void rotated.remove()
    void failure.remove()
    void edited.remove()
    void switched.remove()
    setMusicLibraryReads(null)
    started = false
    plugin = null
  }
}
