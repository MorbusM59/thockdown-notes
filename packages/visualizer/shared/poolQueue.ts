/**
 * THE POOL IN QUEUE ORDER, read once for every view that lists it (the
 * visualizer's song list, the phone dashboard's pool list).
 *
 * The pool is the active sets narrowed by the filter AS SHOWN (the field as
 * typed, `poolFilterDraft.ts`), so a list follows the field before playback
 * takes the filter. It is read from the library (`musicLibraryReads.ts`'s
 * `getPool`) whenever what decides it can have changed: the playing song (the
 * queue moves when a song is played), the pool's sets and filter (NowPlaying's
 * `pool`, a new object whenever songs were added or removed), or the shown
 * filter. A read that a later one overtakes is dropped.
 *
 * Nothing is read while nobody listens: the first subscriber starts the
 * watch and the last one ends it, so a closed list costs nothing. The last
 * answer is kept across that, so a list opened again starts from it.
 */
import { readNowPlaying, subscribeNowPlaying } from '../sound/nowPlaying'
import { playFromDashboard } from '../sound/mixTransport'
import { applyPoolFilterDraft, readShownPoolFilter, subscribePoolFilterDraft } from '../visualizer/poolFilterDraft'
import { musicLibraryReads } from './musicLibraryReads'
import type { MusicSongEntry } from './audioPlayer'
import { groupStep, type PlayMode } from './musicPool'
import { songLabel, tracePool } from '../sound/poolTrace'

export type PoolQueue = {
  /** The pool in queue order (the head plays next), or null before the first read answered. */
  songs: readonly MusicSongEntry[] | null
}

const listeners = new Set<() => void>()
let state: PoolQueue = { songs: null }
let request = 0
let stopWatch: (() => void) | null = null

async function refresh(): Promise<void> {
  const ticket = ++request
  const pool = readNowPlaying().pool
  const songs = pool ? await musicLibraryReads()?.getPool({ slots: [...pool.active], filter: readShownPoolFilter(), tags: pool.tags, mode: pool.playMode, choice: pool.narrowing?.choice ?? null }) ?? [] : []
  if (ticket !== request) return
  tracePool(() => `pool list read: ${songs.length} songs (playing ${songLabel(readNowPlaying().song)})`)
  state = { songs }
  for (const listener of listeners) listener()
}

function startWatch(): () => void {
  let lastSong = readNowPlaying().song
  let lastPool = readNowPlaying().pool
  let lastFilter = readShownPoolFilter()
  void refresh()
  const unsubscribe = subscribeNowPlaying(() => {
    const { song, pool } = readNowPlaying()
    if (song === lastSong && pool === lastPool) return
    lastSong = song
    lastPool = pool
    void refresh()
  })
  const unsubscribeFilter = subscribePoolFilterDraft(() => {
    const filter = readShownPoolFilter()
    if (filter === lastFilter) return
    lastFilter = filter
    void refresh()
  })
  return () => {
    request += 1
    unsubscribe()
    unsubscribeFilter()
    // The last answer is KEPT, so a list opened again draws whole in its first
    // frame from it while the fresh read runs (rule 8.6): clearing it drew one
    // frame of an empty pool list before the read answered.
  }
}

export function subscribePoolQueue(listener: () => void): () => void {
  listeners.add(listener)
  if (!stopWatch) stopWatch = startWatch()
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
export function poolFromPlaying(songs: readonly MusicSongEntry[], playingId: number | undefined, mode: PlayMode = 'mix'): MusicSongEntry[] {
  if (mode !== 'mix') return [...songs]
  const index = playingId === undefined ? -1 : songs.findIndex((song) => song.id === playingId)
  return index <= 0 ? [...songs] : [...songs.slice(index), ...songs.slice(0, index)]
}

/**
 * A song tapped in a list of the pool: the filter as shown is applied (a
 * song chosen from the list as filtered is played from that pool) and the
 * song plays now (`NowPlaying.playFromPool`), starting the mix with it from
 * silence as regular playback (`mixTransport.ts`'s `playFromDashboard`).
 */
export function playFromPoolList(song: MusicSongEntry): void {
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
  const songs = await musicLibraryReads()?.getPool({ slots: [...pool.active], filter: pool.filter, tags: pool.tags, mode: order, choice: pool.narrowing?.choice ?? null }) ?? []
  const target = groupStep(songs, order, song?.id ?? null, direction)
  if (!target) return
  playFromDashboard()
  readNowPlaying().playFromPool(target.id, target)
}
