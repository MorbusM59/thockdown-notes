import { isSameRows } from '@thockdown/interaction/drawnValue';
import type { ReviewFlagSeverity } from './reviewFlags';

/** One document line on screen; `heightPx` spans all the rows it wraps to. */
export interface LineLayoutRow {
  line: number;
  topPx: number;
  heightPx: number;
}

/** The boxes at the gutter's top and bottom edge, and the document lines that stand there. */
export interface GutterEdges {
  topLine: number;
  bottomLine: number;
  topBoxTopPx: number;
  bottomBoxTopPx: number;
}

export type GutterFlag = { id: number; severity: ReviewFlagSeverity };

/** What the gutter draws (CM6Editor's updateLineLayout measures it). `flagsByLine` holds every flag of the note, on screen or not. */
export interface GutterLayout {
  rows: readonly LineLayoutRow[];
  edges: GutterEdges | null;
  flagsByLine: ReadonlyMap<number, GutterFlag>;
}

export const EMPTY_GUTTER_LAYOUT: GutterLayout = { rows: [], edges: null, flagsByLine: new Map() };

export function isSameGutterLayout(a: GutterLayout, b: GutterLayout): boolean {
  if (!isSameRows(a.rows, b.rows) || !isSameRows(a.edges ? [a.edges] : [], b.edges ? [b.edges] : [])) return false;
  if (a.flagsByLine.size !== b.flagsByLine.size) return false;
  for (const [line, flag] of a.flagsByLine) {
    const other = b.flagsByLine.get(line);
    if (other?.id !== flag.id || other.severity !== flag.severity) return false;
  }
  return true;
}
