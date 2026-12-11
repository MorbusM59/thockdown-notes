/**
 * The Android app's MusicListening (packages/visualizer/sound/musicListening.ts):
 * what the visualizer reads of the NATIVE music (nativeMusic.ts), whose audio
 * never passes through the page.
 *
 * - The CLOCK: the native player reports what is heard (`heard`: the song,
 *   the seconds into it and the output frame at the playhead) when the song
 *   or the second changes and on play and pause; the page runs it on between
 *   reports by its own clock. The playhead is what is heard, so there is no
 *   output latency to add.
 * - The SONG, for the beat analysis, is the file itself, served to the page
 *   by the app (MusicFileServer.java) at `songUrl`, read and decoded by the
 *   analysis exactly as on the desktop.
 * - The SPECTRUM is computed by the music renderer from what it renders
 *   (packages/visualizer/visualizer/spectrumFrames.ts), ahead of the
 *   playhead, while a spectrum is started and the page is shown; each frame
 *   is stamped with the output frame it describes, and the one drawn is the
 *   newest at or before the playhead. The SOUNDSCAPE's, when the spectrum
 *   takes it too (packages/visualizer/visualizer/spectrumMix.ts), comes from
 *   the soundscape's visuals (nativeSoundscapeVisuals.ts), stamped with that
 *   output's own frames, and each band's power is added to the music's at
 *   the weights the two are heard at.
 */
import type { PluginListenerHandle } from '@capacitor/core'
import type { MusicListening, SpectrumSource } from '@thockdown/visualizer/sound/musicListening'
import { levelDb } from '@thockdown/visualizer/visualizer/spectrumFrames'
import { heardLagSec } from '@thockdown/visualizer/sound/musicBeat'
import { heardAtSec } from './nativeClock'
import { addBandLevels, spectrumIncludesSoundscape, spectrumMixWeights } from '@thockdown/visualizer/visualizer/spectrumMix'
import type { NativeSoundscapeVisuals, SpectrumBatch } from './nativeSoundscapeVisuals'
import type { NativeMusicPlugin } from './nativeMusic'
import { frameEvent } from './frameLog'

/** Must match MusicFileServer.java's PATH. */
const SONG_PATH = '/_music'
/** Frames passed before they are let go, together. */
const PRUNE_FRAMES = 60

/** The URL the app serves the song at `filePath` (a content URI) on. */
export function songUrl(filePath: string): string {
  return `${location.origin}${SONG_PATH}?uri=${encodeURIComponent(filePath)}`
}

/** What the page knows of a song by its id: its file and its length. */
export type SongLookup = (songId: number) => { filePath: string; durationSec: number } | null

interface Heard {
  songId: number | null
  seconds: number
  frame: number
  sampleRate: number
  /**
   * Whether the music is HEARD now (the report's `audible`): playing, and the
   * output not halted (disconnected). A halt freezes the frame and leaves the
   * play state alone, so the clock runs on this and never on `playing`.
   */
  audible: boolean
  /** `performance.now()` seconds when `frame` (and `seconds`) is heard (nativeClock.ts); may be ahead of now. */
  at: number
}

function decodeBase64(text: string): Uint8Array {
  const binary = atob(text)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

/** What the spectrum needs to show the soundscape beside the music (nativeSoundscapeVisuals.ts: its spectrum, clock and the gain it is heard at). */
export type SoundscapeSpectrumPort = Pick<NativeSoundscapeVisuals, 'requestSpectrum' | 'frameAt' | 'heardGain'>

/**
 * The native music as the visualizer reads it. `volumeGain` is the gain the
 * page gives the player (its slider and channel switch); the music is heard
 * at it while the player reports it audible.
 */
export function createNativeMusicListening(plugin: NativeMusicPlugin, lookup: SongLookup, volumeGain: () => number, soundscape: SoundscapeSpectrumPort | null = null): MusicListening {
  let heard: Heard = { songId: null, seconds: 0, frame: 0, sampleRate: 48000, audible: false, at: 0 }
  const playingListeners = new Set<(playing: boolean) => void>()
  const durationListeners = new Set<() => void>()
  void plugin.addListener('heard', (data) => {
    const wasAudible = heard.audible
    const newSong = data.songId !== heard.songId
    if (newSong) frameEvent(() => `HEARD song ${data.songId}`, true)
    heard = { songId: data.songId, seconds: data.seconds, frame: data.frame, sampleRate: data.sampleRate, audible: data.audible, at: heardAtSec(data) }
    // The length is the song's own (`lookup`), so it changes with the song.
    if (newSong) for (const listener of durationListeners) listener()
    if (heard.audible !== wasAudible) for (const listener of playingListeners) listener(heard.audible)
  })

  /** The output frame at the playhead at `nowSec` (performance clock), which may be before the last report (a delayed reader's). */
  const playheadFrame = (nowSec: number): number =>
    heard.audible ? heard.frame + (nowSec - heard.at) * heard.sampleRate : heard.frame

  const heardGain = () => (heard.audible ? volumeGain() : 0)

  return {
    get isPlaying() { return heard.audible },
    heardGain,
    subscribePlaying(listener) {
      playingListeners.add(listener)
      return () => { playingListeners.delete(listener) }
    },
    get trackUrl() {
      const song = heard.songId === null ? null : lookup(heard.songId)
      return song ? songUrl(song.filePath) : null
    },
    get currentTime() {
      return heard.audible ? heard.seconds + (performance.now() / 1000 - heard.at) : heard.seconds
    },
    subscribeDuration(listener) {
      durationListeners.add(listener)
      return () => { durationListeners.delete(listener) }
    },
    get currentDurationSec() {
      return heard.songId === null ? 0 : lookup(heard.songId)?.durationSec ?? 0
    },
    setCurrentTimeFraction(fraction) {
      const duration = this.currentDurationSec
      if (duration > 0) void plugin.seek({ seconds: duration * Math.max(0, Math.min(1, fraction)) })
    },
    outputLatencySec: () => 0,
    createSpectrum: (edges) => new NativeSpectrum(plugin, edges.length - 1, playheadFrame, heardGain, soundscape),
  }
}

/**
 * The frames one renderer has sent, in stream order: their positions and
 * their quantized levels. A batch replaces every frame held from its `from`
 * on (a splice re-rendered them).
 */
class FrameQueue {
  private positions: number[] = []
  private levels: Uint8Array[] = []

  constructor(private readonly bands: number) {}

  clear(): void {
    this.positions = []
    this.levels = []
  }

  /** Takes `batches`, first letting go of the frames behind `playhead` (even if nothing draws: a spectrum started but not sampled). */
  receive(batches: SpectrumBatch[], playhead: number): void {
    this.prune(this.lastAtOrBefore(playhead))
    for (const batch of batches) {
      const keep = this.lastAtOrBefore(batch.from - 1) + 1
      this.positions.length = keep
      this.levels.length = keep
      const levels = decodeBase64(batch.l)
      for (let offset = 0, position = batch.first; offset + this.bands <= levels.length; offset += this.bands, position += batch.hop) {
        this.positions.push(position)
        this.levels.push(levels.subarray(offset, offset + this.bands))
      }
    }
  }

  /** The levels of the newest frame at or before `position`, or null; what lies behind it is let go a second's worth at a time. */
  at(position: number): Uint8Array | null {
    const index = this.lastAtOrBefore(position)
    if (index < 0) return null
    const levels = this.levels[index]
    if (index >= PRUNE_FRAMES) this.prune(index)
    return levels
  }

  private prune(count: number): void {
    if (count <= 0) return
    this.positions.splice(0, count)
    this.levels.splice(0, count)
  }

  /** The index of the newest frame at or before `position`, or -1. */
  private lastAtOrBefore(position: number): number {
    let low = 0
    let high = this.positions.length - 1
    let found = -1
    while (low <= high) {
      const middle = (low + high) >>> 1
      if (this.positions[middle] <= position) {
        found = middle
        low = middle + 1
      } else {
        high = middle - 1
      }
    }
    return found
  }
}

/**
 * The moment whose sound is drawn at `nowSec`: the playheads report what is
 * heard, so only the reader's delay (`heardLagSec`, the output latency being
 * 0 here) is taken off. Frames behind it are what a delay still has to draw,
 * so the queues let go only of what lies behind it.
 */
function drawnAt(nowSec: number): number {
  return nowSec - heardLagSec()
}

class NativeSpectrum implements SpectrumSource {
  private readonly music: FrameQueue
  private readonly soundscape: FrameQueue
  private listeners: Array<Promise<PluginListenerHandle>> = []
  private readonly onVisibility = () => this.ask()
  /** Whether the soundscape's spectrum was last asked for, so a change of the setting asks again. */
  private soundscapeAsked = false

  constructor(
    private readonly plugin: NativeMusicPlugin,
    private readonly bands: number,
    private readonly playheadFrame: (nowSec: number) => number,
    private readonly musicGain: () => number,
    private readonly soundscapePort: SoundscapeSpectrumPort | null,
  ) {
    this.music = new FrameQueue(bands)
    this.soundscape = new FrameQueue(bands)
  }

  start(): void {
    if (this.listeners.length > 0) return
    this.listeners.push(this.plugin.addListener('spectrum', ({ batches }) => {
      const began = performance.now()
      this.music.receive(JSON.parse(batches) as SpectrumBatch[], this.playheadFrame(drawnAt(performance.now() / 1000)))
      frameEvent(() => `spectrum ${(batches.length / 1024).toFixed(0)}KB ${(performance.now() - began).toFixed(1)}ms`)
    }))
    document.addEventListener('visibilitychange', this.onVisibility)
    this.ask()
  }

  stop(): void {
    if (this.listeners.length === 0) return
    for (const listener of this.listeners) void listener.then((handle) => handle.remove())
    this.listeners = []
    document.removeEventListener('visibilitychange', this.onVisibility)
    void this.plugin.setSpectrum({ bands: 0 })
    if (this.soundscapeAsked) this.soundscapePort?.requestSpectrum(0, null)
    this.soundscapeAsked = false
    this.music.clear()
    this.soundscape.clear()
  }

  get hearing(): boolean {
    const weights = this.weights()
    return weights.music > 0 || weights.soundscape > 0
  }

  sample(nowSec: number, out: Float32Array): void {
    if (this.listeners.length > 0 && this.soundscapeAsked !== this.wantsSoundscape()) this.askSoundscape()
    const weights = this.weights()
    const at = drawnAt(nowSec)
    const music = weights.music > 0 ? this.music.at(this.playheadFrame(at)) : null
    const soundscape = weights.soundscape > 0 && this.soundscapePort ? this.soundscape.at(this.soundscapePort.frameAt(at)) : null
    if (!soundscape) {
      if (!music) {
        out.fill(-Infinity)
        return
      }
      const shiftDb = 20 * Math.log10(weights.music)
      for (let band = 0; band < this.bands; band += 1) out[band] = levelDb(music[band]) + shiftDb
      return
    }
    for (let band = 0; band < this.bands; band += 1) {
      out[band] = addBandLevels(music ? levelDb(music[band]) : -Infinity, music ? weights.music : 0, levelDb(soundscape[band]), weights.soundscape)
    }
  }

  private weights() {
    return spectrumMixWeights(this.musicGain(), this.soundscapePort?.heardGain() ?? 0)
  }

  private wantsSoundscape(): boolean {
    return this.soundscapePort !== null && spectrumIncludesSoundscape()
  }

  /** The music's renderer computes only while the page is shown: a hidden page would queue frames it never draws (the soundscape's visuals hold the same rule). */
  private ask(): void {
    void this.plugin.setSpectrum({ bands: document.hidden ? 0 : this.bands })
    this.askSoundscape()
  }

  private askSoundscape(): void {
    const soundscape = this.wantsSoundscape()
    if (soundscape === this.soundscapeAsked) return
    this.soundscapePort?.requestSpectrum(soundscape ? this.bands : 0, soundscape ? (batches) => this.soundscape.receive(batches, this.soundscapePort!.frameAt(drawnAt(performance.now() / 1000))) : null)
    if (!soundscape) this.soundscape.clear()
    this.soundscapeAsked = soundscape
  }
}
