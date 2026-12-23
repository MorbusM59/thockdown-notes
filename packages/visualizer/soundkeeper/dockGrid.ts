import type { CSSProperties } from 'react'

/**
 * THE DOCK'S GRID: twelve columns of square CHIPS a toolbar gap apart, so two
 * chips and the gap between them are exactly one cell of the six-column
 * grid every other dock and pane uses. A full button is 2 x 2 chips.
 */
export const at = (row: number, column: number, width = 1, height = 1): CSSProperties => ({
  gridArea: `${row} / ${column} / span ${height} / span ${width}`,
})

/**
 * THE PHONE DOCK'S PLACES, the one table of where its pieces stand: read by
 * the dashboard's dock (Dashboard.tsx) and by every dock that takes its
 * layout (ThockQuest's, apps/soundscapes/src/QuestDock.tsx), so a place moved
 * here moves in all of them. Named by where they are, not by what the
 * dashboard puts there; Dashboard.tsx's DashboardDock says what that is.
 *
 *   row 1     leadSlider (4), leadTop (2), trailTop (2), trailSlider (4)
 *   rows 2-3  leadFull (2 x 2), title (8 x 2), trailFull (2 x 2)
 *   row 4     leadChip (2), middle (8), trailChip (2)
 *   row 5     line (12)
 *   rows 6-7  leadCorner (2 x 2), leadUpper over leadLower (2), previous
 *             (1 x 2), play (2 x 2), next (1 x 2), trailUpper over trailLower
 *             (2), trailCorner (2 x 2)
 *
 * Three FOLDS replace pieces with others in the same cells:
 * - `middle` gives its place to a field or to a few choices, toggled by
 *   leadChip and trailChip;
 * - leadLower and trailLower each open six chips in row 7 (`foldChoice`),
 *   beside the pressed toggle and over the other one's place, while
 *   previous, play and next shrink to row 6 (`stepsAndPlay(true)`);
 * - a hold of play gives rows 6 and 7 to six full buttons (`holdChoice`).
 */
export const DOCK = {
  leadSlider: at(1, 1, 4),
  leadTop: at(1, 5, 2),
  trailTop: at(1, 7, 2),
  trailSlider: at(1, 9, 4),
  leadFull: at(2, 1, 2, 2),
  title: at(2, 3, 8, 2),
  trailFull: at(2, 11, 2, 2),
  leadChip: at(4, 1, 2),
  middle: at(4, 3, 8),
  trailChip: at(4, 11, 2),
  line: at(5, 1, 12),
  leadCorner: at(6, 1, 2, 2),
  leadUpper: at(6, 3, 2),
  leadLower: at(7, 3, 2),
  trailUpper: at(6, 9, 2),
  trailLower: at(7, 9, 2),
  trailCorner: at(6, 11, 2, 2),
} as const

/** Previous, play and next: two rows tall, or row 6 alone while a bottom fold holds row 7. */
export function stepsAndPlay(folded: boolean): { previous: CSSProperties; play: CSSProperties; next: CSSProperties } {
  const height = folded ? 1 : 2
  return { previous: at(6, 5, 1, height), play: at(6, 6, 2, height), next: at(6, 8, 1, height) }
}

/** Play alone, over previous's and next's places too: a dock that steps by other means (ThockQuest's). */
export const widePlay = (folded: boolean): CSSProperties => at(6, 5, 4, folded ? 1 : 2)

/** How many chips a bottom fold gives row 7, and how many full buttons a hold of play shows. */
export const DOCK_FOLD_SLOTS = 6

/** Chip `index` of the row 7 fold opened by leadLower (after its toggle) or trailLower (before it). */
export const foldChoice = (toggle: 'leadLower' | 'trailLower', index: number): CSSProperties => at(7, (toggle === 'leadLower' ? 5 : 3) + index)

/** Full button `index` of the row a hold of play shows. */
export const holdChoice = (index: number): CSSProperties => at(6, 1 + 2 * index, 2, 2)
