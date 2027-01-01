/**
 * HOW ROUND THE SCREEN'S CORNERS ARE, for what stands in them when an open note
 * is on its side (mobile.css's `--screen-corner`). Set by the reader, since
 * what Android reports can be far from what the eye sees (20 against 35 on a RMX3840). It belongs to the
 * phone and not to a keyboard, so no preset holds it.
 */
export const SCREEN_CORNER = { min: 0, max: 60, step: 1, initial: 35 } as const

export const sanitizeScreenCorner = (stored: unknown): number =>
  (typeof stored === 'number' && Number.isFinite(stored) ? Math.min(SCREEN_CORNER.max, Math.max(SCREEN_CORNER.min, Math.round(stored))) : SCREEN_CORNER.initial)
