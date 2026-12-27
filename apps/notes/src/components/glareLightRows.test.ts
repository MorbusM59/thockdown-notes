import { describe, expect, it } from 'vitest'
import { DEFAULT_GLAZE_SETTINGS } from '@thockdown/look/glaze'
import { buildLinearGlazeStacks } from '@thockdown/look/loadoutTheme'
import { buildGlareRows, drawsGlareAsLight } from './glareLightRows'

describe('buildGlareRows', () => {
  it('covers a stripe\'s end texels by the share it reaches into', () => {
    const { data, width, height } = buildGlareRows([{ periodPx: 4, stripes: [{ startPx: 0.5, endPx: 2.25, rgba: [255, 255, 0, 0.1] }] }])
    expect([width, height]).toEqual([4, 1])
    const alpha = [0, 1, 2, 3].map((x) => data[x * 4 + 3])
    ;[0.05, 0.1, 0.025, 0].forEach((value, x) => expect(alpha[x]).toBeCloseTo(value))
    expect(data[4]).toBeCloseTo(0.1)
    expect(data[6]).toBe(0)
  })

  it('keeps a spread step far below one level', () => {
    const rows = (linearSpread: number) => buildGlareRows(buildLinearGlazeStacks({ ...DEFAULT_GLAZE_SETTINGS, linearOpacity: 0.1, linearSpread }, 45)).data
    const [a, b] = [rows(-0.08), rows(-0.09)]
    const steps = a.map((value, i) => Math.abs(value - b[i]))
    expect(Math.max(...steps)).toBeGreaterThan(0)
    expect(Math.max(...steps)).toBeLessThan(0.003)
  })

  it('has a row for no stacks at all', () => {
    expect(buildGlareRows([])).toMatchObject({ width: 1, height: 1 })
  })
})

describe('drawsGlareAsLight', () => {
  it('is never for a light layout, nor for a glare that is off', () => {
    expect(drawsGlareAsLight({ ...DEFAULT_GLAZE_SETTINGS, linearOpacity: 0.1 }, false)).toBe(false)
    expect(drawsGlareAsLight(DEFAULT_GLAZE_SETTINGS, true)).toBe(false)
  })
})
