/**
 * How a visual loadout (a preset's colours, filters, geometry and glaze; see
 * presets.ts) becomes what is on screen. Pure: it takes the loadout's values
 * and returns CSS custom properties, a filter and the overlays to draw, and
 * the caller puts them on its own elements.
 *
 * It exists so the desktop app (App.tsx) and the mobile soundscape app
 * (apps/soundscapes/) draw a preset the same way. Before it, these derivations lived
 * inline in App.tsx, where nothing else could reach them.
 *
 * Deliberately NOT here: textures (rendered to images by a worker and cached
 * by the desktop's main process), the caret and the custom cursor (editor
 * concerns), and layout. A loadout's texture settings are therefore ignored by
 * anything that only uses this module.
 *
 * The element structure the result is meant for is the desktop's, outermost
 * first:
 *   .app-root               style = rootVariables
 *     .app-saturate-wrapper style = wrapperStyle  (the whole scene is filtered once)
 *       .glaze-overlay-stack  (ThemeGlazeLayers)
 *       .app-sheen
 *         .app-shell[.shadow-flip]  style = shellVariables
 *     ThemeBlendOverlays   (invert / colorize, above everything)
 * plus applyDocumentTheme on <html>.
 */
import type { CSSProperties } from 'react'
import { IMAGE_CORRECTION_FILTER_ID, imageCorrectionMatrix, type SceneEffect } from './imageCorrection'
import {
  type HsvaColor,
  hsvaToRgba,
  invertRgbaColor,
  parseCssColorToRgba,
  rgbaToCssColor,
  rgbaToHex,
  rgbaToHsva,
  scaleAlphaInCssValue,
} from './colorMath'
import { sceneOf } from './scene'
import { FALLBACK_TRAIL_COLOR } from './trailColor'

/** Spell checking's outline in a layout saved before it had a colour of its own. */
export { FALLBACK_SPELL_CHECK_COLOR } from './loadouts'
import {
  GLAZE_GLOOM_OPACITY_MAX,
  GLAZE_LINEAR_OPACITY_MAX,
  GLAZE_RADIAL_OPACITY_MAX,
  GLAZE_SHEEN_OPACITY_MAX,
  glazeLayerShare,
  glazeRayFan,
  glazeRayScale,
  type GlazeRayFan,
  type GlazeSettings,
} from './glaze'
import type { UiLayoutLoadout } from './loadouts'
import { BORDER_ALPHA_TOKENS, BOX_SHADOW_ALPHA_TOKENS } from './borderShadowAlphaTokens'
import { clamp } from '@thockdown/interaction/clamp'

/** The part of a loadout that decides how the app looks. */
export type ThemeLoadout = Pick<
  UiLayoutLoadout,
  | 'borderRadiusRegularPx'
  | 'spacingRegularPx'
  | 'borderAlphaPercent'
  | 'boxShadowAlphaPercent'
  | 'highlightColors'
  | 'editorTextColors'
  | 'glaze'
  | 'filterInvert'
  | 'filterSepia'
  | 'filterHueRotate'
  | 'filterBrightness'
  | 'filterContrast'
  | 'filterSaturate'
  | 'filterColorize'
  | 'filterColorizeHue'
>

export interface ThemeOptions {
  /** Selection colour follows the active view: the render view has its own. */
  isPreviewMode: boolean
  /**
   * False when the reader switched color grading off (Options > Performance):
   * every effect but the invert is dropped (scene.ts's `sceneOf`), so the
   * invert alone is drawn as a blend overlay and nothing re-filters the whole
   * page every frame; the image correction follows what is left. The
   * colorize overlay is a blend too, and stays. Absent means on.
   */
  colorGrading?: boolean
}

export interface ThemeGlazeImages {
  linear: string
  radial: string
  gloom: string
  sheen: string
}

export interface ThemeFrame {
  /** For the outermost element. */
  rootVariables: Record<string, string>
  /** For the app shell. Overlaps rootVariables on purpose: see themeFrame. */
  shellVariables: Record<string, string>
  /** For the filter wrapper around the whole scene. */
  wrapperStyle: CSSProperties
  /** Invert drawn as a blend overlay instead of in the filter (see themeFrame). */
  invertViaBlendMode: boolean
  /** Each glaze layer's background image, or 'none' when that layer should not be mounted. */
  glaze: ThemeGlazeImages
  /** The colorize overlay, or null when it should not be mounted. */
  colorize: { hueDeg: number; opacity: number } | null
  /** Whether borders/shadows use their flipped variants (`.shadow-flip`): true for an inverted theme. */
  shadowFlip: boolean
  /** The opaque base background, as #rrggbb. */
  backgroundHex: string
  /**
   * The feColorMatrix values that let an image read correctly through the
   * scene (imageCorrection.ts), or null when nothing needs undoing. Rendered
   * by ThemeLayers.tsx's `ImageCorrectionFilter`; an image opts in through the
   * shell's `--image-correction` variable.
   */
  imageCorrection: string | null
}

function sceneEffectCss(effect: SceneEffect): string {
  switch (effect.kind) {
    case 'hue-rotate':
      return `hue-rotate(${effect.deg}deg)`
    case 'saturate':
      // Four places, as the filter string has always written it.
      return `saturate(${effect.amount.toFixed(4)})`
    default:
      return `${effect.kind}(${effect.amount})`
  }
}


const DEFAULT_BASE_PALETTE_COLOR = '#f9f6f4'
const DEFAULT_PALETTE_LIGHT = '#f5f3f2'
const DEFAULT_PALETTE_MID = '#e9e5e2'
const DEFAULT_PALETTE_DARK = '#ece8e4'
const DEFAULT_PALETTE_INPUT = '#ffffff'
const DEFAULT_PALETTE_SHADOW_LO = '#fcf9f677'
const DEFAULT_PALETTE_SHADOW_MID = '#fcf9f6bb'
const DEFAULT_PALETTE_SHADOW_HI = '#fcf9f6ee'

const GLAZE_RADIAL_CORNERS = ['top left', 'top right', 'bottom right', 'bottom left'] as const

type DerivedPaletteColors = {
  parchmentLightest: string
  parchmentLight: string
  parchmentMid: string
  parchmentDark: string
  parchmentInput: string
  shadowWhiteLo: string
  shadowWhiteMid: string
  shadowWhiteHi: string
}

function derivePaletteTokensFromBaseColor(baseColorCss: string): DerivedPaletteColors {
  const fallbackBase = parseCssColorToRgba(DEFAULT_BASE_PALETTE_COLOR) ?? { r: 249, g: 246, b: 244, a: 1 }
  const baseRgba = parseCssColorToRgba(baseColorCss) ?? fallbackBase
  const baseHsva = rgbaToHsva(baseRgba)
  const defaultBaseHsva = rgbaToHsva(fallbackBase)
  const safeBaseDefaultV = Math.max(0.0001, defaultBaseHsva.v)

  const defaultLightHsva = rgbaToHsva(parseCssColorToRgba(DEFAULT_PALETTE_LIGHT) ?? fallbackBase)
  const defaultMidHsva = rgbaToHsva(parseCssColorToRgba(DEFAULT_PALETTE_MID) ?? fallbackBase)
  const defaultDarkHsva = rgbaToHsva(parseCssColorToRgba(DEFAULT_PALETTE_DARK) ?? fallbackBase)
  const defaultInputHsva = rgbaToHsva(parseCssColorToRgba(DEFAULT_PALETTE_INPUT) ?? fallbackBase)

  const defaultShadowLo = parseCssColorToRgba(DEFAULT_PALETTE_SHADOW_LO) ?? { ...fallbackBase, a: 0.466 }
  const defaultShadowMid = parseCssColorToRgba(DEFAULT_PALETTE_SHADOW_MID) ?? { ...fallbackBase, a: 0.733 }
  const defaultShadowHi = parseCssColorToRgba(DEFAULT_PALETTE_SHADOW_HI) ?? { ...fallbackBase, a: 0.933 }
  const defaultShadowLoHsva = rgbaToHsva(defaultShadowLo)
  const defaultShadowMidHsva = rgbaToHsva(defaultShadowMid)
  const defaultShadowHiHsva = rgbaToHsva(defaultShadowHi)

  const withScaledValue = (valueScale: number, alpha = 1): string => {
    const nextHsva: HsvaColor = {
      h: baseHsva.h,
      s: baseHsva.s,
      v: clamp(baseHsva.v * valueScale, 0, 1),
      a: clamp(alpha, 0, 1),
    }
    return rgbaToCssColor(hsvaToRgba(nextHsva))
  }

  return {
    parchmentLightest: rgbaToCssColor({ ...baseRgba}),
    parchmentLight: withScaledValue(defaultLightHsva.v / safeBaseDefaultV, 1),
    parchmentMid: withScaledValue(defaultMidHsva.v / safeBaseDefaultV, 1),
    parchmentDark: withScaledValue(defaultDarkHsva.v / safeBaseDefaultV, 1),
    parchmentInput: withScaledValue(defaultInputHsva.v / safeBaseDefaultV, 1),
    shadowWhiteLo: withScaledValue(defaultShadowLoHsva.v / safeBaseDefaultV, defaultShadowLo.a),
    shadowWhiteMid: withScaledValue(defaultShadowMidHsva.v / safeBaseDefaultV, defaultShadowMid.a),
    shadowWhiteHi: withScaledValue(defaultShadowHiHsva.v / safeBaseDefaultV, defaultShadowHi.a),
  }
}

// Border/box-shadow tokens can reference other custom properties (e.g.
// `--btn-shadow-active` embeds `var(--color-shadow-white)`), and
// getComputedStyle().getPropertyValue() returns custom properties verbatim,
// unresolved. Inline every var() reference (recursively, since palette
// tokens can chain) so scaleAlphaInCssValue sees the literal colors.
function resolveCssVarValueDeep(rawValue: string, rootStyle: CSSStyleDeclaration, depth = 0): string {
  if (depth > 6) return rawValue
  let sawVar = false
  const resolved = rawValue.replace(/var\(\s*(--[a-zA-Z0-9-]+)\s*(?:,\s*([^)]+))?\)/g, (_match, name: string, fallback?: string) => {
    sawVar = true
    const resolvedValue = rootStyle.getPropertyValue(name).trim()
    return resolvedValue || (fallback ? fallback.trim() : '')
  })
  return sawVar ? resolveCssVarValueDeep(resolved, rootStyle, depth + 1) : resolved
}

function mulberry32(seed: number): () => number {
  let state = (seed >>> 0) + 0x6d2b79f5
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** One `background-image` per linear stack, in stacking order (the first is drawn on top). */
export function buildLinearGlazeLayers(settings: GlazeSettings): string[] {
  // Sized for the window as it is when the glaze is built; a resize does not
  // rebuild the still glaze, so the point keeps its place in px.
  const fan = typeof window === 'undefined' ? glazeRayFan(settings, 1920, 1080) : glazeRayFan(settings, window.innerWidth, window.innerHeight)
  return buildLinearGlazeStacks(settings, 45).map((stack) => fannedStackImage(stack.stripes, stack.periodPx, fan))
}

/**
 * The linear stacks as `buildLinearGlazeLayers` draws them, at a gradient
 * angle of the caller's choosing, each with the length its pattern repeats
 * over (`periodPx`, measured along the gradient): a stack shifted by a whole
 * period along the gradient looks exactly the same, which is what lets the
 * visualizer move one without bound (`parallaxSway.ts`).
 */
/** One lit stripe of a linear stack: where it starts and ends along the gradient, in px from the period's start, and its colour (0..255, alpha 0..1). */
export type GlazeStripe = { startPx: number; endPx: number; rgba: [number, number, number, number] }

export function buildLinearGlazeStacks(settings: GlazeSettings, angleDeg: number): Array<{ image: string; periodPx: number; stripes: GlazeStripe[] }> {
  if (settings.linearStackCount <= 0 || settings.linearOpacity <= 0) return []

  const rand = mulberry32(settings.linearSeed)
  const averageDistancePx = 28 + (rand() * 128)
  const lightRatio = 0.2 + (rand() * 0.65)
  const layers: Array<{ image: string; periodPx: number; stripes: GlazeStripe[] }> = []

  for (let layerIndex = 0; layerIndex < settings.linearStackCount; layerIndex += 1) {
    const phase = rand() * averageDistancePx
    // Index 0 is the nearest stack, drawn on top.
    const share = glazeLayerShare(settings.linearStackCount > 1 ? 1 - layerIndex / (settings.linearStackCount - 1) : 1, settings.linearSpread)
    const stops: string[] = []
    const stripes: GlazeStripe[] = []
    let cursor = 0
    let lastStop = 0

    for (let stripIndex = 0; stripIndex < 18; stripIndex += 1) {
      const distance = Math.max(12, averageDistancePx * (0.55 + (rand() * 1.05)))
      const litWidth = Math.max(3, distance * lightRatio * (0.7 + (rand() * 0.65)))
      const clearWidth = Math.max(4, distance - litWidth)
      const lightAlpha = clamp(settings.linearOpacity * (0.55 + (rand() * 0.9)), 0, GLAZE_LINEAR_OPACITY_MAX) * share
      const warmJitter = Math.round((rand() * 22) - 11)
      const red = clamp(245 + warmJitter, 0, 255)
      const green = clamp(245 + warmJitter, 0, 255)
      const blue = clamp(255 - Math.round(rand() * 18), 0, 255)
      const clearEnd = cursor + clearWidth
      const lightEnd = clearEnd + litWidth
      stops.push(`transparent ${Math.max(0, cursor - phase).toFixed(1)}px`)
      stops.push(`transparent ${Math.max(0, clearEnd - phase).toFixed(1)}px`)
      stops.push(`rgba(${red}, ${green}, ${blue}, ${lightAlpha.toFixed(3)}) ${Math.max(0, clearEnd - phase).toFixed(1)}px`)
      stops.push(`rgba(${red}, ${green}, ${blue}, ${lightAlpha.toFixed(3)}) ${Math.max(0, lightEnd - phase).toFixed(1)}px`)
      stripes.push({ startPx: Math.max(0, clearEnd - phase), endPx: Math.max(0, lightEnd - phase), rgba: [red, green, blue, Number(lightAlpha.toFixed(3))] })
      lastStop = Number(Math.max(0, lightEnd - phase).toFixed(1))
      cursor += distance
    }

    // The pattern repeats over its last stop, the first being at 0; the
    // period is the rounded figure the gradient itself was written with.
    layers.push({ image: `repeating-linear-gradient(${angleDeg}deg, ${stops.join(', ')})`, periodPx: lastStop, stripes })
  }

  return layers
}

/**
 * A stack drawn by the fan (`glazeRayFan` says how a pixel reads its
 * pattern): parallel, a linear gradient across the fan with the stops
 * tightened by the density; converging, a conic gradient around the
 * vanishing point, starting from the direction back to the centre, the
 * pattern's px turned into degrees by `glazeRayScale`. The repeat need not
 * close a turn: its seam lies off screen (`glazeRayScale`).
 */
function fannedStackImage(stripes: GlazeStripe[], periodPx: number, fan: GlazeRayFan): string {
  const parallel = fan.k === 0
  const unitPerPx = parallel ? 1 / fan.density : 180 / (Math.PI * glazeRayScale(fan))
  const unit = parallel ? 'px' : 'deg'
  const at = (px: number) => `${(px * unitPerPx).toFixed(3)}${unit}`
  const stops: string[] = []
  for (const { startPx, endPx, rgba: [r, g, b, a] } of stripes) {
    const color = `rgba(${r}, ${g}, ${b}, ${a})`
    stops.push(`transparent ${at(startPx)}`, `${color} ${at(startPx)}`, `${color} ${at(endPx)}`, `transparent ${at(endPx)}`)
  }
  stops.push(`transparent ${at(periodPx)}`)
  if (parallel) return `repeating-linear-gradient(${fan.acrossDeg}deg, ${stops.join(', ')})`
  // Placed in percent of the screen, so a change of the window's CSS size
  // (double size mode is a zoom) keeps the point where it was relative to
  // the centre; the fan was sized for this window (`buildLinearGlazeLayers`).
  const distance = 1 / fan.k
  const x = ((fan.normal.x * distance * 100) / fan.widthPx).toFixed(3)
  const y = ((fan.normal.y * distance * 100) / fan.heightPx).toFixed(3)
  const from = (Math.atan2(-fan.normal.x, fan.normal.y) * 180) / Math.PI
  return `repeating-conic-gradient(from ${from.toFixed(2)}deg at calc(50% + ${x}%) calc(50% + ${y}%), ${stops.join(', ')})`
}

/** One `background-image` per radial source, in stacking order (the first is drawn on top). */
export function buildRadialGlazeLayers(settings: GlazeSettings): string[] {
  if (settings.radialCount <= 0 || settings.radialOpacity <= 0) return []

  const rand = mulberry32(settings.radialSeed)
  const layers: string[] = []

  const nextPrismaticRgb = (): [number, number, number] => {
    const channels: [number, number, number] = [0, 0, 0]
    const channelOrder: [number, number, number] = [0, 1, 2]

    for (let i = channelOrder.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rand() * (i + 1))
      const temp = channelOrder[i]
      channelOrder[i] = channelOrder[j]
      channelOrder[j] = temp
    }

    channels[channelOrder[0]] = 255
    channels[channelOrder[1]] = 127 + Math.round(rand() * 128)
    channels[channelOrder[2]] = 0
    return channels
  }

  for (let index = 0; index < settings.radialCount; index += 1) {
    const corner = GLAZE_RADIAL_CORNERS[index % GLAZE_RADIAL_CORNERS.length]
    const [innerR, innerG, innerB] = nextPrismaticRgb()
    const [midR, midG, midB] = nextPrismaticRgb()
    const [outerR, outerG, outerB] = nextPrismaticRgb()
    const radiusInner = Math.round(18 + (rand() * 14))
    const radiusMid = Math.round(46 + (rand() * 20))
    const radiusOuter = Math.round(74 + (rand() * 22))
    const alphaScale = clamp(settings.radialOpacity * (0.8 + (rand() * 0.7)), 0, GLAZE_RADIAL_OPACITY_MAX)
    const alphaInner = clamp(alphaScale * (1.0 + (rand() * 0.2)), 0, GLAZE_RADIAL_OPACITY_MAX)
    const alphaMid = clamp(alphaScale * (0.8 + (rand() * 0.2)), 0, GLAZE_RADIAL_OPACITY_MAX)
    const alphaOuter = clamp(alphaScale * (0.52 + (rand() * 0.2)), 0, GLAZE_RADIAL_OPACITY_MAX)
    layers.push(
      `radial-gradient(circle at ${corner}, rgba(${innerR}, ${innerG}, ${innerB}, ${alphaInner.toFixed(3)}) ${radiusInner}%, rgba(${midR}, ${midG}, ${midB}, ${alphaMid.toFixed(3)}) ${radiusMid}%, rgba(${outerR}, ${outerG}, ${outerB}, ${alphaOuter.toFixed(3)}) ${radiusOuter}%, transparent 100%)`,
    )
  }

  return layers
}

function buildGloomGlazeLayer(settings: GlazeSettings, useLightColor: boolean): string {
  if (settings.gloomOpacity <= 0) return 'none'
  const centerPct = clamp(settings.gloomPosition, -0.5, 1.5) * 100
  const edgeScale = clamp(settings.gloomShape, 0, 2)
  const edgeAlpha = clamp(settings.gloomOpacity * edgeScale, 0, GLAZE_GLOOM_OPACITY_MAX)
  const centerAlpha = clamp(settings.gloomOpacity, 0, GLAZE_GLOOM_OPACITY_MAX)
  const channel = useLightColor ? 255 : 0
  return `linear-gradient(180deg, rgba(${channel}, ${channel}, ${channel}, ${edgeAlpha.toFixed(3)}) -100%, rgba(${channel}, ${channel}, ${channel}, ${centerAlpha.toFixed(3)}) ${centerPct.toFixed(1)}%, rgba(${channel}, ${channel}, ${channel}, ${edgeAlpha.toFixed(3)}) 200%)`
}

function buildSheenGlazeLayer(settings: GlazeSettings, useDarkColor: boolean): string {
  if (settings.sheenOpacity <= 0) return 'none'
  const centerPct = clamp(settings.sheenPosition, -0.5, 1.5) * 100
  const edgeScale = clamp(settings.sheenShape, 0, 2)
  const edgeAlpha = clamp(settings.sheenOpacity * edgeScale, 0, GLAZE_SHEEN_OPACITY_MAX)
  const centerAlpha = clamp(settings.sheenOpacity, 0, GLAZE_SHEEN_OPACITY_MAX)
  const channel = useDarkColor ? 0 : 255
  return `linear-gradient(180deg, rgba(${channel}, ${channel}, ${channel}, ${edgeAlpha.toFixed(3)}) -100%, rgba(${channel}, ${channel}, ${channel}, ${centerAlpha.toFixed(3)}) ${centerPct.toFixed(1)}%, rgba(${channel}, ${channel}, ${channel}, ${edgeAlpha.toFixed(3)}) 200%)`
}


function textRamp(textBase: string): Record<string, string> {
  const rgba = parseCssColorToRgba(textBase) ?? { r: 0, g: 0, b: 0, a: 0.867 }
  const ramp: Record<string, string> = {}
  for (const step of [90, 80, 70, 60, 50, 40, 30, 20, 10]) {
    ramp[`--color-text-${step}`] = rgbaToCssColor({ ...rgba, a: clamp(rgba.a * (step / 100), 0, 1) })
  }
  return ramp
}

/** An embossing's dark edge is this share as strong as its light one. */
const EMBOSS_SECONDARY_ALPHA = 0.22

function embossSecondary(primary: string): string {
  const rgba = parseCssColorToRgba(primary) ?? { r: 255, g: 255, b: 255, a: 1 }
  return rgbaToCssColor(invertRgbaColor(rgba, EMBOSS_SECONDARY_ALPHA))
}

/**
 * The glaze last built, with everything it was built from (the window's size
 * included: the fan is drawn for it). Up to six stacks of eighteen stripes
 * are most of what a theme frame costs, and a step of a color, a filter or a
 * radius changes none of them. Settings are compared by identity; they are
 * replaced, never written to.
 */
let builtGlaze: { settings: GlazeSettings; inverted: boolean; widthPx: number; heightPx: number; images: ThemeGlazeImages } | null = null

function glazeImagesOf(settings: GlazeSettings, inverted: boolean): ThemeGlazeImages {
  const widthPx = typeof window === 'undefined' ? 0 : window.innerWidth
  const heightPx = typeof window === 'undefined' ? 0 : window.innerHeight
  if (builtGlaze && builtGlaze.settings === settings && builtGlaze.inverted === inverted && builtGlaze.widthPx === widthPx && builtGlaze.heightPx === heightPx) return builtGlaze.images
  const images: ThemeGlazeImages = {
    linear: buildLinearGlazeLayers(settings).join(', ') || 'none',
    radial: buildRadialGlazeLayers(settings).join(', ') || 'none',
    gloom: buildGloomGlazeLayer(settings, inverted),
    sheen: buildSheenGlazeLayer(settings, inverted),
  }
  builtGlaze = { settings, inverted, widthPx, heightPx, images }
  return images
}

/**
 * Everything a loadout decides about the look, for the elements named in the
 * module comment.
 *
 * rootVariables and shellVariables overlap (geometry, emboss, the text ramp):
 * that is how App.tsx has always set them, and an element between the two
 * that redefines one of them would otherwise change what the shell sees. The
 * surface colours are set on the shell only, so what sits outside it
 * (tooltips, overlays) keeps the stylesheet's defaults for them, as before.
 *
 * Invert is the theming primitive every dark preset uses, so it is treated as
 * binary (> 0.5). When it is the ONLY active effect it is drawn as a
 * `difference` blend overlay rather than a filter: a filter re-rasterizes the
 * whole subtree on every repaint underneath it, an overlay only changes how
 * an already-current frame composites. Whenever sepia, brightness, contrast
 * or saturate are also active, invert stays first in the filter chain, since
 * it does not commute with them and moving it would change every tuned dark
 * preset.
 */
export function themeFrame(loadout: ThemeLoadout, options: ThemeOptions): ThemeFrame {
  const colors = loadout.highlightColors
  const inverted = loadout.filterInvert > 0.5
  const palette = derivePaletteTokensFromBaseColor(colors.base)
  const lineNumberRgba = parseCssColorToRgba(colors.lineNumber) ?? { r: 0, g: 0, b: 0, a: 0.6 }

  const glaze = glazeImagesOf(loadout.glaze, inverted)

  const embossUiSecondary = embossSecondary(colors.textEmbossUi)
  const shared: Record<string, string> = {
    '--border-radius-regular': `${loadout.borderRadiusRegularPx}px`,
    '--border-radius-small': `${Math.max(0, loadout.borderRadiusRegularPx / 2)}px`,
    '--spacing-regular': `${loadout.spacingRegularPx}px`,
    '--text-shadow-emboss-main': colors.textEmbossUi,
    '--text-shadow-emboss-secondary': embossUiSecondary,
    '--text-shadow-emboss-ui-main': colors.textEmbossUi,
    '--text-shadow-emboss-ui-secondary': embossUiSecondary,
    '--text-shadow-emboss-edit-main': colors.textEmbossEdit,
    '--text-shadow-emboss-edit-secondary': embossSecondary(colors.textEmbossEdit),
    '--text-shadow-emboss-render-main': colors.textEmbossRender,
    '--text-shadow-emboss-render-secondary': embossSecondary(colors.textEmbossRender),
    '--text-shadow-emboss-secondary-alpha': String(EMBOSS_SECONDARY_ALPHA),
    '--color-text-base': colors.textBase,
    ...textRamp(colors.textBase),
  }

  const rootVariables: Record<string, string> = {
    ...shared,
    '--glaze-linear-background-image': glaze.linear,
    '--glaze-radial-background-image': glaze.radial,
    '--glaze-gloom-background-image': glaze.gloom,
    '--glaze-sheen-background-image': glaze.sheen,
    '--palette-parchment-lightest': palette.parchmentLightest,
    '--palette-parchment-light': palette.parchmentLight,
    '--palette-parchment-mid': palette.parchmentMid,
    '--palette-parchment-dark': palette.parchmentDark,
    '--palette-parchment-input': palette.parchmentInput,
    '--palette-shadow-white-lo': palette.shadowWhiteLo,
    '--palette-shadow-white-mid': palette.shadowWhiteMid,
    '--palette-shadow-white-hi': palette.shadowWhiteHi,
  }

  const shellVariables: Record<string, string> = {
    ...shared,
    '--color-bg-regular': colors.background,
    '--color-bg-leading': colors.topBackground,
    '--color-bg-trailing': colors.bottomBackground,
    '--color-grid-outline': colors.gridOutline,
    '--color-grid-bg': colors.grid,
    '--color-gutter-bg': colors.gutterBackground,
    '--color-immersive-scroll-thumb': colors.immersiveScrollThumb,
    // A loadout saved before the trail existed has no colour for it: the default faint amber.
    '--color-typing-trail': colors.flowTrail ?? FALLBACK_TRAIL_COLOR,
    '--color-spell-check': colors.spellCheck,
    '--color-review-line': colors.reviewLine,
    '--color-warning-line': colors.warningLine,
    // Opaque, with the chosen alpha applied as opacity on the whole number:
    // the glyph and its emboss shadow then fade as one unit.
    '--color-line-number': rgbaToCssColor({ ...lineNumberRgba, a: 1 }),
    '--line-number-opacity': String(lineNumberRgba.a),
    '--color-caret': colors.caret,
    '--color-selection': options.isPreviewMode ? colors.selectionRender : colors.selectionEdit,
    // The ACCENT colour: section labels, the empty-note plate, the
    // visualizer's centre face. (Its field keeps its old name, inputFields.)
    '--color-accent': colors.inputFields,
    // THE BACKDROP SURFACE: what every recessed panel is drawn as -- the back
    // panel texture over the app's one base colour, with no colour of its own (the
    // sidebar, the toolbar, the window controls, the display-mode buttons,
    // input fields, scroll tracks). Declared HERE, on the shell, rather than
    // in tokens.css on :root, because a custom property's own var()s resolve
    // on the element that declares it: the texture image (App.tsx's
    // `--backdrop-texture`) and the flipped border and shadow (`.shadow-flip`)
    // exist on the shell and not on :root. tokens.css carries the same three
    // for anything outside a shell, untextured. The BORDER is the one shared
    // edge (tokens.css, THE EDGE), resolved on :root on purpose: it stays dark
    // in both modes, where a border re-resolved here would take the flip.
    // The texture is painted over the app base (the colour the window wrapper
    // paints, which may carry alpha) over the page's own white, so a back
    // panel is an opaque canvas of its own: the Chrome texture
    // (.app-grid::before) never shows through where the back panel's mask
    // thins out.
    '--backdrop-surface-background': 'var(--backdrop-texture, none) 0 0 / var(--texture-tile-size) var(--texture-tile-size) repeat, var(--backdrop-surface-base)',
    '--backdrop-surface-base': 'linear-gradient(var(--palette-parchment-lightest), var(--palette-parchment-lightest)) #ffffff',
    '--backdrop-surface-border': 'var(--edge-border)',
    '--backdrop-surface-shadow': 'var(--box-shadow-inverted)',
    '--btn-bg-default': colors.appButtons,
    '--canonical-handle-bg': colors.appButtons,
    '--color-editor-edit-text': loadout.editorTextColors.editorEditText,
    '--color-editor-render-text': loadout.editorTextColors.editorRenderText,
    '--markdown-headline-color': colors.markdownHeadline,
    '--markdown-list-color': colors.markdownList,
    '--markdown-blockquote-color': colors.markdownBlockquote,
    '--markdown-code-color': colors.markdownCode,
    '--markdown-checked-color': colors.markdownChecked,
    '--markdown-unchecked-color': colors.markdownUnchecked,
  }

  // The scene's effects as DATA (scene.ts), so the filter string, the
  // image correction and the trail colour's fit are read off one
  // description and cannot disagree about what the scene does.
  const scene = sceneOf(loadout, options.colorGrading !== false)
  const { filterEffects, invertViaBlendMode, colorize } = scene
  const wrapperStyle: CSSProperties = { backgroundColor: 'var(--palette-parchment-lightest)' }
  if (filterEffects.length > 0) wrapperStyle.filter = filterEffects.map(sceneEffectCss).join(' ')
  // What an image is actually seen through: the filter, plus the blend
  // overlay's exact full invert when invert is drawn that way. (The colorize
  // overlay is a tint, part of the room like sepia, and is not undone.)
  const imageCorrection = imageCorrectionMatrix(
    invertViaBlendMode ? [{ kind: 'invert', amount: 1 }] : filterEffects,
  )
  // An image opts in with `filter: var(--image-correction)`. On the shell, so
  // a document without the shell (the PDF export) gets no correction -- it is
  // not seen through the scene either.
  shellVariables['--image-correction'] = imageCorrection ? `url(#${IMAGE_CORRECTION_FILTER_ID})` : 'none'

  const baseRgba = parseCssColorToRgba(palette.parchmentLightest) ?? { r: 249, g: 246, b: 244, a: 1 }

  return {
    rootVariables,
    shellVariables,
    wrapperStyle,
    invertViaBlendMode,
    glaze,
    colorize,
    shadowFlip: inverted,
    imageCorrection,
    backgroundHex: rgbaToHex({ ...baseRgba, a: 1 }).slice(0, 7),
  }
}

/**
 * Per document root: the stylesheet's own value of each border/shadow token,
 * read once, and the strength each group was last written at.
 */
interface DocumentTokens { bases: Map<string, string>; borderAlpha: number | null; shadowAlpha: number | null }
const documentTokens = new WeakMap<HTMLElement, DocumentTokens>()

/**
 * What a loadout sets on the document root (<html>) rather than on an app
 * element: geometry, and the border and shadow strength, which scale the
 * alpha of every border/shadow token in tokens.css (this package). Each token is
 * scaled from the stylesheet's ORIGINAL value, captured the first time it is
 * read, so repeated changes never compound.
 */
export function applyDocumentTheme(root: HTMLElement, loadout: Pick<ThemeLoadout, 'borderRadiusRegularPx' | 'spacingRegularPx' | 'borderAlphaPercent' | 'boxShadowAlphaPercent'>): void {
  let tokens = documentTokens.get(root)
  if (!tokens) {
    tokens = { bases: new Map(), borderAlpha: null, shadowAlpha: null }
    documentTokens.set(root, tokens)
    // The bases are the STYLESHEET's values, so any value a previous copy of
    // this module wrote inline is taken off first. Without this, a module
    // reload (a hot update in development) read its own scaled output back as
    // the original: at a shadow strength of 0 every shadow became 0 for good
    // and the slider stopped doing anything.
    for (const token of [...BORDER_ALPHA_TOKENS, ...BOX_SHADOW_ALPHA_TOKENS]) root.style.removeProperty(token)
  }
  // Every base is READ before anything is written. A custom property set on
  // the root is inherited by the whole document, so reading the computed
  // style after such a write restyles the whole document on the spot: read
  // and written token by token, the first call (at start-up, where none is
  // known yet) restyled the document once per token, about eighty times, and
  // a token whose stylesheet value refers to another
  // (`--btn-border-default: var(--color-border-dark-30)`) read the other one
  // already scaled and was scaled twice.
  const { bases } = tokens
  const missing = [...BORDER_ALPHA_TOKENS, ...BOX_SHADOW_ALPHA_TOKENS].filter((token) => !bases.has(token))
  if (missing.length > 0) {
    const computed = getComputedStyle(root)
    for (const token of missing) bases.set(token, resolveCssVarValueDeep(computed.getPropertyValue(token).trim(), computed))
  }
  root.style.setProperty('--border-radius-regular', `${loadout.borderRadiusRegularPx}px`)
  root.style.setProperty('--border-radius-small', `${Math.max(0, loadout.borderRadiusRegularPx / 2)}px`)
  root.style.setProperty('--spacing-regular', `${loadout.spacingRegularPx}px`)
  const scale = (group: readonly string[], factor: number) => {
    for (const token of group) root.style.setProperty(token, scaleAlphaInCssValue(bases.get(token)!, factor))
  }
  // About eighty tokens between them, so each group is written only when its
  // own strength changed, not with every step of a radius or spacing slider.
  if (tokens.borderAlpha !== loadout.borderAlphaPercent) {
    tokens.borderAlpha = loadout.borderAlphaPercent
    scale(BORDER_ALPHA_TOKENS, loadout.borderAlphaPercent / 100)
  }
  if (tokens.shadowAlpha !== loadout.boxShadowAlphaPercent) {
    tokens.shadowAlpha = loadout.boxShadowAlphaPercent
    scale(BOX_SHADOW_ALPHA_TOKENS, loadout.boxShadowAlphaPercent / 100)
  }
}
