import { textMeasure, type TextMeasure } from '@thockdown/notes/reader/readerFont'

/**
 * THE SHAPE OF THE THUMB KEYBOARD, which the reader sets: where its keys stand
 * (keyboardLayout.ts) follows from these five and nothing else. Lengths are
 * percent of the keyboard's width.
 */
export interface KeyboardShape {
  /** From one key to the next along a line. */
  pitch: number
  /** From one line to the next. */
  lineGap: number
  /** 0 is straight; 1 bends the lines round the lower corner, on a radius of half the width; below 0 they bend the other way. */
  bend: number
  /** How steeply the lines run down to the middle, in degrees. */
  angle: number
  /** From the screen's side to the middle of the outermost key. */
  edgeGap: number
}

export const KEYBOARD_MEASURES: Readonly<Record<keyof KeyboardShape, TextMeasure>> = {
  pitch: textMeasure(8, 16, 10, 11.5),
  lineGap: textMeasure(4, 15, 10, 9.6),
  bend: textMeasure(-0.5, 1, 20, 0),
  angle: textMeasure(30, 70, 1, 52),
  edgeGap: textMeasure(4, 14, 10, 6),
}

/** A stored shape, whatever was stored. */
export function sanitizeKeyboardShape(stored: unknown): KeyboardShape {
  const from = (typeof stored === 'object' && stored !== null ? stored : {}) as Partial<Record<keyof KeyboardShape, unknown>>
  const read = (name: keyof KeyboardShape) => KEYBOARD_MEASURES[name].sanitize(from[name])
  return { pitch: read('pitch'), lineGap: read('lineGap'), bend: read('bend'), angle: read('angle'), edgeGap: read('edgeGap') }
}
