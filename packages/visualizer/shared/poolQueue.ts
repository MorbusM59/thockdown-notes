/**
 * THE POOL IN QUEUE ORDER, read once for every view that lists it (the
 * visualizer's song list, the phone dashboard's pool list).
 *
 * The pool is the active sets narrowed by the filter AS SHOWN (the field as
 * typed, `poolFilterDraft.ts`), so a list follows the field before playback
 * takes the filter. It is read from the library (`musicLibraryReads.ts`'s
 * `getPool`) when its songs or their order can have changed: the sets, tags,
 * order or library choice, songs added, removed or tagged, and in the mix the
 * playing song (the song left moves; in the other orders nothing does).
 *
 * TYPING READS NOTHING. The first edit of a filter reads the pool without
 * one (every copy of a recording, since a filter may admit only the copy that
 * is otherwise left out), and it is filtered here from then on.
 *
 * One read runs at a time: what changes during it is read once, after it.
 * Nothing is read while nobody listens: the first subscriber starts the
 * watch and the last one ends it, so a closed list costs nothing. The last
 * answer is kept across that, so a list opened again starts from it.
 */
import { readNowPlaying, subscribeNowPlaying, type NowPlaying } from '../sound/nowPlaying'
import { playFromDashboard } from '../sound/mixTransport'
import { applyPoolFilterDraft, readShownPoolFilter, subscribePoolFilterDraft } from '../visualizer/poolFilterDraft'
import { musicLibraryReads } from './musicLibraryReads'
import { createPoolFilterMatcher, EMPTY_POOL_FILTER, poolFilterPassesAll, rememberedPoolSearchText, samePoolFilter, type ListedSong, type MusicPoolFilter, type MusicPoolQuery } from './audioPlayer'
import { groupStep, oneEntryPerRecording, type PlayMode } from './musicPool'
import { songLabel, tracePool } from '../sound/poolTrace'

export type PoolQueue = {
  /** The pool in queue order (the head plays next), or null before the first read answered. */
  songs: readonly ListedSong[] | null
}

const listeners = new Set<() => void>()
let state: PoolQueue = { songs: null }
/** The pool as if no filter were set, while a filter is edited or none is applied. */
let unfiltered: { songs: readonly ListedSong[]; mode: PlayMode; textOf: ReturnType<typeof rememberedPoolSearchText> } | null = null
let reading = false
let isReadWanted = false
let stopWatch: (() => void) | null = null

function notify(): void {
  for (const listener of listeners) listener()
}

function queryOf(pool: NonNullable<NowPlaying['pool']>, filter: MusicPoolFilter): MusicPoolQuery {
  return { slots: [...pool.active], filter, tags: pool.tags, mode: pool.playMode, choice: pool.narrowing?.choice ?? null }
}

function showFiltered({ songs, mode, textOf }: NonNullable<typeof unfiltered>): void {
  const filter = readShownPoolFilter()
  const admitted = poolFilterPassesAll(filter) ? songs : songs.filter(createPoolFilterMatcher(filter, textOf))
  // As the library lists a pool: folder order plays every file where it lies.
  state = { songs: mode === 'folder' ? admitted : oneEntryPerRecording(admitted) }
  notify()
}

async function refresh(): Promise<void> {
  unfiltered = null
  isReadWanted = true
  if (reading) return
  reading = true
  try {
    while (isReadWanted && stopWatch) {
      isReadWanted = false
      const { pool } = readNowPlaying()
      const filter = readShownPoolFilter()
      const isApplied = samePoolFilter(filter, pool?.filter ?? EMPTY_POOL_FILTER)
      // An applied filter is the library's to apply, and only what it admits is handed over.
      const isNarrowed = isApplied && !poolFilterPassesAll(filter)
      const query = pool && (isNarrowed ? queryOf(pool, filter) : { ...queryOf(pool, EMPTY_POOL_FILTER), everyCopy: true })
      const songs = query ? await musicLibraryReads()?.getPool(query) ?? [] : []
      if (isReadWanted || !stopWatch) continue
      tracePool(() => `pool list read: ${songs.length} songs (playing ${songLabel(readNowPlaying().song)})`)
      if (isNarrowed && samePoolFilter(filter, readShownPoolFilter())) {
        state = { songs }
        notify()
      } else if (isNarrowed) {
        isReadWanted = true
      } else {
        unfiltered = { songs, mode: pool?.playMode ?? 'mix', textOf: rememberedPoolSearchText() }
        showFiltered(unfiltered)
      }
    }
  } finally {
    reading = false
    // Only after a read that failed: what was asked for during it still stands.
    if (isReadWanted && stopWatch) void refresh()
  }
}

/** Whether `next` can hold other songs than `last`, or hold them in another order, whatever filter either is under. */
function isAnotherPool(last: NowPlaying, next: NowPlaying): boolean {
  if (last.pool === null || next.pool === null) return last.pool !== next.pool
  return last.pool.active !== next.pool.active || last.pool.counts !== next.pool.counts || last.pool.tags !== next.pool.tags
    || last.pool.playMode !== next.pool.playMode || last.pool.narrowing?.choice !== next.pool.narrowing?.choice
    || last.songTags !== next.songTags
}

function startWatch(): () => void {
  let last = readNowPlaying()
  let lastFilter = readShownPoolFilter()
  const followFilter = () => {
    const filter = readShownPoolFilter()
    if (samePoolFilter(filter, lastFilter)) return
    lastFilter = filter
    if (unfiltered) showFiltered(unfiltered)
    // A read under way takes the filter as it stands when it answers.
    else if (!reading) void refresh()
  }
  const unsubscribe = subscribeNowPlaying(() => {
    const now = readNowPlaying()
    const previous = last
    last = now
    if (isAnotherPool(previous, now)) {
      lastFilter = readShownPoolFilter()
      void refresh()
      return
    }
    if (now.song !== previous.song) {
      // The same song again is one whose own facts changed (liked).
      const isMoved = now.pool?.playMode === 'mix' || now.song?.id === previous.song?.id
      if (isMoved) void refresh()
      else notify()
    }
    followFilter()
  })
  const unsubscribeFilter = subscribePoolFilterDraft(followFilter)
  return () => {
    isReadWanted = false
    unfiltered = null
    unsubscribe()
    unsubscribeFilter()
    // The last answer is KEPT, so a list opened again draws whole in its first
    // frame from it while the fresh read runs (rule 8.6): clearing it drew one
    // frame of an empty pool list before the read answered.
  }
}

export function subscribePoolQueue(listener: () => void): () => void {
  listeners.add(listener)
  if (!stopWatch) {
    stopWatch = startWatch()
    void refresh()
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0 && stopWatch) {
      stopWatch()
      stopWatch = null
    }
  }
}

export function readPoolQueue(): PoolQueue {
  return state
}

/**
 * The pool rotated to start at the playing song (as the lists show it), or
 * left as it is when the playing song is not in it.
 */
export function poolFromPlaying(songs: readonly ListedSong[], playingId: number | undefined, mode: PlayMode = 'mix'): readonly ListedSong[] {
  if (mode !== 'mix') return songs
  const index = playingId === undefined ? -1 : songs.findIndex((song) => song.id === playingId)
  return index <= 0 ? songs : [...songs.slice(index), ...songs.slice(0, index)]
}

/**
 * A song tapped in a list of the pool: the filter as shown is applied (a
 * song chosen from the list as filtered is played from that pool) and the
 * song plays now (`NowPlaying.playFromPool`), starting the mix with it from
 * silence as regular playback (`mixTransport.ts`'s `playFromDashboard`).
 */
export function playFromPoolList(song: ListedSong): void {
  applyPoolFilterDraft()
  playFromDashboard()
  readNowPlaying().playFromPool(song.id)
}

/**
 * A HOLD of previous or next: in folder or artist order, the first song of
 * the folder or artist after (or before) the playing one plays now
 * (`musicPool.ts`'s `groupStep`), read from the pool playback plays (the
 * APPLIED filter, not the field as typed). In the mix there are no groups,
 * so a hold steps one song, as a tap does.
 */
export async function jumpPlayGroup(direction: -1 | 1): Promise<void> {
  const { pool, song, jumpSong } = readNowPlaying()
  if (!pool || pool.playMode === 'mix') {
    jumpSong(direction)
    return
  }
  const order = pool.playMode
  const songs = await musicLibraryReads()?.getPool(queryOf(pool, pool.filter)) ?? []
  const target = groupStep(songs, order, song?.id ?? null, direction)
  if (!target) return
  playFromDashboard()
  readNowPlaying().playFromPool(target.id)
}
