/**
 * WHERE A THUMB LANDED on the keyboard, marked so that a reader can see
 * whether they tend to land beside a key's middle, and why one did not type: a
 * small circle in the layout's trail colour, fading. It is drawn at the lift: the
 * thumb covers it until then, and what is typed is on screen without waiting for
 * it. A tap that no key took has no halo, and shows how
 * near to the nearest key's middle it had to be.
 *
 * Drawn outside React: a tap is no reason to render the keyboard.
 */
import { fadeMark } from '@thockdown/look/fadingMark'
import { textMeasure, type TextMeasure } from '@thockdown/notes/reader/readerFont'
import type { PlacedKey } from './keyboardLayout'

export interface TapMarkSettings {
  /** 0..1; at 0 nothing is drawn. */
  strength: number
  fadeSec: number
}

export const TAP_MARK_MEASURES: Readonly<Record<keyof TapMarkSettings, TextMeasure>> = {
  strength: textMeasure(0, 1, 20, 0.8),
  fadeSec: textMeasure(0.5, 5, 10, 1.5),
}

/** Stored settings, whatever was stored. */
export function sanitizeTapMarks(stored: unknown): TapMarkSettings {
  const { strength, fadeSec } = (typeof stored === 'object' && stored !== null ? stored : {}) as Partial<Record<keyof TapMarkSettings, unknown>>
  return { strength: TAP_MARK_MEASURES.strength.sanitize(strength), fadeSec: TAP_MARK_MEASURES.fadeSec.sanitize(fadeSec) }
}

/** The style of the circle within which a key takes a touch, or of a wide key itself; lengths as in keyboardLayout.ts. */
export const touchCircle = ({ x, y, stretch, touch, halfWidth }: PlacedKey) => {
  const across = stretch > 0 ? halfWidth : touch
  return {
    left: `${x - across}%`,
    top: `${y - touch}cqw`,
    width: `${2 * across}%`,
    height: `${2 * touch}cqw`,
  }
}

/** Marks a tap that landed at `x`, `y` (in the keyboard's lengths) in `layer`; `missed` is the key it came nearest to where none took it. */
export function markTap(layer: HTMLElement, { strength, fadeSec }: TapMarkSettings, { x, y, missed }: { x: number; y: number; missed: PlacedKey | null }): void {
  if (strength <= 0) return
  const add = (className: string, style: Partial<CSSStyleDeclaration>) => {
    const mark = document.createElement('span')
    mark.className = className
    Object.assign(mark.style, style)
    layer.append(mark)
    fadeMark(mark, strength, fadeSec, 0)
  }
  add(`thumb-tap-mark${missed ? ' is-miss' : ''}`, { left: `${x}%`, top: `${y}cqw` })
  if (missed) add('thumb-key-touch is-missed', touchCircle(missed))
}
