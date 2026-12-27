/**
 * The grid beat on the reader's text. A layout gives the text and its shadow
 * an opacity below full (Layouts > Colors > Reader Text), which is what shows
 * without music, and a hit takes away a share of what is missing to full: at a
 * share of 1 the text is drawn at full opacity.
 *
 * It is a factor on the alpha of the COLORS the reader writes with
 * (`--reader-text-lift`, markdown.css): the text, its shadow, links and
 * quotes. The factor is what brings the text's own alpha to full, so:
 *
 * - only writing changes: a table's fill, an image or a line stays as it is,
 *   and text over an opaque fill rises like any other;
 * - the shadow rises in the same proportion as the text, to full where its
 *   alpha is at least the text's, and one at zero stays away;
 * - a text at full opacity has nothing missing and no beat.
 *
 * It was a filter over the painted page first, which the compositor could
 * switch without a repaint. But a page's pixels are opaque wherever anything
 * opaque lies behind the letters, so headings (over their glow) and tables
 * (over their fill) never moved.
 */

/** Whether a text of this alpha has any opacity to gain, and is there at all. */
export function canLiftReaderText(textAlpha: number): boolean {
  return textAlpha > 0 && textAlpha < 1
}

/**
 * The factor at a share (0..1) of the way to full, null with no music. The
 * text's alpha is rounded to the 1/255 a color resolves, so a step that no
 * pixel would show is not a new value and repaints nothing.
 */
export function readerTextLift(textAlpha: number, share: number | null): string | null {
  if (share === null || !canLiftReaderText(textAlpha)) return null
  const shown = Math.round((textAlpha + (1 - textAlpha) * share) * 255) / 255
  return (shown / textAlpha).toFixed(4)
}
