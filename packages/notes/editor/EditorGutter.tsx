import { type MouseEvent as ReactMouseEvent } from 'react';
import { resolveGlyphWidthPx } from './EditorTypography';
import { useDrawnValue, type DrawnValue } from '@thockdown/interaction/drawnValue';
import type { GutterLayout, LineLayoutRow } from './editorGutterLayout';

interface EditorGutterProps {
  layout: DrawnValue<GutterLayout>;
  /** The line-number column; 0 wide while line numbers are off. */
  lineNumbersLeftPx: number;
  lineNumbersWidthPx: number;
  /** The flag column, one box wide; 0 while flags are off. */
  flagsLeftPx: number;
  flagsWidthPx: number;
  lineHeightPx: number;
  cellWidthPx: number;
  fontFamily: string;
  fontSizePx: number;
  onFlagClick: (line: number) => void;
  onFlagContextMenu: (line: number, event: ReactMouseEvent<HTMLDivElement>) => void;
  onJump: (direction: 'up' | 'down', element: HTMLDivElement) => void;
}

/**
 * The line numbers and the review flags beside the text. It uses the box
 * grid's own units (cellWidthPx, lineHeightPx) and its half-cell phase, so it
 * reads as columns of that grid rather than as a separate visual system.
 */
export function EditorGutter({
  layout, lineNumbersLeftPx, lineNumbersWidthPx, flagsLeftPx, flagsWidthPx, lineHeightPx, cellWidthPx, fontFamily, fontSizePx,
  onFlagClick, onFlagContextMenu, onJump,
}: EditorGutterProps) {
  const { rows, edges, flagsByLine } = useDrawnValue(layout);
  const flaggedLines = [...flagsByLine.keys()];
  return (
    <>
      {/* From half a cell in, not from 0, as the text and the grid are, so
          the column's edges land on the grid's own box edges. It leaves the
          same half-box sliver at the left as the text does. */}
      {lineNumbersWidthPx > 0 && (
        <div
          className="absolute pointer-events-none"
          style={{ top: 0, bottom: 0, left: lineNumbersLeftPx, width: lineNumbersWidthPx, backgroundColor: 'var(--color-gutter-bg)', zIndex: 2 }}
        />
      )}
      {flagsWidthPx > 0 && (
        <div
          className="absolute pointer-events-none"
          style={{ top: 0, bottom: 0, left: flagsLeftPx, width: flagsWidthPx, backgroundColor: 'var(--color-gutter-bg)', zIndex: 2 }}
        />
      )}
      {/* Every box of a flagged line is tinted, not just the flag column's.
          Below the grid lines (zIndex 6 and 7) and the text (10), one step
          above the boundary zones (2), a flag being the more specific of the
          two. */}
      {rows.map((row) => {
        const flag = flagsByLine.get(row.line);
        if (!flag) return null;
        return (
          <div
            key={`tint-${row.line}`}
            className="absolute pointer-events-none"
            style={{
              top: row.topPx,
              left: 0,
              right: 0,
              height: row.heightPx,
              zIndex: 3,
              backgroundColor: flag.severity === 'warning' ? 'var(--color-warning-line)' : 'var(--color-review-line)',
            }}
          />
        );
      })}
      {lineNumbersWidthPx > 0 && (
        <LineNumbers
          rows={rows}
          leftPx={lineNumbersLeftPx}
          widthPx={lineNumbersWidthPx}
          lineHeightPx={lineHeightPx}
          cellWidthPx={cellWidthPx}
          fontFamily={fontFamily}
          fontSizePx={fontSizePx}
        />
      )}
      {flagsWidthPx > 0 && rows.map((row) => {
        const flag = flagsByLine.get(row.line);
        return (
          <div
            key={`flag-${row.line}`}
            className="absolute editor-text select-none"
            style={{
              top: row.topPx,
              left: flagsLeftPx,
              width: flagsWidthPx,
              height: row.heightPx,
              zIndex: 11,
              textAlign: 'center',
              lineHeight: `${lineHeightPx}px`,
              cursor: 'pointer',
            }}
            onClick={() => onFlagClick(row.line)}
            data-secondary-press="action"
            onContextMenu={(event) => onFlagContextMenu(row.line, event)}
          >
            {flag ? (flag.severity === 'warning' ? '!' : '?') : ''}
          </div>
        );
      })}
      {flagsWidthPx > 0 && edges && flaggedLines.some((line) => line < edges.topLine) && (
        <JumpBox
          direction="up" topPx={edges.topBoxTopPx} leftPx={flagsLeftPx} widthPx={flagsWidthPx} heightPx={lineHeightPx}
          onJump={onJump} onClearFlag={(event) => onFlagContextMenu(edges.topLine, event)}
        />
      )}
      {flagsWidthPx > 0 && edges && flaggedLines.some((line) => line > edges.bottomLine) && (
        <JumpBox
          direction="down" topPx={edges.bottomBoxTopPx} leftPx={flagsLeftPx} widthPx={flagsWidthPx} heightPx={lineHeightPx}
          onJump={onJump} onClearFlag={(event) => onFlagContextMenu(edges.bottomLine, event)}
        />
      )}
    </>
  );
}

/**
 * The numbers are smaller than the text, but still one per box of the same
 * grid: the letter-spacing and translateX that center .editor-text's glyphs
 * (index.css) worked out again from this smaller font's own glyph width. The
 * line-height is a whole row's, so the smaller glyph is centered vertically
 * too.
 */
function LineNumbers({ rows, leftPx, widthPx, lineHeightPx, cellWidthPx, fontFamily, fontSizePx }: {
  rows: readonly LineLayoutRow[]; leftPx: number; widthPx: number; lineHeightPx: number; cellWidthPx: number; fontFamily: string; fontSizePx: number;
}) {
  const numberFontSizePx = Math.max(1, Math.round(fontSizePx * 0.67));
  const letterSpacingPx = cellWidthPx - resolveGlyphWidthPx(fontFamily, numberFontSizePx);
  return rows.map((row) => (
    <div
      key={row.line}
      className="absolute pointer-events-none select-none editor-text"
      style={{
        top: row.topPx,
        left: leftPx,
        width: widthPx,
        height: lineHeightPx,
        zIndex: 11,
        textAlign: 'right',
        lineHeight: `${lineHeightPx}px`,
        // The color is opaque and the reader's own alpha is the element's
        // opacity, so a number and its text-shadow fade as one.
        color: 'var(--color-line-number)',
        opacity: 'var(--line-number-opacity)',
        fontSize: `${numberFontSizePx}px`,
        letterSpacing: `${letterSpacingPx}px`,
        transform: `translateX(${letterSpacingPx / 2}px)`,
      }}
    >
      {row.line}
    </div>
  ));
}

/**
 * Says that a flagged line stands past this edge of the screen, and goes to
 * it when pressed. Its place comes from the editor's height alone, not from a
 * drawn row, so it holds still while CM6 draws other lines, and it covers
 * whatever flag box is under it.
 */
function JumpBox({ direction, topPx, leftPx, widthPx, heightPx, onJump, onClearFlag }: {
  direction: 'up' | 'down'; topPx: number; leftPx: number; widthPx: number; heightPx: number;
  onJump: EditorGutterProps['onJump']; onClearFlag: (event: ReactMouseEvent<HTMLDivElement>) => void;
}) {
  return (
    <div
      className="absolute editor-text select-none"
      style={{
        top: topPx,
        left: leftPx,
        width: widthPx,
        height: heightPx,
        zIndex: 12,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: '0.7em',
        cursor: 'pointer',
        backgroundColor: 'var(--color-gutter-bg)',
        color: 'var(--color-editor-edit-text)',
      }}
      onClick={(event) => onJump(direction, event.currentTarget)}
      data-secondary-press="action"
      onContextMenu={onClearFlag}
    >
      <span className={`fa-solid fa-${direction}-long`} aria-hidden="true" />
    </div>
  );
}
