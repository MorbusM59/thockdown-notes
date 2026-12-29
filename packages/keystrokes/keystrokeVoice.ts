/**
 * WHAT ONE PRESS SOUNDS LIKE, worked out from the settings and the key before
 * anything plays it: which samples, how fast, how loud and from where. Every
 * draw is made here, so an output only plays what it is handed.
 */
import type { KeystrokeChannelId } from './keystrokeSounds'

/** One sample played once. */
export interface KeystrokeStrike {
  readonly channel: KeystrokeChannelId
  /** Which of the channel's samples. */
  readonly sample: number
  readonly reverse: boolean
  /** Left and right swapped. */
  readonly flip: boolean
  /** Playback rate, the pitch included. */
  readonly rate: number
  readonly gain: number
  readonly delaySec: number
}

export interface KeystrokeVoice {
  /** -1 left .. 1 right. */
  readonly pan: number
  readonly strikes: readonly KeystrokeStrike[]
}
