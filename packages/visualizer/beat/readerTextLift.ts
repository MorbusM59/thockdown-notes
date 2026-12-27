/**
 * The grid beat on the reader's text. A layout gives the text and its
 * embossing an opacity (Layouts > Colors > Reader Text), which is what shows
 * without music, and a hit ADDS opacity to both: up to
 * `READER_TEXT_LIFT_LEVELS` of the 255 levels an alpha has, at an effect of 1.
 *
 * It is an amount added to the alpha of the COLORS the reader writes with
 * (`--reader-text-lift`, markdown.css): the text, its embossing, links and
 * quotes. So:
 *
 * - every one of them gains the same, whatever it rests at, and stops at full;
 *   embossing at zero appears on a hit, and embossing under a text already at
 *   full still beats;
 * - only writing changes: a table's fill, an image or a line stays as it is,
 *   and text over an opaque fill rises like any other. (A filter over the
 *   painted page, the first version, could not: a page's pixels are opaque
 *   wherever anything opaque lies behind the letters.)
 */

/** Levels of 255 a full hit adds at an effect of 1. */
export const READER_TEXT_LIFT_LEVELS = 50

/**
 * The alpha added at a share (0..1) of a full hit, null with no music. In
 * whole levels, so a step that no pixel would show is not a new value and
 * repaints nothing.
 */
export function readerTextLift(share: number | null): string | null {
  return share === null ? null : (Math.round(share * READER_TEXT_LIFT_LEVELS) / 255).toFixed(4)
}
