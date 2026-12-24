/**
 * The song that is playing and the two ways to change it, published by the
 * music player (`components/AudioControls.tsx`, which owns the song, the
 * play history and the rules for explicit previous/next commands) for
 * anything elsewhere in the window that shows or steers it -- the visualizer
 * mode's now-playing strip. Position and seeking are the platform player's,
 * through `musicListening.ts`.
 */

import type { MusicPoolFilter, MusicSet, MusicSongEntry, PlaylistCountsResult, PlaylistSlot, SetSelection } from '../shared/audioPlayer'
import type { PlayMode, PlayOrder } from '../shared/musicPool'
import type { LibraryChoice } from '../shared/poolSources'
import type { PoolTag } from '../shared/songTags'

/** The library's Thockdown Tags (`shared/songTags.ts`): a new object whenever any song's tags change. */
export type SongTags = {
  /** Each tagged song's tags, by song id; a song with none is absent. */
  bySong: ReadonlyMap<number, readonly string[]>
  /** Every tag in the library, once each, alphabetical (`tagsIn`). */
  library: readonly string[]
  /** Give a song exactly `tags`. */
  setTags: (songId: number, tags: readonly string[]) => void
}

export type NowPlaying = {
  song: MusicSongEntry | null
  /** Whether `song` was picked and could not be opened, so the music stopped for it. Absent where a song is never left unopened. */
  songUnopened?: boolean
  /** Back through the history of what played, or forward to the queue's next song (`shared/musicPool.ts`). */
  jumpSong: (direction: -1 | 1) => void
  /**
   * What the pool is drawn from: the active slots, the filter the next pick
   * applies (`matchesPoolFilter`), and the slot counts, a new
   * object whenever songs were added or removed. A reader of the pool's ORDER
   * (`getPool`) re-reads it when this or `song` changes, which covers every
   * write to it: a song finishing, being skipped or (un)favourited always
   * hands over a new `song`.
   */
  pool: { active: readonly PlaylistSlot[]; counts: PlaylistCountsResult; filter: MusicPoolFilter; playMode: PlayMode; playOrder: PlayOrder
    /**
     * The tags every song in the pool carries, each of its kind (the reader's
     * Thockdown Tags and the file's genre, subgenre, mood and grouping,
     * `shared/songTags.ts`), picked from the pool line (SongTagsPage.tsx's
     * PoolTagPicker) or the car, and passed with every read of the pool
     * (`MusicPoolQuery.tags`).
     */
    tags: readonly PoolTag[]
    /**
     * What narrows the pool beyond its sets and filter: the library choice
     * (an artist, an album or a folder) and the tags of
     * every kind, with the whole pool named in one line
     * (`shared/poolSources.ts`'s `poolSourcesText`).
     */
    narrowing?: { choice: LibraryChoice | null; tags: readonly PoolTag[]; sources: string } } | null
  /**
   * Narrow the pool to a library choice (a pool list divider's tap), or
   * widen it back with null; `clearPoolNarrowing` also drops the tags. Absent
   * where an app has no library choice, and the dividers stay inert.
   */
  narrowPool?: (choice: LibraryChoice | null) => void
  clearPoolNarrowing?: () => void
  /** Narrow the pool to the songs that also carry `tag` (of its kind). Never starts playback. */
  addPoolTag: (tag: PoolTag) => void
  /** Drop every tag narrowing the pool, of every kind; the sets, library choice and filter stay. Never changes what plays. */
  clearPoolTags: () => void
  /** Every song's Thockdown Tags and how to change them; null until the library has been read. */
  songTags: SongTags | null
  /** The user's ordered sets; the first five are quick access in the player. */
  musicSets: readonly MusicSet[]
  /** Play a song of the pool now: it goes to the queue's head, the other songs keeping their places (`shared/musicPool.ts`'s `choose`). */
  playFromPool: (id: number, entry?: MusicSongEntry) => void
  /** Change the activated sets (`SetSelection`), as the music bar does. */
  selectSlot: (slot: PlaylistSlot, selection: SetSelection) => void
  /** Create a set at the end of the list; the new set's slot, or null when none could be made. */
  createMusicSet: () => Promise<PlaylistSlot | null>
  renameMusicSet: (slot: PlaylistSlot, name: string) => Promise<void>
  moveMusicSet: (draggedSlot: PlaylistSlot, targetSlot: PlaylistSlot) => void
  deleteMusicSet: (slot: PlaylistSlot) => Promise<void>
  /** A solid icon for a set (`fa-guitar`), or null for its default. */
  setMusicSetIcon: (slot: PlaylistSlot, icon: string | null) => Promise<void>
  purgeMusicSet: (slot: PlaylistSlot) => Promise<void>
  /** Take one song out of one set (the set list's remove button). */
  removeFromMusicSet: (slot: PlaylistSlot, songIds: number[]) => Promise<void>
  addToMusicSet: (slot: PlaylistSlot, source: MusicAddSource) => Promise<boolean>
  /**
   * What this platform's pickers can add, one add button each in the Songs
   * dock. The desktop has both: its native dialogs pick files or a folder,
   * never both in one dialog. The phone adds folders only.
   */
  addSources: readonly MusicAddSource[]
  /** Add files and folders dropped from the file manager, as the two add buttons would. */
  addPathsToMusicSet: (slot: PlaylistSlot, paths: string[]) => Promise<boolean>
  /** The music's volume, reverb amount and reverb room, each a fraction 0..1 (what is resumed while muted or bypassed). */
  levels: SoundLevels
  /** Set one of them, as the music bar's own controls do: adjusting a muted volume or a bypassed reverb turns it back on. */
  setLevel: (level: keyof SoundLevels, fraction: number) => void
  /** Commit a filter: the next pick, and a song chosen from the pool, read it. The song playing plays on. */
  setPoolFilter: (filter: MusicPoolFilter) => void
  /**
   * Like a song `steps` more (fewer when negative; `musicPool.ts`'s likes),
   * the visualizer's swipe across its spectrum. Null where the app offers
   * no way to say it yet.
   */
  likeSong: ((id: number, steps: number) => void) | null
  /**
   * Choose the order the pool plays in (`pool.playMode`) and, where given,
   * `pool.playOrder`, the order kept while the mix plays; choosing an order
   * that is not the mix makes it that order too.
   */
  setPlayMode: (mode: PlayMode, order?: PlayOrder) => void
  /** Whether the music's channel is in the mix: switched out, the music does not play (the transport plays the rest). */
  musicChannel: boolean
  /** Whether the music plays now. */
  musicPlaying: boolean
  /** Switch the music's channel in or out of the mix; out, the music pauses. */
  setMusicChannel: (on: boolean) => void
  /** Start the music if its channel is in and it is not playing (a song from the pool). */
  startMusic: () => Promise<void>
  /** Pause the music if it plays, over `fadeSec` (the INSTANT fade unless a scheduled entry says otherwise). */
  pauseMusic: (fadeSec?: number) => void
}

/** What an add button picks: songs one by one, or a folder and everything under it. */
export type MusicAddSource = 'files' | 'folder'

export type SoundLevels = { volume: number; reverb: number; room: number }

let current: NowPlaying = {
  song: null,
  jumpSong: () => {},
  pool: null,
  musicSets: [],
  playFromPool: () => {},
  selectSlot: () => {},
  createMusicSet: async () => null,
  renameMusicSet: async () => {},
  moveMusicSet: () => {},
  deleteMusicSet: async () => {},
  setMusicSetIcon: async () => {},
  purgeMusicSet: async () => {},
  removeFromMusicSet: async () => {},
  addToMusicSet: async () => false,
  addSources: [],
  addPathsToMusicSet: async () => false,
  setPoolFilter: () => {},
  likeSong: null,
  setPlayMode: () => {},
  musicChannel: true,
  musicPlaying: false,
  setMusicChannel: () => {},
  startMusic: async () => {},
  pauseMusic: () => {},
  levels: { volume: 0, reverb: 0, room: 0 },
  setLevel: () => {},
  addPoolTag: () => {},
  clearPoolTags: () => {},
  songTags: null,
}
const listeners = new Set<() => void>()

/** Called by the music player whenever the song or its actions change. */
export function publishNowPlaying(next: NowPlaying): void {
  if (
    next.song === current.song
    && next.songUnopened === current.songUnopened
    && next.jumpSong === current.jumpSong
    && next.pool === current.pool
    && next.musicSets === current.musicSets
    && next.playFromPool === current.playFromPool
    && next.selectSlot === current.selectSlot
    && next.createMusicSet === current.createMusicSet
    && next.renameMusicSet === current.renameMusicSet
    && next.moveMusicSet === current.moveMusicSet
    && next.deleteMusicSet === current.deleteMusicSet
    && next.setMusicSetIcon === current.setMusicSetIcon
    && next.purgeMusicSet === current.purgeMusicSet
    && next.removeFromMusicSet === current.removeFromMusicSet
    && next.addToMusicSet === current.addToMusicSet
    && next.addSources === current.addSources
    && next.addPathsToMusicSet === current.addPathsToMusicSet
    && next.setPoolFilter === current.setPoolFilter
    && next.likeSong === current.likeSong
    && next.setPlayMode === current.setPlayMode
    && next.narrowPool === current.narrowPool
    && next.clearPoolNarrowing === current.clearPoolNarrowing
    && next.addPoolTag === current.addPoolTag
    && next.clearPoolTags === current.clearPoolTags
    && next.songTags === current.songTags
    && next.musicChannel === current.musicChannel
    && next.musicPlaying === current.musicPlaying
    && next.setMusicChannel === current.setMusicChannel
    && next.startMusic === current.startMusic
    && next.pauseMusic === current.pauseMusic
    && next.levels === current.levels
    && next.setLevel === current.setLevel
  ) return
  current = next
  for (const listener of listeners) listener()
}

export function readNowPlaying(): NowPlaying {
  return current
}

/** For `useSyncExternalStore`. */
export function subscribeNowPlaying(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
