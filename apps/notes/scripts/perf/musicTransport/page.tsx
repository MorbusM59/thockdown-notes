/**
 * The page verifyMusicTransport.mjs drives: the real AudioControls and the
 * real MusicPlayerService over the library in library.ts.
 */
import { createRoot } from 'react-dom/client'
import { musicPlayerService } from '@thockdown/visualizer/sound/MusicPlayerService'
import { readNowPlaying, subscribeNowPlaying } from '@thockdown/visualizer/sound/nowPlaying'
import { controls, elements, playback, readSongs, setSongs, SONG_SEC, type Setup } from './library'
import { MusicHost } from './MusicHost'

/** Every song shown since the page opened, or since `watchSongs`; none is null. */
let shown: Array<number | null> = []
let lastShown: number | null = null
subscribeNowPlaying(() => {
  const id = readNowPlaying().song?.id ?? null
  if (id !== lastShown) shown.push(id)
  lastShown = id
})

Object.assign(window, {
  watchSongs: () => { shown = [] },
  song: (id: number, setIds: number[], name = 'song', likes = 0) => ({
    id, filePath: `/m/${String(id).padStart(2, '0')}-${name}.mp3`, title: `t${id}`, artist: '', album: '', setIds, due: id, likes,
    durationSec: SONG_SEC, customTags: [], embeddedTags: [],
  }),
  start: (setup: Setup) => { setSongs(setup.songs); createRoot(document.getElementById('root')!).render(<MusicHost setup={setup} />) },
  music: () => readNowPlaying(),
  controls,
  lose: (id: number) => { setSongs(readSongs().map((song) => (song.id === id ? { ...song, filePath: '/m/missing.mp3' } : song))) },
  seek: (seconds: number) => musicPlayerService.setCurrentTime(seconds),
  seekFaded: (seconds: number) => musicPlayerService.seekWithFade(seconds),
  state: () => ({
    shown,
    song: readNowPlaying().song?.id ?? null,
    playing: readNowPlaying().musicPlaying,
    sounding: elements.filter((element) => !element.paused && !element.error && element.currentTime > 0).length,
    file: musicPlayerService.filePath,
    at: musicPlayerService.currentTime,
    gain: (musicPlayerService as unknown as { gainNode: GainNode | null }).gainNode?.gain.value ?? 0,
    saved: { ...playback.current },
    slots: controls.slots,
    channel: readNowPlaying().musicChannel,
    library: readSongs().map((song) => song.id),
  }),
  ready: true,
})
