/**
 * The web page's interface to the native music (MusicPlugin.java,
 * MusicSession.java): the music plays in the app's process, rendered ahead
 * with the soundscape into one output, so it keeps playing with the page
 * paused; the page picks folders, keeps the catalog and sends the
 * soundstage, the volume and the transport.
 *
 * The library is two documents (musicLibrary.ts): the CATALOG, which this
 * page writes whole, and the ROTATION, which only the native renderer moves
 * and this page only reads.
 */
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import type { MusicStage } from '@thockdown/audio/musicMix'
import { fitEqBandGains } from '@thockdown/visualizer/shared/musicEqCurve'
import type { SoundstageSettings } from '@thockdown/visualizer/shared/soundstages'
import { sanitizeCatalog, sanitizeRotation, type MusicCatalog, type MusicRotation } from './musicLibrary'

/** Timer seconds are negative when disabled, retaining the chosen duration. */
export interface CarSettings { music?: number; ambience?: number; timer?: number; stage?: string }

export interface NativeMusicPlugin {
  takeCarSettings(): Promise<CarSettings>
  addListener(event: 'carSetting', listener: (data: CarSettings) => void): Promise<PluginListenerHandle>
  /** The system's folder picker: the tree chosen, none when the reader backs out. `held` is what the app may read already; `keepSources` keeps the pick. */
  pickFolder(): Promise<{ uri?: string; held: string[] }>
  /** The system's file picker, several audio files at once: each `{ uri, name }` chosen. `held` as for `pickFolder`. */
  pickFiles(): Promise<{ files: Array<{ uri: string; name: string }>; held: string[] }>
  /** Keeps the permission for each picked folder or file across restarts: all the app now holds, and how many of `uris` the system had no room for past its `limit`. */
  keepSources(options: { uris: string[] }): Promise<{ held: string[]; leftOut: number; limit: number }>
  /** Give up a folder's or a file's kept grant. */
  releaseFolder(options: { uri: string }): Promise<void>
  /** The subfolders and the files that may be songs, with their names, in `folders` (document ids in the tree `uri`; none is its root), one step of walking it (folderScan.ts). */
  listFolders(options: { uri: string; folders: string[] }): Promise<{ folders: string[]; paths: string[]; names: string[] }>
  /** Byte ranges of songs, for the tag and duration readers (songFacts.ts): each `{ size, data }` (base64), `size` -1 for a file that cannot be read; `close` names songs finished with, closed after the reads. */
  readSongRanges(options: { reads: Array<{ path: string; offset: number; length: number }>; close: string[] }): Promise<{ results: Array<{ size: number; data?: string }> }>
  /** Close the songs at `paths`, or every song held when there are none. */
  closeSongs(options: { paths?: string[] }): Promise<void>
  /** The car's listening presets (ListeningPresets.java), each `{ id, settings }`, and the index of the current one or -1 (playPresets.ts). */
  listeningPresets(): Promise<{ presets: unknown[]; active: number }>
  /** Selects a listening preset: what plays changes, nothing starts. */
  recallListeningPreset(options: { id: string }): Promise<void>
  /** Writes the current settings to the preset at `index` (past the last: a new one); answers as `listeningPresets`. */
  writeListeningPreset(options: { index: number }): Promise<{ presets: unknown[]; active: number }>
  getLibrary(): Promise<{ catalog: string; rotation: string }>
  setCatalog(options: { catalog: string }): Promise<void>
  /** What changed in the catalog last written (musicLibrary.ts's CatalogChange), as JSON text. */
  changeCatalog(options: { change: string }): Promise<void>
  play(options: { stage: string }): Promise<void>
  setStage(options: { stage: string }): Promise<void>
  /**
   * The soundstages the car's "next soundstage" button cycles through
   * (Android Auto, SoundscapePlaybackService): ids in order with each one's
   * stage (as `setStage` takes it), and the active one. The native side steps
   * through them by itself, the page being paused there, and says so with a
   * `stage` event.
   */
  setStageCycle(options: { ids: string[]; stages: string[]; names: string[]; activeId: string; activeName: string }): Promise<void>
  pause(): Promise<void>
  stop(): Promise<void>
  skip(): Promise<void>
  /** The previous (-1) or next (1) song of the pool's ring from the song playing, picked where the music plays. */
  jump(options: { direction: -1 | 1 }): Promise<void>
  choose(options: { songId: number; picked: boolean }): Promise<void>
  seek(options: { seconds: number }): Promise<void>
  /** The music channel in or out of the mix: out, the music pauses and nothing starts it until it is switched in. */
  setChannel(options: { on: boolean }): Promise<void>
  /** A gain, 0..1: the app's volume curve is applied before it is sent. */
  setVolume(options: { volume: number }): Promise<void>
  /** The visualizer's spectrum in `bands` log bands, sent as `spectrum` events while it is on; 0 stops it. */
  setSpectrum(options: { bands: number }): Promise<void>
  getState(): Promise<{ playing: boolean; channel: boolean }>
  /** The output's sample rate: the beat delay calibration's loop is decoded at it. */
  getOutputRate(): Promise<{ sampleRate: number }>
  /** Play the calibration loop (base64 of interleaved 16-bit stereo at half scale, at the output's rate) over and over, heard alone; `loopHeard` reports it. Leaving the app stops it. */
  playLoop(options: { pcm: string }): Promise<void>
  stopLoop(): Promise<void>
  /** The calibration loop's frame heard now (its first frame is 0). */
  addListener(event: 'loopHeard', listener: (data: { frame: number; sampleRate: number; heardNanos: number; sentNanos: number }) => void): Promise<PluginListenerHandle>
  /** What the music's output is doing, as text, for the Debugging section. */
  getDiagnostics(): Promise<{ text: string }>
  /** The playback log (PlaybackLog.java): the page's actions, the sessions' and every step until its song is heard, kept while switched on. */
  setPlaybackLog(options: { on: boolean }): Promise<void>
  getPlaybackLog(): Promise<{ text: string }>
  clearPlaybackLog(): Promise<void>
  /** The Android main thread's slow messages, for the Frames log (MainThreadWatch.java). */
  setMainThreadWatch(options: { on: boolean }): Promise<void>
  addListener(event: 'mainThreadSlow', listener: (data: { ms: number; what: string }) => void): Promise<PluginListenerHandle>
  /** A line from the page into the playback log. */
  addLogLine(options: { line: string }): Promise<void>
  /** A line was added to the playback log. */
  addListener(event: 'playbackLogged', listener: () => void): Promise<PluginListenerHandle>
  /** Put `text` on the clipboard (a hold is not a gesture the WebView's clipboard accepts). */
  copyText(options: { text: string }): Promise<void>
  /** What is heard changed (a new song, another second, play or pause): the song and the seconds into it at the output's playhead `frame`. */
  addListener(event: 'heard', listener: (data: { songId: number | null; seconds: number; frame: number; sampleRate: number; playing: boolean; audible: boolean; heardNanos: number; sentNanos: number }) => void): Promise<PluginListenerHandle>
  /** Spectrum frames (spectrumFrames.ts's batches, as JSON text; nativeMusicListening.ts reads them). */
  addListener(event: 'spectrum', listener: (data: { batches: string }) => void): Promise<PluginListenerHandle>
  /** The car's "next soundstage" chose `id` (setStageCycle). */
  /**
   * The catalog changed away from the page: whole (`catalog`, an edit by the
   * page's own rules in the renderer), or only which songs play (`selection`,
   * a listening preset or the car's library; musicLibrary.ts's withSelection).
   */
  addListener(event: 'catalog', listener: (data: { catalog: string } | { selection: string }) => void): Promise<PluginListenerHandle>;
  /** The music channel was switched (MusicSession.setChannel), the car's switch included. */
  addListener(event: 'rotation', listener: (data: { rotation: string }) => void): Promise<PluginListenerHandle>;
  addListener(event: 'channel', listener: (data: { on: boolean }) => void): Promise<PluginListenerHandle>;
  addListener(event: 'stage', listener: (data: { id: string }) => void): Promise<PluginListenerHandle>
  addListener(event: 'failure', listener: (data: { message: string; unopenedSong?: number }) => void): Promise<PluginListenerHandle>
}

export interface ScannedSong {
  /** The `AUDIO_TAGS_VERSION` that read its tags (audioTags.ts). */
  tagsVersion?: number
  embeddedTags?: import('@thockdown/visualizer/shared/audioTags').EmbeddedTags
  filePath: string
  /** Its file name, where the path does not carry one (musicLibrary.ts's `namedSong`). */
  fileName?: string
  title: string
  artist: string
  album: string
  durationSec: number
}

/** The native music, or null in a plain browser. */
export const nativeMusic: NativeMusicPlugin | null = Capacitor.isNativePlatform()
  ? registerPlugin<NativeMusicPlugin>('Music')
  : null

/** A soundstage as the native processing takes it (musicMix.ts's MusicStage), the EQ curve fitted to the bands as the desktop fits it. */
export function musicStageOf(stage: SoundstageSettings): MusicStage {
  return {
    eqGainsDb: Array.from(fitEqBandGains(stage.eq)),
    reverbAmount: stage.reverb,
    size: stage.size,
    foliage: stage.room,
    width: stage.width,
  }
}

/** The library as stored. */
export async function loadMusicLibrary(plugin: NativeMusicPlugin): Promise<{ catalog: MusicCatalog; rotation: MusicRotation }> {
  const stored = await plugin.getLibrary()
  return { catalog: sanitizeCatalog(JSON.parse(stored.catalog || '{}')), rotation: sanitizeRotation(JSON.parse(stored.rotation || '[]')) }
}
