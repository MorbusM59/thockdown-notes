/**
 * JUMPING into a constant-bitrate mp3. Mediabunny's mp3 demuxer has no seek:
 * to reach a moment it walks every frame from the file's start, so decoding
 * from minute 24 of a long mix read 50 MB before its first sample (the phone's
 * beat log: two seconds to the first chunk, four to the first score line).
 * In a CONSTANT-bitrate file every frame has the same length but for one
 * padding byte, spread by the encoder so that frame k starts within a byte or
 * two of `k x` the mean length; so the byte of any frame is arithmetic, and
 * found exactly by checking for a frame header there (and one more a frame
 * later). Decoding then starts at that frame as if the file began there.
 *
 * A file is taken as constant only when it says so (an Info frame, LAME's
 * mark for CBR) or carries no Xing/Info frame at all (the convention for
 * CBR, which Mediabunny assumes too). A Xing frame means variable bitrate,
 * whose frames have no arithmetic position: such a file is walked as before
 * (`constant` false).
 */

const SAMPLE_RATES: Record<number, readonly number[]> = {
  3: [44100, 48000, 32000], // MPEG 1
  2: [22050, 24000, 16000], // MPEG 2
  0: [11025, 12000, 8000], // MPEG 2.5
}
/** Layer III bitrates in kbit/s by version family and index. */
const BITRATES_V1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]
const BITRATES_V2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]

export interface Mp3Frame {
  version: number
  sampleRate: number
  bitrateKbps: number
  samplesPerFrame: number
  /** This frame's length in bytes, padding included. */
  bytes: number
  mono: boolean
}

/** The Layer III frame header at `at`, or null. */
export function mp3FrameAt(bytes: Uint8Array, at: number): Mp3Frame | null {
  if (at < 0 || at + 4 > bytes.length) return null
  if (bytes[at] !== 0xff || (bytes[at + 1] & 0xe0) !== 0xe0) return null
  const version = (bytes[at + 1] >> 3) & 0x03
  const layer = (bytes[at + 1] >> 1) & 0x03
  const bitrateIndex = bytes[at + 2] >> 4
  const rateIndex = (bytes[at + 2] >> 2) & 0x03
  const padding = (bytes[at + 2] >> 1) & 0x01
  const rates = SAMPLE_RATES[version]
  if (!rates || layer !== 1 || rateIndex === 3 || bitrateIndex === 0 || bitrateIndex === 15) return null
  const sampleRate = rates[rateIndex]
  const bitrateKbps = (version === 3 ? BITRATES_V1 : BITRATES_V2)[bitrateIndex]
  const samplesPerFrame = version === 3 ? 1152 : 576
  const bytesPerFrame = Math.floor(((samplesPerFrame / 8) * bitrateKbps * 1000) / sampleRate) + padding
  return { version, sampleRate, bitrateKbps, samplesPerFrame, bytes: bytesPerFrame, mono: ((bytes[at + 3] >> 6) & 0x03) === 3 }
}

/** Where a file's frames are: the first audio frame's byte, and (a constant-bitrate file's) mean frame length. */
export interface Mp3Layout {
  /** False for a variable-bitrate file (a Xing frame): its frames have no arithmetic position and `meanFrameBytes` is the first frame's. */
  constant: boolean
  audioStart: number
  meanFrameBytes: number
  samplesPerFrame: number
  sampleRate: number
  bitrateKbps: number
  version: number
}

/**
 * The layout of the file from `head`, bytes read from `headStart` on
 * (covering the first frame), or null when the head holds no frame.
 */
export function mp3Layout(head: Uint8Array, headStart: number): Mp3Layout | null {
  let at = 0
  while (at + 4 <= head.length && !mp3FrameAt(head, at)) at++
  const first = mp3FrameAt(head, at)
  if (!first) return null
  const sideInfo = first.version === 3 ? (first.mono ? 17 : 32) : (first.mono ? 9 : 17)
  const tag = String.fromCharCode(...head.subarray(at + 4 + sideInfo, at + 8 + sideInfo))
  // An Info or Xing frame holds no audio: the music starts at the frame after it, whose bitrate is the file's (LAME
  // writes the tag frame at whatever bitrate holds the tag: 56 kbit/s in a 32 kbit/s file at 22.05 kHz).
  const tagged = tag === 'Info' || tag === 'Xing'
  const audio = tagged ? mp3FrameAt(head, at + first.bytes) : first
  if (!audio || audio.sampleRate !== first.sampleRate || audio.version !== first.version) return null
  return {
    constant: tag !== 'Xing',
    audioStart: headStart + at + (tagged ? first.bytes : 0),
    meanFrameBytes: ((audio.samplesPerFrame / 8) * audio.bitrateKbps * 1000) / audio.sampleRate,
    samplesPerFrame: audio.samplesPerFrame,
    sampleRate: audio.sampleRate,
    bitrateKbps: audio.bitrateKbps,
    version: audio.version,
  }
}

/** How far either side of the arithmetic position a frame's header is looked for. */
export const SEEK_SEARCH_BYTES = 16

/**
 * The byte where frame `k` starts, found in `window` (bytes read from
 * `windowStart`, covering the arithmetic position plus `SEEK_SEARCH_BYTES`
 * either side and two frames after): the header nearest that position whose
 * parameters are the file's, with a second such header one frame later.
 * Null if there is none, which a constant file never gives.
 */
export function mp3FrameStart(layout: Mp3Layout, k: number, window: Uint8Array, windowStart: number): number | null {
  const expected = layout.audioStart + Math.floor(k * layout.meanFrameBytes)
  let best: number | null = null
  for (let d = -SEEK_SEARCH_BYTES; d <= SEEK_SEARCH_BYTES; d++) {
    const at = expected + d - windowStart
    const frame = mp3FrameAt(window, at)
    if (!frame || frame.bitrateKbps !== layout.bitrateKbps || frame.sampleRate !== layout.sampleRate) continue
    const next = mp3FrameAt(window, at + frame.bytes)
    if (!next || next.bitrateKbps !== layout.bitrateKbps || next.sampleRate !== layout.sampleRate) continue
    if (best === null || Math.abs(d) < Math.abs(best - expected)) best = expected + d
  }
  return best
}
