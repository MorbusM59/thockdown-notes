/**
 * THE KEYBOARD PRESETS: everything the thumb keyboard is set to, as one named
 * set (packages/interaction/presetList.ts). The factory ones are the desktop's
 * keystroke sounds, each on the keyboard as it ships. Whether the keys are
 * muted is a choice beside the presets, as on the desktop.
 */
import { emptyPresetList, presetsOf, sanitizePresetList, type Preset, type PresetKind, type PresetList } from '@thockdown/interaction/presetList'
import { FACTORY_KEYSTROKE_SOUNDS, KEYSTROKE_SOUND_KIND, NEUTRAL_KEYSTROKE_SOUND, sanitizeKeystrokeSoundPreferences, type KeystrokeSoundSettings } from '@thockdown/keystrokes/keystrokeSounds'
import { sanitizeHaptics, type HapticSettings } from '../haptics'
import { sanitizeKeyboardShape, type KeyboardShape } from './keyboardShape'
import { sanitizeKeyBar, type KeyBar } from './keyBar'
import { sanitizeTapMarks, type TapMarkSettings } from './tapMarks'

/** Never changed in place: a part that did not change stays the same object, which is what its readers go by. */
export interface KeyboardSettings {
  sound: KeystrokeSoundSettings
  shape: KeyboardShape
  /** Whether the letters turn with their keys. */
  slantedLetters: boolean
  keyBar: KeyBar
  /** How a landed thumb is marked. */
  tapMarks: TapMarkSettings
  haptics: HapticSettings
}

type Board = Omit<KeyboardSettings, 'sound'>

const sanitizeBoard = ({ shape, slantedLetters, keyBar, tapMarks, haptics }: Partial<Record<keyof Board, unknown>>): Board => ({
  shape: sanitizeKeyboardShape(shape),
  slantedLetters: slantedLetters !== false,
  keyBar: sanitizeKeyBar(keyBar),
  tapMarks: sanitizeTapMarks(tapMarks),
  haptics: sanitizeHaptics(haptics),
})

const SHIPPED_BOARD = sanitizeBoard({})

/** A sound's preset as a keyboard's, on `board`. */
const onBoard = (board: Board) => ({ settings: sound, ...preset }: Preset<KeystrokeSoundSettings>): Preset<KeyboardSettings> => ({ ...preset, settings: { sound, ...board } })

export const KEYBOARD_KIND: PresetKind<KeyboardSettings> = {
  factory: FACTORY_KEYSTROKE_SOUNDS.map(onBoard(SHIPPED_BOARD)),
  defaultId: KEYSTROKE_SOUND_KIND.defaultId,
  noun: 'Keyboard',
  maxCustom: 100,
  clone: (settings) => ({ ...settings }),
  sanitizeSettings: (value) => {
    const stored = (typeof value === 'object' && value !== null ? value : {}) as Partial<Record<keyof KeyboardSettings, unknown>>
    return { sound: KEYSTROKE_SOUND_KIND.sanitizeSettings(stored.sound), ...sanitizeBoard(stored) }
  },
}

export type KeyboardPresets = PresetList<KeyboardSettings>

/** What the bar's reset writes into the active preset: every channel off, the keyboard as it ships. */
export const NEUTRAL_KEYBOARD: KeyboardSettings = { sound: NEUTRAL_KEYSTROKE_SOUND, ...SHIPPED_BOARD }

export const sanitizeKeyboardPresets = (stored: unknown): KeyboardPresets => sanitizePresetList(KEYBOARD_KIND, stored)

/** What was stored while the sounds alone were presets, each part by itself; null where nothing was. */
export type KeyboardPartsBefore = Record<'sounds' | Exclude<keyof Board, 'keyBar'>, unknown>

/**
 * The presets of a reader who set the keyboard while it had one shape and one
 * feel under every sound: each sound keeps the board they had made, so going
 * from one to another moves no key, as before.
 */
export function keyboardPresetsFrom({ sounds: storedSounds, ...storedBoard }: KeyboardPartsBefore): KeyboardPresets {
  const sounds = sanitizeKeystrokeSoundPreferences(storedSounds)
  const board = sanitizeBoard(storedBoard)
  const asShipped = JSON.stringify(board) === JSON.stringify(SHIPPED_BOARD)
  const factory = asShipped ? sounds.factoryEdits : presetsOf(KEYSTROKE_SOUND_KIND, { ...sounds, custom: [] })
  return { ...emptyPresetList(KEYBOARD_KIND), activeId: sounds.activeId, custom: sounds.custom.map(onBoard(board)), factoryEdits: factory.map(onBoard(board)) }
}
