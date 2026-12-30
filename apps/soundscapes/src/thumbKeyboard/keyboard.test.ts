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

type Corner = readonly [number, number]
const corners = ({ x, y, halfHeight, stretch, turn }: PlacedKey, share = 1): Corner[] => {
  const [cos, sin] = [Math.cos(turn * Math.PI / 180), Math.sin(turn * Math.PI / 180)]
  return ([[1, 1], [1, -1], [-1, -1], [-1, 1]] as const).map(([right, down]) => {
    const [along, across] = [right * share * (stretch + halfHeight), down * share * halfHeight]
    return [x + along * cos - across * sin, y + along * sin + across * cos]
  })
}
/** Whether a line along a side of `a` keeps `b` apart from it. */
const splits = (a: Corner[], b: Corner[]) => a.some(([x, y], i) => {
  const [[nextX, nextY], opposite] = [a[(i + 1) % 4], a[(i + 2) % 4]]
  const side = ([px, py]: Corner) => (nextX - x) * (py - y) - (nextY - y) * (px - x)
  return b.every((corner) => side(corner) * side(opposite) < 0)
})

const isSound = ({ keys, height }: KeyboardLayout) => {
  const boxes = keys.map((key) => corners(key))
  return boxes.every((own, i) => own.every(([x, y]) => x >= 0 && x <= 100 && y >= 0 && y <= height)
    && boxes.slice(i + 1).every((other) => splits(own, other) || splits(other, own)))
}

describe('the thumb keyboard', () => {
  it('has every key whole on the screen and none touching another, whatever the shape', () => {
    const unsound: KeyboardShape[] = []
    for (const shape of shapes()) if (!isSound(layOutKeyboard(shape))) unsound.push(shape)
    expect(unsound).toEqual([])
  }, 60_000)

  it('gives a touch on a key, its edges and corners included, to that key', () => {
    const layout = layOutKeyboard(DEFAULT)
    for (const key of layout.keys) {
      expect(keyAt(layout, key.x, key.y)).toBe(key)
      for (const [x, y] of corners(key, 0.99)) expect(keyAt(layout, x, y)).toBe(key)
    }
  })

  it('turns each letter to run along its line, the right half mirrored', () => {
    for (const bend of [-0.5, 0, 0.6]) {
      const { keys } = layOutKeyboard({ ...DEFAULT, bend })
      const line = (side: 'left' | 'right') => keys.filter(({ slot }) => slot.kind === 'letter' && slot.side === side && slot.line === 1)
      const left = line('left')
      for (let i = 1; i < left.length - 1; i += 1) {
        const [before, after] = [left[i - 1], left[i + 1]]
        expect(left[i].turn).toBeCloseTo(Math.atan2(after.y - before.y, after.x - before.x) * 180 / Math.PI, 5)
      }
      expect(line('right').map(({ turn }) => turn)).toEqual(left.map(({ turn }) => -turn))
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
