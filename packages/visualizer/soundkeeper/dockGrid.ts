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
 * Above the grid stands the dock's BAR, one line of text (dockPieces.tsx's
 * `DockBar`).
 *
 *   row 1     leadSlider (5), top (2), trailSlider (5); a dock with two
 *             buttons there (ThockQuest's) takes `TOP_PAIR` instead
 *   rows 2-3  leadFull (2 x 2), title (8 x 2), trailFull (2 x 2)
 *   row 4     leadChip (2), middle (8), trailChip (2)
 *   rows 5-6  leadCorner (2 x 2), leadUpper over leadLower (2), previous
 *             (1 x 2), play (2 x 2), next (1 x 2), trailUpper over trailLower
 *             (2), trailCorner (2 x 2)
 *
 * FOLDS replace pieces with others in the same cells:
 * - `top` gives the whole of row 1 to a row of choices (`topRow`);
 * - `middle` gives its place to a field or to a few choices, toggled by
 *   leadChip and trailChip;
 * - leadLower and trailLower each open six chips in row 6 (`foldChoice`),
 *   beside the pressed toggle and over the other one's place, while
 *   previous, play and next shrink to row 5 (`stepsAndPlay(true)`);
 * - trailCorner on the phone, a hold of play on the desktop, gives rows 5 and 6
 *   to six full buttons (`holdChoice`).
 *
 * The desktop's dock has rows 2 to 4 in common and its own below them
 * (`DESKTOP_DOCK`).
 */
export const DOCK = {
  leadSlider: at(1, 1, 5),
  top: at(1, 6, 2),
  trailSlider: at(1, 8, 5),
  topRow: at(1, 1, 12),
  leadFull: at(2, 1, 2, 2),
  title: at(2, 3, 8, 2),
  trailFull: at(2, 11, 2, 2),
  leadChip: at(4, 1, 2),
  middle: at(4, 3, 8),
  trailChip: at(4, 11, 2),
  leadCorner: at(5, 1, 2, 2),
  leadUpper: at(5, 3, 2),
  leadLower: at(6, 3, 2),
  trailUpper: at(5, 9, 2),
  trailLower: at(6, 9, 2),
  trailCorner: at(5, 11, 2, 2),
} as const

/** Row 1 with two buttons between its sliders. */
export const TOP_PAIR = {
  leadSlider: at(1, 1, 4),
  leadTop: at(1, 5, 2),
  trailTop: at(1, 7, 2),
  trailSlider: at(1, 9, 4),
} as const

/** The desktop's rows below row 4: the pool line in the grid, where the phone has it in the bar, and the playback rows. */
export const DESKTOP_DOCK = {
  line: at(5, 1, 12),
  playback: at(6, 1, 12, 2),
} as const

/** Previous, play and next: two rows tall, or row 5 alone while a bottom fold holds row 6. */
export function stepsAndPlay(folded: boolean): { previous: CSSProperties; play: CSSProperties; next: CSSProperties } {
  const height = folded ? 1 : 2
  return { previous: at(5, 5, 1, height), play: at(5, 6, 2, height), next: at(5, 8, 1, height) }
}

/** Play alone, over previous's and next's places too: a dock that steps by other means (ThockQuest's). */
export const widePlay = (folded: boolean): CSSProperties => at(5, 5, 4, folded ? 1 : 2)

/** The most choices `DOCK.topRow` has room for. */
export const DOCK_TOP_ROW_SLOTS = 8

/** How many chips a bottom fold gives row 6, and how many full buttons `holdChoice` has places for. */
export const DOCK_FOLD_SLOTS = 6

/** Chip `index` of the row 6 fold opened by leadLower (after its toggle) or trailLower (before it). */
export const foldChoice = (toggle: 'leadLower' | 'trailLower', index: number): CSSProperties => at(6, (toggle === 'leadLower' ? 5 : 3) + index)

/** Full button `index` of the play presets' row, over the playback rows of either app's dock. */
export const holdChoice = (index: number, app: 'phone' | 'desktop'): CSSProperties => at(app === 'phone' ? 5 : 6, 1 + 2 * index, 2, 2)
