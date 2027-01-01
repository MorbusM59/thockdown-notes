import { describe, expect, it } from 'vitest'
import { isCanonicalInternalText } from '@thockdown/notes/text/TextPolicy'
import { AS_TYPED } from '../typedLetter'
import { ACCENTS, amendmentFor, charactersAt, faceOf, KEY_PAGES, sanitizePickedAccents } from './keyboardKeys'
import { DRAG_START_PX, followDrag, stepLength } from './keyDrag'
import { keyAt, layOutKeyboard, nearestKey, LINE_KEYS, type KeyboardLayout, type PlacedKey } from './keyboardLayout'
import { sanitizeTapMarks } from './tapMarks'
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
    for (const change of [{ keySize: keySize.min }, { keySize: keySize.max }, { letterSize: 0.8 }, { radius: 20 }, { touch: touch.min }, { touch: 0.5 }]) expect(places({ ...DEFAULT, ...change })).toEqual(places(DEFAULT))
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

  it('takes a touch as near its middle as is asked for', () => {
    const { keys } = layOutKeyboard({ ...DEFAULT, touch: 0.5 })
    const whole = layOutKeyboard(DEFAULT).keys
    keys.forEach((key, i) => {
      expect(key.touch).toBeCloseTo(whole[i].touch * 0.5)
      expect(keyAt(keys, key.x, key.y)).toBe(key)
      expect(keyAt(keys, key.x, key.y + key.touch * 0.99)).toBe(key)
      expect(keyAt(keys, key.x, key.y + key.touch * 1.01)).toBeNull()
    })
  })

  it('names the key a miss came nearest to', () => {
    const { keys } = layOutKeyboard({ ...DEFAULT, touch: 0.4 })
    for (const key of keys.filter(({ slot }) => slot.kind === 'letter')) {
      const [x, y] = [key.x, key.y + key.touch * 1.2]
      expect(keyAt(keys, x, y)).toBeNull()
      expect(nearestKey(keys, x, y)).toBe(key)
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

  it.each(touchCases.touches)('gives a touch to the key Android gives it to: $name', ({ x, y, key }) => {
    const found = keyAt(touchCases.keys, x, y)
    expect(found === null ? -1 : touchCases.keys.findIndex((one) => one === found)).toBe(key)
  })

  it('has a character for every letter key on every page, all of which a note can hold', () => {
    const characters = Object.values(KEY_PAGES).flatMap((page) => [page.tap, page.up]).map(({ left, right }) => {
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
      expect(seen.map(({ slot }) => charactersAt('letters', slot)?.tap).join('')).toBe(side === 'left' ? 'qwert' : 'zuiop')
    }
  })

  it('shows letters as their capitals, and a second character beside any other', () => {
    expect(faceOf({ tap: 'a', up: 'A' })).toEqual({ main: 'A', second: null })
    expect(faceOf({ tap: 'ß', up: 'ẞ' })).toEqual({ main: 'ß', second: null })
    expect(faceOf({ tap: '1', up: '+' })).toEqual({ main: '1', second: '+' })
    expect(faceOf({ tap: ',', up: ';' })).toEqual({ main: ',', second: ';' })
  })

  it('makes of a letter what the slide on its key means', () => {
    const a = { tap: 'a', up: 'A' }
    const slide = (direction: 'up' | 'down' | 'center' | 'side', step = 0) => ({ direction, step })
    expect(amendmentFor(a, null, {})).toBe(AS_TYPED)
    expect(amendmentFor(a, slide('up'), {})).toEqual({ kind: 'become', text: 'A' })
    expect(amendmentFor(a, slide('down'), {})).toEqual({ kind: 'become', text: 'ä' })
    expect(amendmentFor(a, slide('down'), { a: 'à' })).toEqual({ kind: 'become', text: 'à' })
    expect(amendmentFor(a, slide('center', 1), {})).toEqual({ kind: 'become', text: 'à' })
    expect(amendmentFor(a, slide('center', 99), {})).toEqual({ kind: 'become', text: 'å' })
    expect(amendmentFor(a, slide('side'), {})).toEqual({ kind: 'capitalize earlier', among: 'aäàáâå' })
    expect(amendmentFor({ tap: 's', up: 'S' }, slide('side'), {})).toEqual({ kind: 'capitalize earlier', among: 'sśš' })
    for (const direction of ['down', 'center'] as const) expect(amendmentFor({ tap: 'k', up: 'K' }, slide(direction), {})).toBe(AS_TYPED)
    for (const direction of ['down', 'center', 'side'] as const) expect(amendmentFor({ tap: '1', up: '+' }, slide(direction), {})).toBe(AS_TYPED)
    expect(amendmentFor({ tap: '1', up: '+' }, slide('up'), {})).toEqual({ kind: 'become', text: '+' })
  })

  it('offers only letters a note can hold, and keeps only picks that are on offer', () => {
    expect(isCanonicalInternalText(Object.values(ACCENTS).join(''))).toBe(true)
    expect(sanitizePickedAccents({ a: 'à', o: 'x', constructor: 'a', e: 1, u: '' })).toEqual({ a: 'à' })
    expect(sanitizePickedAccents('a')).toEqual({})
    expect(sanitizeTapMarks({ strength: 9, fadeSec: 'x' })).toEqual({ strength: 1, fadeSec: 1.5 })
  })

  it('reads any stored shape as one inside the measures', () => {
    expect(sanitizeKeyboardShape({ pitch: 99, keySize: 99, bend: 'x', angle: 45 })).toEqual({ ...DEFAULT, pitch: 12, keySize: 12, angle: 45 })
    expect([undefined, null, 'x', 0, 7.4, 99].map((radius) => sanitizeKeyboardShape({ radius }).radius)).toEqual([null, null, null, 0, 7, 24])
  })
})

describe('a slide on a key', () => {
  const on = (side: 'left' | 'right', turn: number) => ({ slot: { kind: 'letter', side, line: 0, place: 0 } as const, turn: side === 'left' ? turn : -turn })
  const direction = (key: ReturnType<typeof on>, dx: number, dy: number) => followDrag(null, key, dx, dy)?.direction

  it('goes by the line at a slope of 0, where up is up', () => {
    expect([[0, -30], [0, 30], [30, 0], [-30, 0]].map(([dx, dy]) => direction(on('left', 0), dx, dy))).toEqual(['up', 'down', 'center', 'side'])
    expect([[0, -30], [0, 30], [-30, 0], [30, 0]].map(([dx, dy]) => direction(on('right', 0), dx, dy))).toEqual(['up', 'down', 'center', 'side'])
  })

  it.each([-131, -90, -52, 0, 30, 52, 90, 131])('has four ways a quarter apart at a slope of %i, up never pointing down nor the middle outwards', (slope) => {
    for (const side of ['left', 'right'] as const) {
      const seen = new Map<string, { x: number; y: number }[]>()
      for (let degrees = 0.5; degrees < 360; degrees += 1) {
        const [x, y] = [Math.cos(degrees * Math.PI / 180), Math.sin(degrees * Math.PI / 180)]
        const way = direction(on(side, slope), 30 * x, 30 * y) ?? 'none'
        seen.set(way, [...seen.get(way) ?? [], { x, y }])
      }
      expect([...seen.keys()].sort()).toEqual(['center', 'down', 'side', 'up'])
      for (const points of seen.values()) expect(points).toHaveLength(90)
      const sum = (way: string, axis: 'x' | 'y') => (seen.get(way) ?? []).reduce((total, point) => total + point[axis], 0)
      expect(sum('up', 'y')).toBeLessThan(1)
      expect(sum('center', 'x') * (side === 'left' ? 1 : -1)).toBeGreaterThan(-1)
    }
  })

  it('means nothing until the thumb has gone some way, and nothing again once it is back', () => {
    const key = on('left', 0)
    expect(followDrag(null, key, 0, -DRAG_START_PX + 1)).toBeNull()
    const up = followDrag(null, key, 0, -DRAG_START_PX)
    expect(up).toEqual({ direction: 'up', step: 0 })
    // It stays what it became, whichever way the thumb wanders on.
    expect(followDrag(up, key, 40, -12)).toBe(up)
    expect(followDrag(up, key, 0, -200)).toBe(up)
    expect(followDrag(up, key, 0, -5)).toBeNull()
    expect(followDrag(up, key, 0, 30)?.direction).toBe('down')
  })

  it('counts steps to the middle, and holds one while the thumb trembles at its end', () => {
    const key = on('right', 0)
    let drag = followDrag(null, key, -20, 0, 20)
    expect(drag?.step).toBe(0)
    drag = followDrag(drag, key, -40, 0, 20)
    expect(drag?.step).toBe(0)
    drag = followDrag(drag, key, -44, 0, 20)
    expect(drag?.step).toBe(1)
    drag = followDrag(drag, key, -36, 0, 20)
    expect(drag?.step).toBe(1)
    expect(followDrag(drag, key, -30, 0, 20)?.step).toBe(0)
  })

  it('leaves room on the screen for every accent at the shape it has at first', () => {
    const [width, { keys, height }] = [360, layOutKeyboard(DEFAULT)]
    for (const key of keys) {
      const accents = ACCENTS[charactersAt('letters', key.slot)?.tap ?? ''] ?? ''
      if (accents === '') continue
      const below = (height - key.y) * width / 100 - 0.02 * width
      const step = stepLength(key, accents.length, below)
      expect(step).toBeGreaterThanOrEqual(12)
      const furthest = (DRAG_START_PX + (accents.length - 1 + 0.2) * step) * Math.sin(Math.abs(key.turn) * Math.PI / 180)
      expect(furthest).toBeLessThan(below)
    }
  })
})
