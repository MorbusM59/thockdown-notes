/**
 * WHERE THE KEYS OF THE THUMB KEYBOARD STAND, from its shape alone.
 *
 * Each thumb has a half: three rows of keys along lines that run from its side
 * of the screen to the middle, turned by the slope and bent. The right half
 * mirrors the left. Below the letters stand the space key, in the middle, and
 * two keys in each corner, of which the left one at the side is left out: it was
 * Shift's, and is free. The tools stand between the halves, or above them.
 *
 * Three things about a key are apart from each other: where its middle is, how
 * large it is drawn, and how near its middle a touch must be. Neither size has
 * a say in where a key stands, and drawn keys may overlap. Lengths are percent
 * of the keyboard's width, x to the right and y down. A key is known by its
 * slot: what it types is keyboardKeys.ts's.
 */
import type { KeyboardShape } from './keyboardShape'

export type Side = 'left' | 'right'

/** `line` counts from the one furthest from the corner (0 to 2), `place` from the screen's side; the last line has one key less. */
export type KeySlot =
  | { kind: 'letter'; side: Side; line: number; place: number }
  | { kind: 'corner'; side: Side; place: 'side' | 'bottom' }
  | { kind: 'space' }
  | { kind: 'tool'; index: number }

/** What a touch needs to know of a key. */
export interface TouchPlace {
  readonly x: number
  readonly y: number
  /** How far to either side of that a wide key's middle goes on. */
  readonly stretch: number
  /** How far from its middle a key takes a touch. */
  readonly touch: number
}

export interface PlacedKey extends TouchPlace {
  readonly slot: KeySlot
  /** From its middle to its edge as it is drawn, its `stretch` aside. */
  readonly halfHeight: number
  /** Clockwise, in degrees, about its middle. */
  readonly turn: number
}

export interface KeyboardLayout {
  readonly keys: readonly PlacedKey[]
  readonly height: number
}

export const LINE_KEYS: readonly number[] = [5, 5, 4]
export const TOOL_COUNT = 4

/** What the left half's letters may take: from the screen's side to the middle, and from the highest to the lowest. */
const HALF_WIDTH = 50
const HALF_RISE = 55
/** How close the keys of a line are moved to fit, before the lines are too. */
const LEAST_PITCH = 5
/** What is left free above the highest key. */
const TOP_ROOM = 1.5

interface Point { x: number; y: number }
interface Letter extends Point { line: number; place: number; turn: number }
/** The left half's letters, the lowest at y = 0. */
interface Half { letters: Letter[]; pitch: number }

const smallest = (values: readonly number[]) => values.reduce((least, value) => Math.min(least, value), Infinity)
const largest = (values: readonly number[]) => -smallest(values.map((value) => -value))

/** How far a point is from the middle of a key, which is a line where the key is wide. */
const fromMiddle = (point: Point, { x, y, stretch }: Pick<TouchPlace, 'x' | 'y' | 'stretch'>) => Math.hypot(Math.max(0, Math.abs(point.x - x) - stretch), point.y - y)

const nearestTwo = (points: readonly Point[]) => smallest(points.flatMap((a, i) => points.slice(i + 1).map((b) => Math.hypot(a.x - b.x, a.y - b.y))))

function letterHalf(shape: KeyboardShape, pitch: number, lineGap: number): Half {
  const slope = (shape.angle * Math.PI) / 180
  const [cos, sin] = [Math.cos(slope), Math.sin(slope)]
  const letters = LINE_KEYS.flatMap((keys, line) => Array.from({ length: keys }, (_, place): Letter => {
    // Counted from the middle of the three lines, about which they bend.
    let along = (place + line * shape.shift - (LINE_KEYS[0] - 1 + shape.shift) / 2) * pitch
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
    return { line, place, turn, x: along * cos - off * sin, y: along * sin + off * cos }
  }))
  const right = shape.edgeGap - smallest(letters.map(({ x }) => x))
  const lowest = largest(letters.map(({ y }) => y))
  return { pitch, letters: letters.map((letter) => ({ ...letter, x: letter.x + right, y: letter.y - lowest })) }
}

/** Whether the half keeps to its room, as far from the other half as its own letters are from each other. */
const fits = ({ letters }: Half) => largest(letters.map(({ x }) => x)) + nearestTwo(letters) / 2 <= HALF_WIDTH && -smallest(letters.map(({ y }) => y)) <= HALF_RISE

/** `half` for the largest share from 0 to 1 at which it fits. */
function largestFitting(half: (share: number) => Half): Half | null {
  let best = half(1)
  if (fits(best)) return best
  best = half(0)
  if (!fits(best)) return null
  let [fitting, tooLarge] = [0, 1]
  for (let step = 0; step < 12; step += 1) {
    const share = (fitting + tooLarge) / 2
    const tried = half(share)
    if (fits(tried)) {
      fitting = share
      best = tried
    } else tooLarge = share
  }
  return best
}

/** The half as asked for. Where it has no room, the keys of a line move together until it does; the lines only follow where that is not enough. */
const fittingHalf = (shape: KeyboardShape): Half => {
  const least = Math.min(LEAST_PITCH, shape.pitch)
  return largestFitting((share) => letterHalf(shape, least + (shape.pitch - least) * share, shape.lineGap))
    ?? largestFitting((share) => letterHalf(shape, least, shape.lineGap * share))
    ?? letterHalf(shape, least, 0)
}

/** How far up the letters must go (0 or less) to be `apart` from a key, above it or beside it. */
const liftOver = (letters: readonly Point[], apart: number, key: Point, stretch = 0) => smallest([0, ...letters.map((letter) => {
  const beside = Math.max(0, Math.abs(letter.x - key.x) - stretch)
  return beside >= apart ? 0 : key.y - letter.y - Math.sqrt(apart * apart - beside * beside)
})])

/** The corner's two, one up the side and one along the bottom: where the letters go up least for them, and with room to spare if there is any. */
function roomiestCorner(letters: readonly Letter[], apart: number, edge: number, space: Point & { stretch: number }) {
  const liftOverSpace = liftOver(letters, apart, space, space.stretch)
  let best = { score: -Infinity, lift: 0, side: space as Point, bottom: space as Point }
  for (let degrees = 0; degrees <= 90; degrees += 3) {
    const angle = (degrees * Math.PI) / 180
    for (let share = 1; share <= 1.5; share += 0.1) {
      const side = { x: edge, y: -share * apart * Math.sin(angle) }
      const bottom = { x: edge + share * apart * Math.cos(angle), y: 0 }
      const toSpace = Math.min(fromMiddle(bottom, space), fromMiddle(side, space))
      if (toSpace < apart) continue
      const lift = Math.min(liftOverSpace, liftOver(letters, apart, side), liftOver(letters, apart, bottom))
      const room = smallest([share * apart, toSpace, ...letters.flatMap(({ x, y }) => [side, bottom].map((key) => Math.hypot(x - key.x, y + lift - key.y)))])
      const score = lift + room / 4
      if (score > best.score) best = { score, lift, side, bottom }
    }
  }
  return best
}

export function layOutKeyboard(shape: KeyboardShape): KeyboardLayout {
  const { letters, pitch } = fittingHalf(shape)
  // As far apart as the keys of a line, the others are never nearer to anything than two letters are.
  const edge = shape.edgeGap
  const space = { x: 50, y: 0, stretch: Math.min(pitch * 0.75, HALF_WIDTH - edge - 2 * pitch) }
  const { lift, side, bottom } = roomiestCorner(letters, pitch, edge, space)
  const left = letters.map((key) => ({ ...key, y: key.y + lift }))

  // The tools in a row as low as the halves let them, and no lower than the topmost key.
  const toolXs = Array.from({ length: TOOL_COUNT }, (_, index) => 50 + (index - (TOOL_COUNT - 1) / 2) * pitch)
  const both = left.flatMap(({ x, y }) => [{ x, y }, { x: 100 - x, y }])
  const toolY = smallest([...left.map(({ y }) => y), ...toolXs.flatMap((toolX) => both.map(({ x, y }) => {
    const beside = Math.abs(x - toolX)
    return beside >= pitch ? Infinity : y - Math.sqrt(pitch * pitch - beside * beside)
  }))])

  // The circles of the two nearest keys meet at a touch of 1.
  const most = Math.min(pitch, nearestTwo(left)) / 2
  const touch = most * shape.touch
  const halfHeight = shape.keySize / 2
  const key = (slot: KeySlot, { x, y }: Point, { stretch = 0, turn = 0, ...own }: { stretch?: number; turn?: number; touch?: number } = {}): PlacedKey => ({ slot, x, y, stretch, turn, halfHeight, touch, ...own })
  const mirrored = ({ x, y }: Point): Point => ({ x: 100 - x, y })
  const placed = [
    ...left.flatMap((letter) => [
      key({ kind: 'letter', side: 'left', line: letter.line, place: letter.place }, letter, { turn: letter.turn }),
      key({ kind: 'letter', side: 'right', line: letter.line, place: letter.place }, mirrored(letter), { turn: -letter.turn }),
    ]),
    ...([['side', side], ['bottom', bottom]] as const).flatMap(([place, at]) => [
      ...(place === 'bottom' ? [key({ kind: 'corner', side: 'left', place }, at)] : []),
      key({ kind: 'corner', side: 'right', place }, mirrored(at)),
    ]),
    key({ kind: 'space' }, space, { stretch: space.stretch }),
    // The tools lead out of the keyboard and to its settings: no touch size takes them away.
    ...toolXs.map((x, index) => key({ kind: 'tool', index }, { x, y: toolY }, { touch: most })),
  ]

  const foot = Math.max(edge, pitch / 2 + 1)
  const top = smallest(placed.map(({ y, turn }) => {
    const angle = (turn * Math.PI) / 180
    return y - Math.max(pitch / 2, halfHeight * (Math.abs(Math.cos(angle)) + Math.abs(Math.sin(angle))))
  }))
  const height = foot - top + TOP_ROOM
  return { height, keys: placed.map((one) => ({ ...one, y: one.y + height - foot })) }
}

/** The key a touch that landed on none came nearest to, by how much it missed its circle. */
export function nearestKey<Key extends TouchPlace>(keys: readonly Key[], x: number, y: number): Key {
  const missedBy = (key: Key) => fromMiddle({ x, y }, key) - key.touch
  return keys.reduce((nearest, key) => (missedBy(key) < missedBy(nearest) ? key : nearest))
}

/** The key a touch lands on: the one whose middle is nearest, of those it is near enough to. */
export function keyAt<Key extends TouchPlace>(keys: readonly Key[], x: number, y: number): Key | null {
  let found: Key | null = null
  let nearest = Infinity
  for (const key of keys) {
    const away = fromMiddle({ x, y }, key)
    if (away <= key.touch && away < nearest) {
      nearest = away
      found = key
    }
  }
  return found
}
