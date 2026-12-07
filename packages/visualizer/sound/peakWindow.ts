/**
 * The largest sample magnitude in a sliding window of decoded audio: the
 * music's peak around the listener, which a soundscape hit is masked by
 * (`soundscapeSignals.ts`). What the responses are scaled by is the music's
 * LOUDNESS (`LoudnessWindow`, `loudnessGain`, below), not this peak.
 *
 * Samples arrive in time order in BLOCKS (`BLOCK_SEC` each), and the window's
 * maximum is kept by a MONOTONIC DEQUE of blocks, each larger than every one
 * after it: a new block drops those it outshines from the back, and a block
 * that has left the window is dropped from the front. So adding a sample and
 * reading the window's peak are both constant time on average, with no scan
 * of the window on any frame.
 */

/** The length of one block of samples, in seconds: the window's resolution. */
const BLOCK_SEC = 0.01
/** Blocks the deque can hold: more than a window of twice the beat's look-ahead plus its margin at BLOCK_SEC. */
const CAPACITY = 2048

export class PeakWindow {
  private readonly times = new Float64Array(CAPACITY)
  private readonly peaks = new Float32Array(CAPACITY)
  private head = 0
  private count = 0
  private blockPeak = 0
  private blockStart = NaN
  /** Samples still to come in the open block. */
  private remaining = 0

  /** Forgets everything: a new run of decoding. */
  reset(): void {
    this.head = 0
    this.count = 0
    this.blockPeak = 0
    this.blockStart = NaN
    this.remaining = 0
  }

  /** Whether any block is in the window: none before the decoding has reached it. */
  get isEmpty(): boolean {
    return this.count === 0
  }

  /** Adds a decoded chunk whose first sample is at media time `startTime`. */
  add(samples: Float32Array, startTime: number, sampleRate: number): void {
    // Counted in samples, not compared in time, so a block is the same length
    // whatever the chunks, and the per-sample work is an abs and a compare.
    let i = 0
    while (i < samples.length) {
      if (this.remaining === 0) {
        this.remaining = Math.max(1, Math.round(BLOCK_SEC * sampleRate))
        this.blockStart = startTime + i / sampleRate
      }
      const end = Math.min(samples.length, i + this.remaining)
      this.remaining -= end - i
      let peak = this.blockPeak
      for (; i < end; i++) {
        const magnitude = Math.abs(samples[i])
        if (magnitude > peak) peak = magnitude
      }
      this.blockPeak = peak
      if (this.remaining === 0) this.closeBlock()
    }
  }

  /** The largest magnitude among blocks starting at or after `from`, 0 when there are none. */
  peakSince(from: number): number {
    while (this.count > 0 && this.times[this.head] < from) {
      this.head = (this.head + 1) % CAPACITY
      this.count--
    }
    return this.count > 0 ? this.peaks[this.head] : 0
  }

  private closeBlock(): void {
    const peak = this.blockPeak
    // Drop from the back every block this one outshines: none of them can be
    // the window's peak again while this one is in it.
    while (this.count > 0 && this.peaks[(this.head + this.count - 1) % CAPACITY] <= peak) this.count--
    if (this.count === CAPACITY) {
      this.head = (this.head + 1) % CAPACITY
      this.count--
    }
    const at = (this.head + this.count) % CAPACITY
    this.times[at] = this.blockStart
    this.peaks[at] = peak
    this.count++
    this.blockPeak = 0
  }
}

/**
 * The music's LOUDNESS around the listener: the root mean square of the decoded
 * samples over a span of media time, kept as one mean square per `BLOCK_SEC`
 * block in a ring of `LOUDNESS_CAPACITY` blocks. Unlike the window's peak, one
 * loud hit in a quiet passage barely moves it, so a quiet passage reads quiet
 * for as long as it lasts.
 */
const LOUDNESS_CAPACITY = 2048

export class LoudnessWindow {
  private readonly times = new Float64Array(LOUDNESS_CAPACITY)
  private readonly squares = new Float64Array(LOUDNESS_CAPACITY)
  private next = 0
  private count = 0
  private blockSum = 0
  private blockLength = 0
  private blockStart = NaN
  private remaining = 0

  /** Forgets everything: a new run of decoding. */
  reset(): void {
    this.next = 0
    this.count = 0
    this.blockSum = 0
    this.blockLength = 0
    this.blockStart = NaN
    this.remaining = 0
  }

  /** Adds a decoded chunk whose first sample is at media time `startTime`. */
  add(samples: Float32Array, startTime: number, sampleRate: number): void {
    let i = 0
    while (i < samples.length) {
      if (this.remaining === 0) {
        this.remaining = Math.max(1, Math.round(BLOCK_SEC * sampleRate))
        this.blockStart = startTime + i / sampleRate
      }
      const end = Math.min(samples.length, i + this.remaining)
      this.remaining -= end - i
      this.blockLength += end - i
      let sum = this.blockSum
      for (; i < end; i++) sum += samples[i] * samples[i]
      this.blockSum = sum
      if (this.remaining === 0) {
        this.times[this.next] = this.blockStart
        this.squares[this.next] = this.blockSum / this.blockLength
        this.next = (this.next + 1) % LOUDNESS_CAPACITY
        this.count = Math.min(LOUDNESS_CAPACITY, this.count + 1)
        this.blockSum = 0
        this.blockLength = 0
      }
    }
  }

  /** The root mean square of the blocks starting in [`from`, `to`), NaN when none is held there. */
  rms(from: number, to: number): number {
    let sum = 0
    let n = 0
    for (let k = 1; k <= this.count; k++) {
      const at = (this.next - k + LOUDNESS_CAPACITY) % LOUDNESS_CAPACITY
      const t = this.times[at]
      if (t < from) break
      if (t >= to) continue
      sum += this.squares[at]
      n++
    }
    return n > 0 ? Math.sqrt(sum / n) : NaN
  }
}

/**
 * The loudness of a correctly mastered song's full passages, in dB below full scale (RMS): what the visuals are
 * anchored to. A track or a passage this loud, or within the reader's headroom of it, responds in full. Songs are
 * taken to be mastered correctly, so a quiet song is quiet and a song mixed far below full scale is not made up for.
 */
export const REFERENCE_LOUDNESS_DB = 14
/**
 * How steeply a quieter passage dims: the gain is the amplitude ratio to this power, so 10 dB quieter than the
 * headroom allows is drawn at about half (10 ** (-10 / 20 * 0.6) = 0.50).
 */
export const LOUDNESS_EXPONENT = 0.6

/**
 * The share of its full response a pulse is drawn at, from the music's `rms`
 * loudness around the listener (`LoudnessWindow`): 1 at or above
 * `REFERENCE_LOUDNESS_DB + headroomDb` below full scale, and below that the
 * amplitude ratio to `LOUDNESS_EXPONENT`, so 10 dB further down is half.
 */
export function loudnessGain(rms: number, headroomDb: number): number {
  if (!(rms > 0)) return 0
  return Math.min(1, (rms * 10 ** ((REFERENCE_LOUDNESS_DB + headroomDb) / 20)) ** LOUDNESS_EXPONENT)
}
