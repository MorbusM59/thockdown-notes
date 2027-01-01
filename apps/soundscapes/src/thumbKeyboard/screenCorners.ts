/**
 * HOW ROUND THE SCREEN'S CORNERS ARE, for what stands in them when an open note
 * is on its side (mobile.css's `--screen-corner`). Android reports a radius,
 * but it can be far smaller than what the eye sees (20 against 35 on an
 * RMX3840), so it counts only where it is more than 35, and the reader sets the
 * rest. It belongs to the phone and not to a keyboard, so no preset holds it.
 */
export const SCREEN_CORNER = { min: 0, max: 60, step: 1, initial: 35 } as const

const fit = (value: number): number => Math.min(SCREEN_CORNER.max, Math.max(SCREEN_CORNER.min, Math.round(value)))

/** What the reader set; null until they do. */
export const sanitizeScreenCorner = (stored: unknown): number | null => (typeof stored === 'number' && Number.isFinite(stored) ? fit(stored) : null)

/** What it is until then, for the radius Android reports, 0 where it reports none. */
export const initialScreenCorner = (reported: number): number => fit(Math.max(SCREEN_CORNER.initial, reported))
