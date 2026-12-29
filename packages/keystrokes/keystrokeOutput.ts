/** WHAT PLAYS THE KEYSTROKE SOUNDS: the browser (`webKeystrokeOutput.ts`) or an app's own engine. Which voice a press has is not its business. */
import type { KeystrokeVoice } from './keystrokeVoice'

export interface KeystrokeOutput {
  /** Off, it may cost nothing; on, it is ready before the first press. */
  setEnabled(on: boolean): void
  /** An early gesture: whatever has to wake up does so now rather than with the first sound. */
  wake(): void
  /** The sum of the voices, as a gain 0..1. */
  setVolume(gain: number): void
  /** Both 0..1. At strength 0 there is no reverb. */
  setReverb(strength: number, space: number): void
  /** Heard at once; a voice played while the output is off is not heard. */
  play(voice: KeystrokeVoice): void
}
