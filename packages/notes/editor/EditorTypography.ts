import { TEXT_LINE_HEIGHT, TEXT_SIZE_PX } from '../reader/readerFont';
import { monoFontFamily, type MonoFontKey } from '@thockdown/visualizer/visualizer/visualizerFonts';

export type EditorRuntimeMetrics = {
  fontSizePx: number;
  lineHeightPx: number;
  glyphWidthPx: number;
  cellWidthPx: number;
};

export const DEFAULT_EDITOR_STYLE: MonoFontKey = 'novamono';

// The size and line height sliders are the same in the edit and the render view.
export const EDITOR_FONT_SIZE_MIN_PX = TEXT_SIZE_PX.min;
export const EDITOR_FONT_SIZE_MAX_PX = TEXT_SIZE_PX.max;
export const EDITOR_FONT_SIZE_STEP_PX = TEXT_SIZE_PX.step;
export const DEFAULT_EDITOR_FONT_SIZE_PX = TEXT_SIZE_PX.initial;
/** The edit and render views' default in double size mode, where the page itself is doubled. */
export const DEFAULT_DOUBLE_SIZE_EDITOR_FONT_SIZE_PX = 12;

export const EDITOR_LINE_HEIGHT_MULTIPLIER_MIN = TEXT_LINE_HEIGHT.min;
export const EDITOR_LINE_HEIGHT_MULTIPLIER_MAX = TEXT_LINE_HEIGHT.max;
export const EDITOR_LINE_HEIGHT_MULTIPLIER_STEP = TEXT_LINE_HEIGHT.step;
export const DEFAULT_EDITOR_LINE_HEIGHT_MULTIPLIER = TEXT_LINE_HEIGHT.initial;

export const DEFAULT_EDITOR_GLYPH_SIDE_GAP_PX = 1;
export const EDITOR_GLYPH_PADDING_MIN_PX = 0;
export const EDITOR_GLYPH_PADDING_MAX_PX = 4;
export const EDITOR_GLYPH_PADDING_STEP_PX = 0.5;
const MIN_EDITOR_GLYPH_SIDE_GAP_PX = 0;
const MAX_EDITOR_GLYPH_SIDE_GAP_PX = 4;

// Padding steps in 0.5px increments: 0.5 widens the box by 1px total
// (0.5px added to each side of the glyph).
export function roundEditorGlyphPaddingPx(value: number): number {
  return Math.round(value * 2) / 2;
}

// Ratio of a monospace glyph's advance width to its font size, e.g. 10px
// glyph width at 16px font size. Only used as a fallback when the canvas
// measurement below is unavailable -- close enough across the font list
// that a single ratio (rather than a per-size table) is fine here.
const FALLBACK_GLYPH_WIDTH_RATIO = 0.625;

/** The editor's font family for `style`, its default's for a key it does not know. */
export function resolveEditorFontFamily(style: MonoFontKey): string {
  return monoFontFamily(style, DEFAULT_EDITOR_STYLE);
}

let glyphMeasureContext: CanvasRenderingContext2D | null | undefined;

function getGlyphMeasureContext(): CanvasRenderingContext2D | null {
  if (glyphMeasureContext !== undefined) {
    return glyphMeasureContext;
  }

  if (typeof document === 'undefined') {
    glyphMeasureContext = null;
    return glyphMeasureContext;
  }

  const canvas = document.createElement('canvas');
  glyphMeasureContext = canvas.getContext('2d');
  return glyphMeasureContext;
}

export function measureMonospaceGlyphWidthPx(fontFamily: string, fontSizePx: number): number | null {
  const context = getGlyphMeasureContext();
  if (!context) return null;

  context.font = `400 ${fontSizePx}px ${fontFamily}`;
  const width = context.measureText('0').width;
  if (!Number.isFinite(width) || width <= 0) {
    return null;
  }

  return width;
}

/** The grid's horizontal pitch for a glyph `glyphWidthPx` wide with `glyphSideGapPx` of x-box padding on each side. */
export function cellWidthForGlyph(glyphWidthPx: number, glyphSideGapPx: number): number {
  return Math.max(1, Math.round(glyphWidthPx + (glyphSideGapPx * 2)));
}

/** How many whole boxes the grid has across a layer `widthPx` wide: they start half a box in from its left edge. */
export function boxesAcross(widthPx: number, cellWidthPx: number): number {
  return Math.max(1, Math.floor((widthPx - Math.round(cellWidthPx / 2)) / cellWidthPx));
}

export function resolveEditorRuntimeMetrics(
  style: MonoFontKey,
  fontSizePxInput: number = DEFAULT_EDITOR_FONT_SIZE_PX,
  lineHeightMultiplierInput: number = DEFAULT_EDITOR_LINE_HEIGHT_MULTIPLIER,
  glyphSideGapPx: number = DEFAULT_EDITOR_GLYPH_SIDE_GAP_PX,
): EditorRuntimeMetrics {
  const fontSizePx = TEXT_SIZE_PX.fit(fontSizePxInput);
  const spacingMultiplier = TEXT_LINE_HEIGHT.fit(lineHeightMultiplierInput);
  const lineHeightPx = Math.max(1, Math.round(fontSizePx * spacingMultiplier));
  const safeGlyphSideGapPx = Math.max(
    MIN_EDITOR_GLYPH_SIDE_GAP_PX,
    Math.min(MAX_EDITOR_GLYPH_SIDE_GAP_PX, roundEditorGlyphPaddingPx(glyphSideGapPx)),
  );
  const fallbackGlyphWidthPx = Math.max(1, fontSizePx * FALLBACK_GLYPH_WIDTH_RATIO);
  const fontFamily = resolveEditorFontFamily(style);
  const measuredGlyphWidthPx = measureMonospaceGlyphWidthPx(fontFamily, fontSizePx);
  const glyphWidthPx = Math.max(1, measuredGlyphWidthPx ?? fallbackGlyphWidthPx);
  // Rounded to a whole px like lineHeightPx above: this is the grid's
  // horizontal pitch (--editor-cell-width feeds background-size's
  // x-component), and a fractional tile width makes the repeating grid
  // pattern drift/shift as it tiles across the width instead of staying
  // pixel-perfect -- same root cause as the lineHeightPx rounding, just on
  // the other axis.
  const cellWidthPx = cellWidthForGlyph(glyphWidthPx, safeGlyphSideGapPx);

  return {
    fontSizePx,
    lineHeightPx,
    glyphWidthPx,
    cellWidthPx,
  };
}

// Same measure-with-fallback logic as resolveEditorRuntimeMetrics's own
// glyphWidthPx, factored out so a *different* font size (e.g. the gutter's
// smaller line-number glyphs) can be measured against the same font family
// without re-deriving cellWidthPx/lineHeightPx for it -- callers that
// already know the real fontFamily string (not just the style key) use this
// directly.
export function resolveGlyphWidthPx(fontFamily: string, fontSizePx: number): number {
  const fallbackGlyphWidthPx = Math.max(1, fontSizePx * FALLBACK_GLYPH_WIDTH_RATIO);
  const measuredGlyphWidthPx = measureMonospaceGlyphWidthPx(fontFamily, fontSizePx);
  return Math.max(1, measuredGlyphWidthPx ?? fallbackGlyphWidthPx);
}
