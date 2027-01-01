/**
 * The music library of the page verifyMusicTransport.mjs drives, held in
 * memory: every song is the same quiet tone; a file whose name holds "missing"
 * is gone, and one whose name holds "unreachable" fails to load though it may
 * still exist.
 */
import { createPoolMatcher, emptyPlaylistCounts, type MusicPoolFilter, type MusicPoolQuery, type MusicSongEntry } from '@thockdown/visualizer/shared/audioPlayer'
import { advance, choose, queueOrder, type DueChanges, type PlayMode } from '@thockdown/visualizer/shared/musicPool'

export const SONG_SEC = 600

function toneUrl(): string {
  const rate = 8000, samples = rate * SONG_SEC, bytes = new ArrayBuffer(44 + samples), view = new DataView(bytes)
  const text = (at: number, value: string) => [...value].forEach((letter, index) => view.setUint8(at + index, letter.charCodeAt(0)))
  text(0, 'RIFF'); view.setUint32(4, 36 + samples, true); text(8, 'WAVEfmt '); view.setUint32(16, 16, true)
  view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, rate, true); view.setUint32(28, rate, true)
  view.setUint16(32, 1, true); view.setUint16(34, 8, true); text(36, 'data'); view.setUint32(40, samples, true)
  for (let index = 0; index < samples; index += 1) view.setUint8(44 + index, 128 + Math.round(20 * Math.sin(index / 5)))
  return URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }))
}

const tone = toneUrl()
export const elements: HTMLMediaElement[] = []
const source = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'src')!
Object.defineProperty(HTMLMediaElement.prototype, 'src', {
  configurable: true,
  get() { return source.get!.call(this) as string },
  set(this: HTMLMediaElement, url: string) {
    if (!elements.includes(this)) elements.push(this)
    source.set!.call(this, url === '' ? '' : /missing|unreachable/.test(url) ? '/missing.mp3' : tone)
  },
})

export interface Setup { slots: number[]; channel?: boolean; songs: MusicSongEntry[]; mode?: PlayMode; restore?: { id: number; positionSec: number } }
export interface Run { id: string; setId: number | null }

let songs: MusicSongEntry[] = []
const soon = () => new Promise((resolve) => setTimeout(resolve, 5))
const poolOf = (query: MusicPoolQuery) => queueOrder(songs.filter(createPoolMatcher(query)) as never, query.mode ?? 'mix') as unknown as MusicSongEntry[]
function move(change: (pool: never) => { song: unknown; changes: DueChanges }, query: MusicPoolQuery): MusicSongEntry | null {
  const { song, changes } = change(poolOf(query) as never)
  for (const [id, due] of changes) songs = songs.map((entry) => (entry.id === id ? { ...entry, due } as MusicSongEntry : entry))
  return song as MusicSongEntry | null
}

const library = {
  getPlaylistCounts: async () => {
    await soon()
    const counts = emptyPlaylistCounts() as Record<number, number>
    for (const song of songs) for (const id of song.setIds) counts[id] = (counts[id] ?? 0) + 1
    return counts
  },
  getSongTags: async () => [],
  onTagsRead: () => () => {},
  getPool: async (query: MusicPoolQuery) => { await soon(); return poolOf(query) },
  poolIsEmpty: async (query: MusicPoolQuery) => { await soon(); return poolOf(query).length === 0 },
  nextSong: async (query: MusicPoolQuery, left: number | null) => { await soon(); return move((pool) => advance(pool, query.mode ?? 'mix', left), query) },
  chooseSong: async (query: MusicPoolQuery, current: number | null, id: number) => { await soon(); return move((pool) => choose(pool, query.mode ?? 'mix', current, id), query) },
  stepBackTo: async () => {},
  getSongById: async (id: number) => { await soon(); return songs.find((song) => song.id === id) ?? null },
  purgeSong: async (id: number) => {
    await soon()
    const gone = songs.some((song) => song.id === id && song.filePath.includes('missing'))
    if (gone) songs = songs.filter((song) => song.id !== id)
    return gone
  },
  clearPlaylist: async (slot: number) => { songs = songs.map((song) => ({ ...song, setIds: song.setIds.filter((id) => id !== slot) })).filter((song) => song.setIds.length > 0) },
}
Object.assign(window, { thockdownAudioPlayer: library })

export const setSongs = (next: MusicSongEntry[]) => { songs = next }
export const readSongs = () => songs

export const playback = { current: { songId: null as number | null, positionSec: 0, wasPlaying: false } }
/** What a case changes from outside, filled in by MusicHost.tsx. */
export const controls: { setRun: (run: Run | null) => void; setSlots: (slots: number[]) => void; setFilter: (filter: MusicPoolFilter) => void; slots: number[] } = {
  setRun: () => {}, setSlots: () => {}, setFilter: () => {}, slots: [],
}
