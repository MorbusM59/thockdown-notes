import { describe, expect, it } from 'vitest'
import { wrapPath } from './curtainBand'

const TILE = 100
/** Where the strip stands `atMs` into the wrapped path: the last piece that holds the time. */
function stripAt(points: ReturnType<typeof wrapPath>, atMs: number): number {
  for (let i = 0; i < points.length - 1; i += 2) {
    const [from, to] = [points[i], points[i + 1]]
    if (atMs < from.atMs || atMs > to.atMs || to.atMs === from.atMs) continue
    return from.px + (to.px - from.px) * ((atMs - from.atMs) / (to.atMs - from.atMs))
  }
  throw new Error(`no piece at ${atMs}`)
}
const apart = (a: number, b: number) => { const rest = Math.abs(a - b) % TILE; return Math.min(rest, TILE - rest) }

describe('the path of a strip that stands in for a taller band', () => {
  for (const [name, speed] of [['up', -17], ['down', 17], ['down more than a tile a step', 31], ['nowhere', 0]] as const) {
    it(`shows what the band would, going ${name}`, () => {
      const at = (ms: number) => 40 + speed * ms
      const points = wrapPath(Array.from({ length: 11 }, (_, i) => ({ atMs: i * 4, px: at(i * 4) })), TILE)
      for (const { px } of points) {
        expect(px).toBeGreaterThanOrEqual(-TILE - 1e-6)
        expect(px).toBeLessThanOrEqual(1e-6)
      }
      for (let ms = 0.3; ms < 40; ms += 0.7) expect(apart(stripAt(points, ms), at(ms))).toBeLessThan(1e-6)
      for (let i = 1; i < points.length; i += 1) expect(points[i].atMs).toBeGreaterThanOrEqual(points[i - 1].atMs)
    })
  }

  // Tile heights that are no whole number of pixels, as a reader's font and
  // spacing make them: some of their multiples divide back to just under or
  // over a whole number, which once kept a crossing from ever being passed.
  it('passes every tile, whatever the height of one', () => {
    for (let linePx = 8; linePx <= 60; linePx += 0.1) {
      const tilePx = 97 * linePx
      for (const direction of [1, -1]) {
        const points = wrapPath([{ atMs: 0, px: -direction * 30.5 * tilePx }, { atMs: 1000, px: direction * 30.5 * tilePx }], tilePx)
        expect(points.length).toBeLessThanOrEqual(2 * 63)
        expect(points[points.length - 1].atMs).toBe(1000)
        for (const { px } of points) expect(Math.abs(px + tilePx / 2)).toBeLessThanOrEqual(tilePx / 2 + 1e-6)
      }
    }
  })
})
