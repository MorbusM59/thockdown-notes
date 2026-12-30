import { describe, expect, it } from 'vitest'
import { fadeCurve } from './fadingMark'

describe('fadeCurve', () => {
  it('runs from 1 to 0 over the fade time at every shape', () => {
    for (const shape of [-5, -1, 0, 1, 5]) {
      expect(fadeCurve(0, 3, shape)).toBe(1)
      expect(fadeCurve(3, 3, shape)).toBe(0)
      expect(fadeCurve(1.5, 3, shape)).toBeGreaterThan(0)
      expect(fadeCurve(1.5, 3, shape)).toBeLessThan(1)
    }
  })
})
