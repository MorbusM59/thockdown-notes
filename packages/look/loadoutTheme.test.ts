import { afterEach, describe, expect, it, vi } from 'vitest'
import { BORDER_ALPHA_TOKENS, BOX_SHADOW_ALPHA_TOKENS } from './borderShadowAlphaTokens'
import { applyDocumentTheme, themeFrame } from './loadoutTheme'
import { NEUTRAL_LOADOUT } from './presets'

afterEach(() => vi.unstubAllGlobals())

describe('the document theme', () => {
  it('writes a group of tokens only when its own strength changed, always scaled from the stylesheet', () => {
    vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => 'rgba(0, 0, 0, 0.5)' }))
    let written: Record<string, string> = {}
    const root = { style: { removeProperty: () => '', setProperty: (name: string, value: string) => { written[name] = value } } } as unknown as HTMLElement
    const look = { borderRadiusRegularPx: 6, spacingRegularPx: 8, borderAlphaPercent: 50, boxShadowAlphaPercent: 100 }
    const apply = (next: typeof look) => {
      written = {}
      applyDocumentTheme(root, next)
      return Object.keys(written).filter((name) => BORDER_ALPHA_TOKENS.includes(name) || BOX_SHADOW_ALPHA_TOKENS.includes(name)).sort()
    }
    expect(apply(look)).toEqual([...BORDER_ALPHA_TOKENS, ...BOX_SHADOW_ALPHA_TOKENS].sort())
    const half = written[BORDER_ALPHA_TOKENS[0]]
    expect(apply({ ...look, borderRadiusRegularPx: 7 })).toEqual([])
    expect(written['--border-radius-regular']).toBe('7px')
    expect(apply({ ...look, borderAlphaPercent: 100 })).toEqual([...BORDER_ALPHA_TOKENS].sort())
    expect(apply(look)).toEqual([...BORDER_ALPHA_TOKENS].sort())
    expect(written[BORDER_ALPHA_TOKENS[0]]).toBe(half)
    expect(apply({ ...look, boxShadowAlphaPercent: 0 })).toEqual([...BOX_SHADOW_ALPHA_TOKENS].sort())
  })
})

describe('the theme frame', () => {
  it('keeps the glaze over a change of anything else, and builds it anew for its settings, the invert or the window', () => {
    const glaze = { ...NEUTRAL_LOADOUT.glaze, linearStackCount: 3, linearOpacity: 0.2, gloomOpacity: 0.3 }
    const frame = (change: object = {}) => themeFrame({ ...NEUTRAL_LOADOUT, glaze, ...change }, { isPreviewMode: false }).glaze
    const first = frame()
    expect(first.linear).toContain('gradient')
    expect(frame({ borderRadiusRegularPx: 3, filterSepia: 0.4 })).toBe(first)
    expect(frame({ filterInvert: 1 }).gloom).not.toBe(first.gloom)
    expect(frame({ glaze: { ...glaze, linearSeed: glaze.linearSeed + 1 } }).linear).not.toBe(first.linear)
    vi.stubGlobal('window', { innerWidth: 800, innerHeight: 600 })
    const small = frame()
    expect(small).not.toBe(first)
    expect(frame()).toBe(small)
  })
})
