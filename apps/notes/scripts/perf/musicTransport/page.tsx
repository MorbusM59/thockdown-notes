/**
 * The page verifyMusicTransport.mjs drives: the real AudioControls and the
 * real MusicPlayerService over a music library held in memory, with a parent
 * that starts and ends a scheduled run's music as App.tsx does. Every song is
 * the same quiet tone; a file whose name holds "missing" is gone, and one whose
 * name holds "unreachable" fails to load though it may still exist.
 */
import { useEffect, useRef, useState, type ComponentProps } from 'react'
import { createRoot } from 'react-dom/client'
import { FADE_LONG_SEC } from '@thockdown/audio/fades'
import { DEFAULT_SOUNDSCAPE_PREFERENCES } from '@thockdown/soundscape/soundscape'
import { createPoolMatcher, EMPTY_POOL_FILTER, emptyPlaylistCounts, type MusicPoolFilter, type MusicPoolQuery, type MusicSongEntry } from '@thockdown/visualizer/shared/audioPlayer'
import { advance, choose, queueOrder, type DueChanges, type PlayMode } from '@thockdown/visualizer/shared/musicPool'
import { musicPlayerService } from '@thockdown/visualizer/sound/MusicPlayerService'
import { readNowPlaying } from '@thockdown/visualizer/sound/nowPlaying'
import { AudioControls } from '../../../src/components/AudioControls'

const SONG_SEC = 600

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
const elements: HTMLMediaElement[] = []
const source = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'src')!
Object.defineProperty(HTMLMediaElement.prototype, 'src', {
  configurable: true,
  get() { return source.get!.call(this) as string },
  set(this: HTMLMediaElement, url: string) {
    if (!elements.includes(this)) elements.push(this)
    source.set!.call(this, url === '' ? '' : /missing|unreachable/.test(url) ? '/missing.mp3' : tone)
  },
})

interface Setup { slots: number[]; channel?: boolean; songs: MusicSongEntry[]; mode?: PlayMode; restore?: { id: number; positionSec: number } }
interface Run { id: string; setId: number | null }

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
  getPool: async (query: MusicPoolQuery) => { await soon(); return poolOf(query) },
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

const playback = { current: { songId: null as number | null, positionSec: 0, wasPlaying: false } }
const nothing = () => {}
const none: never[] = []
const soundscape = { ...DEFAULT_SOUNDSCAPE_PREFERENCES, enabled: false }
const controls = { setRun: (_run: Run | null) => {}, setSlots: (_slots: number[]) => {}, setFilter: (_filter: MusicPoolFilter) => {}, slots: none as number[] }

function Parent({ setup }: { setup: Setup }) {
  const [slots, setSlots] = useState(setup.slots)
  const [run, setRun] = useState<Run | null>(null)
  const [channel, setChannel] = useState(setup.channel ?? true)
  const [filter, setFilter] = useState<MusicPoolFilter>(EMPTY_POOL_FILTER)
  Object.assign(controls, { slots, setSlots, setRun, setFilter })
  const setId = run?.setId ?? null
  const runKey = run === null ? null : `${run.id}:${setId}`
  const previousRunKey = useRef<string | null>(null)
  // App.tsx's effect on `runKey`.
  useEffect(() => {
    const previous = previousRunKey.current
    previousRunKey.current = runKey
    if (runKey === previous) return
    if (runKey !== null && setId !== null) void readNowPlaying().startMusic()
    else if (previous !== null) readNowPlaying().pauseMusic(runKey !== null ? FADE_LONG_SEC : undefined)
  }, [runKey, setId])
  const props = {
    isVisualizerMode: false, onToggleVisualizer: nothing, volume: 0.5, onVolumeChange: nothing, isMuted: false, onMutedChange: nothing,
    reverbAmount: 0, onReverbAmountChange: nothing, reverbRoom: 0.5, onReverbRoomChange: nothing, isReverbBypassed: false, onReverbBypassedChange: nothing,
    activeSlots: slots, onActiveSlotsChange: setSlots, musicSets: none, onMusicSetsChange: nothing, poolFilter: filter, onPoolFilterChange: setFilter,
    poolTags: none, onPoolTagsChange: nothing, libraryChoice: null, onLibraryChoiceChange: nothing, playMode: setup.mode ?? 'mix', onPlayModeChange: nothing,
    playOrder: 'folder', musicChannel: channel, onMusicChannelChange: setChannel, soundscapePreferences: soundscape, onSoundscapePreferencesChange: nothing,
    soundscapeChannel: false, onSoundscapeChannelChange: nothing, scheduleHeard: run !== null, scheduleEntryId: run?.id ?? null, scheduleSetId: setId,
    onScheduleOff: nothing, onOpenDashboard: nothing, initialSongId: setup.restore?.id, initialPositionSec: setup.restore?.positionSec,
    initialWasPlaying: false, playbackStateRef: playback, onPlaybackStateChange: nothing,
  } as ComponentProps<typeof AudioControls>
  return <AudioControls {...props} />
}

Object.assign(window, {
  song: (id: number, setIds: number[], name = 'song', likes = 0) => ({
    id, filePath: `/m/${String(id).padStart(2, '0')}-${name}.mp3`, title: `t${id}`, artist: '', album: '', setIds, due: id, likes,
    durationSec: SONG_SEC, customTags: [], embeddedTags: [],
  }),
  start: (setup: Setup) => { songs = setup.songs; createRoot(document.getElementById('root')!).render(<Parent setup={setup} />) },
  music: () => readNowPlaying(),
  controls,
  lose: (id: number) => { songs = songs.map((song) => (song.id === id ? { ...song, filePath: '/m/missing.mp3' } : song)) },
  seek: (seconds: number) => musicPlayerService.setCurrentTime(seconds),
  seekFaded: (seconds: number) => musicPlayerService.seekWithFade(seconds),
  state: () => ({
    song: readNowPlaying().song?.id ?? null,
    playing: readNowPlaying().musicPlaying,
    sounding: elements.filter((element) => !element.paused && !element.error && element.currentTime > 0).length,
    file: musicPlayerService.filePath,
    at: musicPlayerService.currentTime,
    gain: (musicPlayerService as unknown as { gainNode: GainNode | null }).gainNode?.gain.value ?? 0,
    saved: { ...playback.current },
    slots: controls.slots,
    channel: readNowPlaying().musicChannel,
    library: songs.map((song) => song.id),
  }),
  ready: true,
})
