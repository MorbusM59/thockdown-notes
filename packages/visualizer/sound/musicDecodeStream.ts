/**
 * The playing track, DECODED from any moment on, as mono samples stamped
 * with the media time an `<audio>` element plays them at. The visualizer's
 * analysis reads the music from here rather than from a second, silent copy
 * of the track played ahead of the listener: decoding runs far faster than
 * playback, so the analysis has the seconds either side of the listener the
 * moment it asks for them (on a new track, a seek, a changed setting), where
 * a copy played in real time took its whole look-ahead to fill.
 *
 * Only what is asked for is decoded (`run` from a moment, paced by `want`),
 * so memory stays at a few chunks whatever the track's length. Demuxing and
 * decoding are Mediabunny's (WebCodecs' `AudioDecoder` underneath), reading
 * the file through BOUNDED range requests (`bytes=a-b`, each read whole):
 * Mediabunny's own `UrlSource` asks for the rest of the file (`bytes=a-`)
 * and abandons the response once it has what it needs, which a real HTTP
 * server shrugs off and the Android WebView's request interception does not
 * (MusicFileServer.java): there it made ten times the requests and, a
 * couple of minutes into a song, refused one, ending the decode.
 *
 * Its timeline is Chromium's, and the two differ in one place: an mp3's
 * encoder padding, which Chromium drops and Mediabunny keeps
 * (`mp3EncoderDelay.ts`), so an mp3's samples are restamped by that delay.
 * An mp3 run starts a few frames before its moment and drops their output
 * (`mp3Start`), so that from the moment on it is sample for sample a decode
 * from the file's start: a decoder starting cold has no bit reservoir and no
 * overlap, and its first frames differ. A constant-bitrate mp3 JUMPS to that
 * frame by arithmetic (`mp3Seek.ts`), where Mediabunny would walk every frame
 * from the file's start (50 MB to minute 24 of a long mix); a variable one is
 * walked. `apps/soundscapes/scripts/verifyMp3Seek.mjs` measures both exact.
 * A seek into the middle of a Vorbis or Opus stream lands a few
 * milliseconds early (the decoder's preroll after a reset: 128 samples for
 * Vorbis, the stream's pre-skip for Opus), measured against Chromium's own
 * decode at under 7ms, under half a frame at 60Hz, and left as it is.
 */

import { ALL_FORMATS, AudioSampleSink, CustomSource, Input } from 'mediabunny'
import { mp3EncoderDelaySec, mp3TagOffset } from './mp3EncoderDelay'
import { mp3Layout as readMp3Layout, mp3FrameStart, SEEK_SEARCH_BYTES, type Mp3Layout } from './mp3Seek'

/**
 * Bytes the reader may cache. More than Mediabunny's largest sequential prefetch (8 MiB): with less, a prefetched
 * block was evicted before it was read and fetched again, two and a half times the file in all; with this, every
 * byte is read once, an 8 MiB request every minute or so of FLAC, whatever the file's length.
 */
const MAX_CACHE_BYTES = 16 * 1024 * 1024
/** Bytes read after the ID3 tag: the frame holding the LAME tag, and the first audio frame after it (`mp3Layout`). */
const MP3_TAG_READ = 4096
/**
 * The most bytes an mp3 frame's audio may borrow from the frames before it (the bit reservoir: `main_data_begin`
 * is nine bits). A jump decodes enough frames before its target to cover it, plus `MP3_SETTLE_FRAMES`.
 */
const MP3_RESERVOIR_BYTES = 511
/**
 * Frames decoded after the reservoir is whole before a frame's output is kept: one for the IMDCT's overlap with
 * the granule before, one spare. From there a jump's output equals a decode from the file's start sample for
 * sample (`apps/soundscapes/scripts/verifyMp3Seek.mjs` measures it).
 */
const MP3_SETTLE_FRAMES = 2
/** A target this few frames in is walked to: the walk is as cheap as the jump. */
const MP3_JUMP_MIN_FRAMES = 64

/** Takes `samples`, mono, whose first one plays at media time `startTime`; the array is reused for the next chunk, so it is read during the call and not kept. */
export type DecodedChunk = (samples: Float32Array, startTime: number) => void

/** Told how a run ended on its own: at the end of the file (`error` null) or part-way, by what broke it. Not told of a run replaced or halted. */
export type DecodeEnded = (atSec: number, error: string | null) => void

interface Opened {
  sink: AudioSampleSink
  sampleRate: number
  /** Taken off every decoded timestamp to put it on the element's timeline. */
  shiftSec: number
  /** An mp3's frame layout, which lets a run start where its output is exact and, at a constant bitrate, JUMP there (`mp3Seek.ts`); null for every other format. */
  mp3Layout: Mp3Layout | null
}

/** Where an mp3 run starts (`mp3Start`). */
interface Jump {
  /** The jump's own Input, over the file from the first frame's byte; null when the run walks the file's own. */
  input: Input | null
  sink: AudioSampleSink | null
  /** Media time the sink is asked to decode from. */
  walkFromSec: number
  /** Media time (Mediabunny's timeline) of the sink's time 0. */
  offsetSec: number
  /** Output before this media time is the preroll and is dropped. */
  keepFromSec: number
}

async function readBytes(url: string, from: number, count: number): Promise<Uint8Array> {
  const response = await fetch(url, { headers: { Range: `bytes=${from}-${from + count - 1}` } })
  return new Uint8Array(await response.arrayBuffer())
}

/**
 * Bytes `start` up to (not including) `end`, asked of `fetchFrom` (a range
 * request from a byte to `end`). A response may end SHORT of its range (the
 * phone's WebView cuts a long streamed body, or the body breaks off with
 * "Failed to fetch"), so the rest is asked for from where the answer
 * stopped, as a read(2) caller continues a short read. A continuation that
 * brings nothing means the file really ends there or cannot be read, and is a
 * failure: a local file is never worth asking twice for the same byte.
 */
export async function readFullRange(fetchFrom: (from: number) => Promise<Response>, start: number, end: number, counted: (bytes: number) => void = () => {}): Promise<Uint8Array> {
  const bytes = new Uint8Array(end - start)
  let filled = 0
  while (filled < bytes.length) {
    const from = start + filled
    const response = await fetchFrom(from)
    if (response.status !== 206) throw new Error(`range ${from}-${end - 1} answered ${response.status}`)
    const before = filled
    const read = await readInto(response, bytes, filled)
    filled = read.filled
    counted(filled - before)
    if (filled === before) throw read.error ?? new Error(`range ${from}-${end - 1} answered no bytes`)
  }
  return bytes
}

/** Copies `response`'s body into `bytes` from `filled` on, as far as either goes: the new fill, and the error if the body broke off (what came before it is copied). */
async function readInto(response: Response, bytes: Uint8Array, filled: number): Promise<{ filled: number; error: unknown }> {
  const reader = response.body?.getReader()
  if (!reader) return { filled, error: null }
  try {
    while (filled < bytes.length) {
      const { done, value } = await reader.read()
      if (done) break
      const taken = Math.min(value.length, bytes.length - filled)
      bytes.set(value.subarray(0, taken), filled)
      filled += taken
    }
  } catch (error) {
    return { filled, error }
  } finally {
    void reader.cancel().catch(() => {})
  }
  return { filled, error: null }
}

async function open(url: string, input: Input): Promise<Opened | null> {
  const track = await input.getPrimaryAudioTrack()
  if (!track || !(await track.canDecode())) return null
  let shiftSec = 0
  let mp3Layout: Mp3Layout | null = null
  if (track.codec === 'mp3') {
    const offset = mp3TagOffset(await readBytes(url, 0, 10))
    const head = await readBytes(url, offset, MP3_TAG_READ)
    shiftSec = mp3EncoderDelaySec(head)
    mp3Layout = readMp3Layout(head, offset)
    if (mp3Layout && mp3Layout.sampleRate !== track.sampleRate) mp3Layout = null
  }
  return { sink: new AudioSampleSink(track), sampleRate: track.sampleRate, shiftSec, mp3Layout }
}

export class MusicDecodeStream {
  readonly url: string
  private readonly input: Input
  private readonly opened: Promise<Opened | null>
  /** The file's length, asked once (`size`). */
  private sizeAsked: Promise<number> | null = null
  /** The current run; a new run or `dispose` moves it on and the old one stops at its next chunk. */
  private generation = 0
  private wanted = 0
  private frontier = 0
  private wake: (() => void) | null = null
  /** Range requests made, and those not yet answered, for the trace (`describe`). */
  private fetches = 0
  private pending = 0
  /** Bytes the ranges answered, for the trace: what reaching a moment cost (a variable-bitrate mp3 is walked frame by frame from its start). */
  private bytesRead = 0
  /** When the current run began, and how long it took to its first chunk (NaN until then), for the trace. */
  private runStartedMs = NaN
  private firstChunkSec = NaN
  /** Why the file could not be opened, for the trace; null while it opens or once it has. */
  /** Why the file could not be opened, or null. */
  openFailed: string | null = null

  constructor(url: string) {
    this.url = url
    this.input = new Input({
      formats: ALL_FORMATS,
      source: new CustomSource({
        getSize: () => this.fileSize(),
        read: (start, end) => this.readRange(start, end),
        maxCacheSize: MAX_CACHE_BYTES,
        prefetchProfile: 'network',
      }),
    })
    this.opened = open(url, this.input).catch((error: unknown) => {
      this.openFailed = error instanceof Error ? error.message : String(error)
      return null
    })
  }

  /** The decoded sample rate, once the file is open (null if it cannot be decoded). */
  async sampleRate(): Promise<number | null> {
    return (await this.opened)?.sampleRate ?? null
  }

  /**
   * Decodes from media time `fromSec`, handing each chunk to `onChunk`,
   * until the chunks reach what `want` last asked for; a later `want` takes
   * it on from there. Replaces any run in progress.
   */
  run(fromSec: number, untilSec: number, onChunk: DecodedChunk, onEnded?: DecodeEnded): void {
    const generation = ++this.generation
    this.wanted = untilSec
    this.frontier = fromSec
    this.runStartedMs = performance.now()
    this.firstChunkSec = NaN
    this.release()
    void this.decode(generation, fromSec, onChunk, onEnded)
  }

  /** Lets the current run decode on to media time `untilSec`. */
  want(untilSec: number): void {
    if (untilSec <= this.wanted) return
    this.wanted = untilSec
    if (this.frontier < untilSec) this.release()
  }

  /**
   * The file's length: the total of a one-byte range's Content-Range. Never the Content-Length of a whole-file
   * answer: the Android WebView did not give the page a usable one for its request interception's response
   * (MusicFileServer.java), the file never opened, and the phone's visualizer had no beat map at all. The desktop's music scheme, cross-origin, exposes Content-Range for this
   * (main.ts's CORS_HEADERS).
   */
  private async size(): Promise<number> {
    const response = await this.fetchRange(0, 1)
    void response.body?.cancel()
    const total = Number(/\/(\d+)$/.exec(response.headers.get('Content-Range') ?? '')?.[1])
    if (response.status !== 206 || !(total > 0)) throw new Error(`no length (status ${response.status}, Content-Range ${response.headers.get('Content-Range')})`)
    return total
  }

  private fileSize(): Promise<number> {
    this.sizeAsked ??= this.size()
    return this.sizeAsked
  }

  /**
   * Where an mp3 run starts decoding so that its output equals a decode from the file's start, sample for sample:
   * enough frames before the frame holding media time `atSec` to fill the bit reservoir and settle the decoder,
   * whose output up to that frame is dropped. A constant-bitrate file JUMPS there, through an Input over the file
   * from that frame's byte; a variable-bitrate file, a target near the start, or a constant file with no frame
   * header where the arithmetic puts it, is walked there by Mediabunny (`input` null).
   */
  private async mp3Start(layout: Mp3Layout, atSec: number): Promise<Jump> {
    const { samplesPerFrame, sampleRate, meanFrameBytes } = layout
    const target = Math.floor((atSec * sampleRate) / samplesPerFrame)
    // A variable file's frames may be as short as its lowest bitrate's, so its preroll covers the reservoir in those.
    const shortestFrame = layout.constant ? Math.floor(meanFrameBytes) : Math.floor(((samplesPerFrame / 8) * (layout.version === 3 ? 32 : 8) * 1000) / sampleRate)
    const preroll = Math.ceil(MP3_RESERVOIR_BYTES / shortestFrame) + MP3_SETTLE_FRAMES
    const first = Math.max(0, target - preroll)
    const keepFromSec = (target * samplesPerFrame) / sampleRate
    const offsetSec = (first * samplesPerFrame) / sampleRate
    const walk = { input: null, sink: null, walkFromSec: offsetSec, offsetSec: 0, keepFromSec }
    if (!layout.constant || target < MP3_JUMP_MIN_FRAMES) return walk
    const expected = layout.audioStart + Math.floor(first * meanFrameBytes)
    const windowStart = expected - SEEK_SEARCH_BYTES
    const window = await this.readRange(windowStart, windowStart + 2 * SEEK_SEARCH_BYTES + 3 * Math.ceil(meanFrameBytes) + 8)
    const at = mp3FrameStart(layout, first, window, windowStart)
    if (at === null) return walk
    const size = await this.fileSize()
    const input = new Input({
      formats: ALL_FORMATS,
      source: new CustomSource({
        getSize: () => size - at,
        read: (start, end) => this.readRange(at + start, at + end),
        maxCacheSize: MAX_CACHE_BYTES,
        prefetchProfile: 'network',
      }),
    })
    const track = await input.getPrimaryAudioTrack()
    if (!track || track.sampleRate !== sampleRate) {
      input.dispose()
      return walk
    }
    return { input, sink: new AudioSampleSink(track), walkFromSec: 0, offsetSec, keepFromSec }
  }

  /** Bytes `start` up to (not including) `end` (`readFullRange`). */
  private async readRange(start: number, end: number): Promise<Uint8Array> {
    return readFullRange((from) => this.fetchRange(from, end), start, end, (count) => { this.bytesRead += count })
  }

  private async fetchRange(start: number, end: number): Promise<Response> {
    this.fetches++
    this.pending++
    try {
      return await fetch(this.url, { headers: { Range: `bytes=${start}-${end - 1}` } })
    } finally {
      this.pending--
    }
  }

  /** Where decoding has got to and what the file has been asked, for the beat trace. */
  describe(): string {
    return `decoded=${this.frontier.toFixed(1)} wanted=${this.wanted.toFixed(1)} waiting=${this.wake !== null} fetches=${this.fetches} readMB=${(this.bytesRead / 1e6).toFixed(1)} firstChunk=${Number.isNaN(this.firstChunkSec) ? `waiting ${((performance.now() - this.runStartedMs) / 1000).toFixed(1)}s` : `${this.firstChunkSec.toFixed(2)}s`} unanswered=${this.pending}${this.openFailed === null ? '' : ` open failed: ${this.openFailed}`}`
  }

  /** Stops the current run. */
  halt(): void {
    this.generation++
    this.release()
  }

  dispose(): void {
    this.halt()
    this.input.dispose()
  }

  private release(): void {
    const wake = this.wake
    this.wake = null
    wake?.()
  }

  private async decode(generation: number, fromSec: number, onChunk: DecodedChunk, onEnded?: DecodeEnded): Promise<void> {
    const opened = await this.opened
    if (!opened || generation !== this.generation) return
    const { sampleRate, shiftSec } = opened
    const atSec = Math.max(0, fromSec + shiftSec)
    let jump: Jump | null = null
    let mono = new Float32Array(0)
    let plane = new Float32Array(0)
    try {
      jump = opened.mp3Layout ? await this.mp3Start(opened.mp3Layout, atSec) : null
      if (generation !== this.generation) return
      const samples = (jump?.sink ?? opened.sink).samples(jump ? jump.walkFromSec : atSec)
      const offsetSec = jump?.offsetSec ?? 0
      for await (const sample of samples) {
        if (generation !== this.generation) {
          sample.close()
          break
        }
        const mediaSec = sample.timestamp + offsetSec
        // The preroll, decoded only to fill the reservoir and settle the decoder: a whole number of frames.
        const skip = jump ? Math.round((jump.keepFromSec - mediaSec) * sampleRate) : 0
        if (skip >= sample.numberOfFrames) {
          sample.close()
          continue
        }
        const frames = sample.numberOfFrames
        const channels = sample.numberOfChannels
        if (mono.length !== frames) {
          mono = new Float32Array(frames)
          plane = new Float32Array(frames)
        }
        mono.fill(0)
        for (let c = 0; c < channels; c++) {
          sample.copyTo(plane, { planeIndex: c, format: 'f32-planar' })
          for (let i = 0; i < frames; i++) mono[i] += plane[i]
        }
        if (channels > 1) for (let i = 0; i < frames; i++) mono[i] /= channels
        sample.close()
        const kept = skip > 0 ? mono.subarray(skip) : mono
        const startTime = mediaSec + Math.max(0, skip) / sampleRate - shiftSec
        if (Number.isNaN(this.firstChunkSec)) this.firstChunkSec = (performance.now() - this.runStartedMs) / 1000
        onChunk(kept, startTime)
        this.frontier = startTime + kept.length / sampleRate
        while (generation === this.generation && this.frontier >= this.wanted) {
          await new Promise<void>((resolve) => { this.wake = resolve })
        }
        if (generation !== this.generation) break
      }
      if (generation === this.generation) onEnded?.(this.frontier, null)
    } catch (error) {
      // A file that stops decoding part-way (truncated, corrupt, a read the transport refused) ends the run where it broke.
      if (generation === this.generation) onEnded?.(this.frontier, error instanceof Error ? `${error.name}: ${error.message}` : String(error))
    } finally {
      jump?.input?.dispose()
    }
  }
}
