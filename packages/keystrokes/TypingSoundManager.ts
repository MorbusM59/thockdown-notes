import { volumeGain } from '@thockdown/audio/volumeLaw'
import { KEYSTROKE_CHANNEL_IDS, type KeystrokeChannelId, type KeystrokeChannelSettings, type KeystrokeSoundSettings } from './keystrokeSounds'
import { KEYSTROKE_CHANNEL_ASSETS } from './typingSounds'
import type { KeystrokeOutput } from './keystrokeOutput'
import type { KeystrokeStrike, KeystrokeVoice } from './keystrokeVoice'
import { WebKeystrokeOutput } from './webKeystrokeOutput'

// Physical left-to-right position (-1 leftmost .. 1 rightmost) of every key
// in the standard alphanumeric block, for the spatial slider's mode A
// (keyboard-position panning) -- keyed by KeyboardEvent.code, NOT by the
// character it produces. `code` identifies a physical key position and is
// the same regardless of the OS keyboard layout/language active (a US
// layout and a German QWERTZ layout both report `code: "KeyY"` for the key
// physically located where a US keyboard's Y sits, even though QWERTZ
// produces the character "Z" there). Keying this table by produced
// character instead would put e.g. German Z/Y panning on the wrong side
// (QWERTZ swaps their physical positions relative to QWERTY), and would
// have no entry at all for layout-specific keys like a German keyboard's
// dedicated Ä/Ö/Ü/ß keys. Row stagger is ignored -- only left-to-right
// order within a row matters for a pan value.
//
// IntlBackslash (the extra key ISO/European keyboards, including German,
// have between left Shift and Z -- absent on US ANSI keyboards) is
// included as the leftmost of the bottom row so it doesn't collapse onto
// KeyZ's position for the keyboards that do have it.
const KEYBOARD_PAN_ROWS_BY_CODE: string[][] = [
  ['Backquote', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal'],
  ['KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyT', 'KeyY', 'KeyU', 'KeyI', 'KeyO', 'KeyP', 'BracketLeft', 'BracketRight', 'Backslash'],
  ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyH', 'KeyJ', 'KeyK', 'KeyL', 'Semicolon', 'Quote'],
  ['IntlBackslash', 'KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB', 'KeyN', 'KeyM', 'Comma', 'Period', 'Slash'],
]

function buildKeyboardPanByCode(): ReadonlyMap<string, number> {
  const table = new Map<string, number>()
  for (const row of KEYBOARD_PAN_ROWS_BY_CODE) {
    const columnCount = row.length
    for (let index = 0; index < columnCount; index += 1) {
      const pan = columnCount > 1 ? (index / (columnCount - 1)) * 2 - 1 : 0
      table.set(row[index], pan)
    }
  }
  table.set('Space', 0)
  return table
}

const KEYBOARD_PAN_BY_CODE = buildKeyboardPanByCode()

// Exported standalone (rather than kept private on the class) so it's
// testable without an AudioContext, matching this file's existing pattern
// for pure decision logic (shouldSuppressPlainTypingSoundForInsertion).
// Purely a function of the physical key
// code, so mode A needs no per-locale table -- non-character keys (Tab,
// ArrowLeft, Backspace, ...) are simply absent from KEYBOARD_PAN_BY_CODE
// and resolve to center, matching "non character keys are centered".
export function resolveKeyboardPanForCode(physicalKeyCode?: string): number {
  if (!physicalKeyCode) return 0
  return KEYBOARD_PAN_BY_CODE.get(physicalKeyCode) ?? 0
}

let suppressNextPlainTypingSound = false

export function suppressNextPlainTypingSoundOnce(): void {
  suppressNextPlainTypingSound = true
}

export function shouldSuppressPlainTypingSoundForInsertion(event: {
  source: string
  text: string
  previousText: string
  selection: { start: number }
}): boolean {
  if (event.source !== 'user-input') return false
  if (suppressNextPlainTypingSound) {
    suppressNextPlainTypingSound = false
    return true
  }
  const delta = event.text.length - event.previousText.length
  if (delta !== 1) return false
  const insertedChar = event.text[event.selection.start - 1]
  return insertedChar === '\n' || insertedChar === '\r'
}

export interface TypingSoundEchoOptions {
  delayMs: number
  count: number
  decay: number
}

export interface TypingSoundPlayOptions {
  /**
   * Names the key, so it always gets the same sample of each channel, the
   * same channel swap and the same place in the variance spread. A press
   * without one draws all of those afresh.
   */
  keyId?: string
  /** A click sample chosen by the caller (modulo each click channel's sample count) in place of the key's own. */
  assetIndex?: number
  detune?: number
  playbackRate?: number
  reverse?: boolean
  gain?: number
  echo?: TypingSoundEchoOptions
  // Caller-supplied spatial-mode-B position (-1 leftmost .. 1 rightmost),
  // e.g. from EditorAdapter.resolveCaretHorizontalWrapRatio(). Only
  // consulted when the spatial slider is dialed towards mode B -- see
  // resolveEffectivePan.
  pan?: number
  // The physical key (KeyboardEvent.code) that produced this press, for
  // spatial-mode-A (keyboard-position) panning -- see
  // resolveKeyboardPanForCode's doc comment for why this must be the
  // layout-independent physical code, not keyId's produced character.
  physicalKeyCode?: string
}

/**
 * What is fixed about a key: random draws made on its first press and kept,
 * stored as UNITS (each -1..1 or a coin) rather than as finished values, so
 * that the settings they are scaled by (variance, pitch, which channels are
 * on) can change without re-rolling anything and without a cache to throw
 * away.
 */
interface KeyCharacter {
  /** -1..1, scaled by variance into the key's playback-rate offset. */
  varianceUnit: number
  /** -1..1 per channel, scaled by variance into that channel's detune (up to 300 cents at full variance). */
  detuneUnits: Record<KeystrokeChannelId, number>
  /** The sample each channel plays for this key. */
  sample: Record<KeystrokeChannelId, number>
  /** Whether each channel plays this key with left and right swapped: the statistical centring of a stereo sample. */
  flip: Record<KeystrokeChannelId, boolean>
}

const OFF_CHANNEL: KeystrokeChannelSettings = { on: false, volume: 0, jitter: 0, pitch: 0 }

/** Up to this many cents each way at full variance: the per-channel detune spread. */
const VARIANCE_DETUNE_CENTS = 300

/**
 * The keystroke sound engine: the settings, what is fixed about each key, and
 * from both the VOICE of a press (`voiceOf`), which its output plays. A
 * voice is worked out at the press and nothing is rendered ahead, which is why
 * no setting change costs anything beyond writing a number: volume and jitter
 * are per-press gains and rates, variance and pitch scale the key's stored
 * units at the press, reverb and room are the output's.
 *
 * Replaced a per-key BOUNCE (an OfflineAudioContext render of the summed
 * layers per key, kept in memory and on disk, swept in the background and
 * thrown away on every change of volume, set, variance or pitch). Summing
 * live is a few operations per press, so the bounce only ever saved that
 * summing, and with channels each mix of volumes would have been another
 * bounce.
 */
export class TypingSoundManager {
  private channels: Record<KeystrokeChannelId, KeystrokeChannelSettings> = Object.fromEntries(KEYSTROKE_CHANNEL_IDS.map((id) => [id, OFF_CHANNEL])) as Record<KeystrokeChannelId, KeystrokeChannelSettings>
  private enabled = false
  private volume = 1
  private keyVariance = 0
  private pitch = 0
  // -1..1. Negative dials in mode A (keyboard-position pan) by |amount|;
  // positive dials in mode B (caret-position pan, supplied per-call via
  // TypingSoundPlayOptions.pan) by amount; 0 is no panning. See
  // resolveEffectivePan.
  private spatialAmount = 0
  /** Per keyId, for as long as the app runs: a finite set (the keys on a keyboard plus a few named voices). */
  private keyCharacters: Map<string, KeyCharacter> = new Map()

  constructor(private readonly output: KeystrokeOutput) {}

  // Resumes the output ahead of the first keystroke, so the one-time hardware
  // spin-up cost lands on an earlier user gesture (window focus, first click)
  // instead of stalling the first typing sound.
  primeAudioContext(): void {
    if (this.enabled) this.output.wake()
  }

  /**
   * How every press from now on sounds. All of it is read at the press, so
   * handing over the whole of it on any change costs a few assignments (an
   * output does nothing about a reverb that did not move).
   */
  setSound(settings: KeystrokeSoundSettings): void {
    for (const id of KEYSTROKE_CHANNEL_IDS) this.setChannel(id, settings.channels[id])
    this.setVolume(volumeGain(settings.volume))
    this.setTypingSoundVariance(settings.variance)
    this.setTypingSoundPitch(settings.pitch)
    this.output.setReverb(settings.reverb, settings.room)
    this.setSpatialAmount(settings.spatial)
  }

  /** A channel's switch, volume and jitter. Nothing is invalidated: the next press reads them. */
  setChannel(id: KeystrokeChannelId, settings: KeystrokeChannelSettings): void {
    this.channels = { ...this.channels, [id]: { ...settings } }
  }

  /** The sum of the channels, as a gain 0..1 (volumeGain of the keystroke volume slider). */
  setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume))
    this.output.setVolume(this.volume)
  }

  // Whether anything could be heard: checked first on every press, so a
  // keystroke with every channel off or silent costs a few comparisons.
  private isAnyChannelAudible(): boolean {
    if (this.volume <= 0) return false
    return KEYSTROKE_CHANNEL_IDS.some((id) => this.channels[id].on && this.channels[id].volume > 0)
  }

  private characterOf(keyId: string | undefined): KeyCharacter {
    const existing = keyId ? this.keyCharacters.get(keyId) : undefined
    if (existing) return existing
    const unit = () => Math.random() * 2 - 1
    const perChannel = <T,>(draw: (id: KeystrokeChannelId) => T) => Object.fromEntries(KEYSTROKE_CHANNEL_IDS.map((id) => [id, draw(id)])) as Record<KeystrokeChannelId, T>
    const character: KeyCharacter = {
      varianceUnit: unit(),
      detuneUnits: perChannel(() => unit()),
      sample: perChannel((id) => Math.floor(Math.random() * KEYSTROKE_CHANNEL_ASSETS[id].length)),
      flip: perChannel(() => Math.random() < 0.5),
    }
    if (keyId) this.keyCharacters.set(keyId, character)
    return character
  }

  playRandomClick(options?: TypingSoundPlayOptions): void {
    const voice = this.voiceOf(options)
    if (voice) this.output.play(voice)
  }

  /** What a press sounds like, drawn afresh, or null while nothing could be heard. */
  voiceOf(options?: TypingSoundPlayOptions): KeystrokeVoice | null {
    if (!this.enabled || !this.isAnyChannelAudible()) return null
    const character = this.characterOf(options?.keyId)

    // The key's place in the variance spread and the global pitch, shared
    // by every channel so a key keeps one character across its layers.
    const varianceOffset = character.varianceUnit * this.keyVariance
    const varianceScale = varianceOffset >= 0 ? 1 + varianceOffset : 1 / (1 - varianceOffset)
    const pitchScale = this.pitch >= 0 ? (100 + this.pitch) / 100 : 100 / (100 - this.pitch)
    const baseRate = (options?.playbackRate ?? 1) * varianceScale * pitchScale
    const gainScale = options?.gain ?? 1
    const reverse = options?.reverse ?? false
    const echo = options?.echo
    const pan = this.resolveEffectivePan(options?.physicalKeyCode, options?.pan)

    const strikes: KeystrokeStrike[] = []

    for (const id of KEYSTROKE_CHANNEL_IDS) {
      const channel = this.channels[id]
      if (!channel.on || channel.volume <= 0) continue
      const count = KEYSTROKE_CHANNEL_ASSETS[id].length
      const sample = options?.assetIndex !== undefined && count > 1 ? ((options.assetIndex % count) + count) % count : character.sample[id] % count

      // A fresh draw per press and per channel: the layers drift against
      // each other, which is much of what makes a layered key sound alive.
      const channelRate = baseRate * (channel.pitch >= 0 ? (100 + channel.pitch) / 100 : 100 / (100 - channel.pitch))
      const rate = channel.jitter > 0 ? channelRate * (1 + (Math.random() * 2 - 1) * channel.jitter) : channelRate
      const detune = (options?.detune ?? 0) + Math.round(character.detuneUnits[id] * this.keyVariance * VARIANCE_DETUNE_CENTS)
      const pitched = rate * Math.pow(2, detune / 1200)
      const level = volumeGain(channel.volume) * gainScale
      for (let repeat = 0; repeat <= (echo?.count ?? 0); repeat += 1) {
        strikes.push({
          channel: id,
          sample,
          reverse,
          flip: character.flip[id],
          rate: pitched,
          gain: echo ? level * Math.pow(echo.decay, repeat) : level,
          delaySec: echo ? (echo.delayMs * repeat) / 1000 : 0,
        })
      }
    }
    return { pan, strikes }
  }

  setTypingSoundEnabled(enabled: boolean): void {
    this.enabled = enabled
    this.output.setEnabled(enabled)
  }

  setTypingSoundVariance(amount: number): void {
    this.keyVariance = Math.max(0, Math.min(0.5, amount))
  }

  setTypingSoundPitch(amount: number): void {
    this.pitch = Math.max(-100, Math.min(100, amount))
  }

  // Takes the -100..100 UI range; stored as -1..1 to multiply directly
  // against pan values. The sign selects the mode (negative = mode A,
  // positive = mode B) but the output uses its magnitude so the same
  // intensity is heard for +50 and -50 in the explicit-pan paths (such as
  // the escape menu's ring-burst sounds).
  setSpatialAmount(amount: number): void {
    this.spatialAmount = Math.max(-100, Math.min(100, amount)) / 100
  }

  // Lets callers (e.g. useEditorSectionMount) cheaply check whether mode B
  // is active before doing any work to compute a caret-position pan value
  // for TypingSoundPlayOptions.pan -- avoids that cost entirely when the
  // slider is neutral or in mode A.
  getSpatialAmount(): number {
    return this.spatialAmount
  }

  // An explicit pan from the caller (a caret position in mode B, or a sound
  // with a position of its own, such as the escape ring's cells) wins in
  // either mode, scaled by the slider's distance from centre. Without one,
  // mode A pans by the key's place on the keyboard and mode B does not pan.
  // Returns 0 (no panning at all) whenever the slider is neutral or
  // nothing gives a position.
  private resolveEffectivePan(physicalKeyCode: string | undefined, explicitPan: number | undefined): number {
    const magnitude = Math.abs(this.spatialAmount)
    if (magnitude === 0) return 0
    if (explicitPan !== undefined) {
      return Math.max(-1, Math.min(1, explicitPan)) * magnitude
    }
    if (this.spatialAmount < 0) {
      const keyboardPan = resolveKeyboardPanForCode(physicalKeyCode)
      return keyboardPan === 0 ? 0 : keyboardPan * magnitude
    }
    return 0
  }
}

/** The page's own, played by the browser. */
export const typingSoundManager = new TypingSoundManager(new WebKeystrokeOutput())
