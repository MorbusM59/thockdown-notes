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
 * or a box where it is stretched, and a letter's is turned to run along its
 * line. Its size is its own, and a touch goes by the distance to its edge, so
 * keys of different sizes need nothing more.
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
  /** Clockwise, in degrees, about its middle. */
  readonly turn: number
}

export interface KeyboardLayout {
  readonly keys: readonly PlacedKey[]
  readonly height: number
  /** How far beyond its edge a key still takes a touch. */
  readonly reach: number
}

export const LINE_KEYS: readonly number[] = [5, 5, 4]
export const TOOL_COUNT = 4

/** What a key takes of the largest size at which it would touch another. */
const SIZE_SHARE = 0.9
/** What is left free between a key and the board's edge. */
const EDGE_ROOM = 0.4

interface Point { x: number; y: number }
/** A key's place without its size; `along` and `down` are the directions of its sides. */
interface Box extends Point { stretch: number; turn: number; along: Point; down: Point }
interface Letter extends Box { line: number; place: number }

const ACROSS: Point = { x: 1, y: 0 }
const DOWN: Point = { x: 0, y: 1 }

const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
const smallest = (values: readonly number[]) => values.reduce((least, value) => Math.min(least, value), Infinity)

function box({ x, y }: Point, stretch = 0, turn = 0): Box {
  const angle = (turn * Math.PI) / 180
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
  return { x, y, stretch, turn, along: { x: cos, y: sin }, down: { x: -sin, y: cos } }
}
const mirrored = (key: Box): Box => box({ x: 100 - key.x, y: key.y }, key.stretch, -key.turn)
const raised = <B extends Box>(key: B, y: number): B => ({ ...key, y: key.y + y })

/** How far a key `size` from middle to edge reaches in the direction `axis`. */
const extent = (key: Box, size: number, axis: Point) => (key.stretch + size) * Math.abs(dot(key.along, axis)) + size * Math.abs(dot(key.down, axis))

/** The largest size at which `a` and `b` would not overlap: two boxes are apart where they are along a side of one of them. */
function room(a: Box, b: Box): number {
  const [x, y] = [a.x - b.x, a.y - b.y]
  let largest = -Infinity
  for (const axis of [a.along, a.down, b.along, b.down]) {
    const [alongA, alongB] = [Math.abs(dot(a.along, axis)), Math.abs(dot(b.along, axis))]
    const free = Math.abs(x * axis.x + y * axis.y) - a.stretch * alongA - b.stretch * alongB
    largest = Math.max(largest, free / (alongA + alongB + Math.abs(dot(a.down, axis)) + Math.abs(dot(b.down, axis))))
  }
  return largest
}

/** The smallest of `measure` over all pairs. */
const nearestPair = (keys: readonly Box[], measure: (a: Box, b: Box) => number) =>
  smallest(keys.flatMap((a, i) => keys.slice(i + 1).map((b) => measure(a, b))))

/** The left half's letters, and the size at which two of them would touch. */
interface Half { letters: Letter[]; size: number }

/** The half at `scale` of the size asked for, its lowest letter at y = 0. */
function letterHalf(shape: KeyboardShape, scale: number): Half {
  const pitch = shape.pitch * scale
  const lineGap = shape.lineGap * scale
  // Down along the lines, and across them towards the corner.
  const { along: down, down: across } = box({ x: 0, y: 0 }, 0, shape.angle)
  const letters = LINE_KEYS.flatMap((keys, line) => Array.from({ length: keys }, (_, place): Letter => {
    // Counted from the middle of the three lines, about which they bend.
    let along = (place + line / 2 - 2.25) * pitch
    let off = (line - 1) * lineGap
    let turn = shape.angle
    if (Math.abs(shape.bend) > 0.001) {
      const radius = 50 / shape.bend
      const own = radius - off
      const angle = along / own
      along = own * Math.sin(angle)
      off = radius - own * Math.cos(angle)
      turn += (angle * 180) / Math.PI
    }
    return { line, place, ...box({ x: along * down.x + off * across.x, y: along * down.y + off * across.y }, 0, turn) }
  }))
  const size = nearestPair(letters, room)
  // The screen's edge cuts no key, whatever gap is asked for.
  const left = Math.max(
    shape.edgeGap - smallest(letters.map(({ x }) => x)),
    EDGE_ROOM - smallest(letters.map((letter) => letter.x - extent(letter, size * SIZE_SHARE, ACROSS))),
  )
  const lowest = -smallest(letters.map(({ y }) => -y))
  return { size, letters: letters.map((letter) => ({ ...letter, x: letter.x + left, y: letter.y - lowest })) }
}

/** The half at the size asked for, or the largest below it at which the other half leaves its letters the room they leave each other. */
function fittingHalf(shape: KeyboardShape): Half {
  const fits = ({ letters, size }: Half) => {
    const others = letters.map(mirrored)
    // The halves mirror each other, so each pair is looked at once.
    return letters.every((a, i) => others.slice(i).every((b) => room(a, b) >= size))
  }
  let best = letterHalf(shape, 1)
  if (fits(best)) return best
  let fitting = 0.3
  let tooLarge = 1
  best = letterHalf(shape, fitting)
  for (let step = 0; step < 11; step += 1) {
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

export function layOutKeyboard(shape: KeyboardShape): KeyboardLayout {
  const { letters, size } = fittingHalf(shape)
  const nearest = nearestPair(letters, distance)

  // The space key stands on the bottom row, y = 0 for now, and the letters above it.
  const space = box({ x: 50, y: 0 }, nearest * 0.75)
  let lift = raisedUntil(0, (y) => letters.every((key) => room(raised(key, y), space) >= size))

  // The corner's two, one up the side and one along the bottom, as far from everything as they can be. Steep lines are raised until there is room for them.
  const halfHeight = size * SIZE_SHARE
  const edge = Math.max(smallest(letters.map(({ x }) => x)), halfHeight + EDGE_ROOM)
  const roomiestCorner = (above: readonly Box[]) => {
    let best = { free: -Infinity, side: space, bottom: space }
    for (let reach = 2 * size; reach < nearest * 2.2; reach += 0.2) {
      const [side, bottom] = [box({ x: edge, y: -reach }), box({ x: edge + reach, y: 0 })]
      let free = room(bottom, space)
      for (const key of above) {
        if (free <= best.free) break
        free = Math.min(free, room(side, key), room(bottom, key))
      }
      if (free > best.free) best = { free, side, bottom }
    }
    return best
  }
  let left = letters.map((key) => raised(key, lift))
  let corner = roomiestCorner(left)
  while (corner.free < size) {
    lift -= 0.4
    left = letters.map((key) => raised(key, lift))
    corner = roomiestCorner(left)
  }

  // The tools in a row as low as the halves let them, and no lower than the topmost key.
  const highest = smallest(left.map(({ y }) => y))
  const toolsAt = (y: number) => Array.from({ length: TOOL_COUNT }, (_, index) => box({ x: 50 + (index - (TOOL_COUNT - 1) / 2) * nearest, y }))
  const toolY = raisedUntil(highest, (y) => toolsAt(y).every((tool) => left.every((key) => room(tool, key) >= size)))

  const place = (slot: KeySlot, key: Box) => ({ slot, key })
  const placed = [
    ...left.flatMap((key) => [
      place({ kind: 'letter', side: 'left', line: key.line, place: key.place }, key),
      place({ kind: 'letter', side: 'right', line: key.line, place: key.place }, mirrored(key)),
    ]),
    ...(['side', 'bottom'] as const).flatMap((at) => [
      place({ kind: 'corner', side: 'left', place: at }, corner[at]),
      place({ kind: 'corner', side: 'right', place: at }, mirrored(corner[at])),
    ]),
    place({ kind: 'space' }, space),
    ...toolsAt(toolY).map((tool, index) => place({ kind: 'tool', index }, tool)),
  ]

  const foot = Math.max(edge, 1 - smallest(placed.map(({ key }) => -key.y - extent(key, halfHeight, DOWN))))
  const height = foot - smallest(placed.map(({ key }) => key.y - extent(key, halfHeight, DOWN))) + 1.5
  return {
    height,
    reach: nearest - halfHeight,
    keys: placed.map(({ slot, key: { x, y, stretch, turn } }) => ({ slot, x, y: y + height - foot, halfHeight, stretch, turn })),
  }
}

/** How far a point is beyond the edge of a key; 0 on it. */
function beyondEdge(point: Point, key: PlacedKey): number {
  const { along, down } = box(key, key.stretch, key.turn)
  const from = { x: point.x - key.x, y: point.y - key.y }
  return Math.hypot(Math.max(0, Math.abs(dot(from, along)) - key.stretch - key.halfHeight), Math.max(0, Math.abs(dot(from, down)) - key.halfHeight))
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
