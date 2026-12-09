import { describe, expect, it } from 'vitest'
import { kickSpring, springOmega, springSettled, stepSpring, type SpringState } from './solidSpring'

function run(zeta: number, hz = 3, rest = 1, frameSec = 1 / 60, seconds = 20): SpringState[] {
  const omega = springOmega(hz, rest)
  let state = kickSpring({ x: 0, v: 0 }, 0.1)
  const trace: SpringState[] = [state]
  for (let i = 0; i < Math.round(seconds / frameSec); i++) {
    state = stepSpring(state, frameSec, omega, zeta)
    trace.push(state)
  }
  return trace
}

describe('solid spring', () => {
  for (const zeta of [0.05, 0.3, 1, 2]) {
    it(`settles at rest, never at zero size (damping ${zeta})`, () => {
      const trace = run(zeta)
      expect(springSettled(trace[trace.length - 1])).toBe(true)
      // The size is (1 + x) of rest: it never comes near nothing.
      for (const { x } of trace) expect(1 + x).toBeGreaterThan(0.85)
    })
  }

  it('does not depend on the frame rate', () => {
    const fine = run(0.3, 3, 1, 1 / 240, 0.5)
    const coarse = run(0.3, 3, 1, 1 / 30, 0.5)
    expect(fine[fine.length - 1].x).toBeCloseTo(coarse[coarse.length - 1].x, 6)
  })

  it('overshoots below rest when underdamped and not when critically damped', () => {
    expect(Math.min(...run(0.3).map((s) => s.x))).toBeLessThan(-0.01)
    expect(Math.min(...run(1).map((s) => s.x))).toBeGreaterThan(-1e-9)
  })

  it('a heavier solid swings slower', () => {
    expect(springOmega(3, 1.5)).toBeLessThan(springOmega(3, 1))
  })

  it('a smaller hit does not cut a larger motion short', () => {
    expect(kickSpring({ x: 0.08, v: -1 }, 0.05)).toEqual({ x: 0.08, v: -1 })
    expect(kickSpring({ x: 0.02, v: -1 }, 0.05)).toEqual({ x: 0.05, v: 0 })
  })
})
