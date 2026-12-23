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
import { publishMusicIndexing } from '@thockdown/visualizer/sound/musicIndexing'
import { createNativeMusicListening } from './nativeMusicListening'
import { installNativeSoundscapeVisuals } from './nativeSoundscapeVisuals'
import { nativeSoundscape } from './backgroundAudioHost'
import {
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
  poolOf,
  purgeSet,
  removeFromSet,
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
  withoutPoolTags,
  withSongTags,
} from './musicLibrary'
import { tagsIn, type PoolTag } from '@thockdown/visualizer/shared/songTags'
import { loadMusicLibrary, type NativeMusicPlugin, type ScannedSong } from './nativeMusic'
import { scanFolder } from './folderScan'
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

export function followCarVolume(percent: number): void {
  levels = { ...levels, volume: percent / 100 }
  try {
    localStorage.setItem(VOLUME_KEY, String(levels.volume))
  } catch {
    // The session keeps the setting even if storage is unavailable.
  }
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

/** The catalog to the native side, which plays from it and stores it. */
function writeCatalog(): void {
  catalog = withTagRegistry(catalog)
  void plugin?.setCatalog({ catalog: JSON.stringify(catalog) })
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

function entryOf(songId: number | null): MusicSongEntry | null {
  if (songId === null) return null
  return libraryOf(catalog, rotation).find((song) => song.id === songId) ?? null
}

async function addFolderTo(slot: PlaylistSlot): Promise<boolean> {
  if (!plugin) return false
  const { uri } = await plugin.pickFolder()
  if (!uri) return false
  let shown = -Infinity
  let written = -Infinity
  // Songs read since the library last took them: joined a showing at a time, since each join walks the whole catalog.
  let waiting: ScannedSong[] = []
  const join = () => {
    catalog = addScanToSet(catalog, slot, uri, [], waiting)
    waiting = []
  }
  try {
    await scanFolder(plugin, uri, new Set(catalog.songs.map((song) => fileKeyOf(song.filePath))), publishMusicIndexing, (paths, added) => {
      if (paths.length > 0) catalog = addScanToSet(catalog, slot, uri, paths, [])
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
    // Whatever was read, the read ending early included, is shown and kept.
    join()
    writeCatalog()
    publish()
    publishMusicIndexing(null)
  }
}

/**
 * Single files picked into `slot`, each its own source with its own kept
 * grant: the songs new to the library are read as a folder's are (the
 * indexing bar counts them), those already in it join the set. A file whose
 * name is no format the phone plays gives its grant back. A file from a
 * provider whose document ids are not paths (the system's Audio view names
 * a file by number) has no folder or file name in its path, so an untitled
 * one is named by the file name the picker reported.
 */
async function addFilesTo(slot: PlaylistSlot): Promise<boolean> {
  if (!plugin) return false
  const { files } = await plugin.pickFiles()
  const songs = files.filter((file) => isAudioFilePath(file.name) || isAudioFilePath(file.uri))
  release(files.filter((file) => !songs.includes(file)).map((file) => file.uri))
  if (songs.length === 0) return false
  const known = new Set(catalog.songs.map((song) => fileKeyOf(song.filePath)))
  const fresh = songs.filter((file) => !known.has(fileKeyOf(file.uri)))
  const nameOf = new Map(songs.map((file) => [file.uri, file.name]))
  let shown = -Infinity
  const join = (uri: string, added: ScannedSong[]) => {
    catalog = addScanToSet(catalog, slot, uri, [uri], added)
  }
  try {
    for (const file of songs) if (!fresh.includes(file)) join(file.uri, [])
    const total = songs.length
    const alreadyKnown = total - fresh.length
    const scanning = { done: total, total }
    publishMusicIndexing({ scanning, indexing: { done: alreadyKnown, total } })
    await describeSongs(plugin, fresh.map((file) => file.uri), (song, done) => {
      const name = nameOf.get(song.filePath) ?? ''
      const titled = song.title || isAudioFilePath(song.filePath) ? song : { ...song, title: name.replace(/\.[^.]*$/, '') }
      join(song.filePath, [titled])
      publishMusicIndexing({ scanning, indexing: { done: alreadyKnown + done, total } })
      const now = performance.now()
      if (now - shown >= SCAN_SHOW_MS) {
        shown = now
        publish()
      }
    })
    return true
  } finally {
    writeCatalog()
    publish()
    publishMusicIndexing(null)
  }
}

function release(uris: readonly string[]): void {
  for (const uri of uris) void plugin?.releaseFolder({ uri })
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
    // Nothing heard yet, so the dashboard shows the pool's first song
    // (shownSongEntry): NEXT plays the song after it, as the button shows.
    if (direction > 0 && shownSongId() === null) {
      const shown = shownSongEntry()
      const after = shown ? nextSong(catalog, rotation, shown.id).song : null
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
  clearPoolTags() {
    commit(withoutPoolTags(catalog))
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
    const deleted = deleteSet(catalog, slot)
    commit(deleted.catalog)
    release(deleted.released)
  },
  async setMusicSetIcon(slot: PlaylistSlot, icon: string | null) {
    commit(setSetIcon(catalog, slot, icon))
  },
  async purgeMusicSet(slot: PlaylistSlot) {
    const purged = purgeSet(catalog, slot)
    commit(purged.catalog)
    release(purged.released)
  },
  async removeFromMusicSet(slot: PlaylistSlot, songIds: number[]) {
    commit(removeFromSet(catalog, slot, songIds))
  },
  // Both through the system's pickers, which keeps the app free of storage
  // permissions: a folder is one grant for its whole tree, a file one grant
  // of its own (the system keeps at most 512 an app, MusicPlugin.pickFiles).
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
    try {
      localStorage.setItem(VOLUME_KEY, String(fraction))
    } catch {
      // Storage refused: the volume holds until the app is closed.
    }
    publish()
  },
}

/** How the pool plays (musicPool.ts's PlayMode): the dashboard's play mode menu. */
export function setPlayMode(playMode: PlayMode): void {
  if (playMode !== catalog.playMode) commit({ ...catalog, playMode })
}

/**
 * The song the dashboard shows. With nothing stepped to or heard yet (a fresh
 * start, an update, a first launch from Android Auto), the song a play would
 * start: the pool's first in queue order, the pick the renderer makes when it
 * opens with nothing to resume (musicSandbox.ts's `nextSong` from nothing).
 * Only SHOWN: `shownSongId` stays null, so a step is still taken from nothing,
 * as the native side takes it. Null only while the pool is empty.
 */
function shownSongEntry(): MusicSongEntry | null {
  const id = shownSongId()
  return id !== null ? entryOf(id) : nextSong(catalog, rotation, null).song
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

function publish(): void {
  publishNowPlaying({
    ...actions,
    songTags: songTagsOf(),
    song: shownSongEntry(),
    songUnopened: unopenedSongId !== null && shownSongId() === unopenedSongId,
    pool: { active: catalog.activeSetIds, counts: setCounts(catalog), filter: catalog.filter, playMode: catalog.playMode, playOrder: playOrderOf(catalog.playMode), tags: poolTagsOf(catalog),
      narrowing: { choice: catalog.libraryChoice ?? null, tags: poolTagsOf(catalog), sources: poolSourcesOf(catalog) } },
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
  const stored = await loadMusicLibrary(native)
  catalog = stored.catalog
  rotation = stored.rotation
  setMusicLibraryReads({
    getPlaylist: async (slot) => libraryOf(catalog, rotation).filter((song) => song.setIds.includes(slot)),
    getPool: async (query) => poolOf({ ...catalog, activeSetIds: query.slots, filter: query.filter }, rotation),
  })
  // The visualizer reads the native music (its clock, its file and its
  // spectrum, nativeMusicListening.ts) and the native soundscape (its
  // spectrum and signals, nativeSoundscapeVisuals.ts), each at the gain it is heard at.
  const soundscapeVisuals = nativeSoundscape && installNativeSoundscapeVisuals(nativeSoundscape)
  setMusicListening(createNativeMusicListening(native, (songId) => entryOf(songId), heardGain, soundscapeVisuals))
  const state = await native.getState()
  followChannel(state.channel)
  setPlaying(state.playing)
  void native.setVolume({ volume: heardGain() })
  publish()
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
    plugin = null
  }
}
