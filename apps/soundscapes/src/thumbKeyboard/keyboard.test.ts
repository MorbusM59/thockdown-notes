import { describe, expect, it } from 'vitest'
import { isCanonicalInternalText } from '@thockdown/notes/text/TextPolicy'
import { afterCharacter, characterAt, KEY_PAGES, pressShift, releaseShift, START_STATE, switchPage, type KeyboardState } from './keyboardKeys'
import { keyAt, layOutKeyboard, LINE_KEYS, type KeyboardLayout, type PlacedKey } from './keyboardLayout'
import touchCases from './keyTouchCases.json'
import { KEYBOARD_MEASURES, sanitizeKeyboardShape, type KeyboardShape } from './keyboardShape'

const DEFAULT = sanitizeKeyboardShape(null)

/** Every combination of the ends and the middles of what places the keys, and of nine slopes. */
function* shapes(): Generator<KeyboardShape> {
  const values = (name: keyof KeyboardShape, count: number) => Array.from({ length: count }, (_, i) => {
    const { min, max, fit } = KEYBOARD_MEASURES[name]
    return fit(min + ((max - min) * i) / (count - 1))
  })
  for (const pitch of values('pitch', 3)) for (const lineGap of values('lineGap', 3)) for (const shift of values('shift', 3)) {
    for (const bend of values('bend', 4)) for (const angle of values('angle', 9)) for (const edgeGap of values('edgeGap', 3)) yield { ...DEFAULT, pitch, lineGap, shift, bend, angle, edgeGap }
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

/** How far apart the middles of two keys are, a wide key's being a line. */
const between = (a: PlacedKey, b: PlacedKey) => Math.hypot(Math.max(0, Math.abs(a.x - b.x) - a.stretch - b.stretch), a.y - b.y)

const isSound = ({ keys, height }: KeyboardLayout) => {
  const { touch } = keys[0]
  return touch > 0.5 && height < 115
    && keys.every((key, i) => key.x - key.stretch >= DEFAULT_EDGE && key.x + key.stretch <= 100 - DEFAULT_EDGE && key.y - touch >= 0 && key.y + touch <= height
      && keys.slice(i + 1).every((other) => between(key, other) >= 2 * touch - 1e-6))
}
const DEFAULT_EDGE = KEYBOARD_MEASURES.edgeGap.min - 1e-6
/** A key's place, from the board's lower edge, which is where the keyboard stands. */
const places = (shape: KeyboardShape) => {
  const { keys, height } = layOutKeyboard(shape)
  return keys.map(({ x, y, turn, stretch }) => [x, y - height, turn, stretch].map((value) => Math.round(value * 1e6) / 1e6 + 0))
}
const leftLetter = (shape: KeyboardShape, line: number, place: number) => {
  const found = layOutKeyboard(shape).keys.find(({ slot }) => slot.kind === 'letter' && slot.side === 'left' && slot.line === line && slot.place === place)
  if (!found) throw new Error('no such letter')
  return found
}

describe('the thumb keyboard', () => {
  it('has every key on the screen and no two circles across each other, whatever the shape', () => {
    const unsound: KeyboardShape[] = []
    for (const shape of shapes()) if (!isSound(layOutKeyboard(shape))) unsound.push(shape)
    expect(unsound).toEqual([])
  }, 60_000)

  it('has no two keys drawn across each other at first', () => {
    const boxes = layOutKeyboard(DEFAULT).keys.map((key) => corners(key))
    expect(boxes.every((own, i) => boxes.slice(i + 1).every((other) => splits(own, other) || splits(other, own)))).toBe(true)
  })

  it('moves no key for how large it is drawn or how near a touch must be', () => {
    const { keySize, touch } = KEYBOARD_MEASURES
    for (const change of [{ keySize: keySize.min }, { keySize: keySize.max }, { touch: touch.min }, { touch: 0.5 }]) expect(places({ ...DEFAULT, ...change })).toEqual(places(DEFAULT))
  })

  it('shifts the lines by none to a whole key', () => {
    const flat = { ...DEFAULT, angle: 0, bend: 0 }
    const across = (shift: number) => [leftLetter({ ...flat, shift }, 0, 0), leftLetter({ ...flat, shift }, 0, 1), leftLetter({ ...flat, shift }, 1, 0), leftLetter({ ...flat, shift }, 1, 1), leftLetter({ ...flat, shift }, 2, 0)].map(({ x }) => x)
    const [q, , a, , y] = across(0)
    expect(a).toBeCloseTo(q)
    expect(y).toBeCloseTo(q)
    const [, w, aBelowW, s, yBelowS] = across(1)
    expect(aBelowW).toBeCloseTo(w)
    expect(yBelowS).toBeCloseTo(s)
  })

  it('gives way with the gap alone where the keys of a line have no room', () => {
    const flat = { ...DEFAULT, angle: 0, bend: 0, pitch: 16 }
    const lines = leftLetter(flat, 1, 0).y - leftLetter(flat, 0, 0).y
    expect(lines).toBeCloseTo(DEFAULT.lineGap)
    expect(leftLetter(flat, 0, 1).x - leftLetter(flat, 0, 0).x).toBeLessThan(10)
  })

  it('takes a touch as near its middle as is asked for, a tool always', () => {
    const { keys } = layOutKeyboard({ ...DEFAULT, touch: 0.5 })
    const whole = layOutKeyboard(DEFAULT).keys
    keys.forEach((key, i) => {
      expect(key.touch).toBeCloseTo(whole[i].touch * (key.slot.kind === 'tool' ? 1 : 0.5))
      expect(keyAt(keys, key.x, key.y)).toBe(key)
      expect(keyAt(keys, key.x, key.y + key.touch * 0.99)).toBe(key)
      expect(keyAt(keys, key.x, key.y + key.touch * 1.01)).toBeNull()
    })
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

  it.each(touchCases.touches)('gives a touch to the key Android gives it to: $name', ({ x, y, key }) => {
    const found = keyAt(touchCases.keys, x, y)
    expect(found === null ? -1 : touchCases.keys.findIndex((one) => one === found)).toBe(key)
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
