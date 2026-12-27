/**
 * The grid beat on the reader's text. A layout gives the text and its shadow
 * an opacity below full (Layouts > Colors > Reader Text), which is what shows
 * without music, and a hit takes away a share of what is missing to full: at a
 * share of 1 the text is drawn at full opacity.
 *
 * It is done as a FILTER over the painted page that multiplies its alpha, by
 * as much as brings the text's own alpha to full, so:
 *
 * - whatever is opaque already (an image) does not change, where an opacity on
 *   the page would have to dim it;
 * - the shadow rises in the same proportion as the text, to full where its
 *   alpha is at least the text's, and one at zero stays away;
 * - a text at full opacity has nothing missing and no beat.
 *
 * The filters are defined once per share step (`ReaderTextLiftFilters.tsx`)
 * and the beat only picks one: picking is the compositor's work, while a
 * filter whose slope is rewritten, like a color, repaints the page every frame.
 */

/** Steps between the layout's opacity and full: at 200 of 255 each is one step of an 8-bit alpha. */
export const READER_TEXT_LIFT_STEPS = 55

/** Whether a text of this alpha has any opacity to gain, and is there at all. */
export function canLiftReaderText(textAlpha: number): boolean {
  return textAlpha > 0 && textAlpha < 1
}

export function readerTextLiftId(step: number): string {
  return `reader-text-lift-${step}`
}

/** What the page's alpha is multiplied by at a step: 1 at rest, and at the last step what brings the text to full. */
export function readerTextLiftSlope(textAlpha: number, step: number): number {
  return 1 + (1 / textAlpha - 1) * (step / READER_TEXT_LIFT_STEPS)
}

/**
 * The page's `filter` at a share (0..1) of the way to full, null with no
 * music. The first step, which changes nothing, is a filter as well: going
 * between a filter and none repaints the page.
 */
export function readerTextLiftFilter(share: number | null): string | null {
  return share === null ? null : `url(#${readerTextLiftId(Math.round(share * READER_TEXT_LIFT_STEPS))})`
}
