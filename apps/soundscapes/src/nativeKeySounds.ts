/**
 * THE KEYSTROKE SOUNDS THROUGH ANDROID (KeySoundsPlugin.java): an output of
 * their own, faster than the page's, and the thumb keyboard's presses heard
 * and felt before the page has them. A slide on a key at the screen's side is
 * kept from being Android's back gesture. Android knows the keys only by what `arm`
 * and `setVoice` tell it. Null in a browser, which plays them itself.
 */
import { Capacitor, registerPlugin } from '@capacitor/core'
import { createTraceLog } from '@thockdown/interaction/debugLogs'
import type { KeystrokeOutput } from '@thockdown/keystrokes/keystrokeOutput'
import { KEYSTROKE_CHANNEL_IDS } from '@thockdown/keystrokes/keystrokeSounds'
import type { KeystrokeVoice } from '@thockdown/keystrokes/keystrokeVoice'
import { KEYSTROKE_CHANNEL_ASSETS } from '@thockdown/keystrokes/typingSounds'
import type { HapticSettings } from './haptics'

/** A key where it stands, in percent of the board's width (keyboardLayout.ts), whether a thumb may slide on it, and what it sounds like next. */
interface ArmedKey { x: number; y: number; stretch: number; touch: number; slides: boolean; voice: readonly number[] | null }

interface KeySoundsPlugin {
  setOn(options: { on: boolean; samples: readonly string[] }): void
  setVolume(options: { gain: number }): void
  setReverb(options: { strength: number; space: number }): void
  play(options: { voice: readonly number[] }): void
  arm(options: { left: number; top: number; width: number; height: number; pixelRatio: number; keys: readonly ArmedKey[]; haptics: HapticSettings }): void
  setVoice(options: { key: number; voice: readonly number[] | null }): void
  disarm(): void
  report(): Promise<{ stream: string; presses: string }>
}

export const nativeKeySounds = Capacitor.isNativePlatform() ? registerPlugin<KeySoundsPlugin>('KeySounds') : null
// Android's side outlives the page, which may have been lost with a keyboard on screen.
nativeKeySounds?.disarm()
nativeKeySounds?.setOn({ on: false, samples: [] })

const SAMPLES = KEYSTROKE_CHANNEL_IDS.flatMap((id) => KEYSTROKE_CHANNEL_ASSETS[id])
const firstSample = (channel: string) => KEYSTROKE_CHANNEL_IDS.slice(0, KEYSTROKE_CHANNEL_IDS.findIndex((id) => id === channel)).reduce((sum, id) => sum + KEYSTROKE_CHANNEL_ASSETS[id].length, 0)
const FIRST_SAMPLE = Object.fromEntries(KEYSTROKE_CHANNEL_IDS.map((id) => [id, firstSample(id)]))

/** A voice as keySoundsJni.cpp's `nativePlay` reads it. */
export const voiceNumbers = ({ pan, strikes }: KeystrokeVoice): number[] =>
  [pan, ...strikes.flatMap(({ channel, sample, reverse, flip, rate, gain, delaySec }) => [FIRST_SAMPLE[channel] + sample, Number(reverse), Number(flip), rate, gain, delaySec])]

export class NativeKeystrokeOutput implements KeystrokeOutput {
  constructor(private readonly plugin: KeySoundsPlugin) {}
  setEnabled(on: boolean): void { this.plugin.setOn({ on, samples: SAMPLES }) }
  /** Android's output is awake for as long as it is on. */
  wake(): void {}
  setVolume(gain: number): void { this.plugin.setVolume({ gain }) }
  setReverb(strength: number, space: number): void { this.plugin.setReverb({ strength, space }) }
  play(voice: KeystrokeVoice): void { this.plugin.play({ voice: voiceNumbers(voice) }) }
}

/** From a thumb's landing to its sound: when the player had it and when it was heard, and what the output is. */
export const keySoundsLog = createTraceLog({ id: 'keys', label: 'Keyboard sound', icon: 'fa-keyboard', flag: 'thockdown:debug-key-sounds' })

/** Long enough for a press to have been heard, and for a run of them to be read at once. */
const REPORT_MS = 500
let reporting = 0
let streamSeen = ''

/** After a press, while the log is on. */
export function traceKeySounds(): void {
  if (!nativeKeySounds || reporting !== 0 || !keySoundsLog.isOn()) return
  reporting = window.setTimeout(() => {
    reporting = 0
    void nativeKeySounds?.report().then(({ stream, presses }) => {
      if (stream !== streamSeen) keySoundsLog.append(streamSeen = stream)
      for (const press of presses.split('\n')) if (press) keySoundsLog.append(press)
    })
  }, REPORT_MS)
}
