import { describe, expect, it } from 'vitest'
import { blinkSegments } from './caretBlink'
import { FACTORY_FLASH_SHAPES, flashLevels } from './flashing'

describe('blinkSegments', () => {
  it('draws a steady curve as one flat stretch: nothing to animate', () => {
    const segments = blinkSegments(new Array(97).fill(0.8))
    expect(segments).toEqual([{ start: 0, end: 1, flat: true, levels: [0.8] }])
  })

  it('draws a binary curve as flats and ramps only one sample long', () => {
    const levels = [...new Array(49).fill(1), ...new Array(48).fill(0)]
    const segments = blinkSegments(levels)
    expect(segments.map((s) => s.flat)).toEqual([true, false, true])
    expect(segments[1].end - segments[1].start).toBeCloseTo(1 / 96)
  })

  it('covers the cycle end to end with no gap, for every factory shape', () => {
    for (const preset of FACTORY_FLASH_SHAPES) {
      const segments = blinkSegments(flashLevels(preset.settings.curve))
      expect(segments[0].start).toBe(0)
      expect(segments[segments.length - 1].end).toBe(1)
      for (let i = 1; i < segments.length; i += 1) expect(segments[i].start).toBe(segments[i - 1].end)
      // A ramp carries one level per sample it spans, both ends included.
      for (const s of segments.filter((x) => !x.flat)) expect(s.levels.length).toBe(Math.round((s.end - s.start) * 96) + 1)
    }
  })
})
