import { textMeasure, type TextMeasure } from '@thockdown/notes/reader/readerFont'

/**
 * THE SHAPE OF THE THUMB KEYBOARD, which the reader sets: where its keys stand
 * (keyboardLayout.ts), how they are drawn and how near a touch must be follow
 * from these, and from nothing else but the layout's corners. Lengths are
 * percent of the keyboard's width.
 */
export interface KeyboardShape {
  /** How wide a key is drawn. */
  keySize: number
  /** How large what is on a key is drawn, as a share of the key. */
  letterSize: number
  /** How round the corners of a key are, in pixels; null is as round as the layout's. */
  radius: number | null
  /** How far from its middle a key takes a touch, as a share of the most: where the circles of the two nearest keys meet. */
  touch: number
  /** From one key to the next along a line. */
  pitch: number
  /** From one line to the next. */
  lineGap: number
  /** How far each line starts beyond the one before it, in keys: at 0 A is right below Q, at 1 below W. */
  shift: number
  /** 0 is straight; 1 bends the lines round the lower corner, on a radius of half the width; below 0 they bend the other way. */
  bend: number
  /** How steeply the lines run down to the middle, in degrees; below 0 they run up to it. */
  angle: number
  /** From the screen's side to the middle of the outermost key. */
  edgeGap: number
}

/** Each part's range, and what it ships at: one default for the presets, their reset and the sliders. */
export const KEYBOARD_MEASURES: Readonly<Record<keyof KeyboardShape, TextMeasure>> = {
  keySize: textMeasure(4, 12, 10, 8.6),
  letterSize: textMeasure(0.3, 0.8, 100, 0.5),
  // Starts as null, the layout's.
  radius: textMeasure(0, 24, 1, 0),
  touch: textMeasure(0, 1, 100, 1),
  pitch: textMeasure(8, 12, 10, 11.5),
  lineGap: textMeasure(4, 15, 10, 9.6),
  shift: textMeasure(0, 1, 100, 0.5),
  bend: textMeasure(-0.5, 1, 20, 0),
  angle: textMeasure(-90, 90, 1, 0),
  edgeGap: textMeasure(4, 14, 10, 6.5),
}

/** A stored shape, whatever was stored. */
export function sanitizeKeyboardShape(stored: unknown): KeyboardShape {
  const from = (typeof stored === 'object' && stored !== null ? stored : {}) as Partial<Record<keyof KeyboardShape, unknown>>
  const read = (name: keyof KeyboardShape) => KEYBOARD_MEASURES[name].sanitize(from[name])
  return { keySize: read('keySize'), letterSize: read('letterSize'), radius: typeof from.radius === 'number' ? read('radius') : null, touch: read('touch'), pitch: read('pitch'), lineGap: read('lineGap'), shift: read('shift'), bend: read('bend'), angle: read('angle'), edgeGap: read('edgeGap') }
}
