// Bounds/defaults for the editor's block caret (see packages/notes/editor/CM6Editor.tsx,
// `.thockdown-block-caret` in index.css, and the "Caret" section of
// SidebarOptionsPanel.tsx). Kept separate from appState.ts so the editor and
// the options UI can all import bounds without pulling in
// the persistence types -- same split as cursorSettings.ts, which this file
// deliberately mirrors.
//
// The caret's LOOK is layout-scoped (it lives in UiLayoutLoadout, next to
// highlightColors.caret which supplies the caret's fill colour). How it
// flashes is not: that is the app's global flashing curve, drawn as the caret
// face's opacity by @thockdown/visualizer/shared/caretBlink.ts.


export interface CaretSettings {
  /**
   * Deviation in px from the caret's default box on EVERY side -- 0 is the
   * historical geometry (covering a grid cell's content but not the grid line
   * around it), -1 leaves a 1px gap to the surrounding primary grid lines, +1
   * spills 1px past them. See CM6Editor.tsx's updateCaret for the arithmetic.
   */
  sizeDeviationPx: number
  /** Outline drawn around the caret rectangle. 0 = no outline. */
  outlineWidthPx: number
  /** Halo: a box-shadow with no x/y offset. How far it reaches past the caret. */
  haloSpreadPx: number
  /** Softness of that halo's edge. 0 = a hard ring, the original look. */
  haloBlurPx: number
  outlineColor: string
  haloColor: string
}


// Deliberately symmetric around 0 so the slider's centre detent is the
// historical look; see CaretSettings.sizeDeviationPx.
export const CARET_SIZE_DEVIATION_MIN_PX = -5
export const CARET_SIZE_DEVIATION_MAX_PX = 5
export const CARET_SIZE_DEVIATION_STEP_PX = 1
export const CARET_SIZE_DEVIATION_DEFAULT_PX = 0

export const CARET_OUTLINE_WIDTH_MIN_PX = 0
export const CARET_OUTLINE_WIDTH_MAX_PX = 5
export const CARET_OUTLINE_WIDTH_STEP_PX = 1
export const CARET_OUTLINE_WIDTH_DEFAULT_PX = 0

export const CARET_HALO_SPREAD_MIN_PX = 0
export const CARET_HALO_SPREAD_MAX_PX = 20
export const CARET_HALO_SPREAD_STEP_PX = 1
export const CARET_HALO_SPREAD_DEFAULT_PX = 0

// Blur is independent of spread: a halo can be soft without reaching further
// (blur alone feathers the caret's own edge outward), or reach without
// softening (the hard ring the halo shipped as).
export const CARET_HALO_BLUR_MIN_PX = 0
export const CARET_HALO_BLUR_MAX_PX = 20
export const CARET_HALO_BLUR_STEP_PX = 1
export const CARET_HALO_BLUR_DEFAULT_PX = 0


export const DEFAULT_CARET_OUTLINE_COLOR = 'rgba(0, 0, 0, 0.45)'
export const DEFAULT_CARET_HALO_COLOR = 'rgba(0, 0, 0, 0.18)'

export const DEFAULT_CARET_SETTINGS: CaretSettings = {
  sizeDeviationPx: CARET_SIZE_DEVIATION_DEFAULT_PX,
  outlineWidthPx: CARET_OUTLINE_WIDTH_DEFAULT_PX,
  haloSpreadPx: CARET_HALO_SPREAD_DEFAULT_PX,
  haloBlurPx: CARET_HALO_BLUR_DEFAULT_PX,
  outlineColor: DEFAULT_CARET_OUTLINE_COLOR,
  haloColor: DEFAULT_CARET_HALO_COLOR,
}

/** What the caret's stylesheet (packages/notes/editor/editor.css) reads of a layout's caret, at full strength: the blink is its face's opacity (caretBlink.ts). */
export function caretVariables({ caretOutlineWidthPx, caretOutlineColor, caretHaloSpreadPx, caretHaloBlurPx, caretHaloColor }: {
  caretOutlineWidthPx: number
  caretOutlineColor: string
  caretHaloSpreadPx: number
  caretHaloBlurPx: number
  caretHaloColor: string
}): Record<string, string> {
  return {
    '--caret-outline-width': `${caretOutlineWidthPx}px`,
    '--caret-outline-color': caretOutlineColor,
    '--caret-halo-spread': `${caretHaloSpreadPx}px`,
    '--caret-halo-blur': `${caretHaloBlurPx}px`,
    '--caret-halo-color': caretHaloColor,
  }
}
