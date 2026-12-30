/**
 * WHERE THE KEYS OF THE THUMB KEYBOARD STAND, from its shape alone.
 *
 * Each thumb has a half: three lines running from its side of the screen down
 * to the middle, the keys of a line `pitch` apart and each line starting half
 * a pitch further down than the one outside it. The right half mirrors the
 * left. Below the letters stand the space key, in the middle, and two keys in
 * each corner; the tools stand between the halves, at the top.
 *
 * Lengths are percent of the keyboard's width, x to the right and y down. A
 * key is known by its slot: what it types is keyboardKeys.ts's. It is a square,
 * or a box where it is stretched; its size is its own, and a touch goes by the
 * distance to its edge, so keys of different sizes need nothing more.
 */
import type { KeyboardShape } from './keyboardShape'

export type Side = 'left' | 'right'

/** `line` counts from the outermost (0 to 2), `place` from the screen's side; the innermost line has one key less. */
export type KeySlot =
  | { kind: 'letter'; side: Side; line: number; place: number }
  | { kind: 'corner'; side: Side; place: 'side' | 'bottom' }
  | { kind: 'space' }
  | { kind: 'tool'; index: number }

export interface PlacedKey {
  readonly slot: KeySlot
  readonly x: number
  readonly y: number
  readonly halfHeight: number
  /** How much further than that a key wider than it is high goes to either side. */
  readonly stretch: number
}

export interface KeyboardLayout {
  readonly keys: readonly PlacedKey[]
  readonly height: number
  /** How far beyond its edge a key still takes a touch. */
  readonly reach: number
}

export const LINE_KEYS: readonly number[] = [5, 5, 4]
export const TOOL_COUNT = 4

/** What a key takes of the way to its nearest neighbor, from its middle: a little less than half, which would touch. */
const EDGE_SHARE = 0.43
/** And what it takes of the largest size at which two keys would touch. */
const SIZE_SHARE = 0.9

interface Point { x: number; y: number }
interface Letter extends Point { line: number; place: number }

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
/** From a point to the middle line of a key `stretch` long on both sides of `key`. */
const distanceToKey = (point: Point, key: Point, stretch: number) => Math.hypot(Math.max(0, Math.abs(point.x - key.x) - stretch), point.y - key.y)
/** How far a point is beyond the edge of a key; 0 on it. */
const beyondEdge = (point: Point, key: PlacedKey) =>
  Math.hypot(Math.max(0, Math.abs(point.x - key.x) - key.stretch - key.halfHeight), Math.max(0, Math.abs(point.y - key.y) - key.halfHeight))
const mirrored = ({ x, y }: Point): Point => ({ x: 100 - x, y })
const smallest = (values: readonly number[]) => values.reduce((least, value) => Math.min(least, value), Infinity)

function nearestDistance(points: readonly Point[]): number {
  return smallest(points.flatMap((a, i) => points.slice(i + 1).map((b) => distance(a, b))))
}

/** The left half's letters at `scale` of the size asked for, the lowest at y = 0. */
function letterHalf(shape: KeyboardShape, scale: number): Letter[] {
  const pitch = shape.pitch * scale
  const lineGap = shape.lineGap * scale
  const turn = (shape.angle * Math.PI) / 180
  // Down along the lines, and across them towards the corner.
  const down = { x: Math.cos(turn), y: Math.sin(turn) }
  const across = { x: -Math.sin(turn), y: Math.cos(turn) }
  const letters = LINE_KEYS.flatMap((keys, line) => Array.from({ length: keys }, (_, place) => {
    // Counted from the middle of the three lines, about which they bend.
    let along = (place + line / 2 - 2.25) * pitch
    let off = (line - 1) * lineGap
    if (Math.abs(shape.bend) > 0.001) {
      const radius = 50 / shape.bend
      const own = radius - off
      const angle = along / own
      along = own * Math.sin(angle)
      off = radius - own * Math.cos(angle)
    }
    return { line, place, x: along * down.x + off * across.x, y: along * down.y + off * across.y }
  }))
  // The screen's edge cuts no key, whatever gap is asked for.
  const edge = Math.max(shape.edgeGap, nearestDistance(letters) * EDGE_SHARE + 0.5)
  const left = edge - smallest(letters.map(({ x }) => x))
  const lowest = -smallest(letters.map(({ y }) => -y))
  return letters.map((letter) => ({ ...letter, x: letter.x + left, y: letter.y - lowest }))
}

/** The half at the size asked for, or the largest below it at which the two halves stay a key's distance apart. */
function fittingHalf(shape: KeyboardShape): Letter[] {
  const fits = (half: readonly Letter[]) => {
    const nearest = nearestDistance(half)
    return half.every((a) => half.every((b) => distance(a, mirrored(b)) >= nearest))
  }
  let best = letterHalf(shape, 1)
  if (fits(best)) return best
  let fitting = 0.3
  let tooLarge = 1
  best = letterHalf(shape, fitting)
  for (let step = 0; step < 16; step += 1) {
    const scale = (fitting + tooLarge) / 2
    const half = letterHalf(shape, scale)
    if (fits(half)) {
      fitting = scale
      best = half
    } else tooLarge = scale
  }
  return best
}

/** Moves in steps of a tenth, up from `from`, until `clear`. */
function raisedUntil(from: number, clear: (y: number) => boolean): number {
  let y = from
  while (!clear(y)) y -= 0.1
  return y
}

/** The largest half height at which no two keys would overlap. */
function touchingSize(keys: readonly { x: number; y: number; stretch: number }[]): number {
  return smallest(keys.flatMap((a, i) => keys.slice(i + 1).map((b) => Math.max(Math.abs(a.x - b.x) - a.stretch - b.stretch, Math.abs(a.y - b.y)) / 2)))
}

export function layOutKeyboard(shape: KeyboardShape): KeyboardLayout {
  const half = fittingHalf(shape)
  const nearest = nearestDistance(half)

  // The space key stands on the bottom row, y = 0 for now, and the letters above it.
  const space = { x: 50, y: 0 }
  const stretch = nearest * 0.75
  const lift = raisedUntil(0, (y) => half.every((key) => distanceToKey({ x: key.x, y: key.y + y }, space, stretch) >= nearest))
  const left = half.map((key) => ({ ...key, y: key.y + lift }))

  // The corner's two, one up the side and one along the bottom, as far from everything as they can be.
  const edge = smallest(left.map(({ x }) => x))
  let clearance = 0
  let corner: Record<'side' | 'bottom', Point> = { side: { x: edge, y: -nearest }, bottom: { x: edge + nearest, y: 0 } }
  for (let reach = nearest * 0.6; reach < nearest * 2.2; reach += 0.1) {
    const tried = { side: { x: edge, y: -reach }, bottom: { x: edge + reach, y: 0 } }
    const room = smallest([distance(tried.side, tried.bottom), distanceToKey(tried.bottom, space, stretch), ...left.flatMap((key) => [distance(key, tried.side), distance(key, tried.bottom)])])
    if (room > clearance) {
      clearance = room
      corner = tried
    }
  }

  // The tools in a row as low as the halves let them, and no lower than the topmost key.
  const highest = smallest(left.map(({ y }) => y))
  const toolX = (index: number) => 50 + (index - (TOOL_COUNT - 1) / 2) * nearest
  const toolY = raisedUntil(highest, (y) => left.every((key) => Array.from({ length: TOOL_COUNT }, (_, index) => distance(key, { x: toolX(index), y })).every((room) => room >= nearest)))

  const place = (slot: KeySlot, { x, y }: Point, wide = 0) => ({ slot, x, y, stretch: wide })
  const placed = [
    ...left.flatMap((key) => [
      place({ kind: 'letter', side: 'left', line: key.line, place: key.place }, key),
      place({ kind: 'letter', side: 'right', line: key.line, place: key.place }, mirrored(key)),
    ]),
    ...(['side', 'bottom'] as const).flatMap((at) => [
      place({ kind: 'corner', side: 'left', place: at }, corner[at]),
      place({ kind: 'corner', side: 'right', place: at }, mirrored(corner[at])),
    ]),
    place({ kind: 'space' }, space, stretch),
    ...Array.from({ length: TOOL_COUNT }, (_, index) => place({ kind: 'tool', index }, { x: toolX(index), y: toolY })),
  ]

  const halfHeight = touchingSize(placed) * SIZE_SHARE
  const foot = Math.max(edge, halfHeight + 1)
  const height = foot - Math.min(highest, toolY) + halfHeight + 1.5
  return {
    height,
    reach: nearest - halfHeight,
    keys: placed.map((key) => ({ ...key, y: key.y + height - foot, halfHeight })),
  }
}

/** The key whose edge is nearest to a touch: there is no dead ground between keys, and none is hit from far off. */
export function keyAt({ keys, reach }: KeyboardLayout, x: number, y: number): PlacedKey | null {
  let found: PlacedKey | null = null
  let nearest = reach
  for (const key of keys) {
    const off = beyondEdge({ x, y }, key)
    if (off < nearest) {
      nearest = off
      found = key
    }
  }
  return found
}
