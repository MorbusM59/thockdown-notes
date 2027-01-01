/**
 * WHERE THE KEYS OF THE THUMB KEYBOARD STAND, from its shape alone.
 *
 * Each thumb has a half: three rows of keys along lines that run from its side
 * of the screen to the middle, turned by the slope and bent. The right half
 * mirrors the left. The KEY BAR (keyBar.ts) lies flat below them, whatever
 * their shape. The key to the other page stands just above it, where the
 * letters leave it room, unless the bar has one.
 *
 * Three things about a key are apart from each other: where its middle is, how
 * large it is drawn, and how near its middle a touch must be. Neither size has
 * a say in where a key stands, and drawn keys may overlap. The bar's keys are
 * touched as they are drawn, with no space between them. Lengths are percent
 * of the keyboard's width, x to the right and y down. A key is known by its
 * slot: what it types is keyboardKeys.ts's.
 *
 * A SPLIT keyboard has its halves in the lower corners of a board that is wider
 * than they are (the phone on its side): they are laid out as ever, but for the
 * bar, which has a frame in each, and then moved apart and sized (`inCorners`).
 */
import { BAR_SECTIONS, PAGE_KEY, type BarRun } from './keyBar'
import type { KeyboardShape } from './keyboardShape'

export type Side = 'left' | 'right'

/** `line` counts from the one furthest from the corner (0 to 2), `place` from the screen's side; the last line has one key less. */
export type KeySlot =
  | { kind: 'letter'; side: Side; line: number; place: number }
  | { kind: 'page' }
  | { kind: 'bar' } & BarRun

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
  /** From its middle to its edges as it is drawn. */
  readonly halfWidth: number
  readonly halfHeight: number
  /** Clockwise, in degrees, about its middle. */
  readonly turn: number
}

export interface KeyboardLayout {
  readonly keys: readonly PlacedKey[]
  readonly height: number
  /** The frame the bar's keys stand in, or one for each half of a split keyboard. */
  readonly barFrames: readonly BarFrame[]
  /** How large it is beside one that is as wide as its board. */
  readonly scale: number
}

/** By its upper left corner, with the sections in it. */
export interface BarFrame { readonly x: number; readonly y: number; readonly width: number; readonly height: number; readonly first: number; readonly count: number }

export const LINE_KEYS: readonly number[] = [5, 5, 4]

/** What the left half's letters may take: from the screen's side to the middle, and from the highest to the lowest. */
const HALF_WIDTH = 50
const HALF_RISE = 55
/** How close the keys of a line are moved to fit, before the lines are too. */
const LEAST_PITCH = 5
/** What is left free above the highest key. */
const TOP_ROOM = 1.5
/** The bar's keys, the frame round them, what is free beside it, and below it, where Android's swipe to the home screen begins. */
const BAR = { keyHeight: 10.5, gap: 1, frame: 1, beside: 2, below: 2.5 }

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

/** How far up the letters must go (0 or less) to be `apart` from a key beside or below them. */
const liftOver = (letters: readonly Point[], apart: number, key: Point) => smallest([0, ...letters.map((letter) => {
  const beside = Math.abs(letter.x - key.x)
  return beside >= apart ? 0 : key.y - letter.y - Math.sqrt(apart * apart - beside * beside)
})])

/** Where the page key stands in the letters' lowest row, from the left side to the middle: where they go up least for it, and with room to spare if there is any. */
function roomForPageKey(letters: readonly Point[], apart: number, edge: number, end: number): { lift: number; x: number } {
  let best = { score: -Infinity, lift: 0, x: edge }
  for (let step = edge; step < end + 1; step += 1) {
    const x = Math.min(step, end)
    const lift = liftOver(letters, apart, { x, y: 0 })
    const room = smallest([1.5 * apart, ...letters.map((letter) => Math.hypot(letter.x - x, letter.y + lift))])
    const score = lift + room / 4
    if (score > best.score + 1e-6) best = { score, lift, x }
  }
  return best
}

const sectionWidthOf = ({ width, count }: BarFrame, scale = 1) => (width - 2 * BAR.frame * scale) / count

const mirrored = <At extends Point>(at: At): At => ({ ...at, x: 100 - at.x })

export function layOutKeyboard(shape: KeyboardShape, bar: readonly BarRun[], split = false): KeyboardLayout {
  const { letters, pitch } = fittingHalf(shape)
  const hasPageKey = !bar.some(({ tap }) => tap === PAGE_KEY)
  // As far from the letters as the keys of a line are from each other.
  const page = hasPageKey ? roomForPageKey([...letters, ...letters.map(mirrored)], pitch, shape.edgeGap, split ? HALF_WIDTH - pitch / 2 : HALF_WIDTH) : { lift: 0, x: 0 }
  const left = letters.map((key) => ({ ...key, y: key.y + page.lift }))

  // The circles of the two nearest keys meet at a touch of 1.
  const touch = (Math.min(pitch, nearestTwo(left)) / 2) * shape.touch
  const half = shape.keySize / 2
  const key = (slot: KeySlot, { x, y }: Point, turn = 0): PlacedKey => ({ slot, x, y, stretch: 0, turn, halfWidth: half, halfHeight: half, touch })

  // The letters' circles end above the bar.
  const halves = split ? 2 : 1
  const frames = Array.from({ length: halves }, (_, half): BarFrame => ({
    x: half * HALF_WIDTH + BAR.beside,
    y: pitch / 2 + 1,
    width: 100 / halves - 2 * BAR.beside,
    height: BAR.keyHeight + 2 * BAR.frame,
    first: half * BAR_SECTIONS / halves,
    count: BAR_SECTIONS / halves,
  }))
  const bottom = frames[0].y + frames[0].height
  const placed = [
    ...left.flatMap((letter) => [
      key({ kind: 'letter', side: 'left', line: letter.line, place: letter.place }, letter, letter.turn),
      key({ kind: 'letter', side: 'right', line: letter.line, place: letter.place }, mirrored(letter), -letter.turn),
    ]),
    ...(hasPageKey ? [key({ kind: 'page' }, { x: page.x, y: 0 })] : []),
    ...bar.map((run): PlacedKey => {
      const frame = frames.find(({ first, count }) => run.first < first + count) ?? frames[0]
      const sectionWidth = sectionWidthOf(frame)
      const halfWidth = (run.count * sectionWidth) / 2
      return {
        slot: { kind: 'bar', ...run },
        x: frame.x + BAR.frame + (run.first - frame.first) * sectionWidth + halfWidth,
        y: frame.y + frame.height / 2,
        // Its middle is as wide as it is, and a touch belongs to the nearest: so each has all of its rectangle, and no more.
        stretch: halfWidth,
        touch: BAR.keyHeight / 2,
        turn: 0,
        halfWidth: halfWidth - BAR.gap / 2,
        halfHeight: BAR.keyHeight / 2,
      }
    }),
  ]

  const top = smallest(placed.map(({ y, turn, halfHeight }) => {
    const angle = (turn * Math.PI) / 180
    return y - Math.max(pitch / 2, halfHeight * (Math.abs(Math.cos(angle)) + Math.abs(Math.sin(angle))))
  }))
  const down = TOP_ROOM - top
  return {
    height: bottom + BAR.below + down,
    keys: placed.map((one) => ({ ...one, y: one.y + down })),
    barFrames: frames.map((frame) => ({ ...frame, y: frame.y + down })),
    scale: 1,
  }
}

/** A split layout at `scale` of its size, its halves in the lower corners of the board. */
export function inCorners(layout: KeyboardLayout, scale: number): KeyboardLayout {
  const across = (x: number) => (x < HALF_WIDTH ? x * scale : 100 - (100 - x) * scale)
  return {
    height: layout.height * scale,
    scale,
    keys: layout.keys.map((key) => ({
      ...key,
      x: across(key.x),
      y: key.y * scale,
      stretch: key.stretch * scale,
      touch: key.touch * scale,
      halfWidth: key.halfWidth * scale,
      halfHeight: key.halfHeight * scale,
    })),
    barFrames: layout.barFrames.map((frame) => ({ ...frame, x: across(frame.x), y: frame.y * scale, width: frame.width * scale, height: frame.height * scale })),
  }
}

/** The section of the bar at `x`, the nearest one beside it. */
export function sectionAt({ barFrames, scale }: KeyboardLayout, x: number): number {
  const frame = barFrames.find(({ x: left, width }) => x < left + width) ?? barFrames[barFrames.length - 1]
  const at = Math.floor((x - frame.x - BAR.frame * scale) / sectionWidthOf(frame, scale))
  return frame.first + Math.max(0, Math.min(frame.count - 1, at))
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
