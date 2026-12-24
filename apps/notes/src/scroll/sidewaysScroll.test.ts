import { describe, expect, it } from 'vitest'

import { sidewaysWheelPx } from './sidewaysScroll'

/**
 * Which wheel events are sideways ones. The same gesture arrives in two
 * shapes, Shift + wheel as `deltaX` on macOS and as `deltaY` with the Shift
 * key elsewhere, and a trackpad's strokes are never perfectly straight.
 */
describe('sidewaysWheelPx', () => {
  const wheel = (deltaX: number, deltaY: number, shiftKey = false) => sidewaysWheelPx({ deltaX, deltaY, shiftKey })

  it('is a stroke that goes more to the side than up or down', () => {
    expect(wheel(40, 0)).toBe(40)
    expect(wheel(-40, 12)).toBe(-40)
    expect(wheel(0.4, 0)).toBe(0.4)
  })

  it('is not a stroke that goes more up or down', () => {
    expect(wheel(0, 100)).toBe(0)
    expect(wheel(12, -40)).toBe(0)
    expect(wheel(30, 30)).toBe(0)
  })

  it('is Shift + wheel, in either shape', () => {
    expect(wheel(0, 100, true)).toBe(100)
    expect(wheel(0, -100, true)).toBe(-100)
    expect(wheel(100, 0, true)).toBe(100)
  })
})
