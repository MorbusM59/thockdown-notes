// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerScrollCurtain, type CurtainSurface } from './scrollCurtain'
import { resolveScrollBridge } from './scrollBridgeRegistry'

/** A pane whose curtain tile is of the size its text is set in. */
describe('the tile a curtain is drawn with', () => {
  let scroller: HTMLElement
  let host: HTMLElement
  let fontPx = 16
  const draw = vi.fn()

  beforeEach(() => {
    vi.stubGlobal('Image', class { src = ''; decode() { return Promise.resolve() } })
    host = document.createElement('div')
    scroller = document.createElement('div')
    host.append(scroller)
    Object.defineProperty(host, 'clientWidth', { value: 300 })
    Object.defineProperty(host, 'clientHeight', { value: 500 })
    fontPx = 16
    draw.mockReset()
    draw.mockImplementation(() => {
      const canvas = document.createElement('canvas')
      canvas.toDataURL = () => `data:tile-${fontPx}`
      return { canvas, heightPx: fontPx * 97 }
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  const surface = (more: Partial<CurtainSurface> = {}): CurtainSurface => ({
    host,
    readTextLayer: () => scroller,
    readTile: () => ({ key: String(fontPx), draw }),
    ...more,
  })
  const journey = () => {
    const bridge = resolveScrollBridge(scroller)
    bridge?.begin(5000, 1)
    const image = host.querySelector<HTMLElement>('.scroll-bridge-band')?.style.backgroundSize
    bridge?.end()
    return image
  }

  it('follows the font size on the next journey', () => {
    registerScrollCurtain(scroller, surface())
    expect(journey()).toBe('100% 1552px')
    fontPx = 24
    expect(journey()).toBe('100% 2328px')
  })

  it('is drawn once while nothing changes', () => {
    registerScrollCurtain(scroller, surface())
    journey()
    journey()
    expect(draw).toHaveBeenCalledTimes(1)
  })

  it('is not read again for a pane that says when it changes', () => {
    const readTile = vi.fn(() => ({ key: String(fontPx), draw }))
    registerScrollCurtain(scroller, surface({ readTile, isPrewarmedOnChange: true }))
    journey()
    journey()
    expect(readTile).toHaveBeenCalledTimes(1)
  })
})
