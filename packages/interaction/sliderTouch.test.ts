import { describe, expect, it } from 'vitest'
import { DEFAULT_SNAP_SHARE, isOnDefault, sideOfDefault, steppedByTap } from './sliderTouch'

const slider = (min: number, max: number, step: number, read: (value: number) => string) => ({
  step,
  read,
  snap: (value: number) => Math.min(max, Math.max(min, min + Math.round((value - min) / step) * step)),
})

describe('a tap on a slider', () => {
  it('steps by one increment and stops at the ends', () => {
    const volume = slider(0, 100, 1, (value) => `${value}%`)
    expect(steppedByTap(40, 1, volume)).toBe(41)
    expect(steppedByTap(40, -1, volume)).toBe(39)
    expect(steppedByTap(100, 1, volume)).toBe(100)
    expect(steppedByTap(0, -1, volume)).toBe(0)
  })

  it('always changes what is read, over a whole logarithmic track and back', () => {
    const fine = slider(0, 1, 0.005, (value) => `${Math.round(2 * 30 ** value)} s`)
    for (const [start, end, direction] of [[0, '60 s', 1], [1, '2 s', -1]] as const) {
      let value: number = start
      while (fine.read(value) !== end) {
        const next = steppedByTap(value, direction, fine)
        expect(fine.read(next)).not.toBe(fine.read(value))
        value = next
      }
    }
  })

  it('takes the single step where nothing further on reads differently', () => {
    expect(steppedByTap(3, 1, slider(0, 10, 1, () => ''))).toBe(4)
  })
})

describe('the default', () => {
  it('is caught on a tenth of the track around it', () => {
    const half = (200 * DEFAULT_SNAP_SHARE) / 2
    expect(isOnDefault(100 - half, 100, 200)).toBe(true)
    expect(isOnDefault(100 + half, 100, 200)).toBe(true)
    expect(isOnDefault(100 + half + 1, 100, 200)).toBe(false)
  })

  it('has two sides, and none for a slider without one', () => {
    expect(sideOfDefault(0.51, 0.5, 0.01)).toBe(1)
    expect(sideOfDefault(0.49, 0.5, 0.01)).toBe(-1)
    expect(sideOfDefault(0.1 + 0.2, 0.3, 0.01)).toBe(0)
    expect(sideOfDefault(0.7, undefined, 0.01)).toBe(0)
  })
})
