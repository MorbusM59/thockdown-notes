import { useDrawnValue, type DrawnValue } from '@thockdown/interaction/drawnValue';

/** A stretch of one visual row, in the editor's overlay layer. */
export interface HighlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

/** The editor's selection highlight, one box per row. A component of its own so that dragging a selection renders these boxes and not the editor. */
export function SelectionBoxes({ drawn }: { drawn: DrawnValue<readonly HighlightRect[]> }) {
  return useDrawnValue(drawn).map((rect, index) => (
    <div
      key={index}
      className="thockdown-block-selection"
      style={{ position: 'absolute', pointerEvents: 'none', zIndex: 4, ...rect }}
    />
  ));
}
