import type { FontControlsProps } from '@thockdown/interaction/FontControls'
import { isMonoFontKey, MONO_FONTS, type MonoFontKey } from '@thockdown/visualizer/visualizer/visualizerFonts'
import { TEXT_LINE_HEIGHT, TEXT_SIZE_PX, textMeasure } from '../reader/readerFont'
import { DEFAULT_EDITOR_GLYPH_SIDE_GAP_PX, DEFAULT_EDITOR_STYLE, EDITOR_GLYPH_PADDING_MAX_PX, EDITOR_GLYPH_PADDING_MIN_PX, EDITOR_GLYPH_PADDING_STEP_PX } from './EditorTypography'

/**
 * THE EDITOR'S FONT, as `readerFont.ts` is the Reader's: its style and three
 * measures, with the ranges, steps and defaults every app's sliders and
 * stored settings use. The metrics of the box grid follow from it
 * (`resolveEditorRuntimeMetrics`).
 */
export interface EditorFont {
  style: MonoFontKey
  sizePx: number
  /** The room in a box on each side of its letter. */
  boxPaddingPx: number
  /** The height of a box as a multiple of the font size. */
  lineHeight: number
}

export const EDITOR_BOX_PADDING_PX = textMeasure(EDITOR_GLYPH_PADDING_MIN_PX, EDITOR_GLYPH_PADDING_MAX_PX, 1 / EDITOR_GLYPH_PADDING_STEP_PX, DEFAULT_EDITOR_GLYPH_SIDE_GAP_PX)

export const DEFAULT_EDITOR_FONT: EditorFont = {
  style: DEFAULT_EDITOR_STYLE,
  sizePx: TEXT_SIZE_PX.initial,
  boxPaddingPx: EDITOR_BOX_PADDING_PX.initial,
  lineHeight: TEXT_LINE_HEIGHT.initial,
}

/** A stored font, whatever was stored. */
export function sanitizeEditorFont(stored: unknown): EditorFont {
  const from = (typeof stored === 'object' && stored !== null ? stored : {}) as Partial<Record<keyof EditorFont, unknown>>
  return {
    style: isMonoFontKey(from.style) ? from.style : DEFAULT_EDITOR_FONT.style,
    sizePx: TEXT_SIZE_PX.sanitize(from.sizePx),
    boxPaddingPx: EDITOR_BOX_PADDING_PX.sanitize(from.boxPaddingPx),
    lineHeight: TEXT_LINE_HEIGHT.sanitize(from.lineHeight),
  }
}

/** The Editor Font setting, for the font controls both apps draw. `defaultSizePx` is what the size slider resets to. */
export function editorFontControls(font: EditorFont, onChange: (change: Partial<EditorFont>) => void, defaultSizePx: number): FontControlsProps<MonoFontKey> {
  return {
    pickerLabel: 'Editor typography',
    options: MONO_FONTS,
    activeKey: font.style,
    onSelect: (style) => onChange({ style }),
    sliders: [
      {
        id: 'typography-font-size',
        min: TEXT_SIZE_PX.min,
        max: TEXT_SIZE_PX.max,
        step: TEXT_SIZE_PX.step,
        value: font.sizePx,
        trackLabel: 'size',
        ariaLabel: 'Editor font size',
        defaultValue: defaultSizePx,
        onCommit: (value) => onChange({ sizePx: TEXT_SIZE_PX.fit(value) }),
      },
      {
        id: 'editor-glyph-padding',
        min: EDITOR_BOX_PADDING_PX.min,
        max: EDITOR_BOX_PADDING_PX.max,
        step: EDITOR_BOX_PADDING_PX.step,
        value: font.boxPaddingPx,
        trackLabel: 'x-box',
        ariaLabel: 'Editor glyph box horizontal padding in pixels',
        defaultValue: EDITOR_BOX_PADDING_PX.initial,
        onCommit: (value) => onChange({ boxPaddingPx: EDITOR_BOX_PADDING_PX.fit(value) }),
      },
      {
        id: 'typography-spacing',
        min: TEXT_LINE_HEIGHT.min,
        max: TEXT_LINE_HEIGHT.max,
        step: TEXT_LINE_HEIGHT.step,
        value: font.lineHeight,
        trackLabel: 'y-box',
        ariaLabel: 'Editor spacing',
        defaultValue: TEXT_LINE_HEIGHT.initial,
        onCommit: (value) => onChange({ lineHeight: TEXT_LINE_HEIGHT.fit(value) }),
      },
    ],
  }
}
