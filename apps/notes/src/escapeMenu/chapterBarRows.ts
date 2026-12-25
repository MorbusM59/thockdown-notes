// How many rows a mode's chapter bar takes in the slot it is drawn in.
//
// The bar holds three boxes: the player's vitals, the narration well and the
// enemy's vitals. Both vitals boxes have one width (the widest stat of either,
// EscapeMenuStatus.tsx), and the narration well is never narrower than that.
//
//   1  player | narration | enemy
//   2  narration, then player | enemy sharing the width
//   3  narration, then enemy, then player, each on the full width

export type ChapterBarRows = 1 | 2 | 3

export function chapterBarRowsFor(availablePx: number, vitalsPx: number, gapPx: number): ChapterBarRows {
  if (availablePx >= 3 * vitalsPx + 2 * gapPx) return 1
  if (availablePx >= 2 * vitalsPx + gapPx) return 2
  return 3
}

export interface ChapterBarFit {
  /** The slot's own measure (its width, the text size): what the reader sets. */
  slotKey: string
  rows: ChapterBarRows
}

/**
 * The rows to draw, given the ones drawn last.
 *
 * The vitals' width follows their figures, which change with every blow and
 * with every choice the ring turns to. In a slot near a threshold that would
 * move the bar between two layouts, and the ring above it with it, while the
 * reader is turning the dial. So within one slot size the bar only gains
 * rows; resizing the slot decides afresh.
 */
export function nextChapterBarFit(previous: ChapterBarFit | null, slotKey: string, needed: ChapterBarRows): ChapterBarFit {
  if (previous?.slotKey !== slotKey) return { slotKey, rows: needed }
  return needed > previous.rows ? { slotKey, rows: needed } : previous
}
