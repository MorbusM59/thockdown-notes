/**
 * The centre solid's THUMP as a damped spring (the visualizer's Thumper
 * settings). A hit sets the solid's size straight to its kick, a share of its
 * resting size above it; a spring then pulls it back to rest, overshooting
 * and settling as its damping says.
 *
 * `x` is the displacement from rest as a share of the resting size (0.1 is
 * 10% larger) and `v` its rate per second. The step is the oscillator's exact
 * solution over `dt`, so the motion does not depend on the frame rate and a
 * long frame cannot make it unstable.
 */

export type SpringState = { x: number; v: number }

/** Below these the solid is drawn at rest and the frame loop may stop. */
const SETTLED_X = 1e-4
const SETTLED_V = 1e-3

/**
 * The spring's angular frequency for a solid at `restScale` of its own size:
 * `hz` swings a second at 100%, the mass going with the solid's volume
 * (restScale cubed), so omega = 2 pi hz / restScale^1.5.
 */
export function springOmega(hz: number, restScale: number): number {
  return (2 * Math.PI * hz) / Math.max(1e-3, restScale) ** 1.5
}

/** Advances `state` by `dt` seconds for angular frequency `omega` and damping ratio `zeta` (1 = critical). */
export function stepSpring({ x, v }: SpringState, dt: number, omega: number, zeta: number): SpringState {
  if (!(dt > 0) || !(omega > 0)) return { x, v }
  const a = zeta * omega
  if (zeta < 1 - 1e-6) {
    const wd = omega * Math.sqrt(1 - zeta * zeta)
    const decay = Math.exp(-a * dt)
    const c = Math.cos(wd * dt)
    const s = Math.sin(wd * dt)
    const b = (v + a * x) / wd
    return { x: decay * (x * c + b * s), v: decay * (v * c - (a * b + wd * x) * s) }
  }
  if (zeta <= 1 + 1e-6) {
    const decay = Math.exp(-omega * dt)
    const c = v + omega * x
    return { x: decay * (x + c * dt), v: decay * (v - omega * c * dt) }
  }
  const root = omega * Math.sqrt(zeta * zeta - 1)
  const r1 = -a + root
  const r2 = -a - root
  const k1 = (v - r2 * x) / (r1 - r2)
  const k2 = x - k1
  const e1 = Math.exp(r1 * dt)
  const e2 = Math.exp(r2 * dt)
  return { x: k1 * e1 + k2 * e2, v: r1 * k1 * e1 + r2 * k2 * e2 }
}

/** Whether the solid has come to rest closely enough to be drawn at rest and left alone. */
export function springSettled({ x, v }: SpringState): boolean {
  return Math.abs(x) < SETTLED_X && Math.abs(v) < SETTLED_V
}

/**
 * A hit of `kick`: the solid jumps to it when it is larger than where the
 * solid already is, at rest speed; otherwise the motion under way carries on.
 */
export function kickSpring(state: SpringState, kick: number): SpringState {
  return kick > state.x ? { x: kick, v: 0 } : state
}
