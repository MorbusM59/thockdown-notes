import type { FontControlsProps } from '@thockdown/interaction/FontControls'
import { resolvePreviewEdgePaddingPx } from './previewEdgePadding'
import { isReaderStyleKey, READER_STYLES, type ReaderStyleKey } from './readerStyles'
import type { CSSProperties } from 'react'

/**
 * THE READER'S FONT: its style and three measures, each with the range, the
 * steps and the default every app's sliders and stored settings use.
 */
export interface ReaderFont {
  style: ReaderStyleKey
  sizePx: number
  letterSpacingEm: number
  /** Line height as a multiple of the font size. */
  lineHeight: number
}

export interface TextMeasure {
  readonly min: number
  readonly max: number
  readonly step: number
  readonly initial: number
  /** On the nearest step, inside the range. */
  readonly fit: (value: number) => number
  /** A stored value, whatever was stored. */
  readonly sanitize: (stored: unknown) => number
}

/** `stepsPerUnit` rather than the step: a whole number divides without the noise 0.05 brings (1.6000000000000001). */
export function textMeasure(min: number, max: number, stepsPerUnit: number, initial: number): TextMeasure {
  const fit = (value: number) => Math.min(max, Math.max(min, Math.round(value * stepsPerUnit) / stepsPerUnit))
  return {
    min,
    max,
    step: 1 / stepsPerUnit,
    initial,
    fit,
    sanitize: (stored) => (typeof stored === 'number' && Number.isFinite(stored) ? fit(stored) : initial),
  }
}

export const TEXT_SIZE_PX = textMeasure(6, 24, 2, 16)
export const TEXT_LINE_HEIGHT = textMeasure(0.8, 3, 20, 1.6)
export const READER_LETTER_SPACING_EM = textMeasure(-0.25, 0.5, 100, 0)

export const DEFAULT_READER_FONT: ReaderFont = {
  style: 'calibrilight',
  sizePx: TEXT_SIZE_PX.initial,
  letterSpacingEm: READER_LETTER_SPACING_EM.initial,
  lineHeight: TEXT_LINE_HEIGHT.initial,
}

/** A stored font, whatever was stored. */
export function sanitizeReaderFont(stored: unknown): ReaderFont {
  const from = (typeof stored === 'object' && stored !== null ? stored : {}) as Partial<Record<keyof ReaderFont, unknown>>
  return {
    style: isReaderStyleKey(from.style) ? from.style : DEFAULT_READER_FONT.style,
    sizePx: TEXT_SIZE_PX.sanitize(from.sizePx),
    letterSpacingEm: READER_LETTER_SPACING_EM.sanitize(from.letterSpacingEm),
    lineHeight: TEXT_LINE_HEIGHT.sanitize(from.lineHeight),
  }
}

/** What the page (`.markdown-preview`) wears for its size and spacing; its style is the class `style-<key>`. */
export function readerFontStyle({ sizePx, letterSpacingEm, lineHeight }: Omit<ReaderFont, 'style'>): CSSProperties {
  return {
    fontSize: `${sizePx}px`,
    lineHeight,
    letterSpacing: `${letterSpacingEm}em`,
    '--preview-edge-padding': `${resolvePreviewEdgePaddingPx(lineHeight)}px`,
  } as CSSProperties
}

/** The Reader Font setting, for the font controls both apps draw. `defaultSizePx` is what the size slider resets to. */
export function readerFontControls(font: ReaderFont, onChange: (change: Partial<ReaderFont>) => void, defaultSizePx: number): FontControlsProps<ReaderStyleKey> {
  return {
    pickerLabel: 'Reader typography',
    options: READER_STYLES,
    activeKey: font.style,
    onSelect: (style) => onChange({ style }),
    sliders: [
      {
        id: 'reader-font-size',
        min: TEXT_SIZE_PX.min,
        max: TEXT_SIZE_PX.max,
        step: TEXT_SIZE_PX.step,
        value: font.sizePx,
        trackLabel: 'size',
        ariaLabel: 'Render font size',
        defaultValue: defaultSizePx,
        onCommit: (value) => onChange({ sizePx: TEXT_SIZE_PX.fit(value) }),
      },
      {
        id: 'view-letter-spacing',
        min: READER_LETTER_SPACING_EM.min,
        max: READER_LETTER_SPACING_EM.max,
        step: READER_LETTER_SPACING_EM.step,
        value: font.letterSpacingEm,
        trackLabel: 'spacing',
        ariaLabel: 'Render letter spacing in em',
        defaultValue: READER_LETTER_SPACING_EM.initial,
        onCommit: (value) => onChange({ letterSpacingEm: READER_LETTER_SPACING_EM.fit(value) }),
      },
      {
        id: 'reader-line-height',
        min: TEXT_LINE_HEIGHT.min,
        max: TEXT_LINE_HEIGHT.max,
        step: TEXT_LINE_HEIGHT.step,
        value: font.lineHeight,
        trackLabel: 'height',
        ariaLabel: 'Render line height',
        defaultValue: TEXT_LINE_HEIGHT.initial,
        onCommit: (value) => onChange({ lineHeight: TEXT_LINE_HEIGHT.fit(value) }),
      },
    ],
  }
}
