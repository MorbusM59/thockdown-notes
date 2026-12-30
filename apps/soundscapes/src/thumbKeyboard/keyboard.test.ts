import { describe, expect, it } from 'vitest'
import { isCanonicalInternalText } from '@thockdown/notes/text/TextPolicy'
import { afterCharacter, characterAt, KEY_PAGES, pressShift, releaseShift, START_STATE, switchPage, type KeyboardState } from './keyboardKeys'
import { keyAt, layOutKeyboard, LINE_KEYS, type KeyboardLayout, type PlacedKey } from './keyboardLayout'
import touchCases from './keyTouchCases.json'
import { KEYBOARD_MEASURES, sanitizeKeyboardShape, type KeyboardShape } from './keyboardShape'

const DEFAULT = sanitizeKeyboardShape(null)

/** Every combination of each measure's ends and three values between. */
function* shapes(): Generator<KeyboardShape> {
  const values = (name: keyof KeyboardShape) => [0, 0.25, 0.5, 0.75, 1].map((share) => {
    const { min, max, fit } = KEYBOARD_MEASURES[name]
    return fit(min + (max - min) * share)
  })
  for (const pitch of values('pitch')) for (const lineGap of values('lineGap')) for (const bend of values('bend')) {
    for (const angle of values('angle')) for (const edgeGap of values('edgeGap')) yield { pitch, lineGap, bend, angle, edgeGap }
  }
}

/** The room between the edges of two keys; 0 or less where they touch. */
const between = (a: PlacedKey, b: PlacedKey) =>
  Math.max(Math.abs(a.x - b.x) - a.stretch - b.stretch, Math.abs(a.y - b.y)) - a.halfHeight - b.halfHeight

const isSound = ({ keys, height }: KeyboardLayout) =>
  keys.every((key, i) => key.x - key.stretch - key.halfHeight >= 0 && key.x + key.stretch + key.halfHeight <= 100 && key.y - key.halfHeight >= 0 && key.y + key.halfHeight <= height
    && keys.slice(i + 1).every((other) => between(key, other) > 0))

describe('the thumb keyboard', () => {
  it('has every key whole on the screen and none touching another, whatever the shape', () => {
    const unsound: KeyboardShape[] = []
    for (const shape of shapes()) if (!isSound(layOutKeyboard(shape))) unsound.push(shape)
    expect(unsound).toEqual([])
  })

  it('gives a touch on a key, its edges and corners included, to that key', () => {
    const layout = layOutKeyboard(DEFAULT)
    for (const key of layout.keys) {
      expect(keyAt(layout, key.x, key.y)).toBe(key)
      expect(keyAt(layout, key.x + key.stretch + key.halfHeight * 0.99, key.y)).toBe(key)
      expect(keyAt(layout, key.x, key.y - key.halfHeight * 0.99)).toBe(key)
      for (const [right, down] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        expect(keyAt(layout, key.x + right * 0.99 * (key.stretch + key.halfHeight), key.y + down * 0.99 * key.halfHeight)).toBe(key)
      }
    }
  })

  it('gives a touch between keys to one of them, and one far from all to none', () => {
    const layout = layOutKeyboard(DEFAULT)
    const [a, b] = layout.keys.filter(({ slot }) => slot.kind === 'letter' && slot.side === 'left')
    expect(keyAt(layout, a.x * 0.51 + b.x * 0.49, a.y * 0.51 + b.y * 0.49)).not.toBeNull()
    expect(keyAt(layout, 50, -30)).toBeNull()
  })

  it.each(touchCases.touches)('gives a touch to the key Android gives it to: $name', ({ x, y, key }) => {
    const keys = touchCases.keys.map((place): PlacedKey => ({ ...place, slot: { kind: 'space' } }))
    const found = keyAt({ keys, reach: touchCases.reach, height: 60 }, x, y)
    expect(found === null ? -1 : keys.indexOf(found)).toBe(key)
  })

  it('has a character for every letter key on every page, all of which a note can hold', () => {
    const characters = Object.values(KEY_PAGES).flatMap((page) => [page.plain, page.shifted]).map(({ left, right }) => {
      for (const side of [left, right]) expect(side.map((line) => line.length)).toEqual(LINE_KEYS)
      return [...left, ...right].join('')
    })
    for (const page of characters) {
      expect(new Set(page).size).toBe(28)
      expect(isCanonicalInternalText(page)).toBe(true)
    }
    expect([...'abcdefghijklmnopqrstuvwxyz'].every((letter) => characters[0].includes(letter))).toBe(true)
  })

  it('reads each half from left to right as it is seen', () => {
    const { keys } = layOutKeyboard({ ...DEFAULT, bend: 0 })
    for (const side of ['left', 'right'] as const) {
      const seen = keys.filter(({ slot }) => slot.kind === 'letter' && slot.side === side && slot.line === 0).sort((a, b) => a.x - b.x)
      expect(seen.map(({ slot }) => characterAt(START_STATE, slot)).join('')).toBe(side === 'left' ? 'qwert' : 'zuiop')
    }
  })

  it('shifts one character after a tap, all after two, and none after three', () => {
    const type = (state: KeyboardState) => afterCharacter(state, false)
    const once = pressShift(START_STATE)
    expect(once.shift).toBe('once')
    expect(type(once).shift).toBe('off')
    const locked = pressShift(once)
    expect(type(type(locked)).shift).toBe('locked')
    expect(pressShift(locked).shift).toBe('off')
  })

  it('shifts for as long as a thumb stays on Shift, and no longer', () => {
    let state = afterCharacter(pressShift(START_STATE), true)
    state = afterCharacter(state, true)
    expect(state.shift).toBe('held')
    expect(releaseShift(state).shift).toBe('off')
    expect(releaseShift(pressShift(START_STATE)).shift).toBe('once')
  })

  it('starts the other page without Shift', () => {
    expect(switchPage(pressShift(START_STATE))).toEqual({ page: 'symbols', shift: 'off' })
    expect(switchPage(switchPage(START_STATE))).toEqual(START_STATE)
  })

  it('reads any stored shape as one inside the measures', () => {
    expect(sanitizeKeyboardShape({ pitch: 99, bend: 'x', angle: 45 })).toEqual({ ...DEFAULT, pitch: 16, angle: 45 })
  })
})
