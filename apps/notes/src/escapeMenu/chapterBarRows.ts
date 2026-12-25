// How many rows a mode's chapter bar takes in the slot it is drawn in.
//
// The narration has the top row to itself at every width. Under it stand the
// player's and the enemy's vitals, which have one width (the widest stat of
// either, EscapeMenuStatus.tsx):
//
//   2  narration, then player | enemy sharing the width
//   3  narration, then enemy, then player, each on the full width
//
// A mode with no vitals to show has the narration's row alone.

export type ChapterBarRows = 2 | 3

export function chapterBarRowsFor(availablePx: number, vitalsPx: number, gapPx: number): ChapterBarRows {
  return availablePx >= 2 * vitalsPx + gapPx ? 2 : 3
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
