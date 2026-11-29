import { describe, expect, it } from 'vitest'
import { poolListWindow } from './poolListWindow'

describe('poolListWindow', () => {
  it('mounts exactly the entries meeting the viewport, plus the overscan', () => {
    // 100px entries, list starting 40px down, viewport 250px at scrollTop 340: list y 300..550 -> entries 3,4,5
    expect(poolListWindow(340, 250, 40, 100, 1000, 0)).toEqual({ first: 3, last: 5 })
    expect(poolListWindow(340, 250, 40, 100, 1000, 2)).toEqual({ first: 1, last: 7 })
  })
  it('clamps to the list at both ends', () => {
    expect(poolListWindow(0, 500, 40, 100, 3, 5)).toEqual({ first: 0, last: 2 })
    expect(poolListWindow(10_000, 500, 0, 100, 20, 1)).toEqual({ first: 0, last: -1 })
  })
  it('covers every pixel of the viewport at every scroll position (fixed point over a sweep)', () => {
    const pitch = 87.5
    const count = 500
    for (let scrollTop = 0; scrollTop < count * pitch; scrollTop += 13.3) {
      const { first, last } = poolListWindow(scrollTop, 640, 20, pitch, count, 0)
      const top = scrollTop - 20
      const bottom = Math.min(top + 640, count * pitch)
      if (bottom <= 0) continue
      expect(first * pitch).toBeLessThanOrEqual(Math.max(0, top))
      expect((last + 1) * pitch).toBeGreaterThanOrEqual(bottom)
    }
  })
  it('mounts nothing for an empty list or an unmeasured pitch', () => {
    expect(poolListWindow(0, 500, 0, 100, 0, 3)).toEqual({ first: 0, last: -1 })
    expect(poolListWindow(0, 500, 0, 0, 10, 3)).toEqual({ first: 0, last: -1 })
  })
})
