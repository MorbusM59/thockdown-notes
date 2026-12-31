import { activePreset, createPreset, editActivePreset, presetsOf, restoreFactoryPreset, selectPreset } from '@thockdown/interaction/presetList'
import { FACTORY_KEYSTROKE_SOUNDS, NEUTRAL_KEYSTROKE_SOUND } from '@thockdown/keystrokes/keystrokeSounds'
import { expect, it } from 'vitest'
import { KEYBOARD_KIND, keyboardPresetsFrom, sanitizeKeyboardPresets, type KeyboardPresets } from './keyboardPresets'

const NOTHING = { sounds: null, shape: null, slantedLetters: null, tapMarks: null, haptics: null }
const of = (list: KeyboardPresets, id: string) => presetsOf(KEYBOARD_KIND, list).find((preset) => preset.id === id)!
const reread = (list: KeyboardPresets) => sanitizeKeyboardPresets(JSON.parse(JSON.stringify(list)))

it('starts on the desktop\'s sounds, unedited', () => {
  const list = keyboardPresetsFrom(NOTHING)
  expect(list).toEqual({ activeId: 'vanilla', custom: [], factoryEdits: [] })
  expect(presetsOf(KEYBOARD_KIND, list).map(({ id, settings }) => [id, settings.sound])).toEqual(FACTORY_KEYSTROKE_SOUNDS.map(({ id, settings }) => [id, settings]))
  expect(sanitizeKeyboardPresets('nonsense')).toEqual(list)
})

it('loses nothing of a keyboard set before there were presets of it', () => {
  const own = { id: 'keys-1', name: 'Mine', icon: 'fa-cat', settings: NEUTRAL_KEYSTROKE_SOUND }
  const edited = { ...FACTORY_KEYSTROKE_SOUNDS[1], name: 'Steps', settings: { ...FACTORY_KEYSTROKE_SOUNDS[1].settings, volume: 0.3 } }
  const list = keyboardPresetsFrom({
    sounds: { activeId: 'keys-1', custom: [own], factoryEdits: [edited] },
    shape: { keySize: 6, bend: 0.5 },
    slantedLetters: false,
    tapMarks: { strength: 0.4, fadeSec: 3 },
    haptics: { feel: 'tick', strength: 0.25 },
  })
  expect(activePreset(KEYBOARD_KIND, list)).toMatchObject({ id: 'keys-1', name: 'Mine', icon: 'fa-cat', settings: { sound: NEUTRAL_KEYSTROKE_SOUND } })
  expect(of(list, 'footsteps')).toMatchObject({ name: 'Steps', settings: { sound: { volume: 0.3 } } })
  for (const { settings } of presetsOf(KEYBOARD_KIND, list)) {
    expect(settings).toMatchObject({ shape: { keySize: 6, bend: 0.5 }, slantedLetters: false, tapMarks: { strength: 0.4, fadeSec: 3 }, haptics: { feel: 'tick', strength: 0.25 } })
  }
  expect(reread(list)).toEqual(list)
  // Restored, one is as shipped, in every part.
  expect(of(restoreFactoryPreset(list, 'footsteps'), 'footsteps')).toEqual(KEYBOARD_KIND.factory[1])
})

it('keeps only the edited sounds as edits where the board was left as it ships', () => {
  const edited = { ...FACTORY_KEYSTROKE_SOUNDS[0], icon: 'fa-cat' }
  expect(keyboardPresetsFrom({ ...NOTHING, sounds: { activeId: 'needles', custom: [], factoryEdits: [edited] } })).toMatchObject({ activeId: 'needles', factoryEdits: [{ id: 'vanilla', icon: 'fa-cat' }] })
})

it('gives each preset a board of its own', () => {
  const start = keyboardPresetsFrom(NOTHING)
  const { settings } = activePreset(KEYBOARD_KIND, start)
  const bent = editActivePreset(KEYBOARD_KIND, createPreset(KEYBOARD_KIND, start, 'own')!, { ...settings, shape: { ...settings.shape, bend: 1 } })
  expect(of(bent, 'own')).toMatchObject({ name: 'Keyboard A', settings: { shape: { bend: 1 } } })
  // A part that was not touched is the same object: a slid shape does not set the sound again.
  expect(of(bent, 'own').settings.sound).toBe(settings.sound)
  expect(activePreset(KEYBOARD_KIND, selectPreset(KEYBOARD_KIND, bent, 'vanilla')).settings.shape.bend).toBe(0)
  expect(reread(bent)).toEqual(bent)
})
