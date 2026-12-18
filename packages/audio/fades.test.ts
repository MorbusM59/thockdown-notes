// verify: reads-repository
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { FADE_INSTANT_SEC, FADE_LONG_SEC, FADE_NONE_SEC, FADE_SHORT_SEC, TIMER_SHORT_MAX_SEC, crossfadeIn, fadeCurve, fadeLevel, timerEndFadeSec } from './fades'

const JAVA = new URL('../../apps/soundscapes/android/app/src/main/java/com/thockdown/soundscapes/Fades.java', import.meta.url)

describe('the named fades', () => {
  it('are the same numbers on the Android side', () => {
    const java = readFileSync(JAVA, 'utf8')
    const read = (name: string) => Number(new RegExp(`${name}\\s*=\\s*([0-9.]+)`).exec(java)?.[1])
    expect(read('NONE_SEC')).toBe(FADE_NONE_SEC)
    expect(read('INSTANT_SEC')).toBe(FADE_INSTANT_SEC)
    expect(read('SHORT_SEC')).toBe(FADE_SHORT_SEC)
    expect(read('LONG_SEC')).toBe(FADE_LONG_SEC)
  })

  it('end a timer of ten minutes or less instantly, a longer one over the long fade', () => {
    expect(timerEndFadeSec(TIMER_SHORT_MAX_SEC)).toBe(FADE_INSTANT_SEC)
    expect(timerEndFadeSec(TIMER_SHORT_MAX_SEC + 1)).toBe(FADE_LONG_SEC)
  })
})

describe('the fade curve', () => {
  const steps = Array.from({ length: 101 }, (_, index) => index / 100)
  const db = (gain: number) => 20 * Math.log10(gain)

  it('runs from where it starts to exactly where it ends, monotone', () => {
    for (const [from, to] of [[1, 0], [0, 1], [0.3, 0.8], [0.8, 0.3], [0, 0.5]]) {
      expect(fadeLevel(from, to, 0)).toBeCloseTo(from, 12)
      expect(fadeLevel(from, to, 1)).toBeCloseTo(to, 12)
      for (let index = 1; index < steps.length; index += 1) {
        const step = fadeLevel(from, to, steps[index]) - fadeLevel(from, to, steps[index - 1])
        expect(Math.sign(step) === Math.sign(to - from) || step === 0).toBe(true)
      }
    }
  })

  it('has its end inaudible: -60 dB with a tenth of a fade-out left, and its last frames land on zero with no step', () => {
    expect(db(fadeLevel(1, 0, 0.9))).toBeCloseTo(-60, 6)
    expect(fadeLevel(1, 0, 0.999)).toBeLessThan(1e-8)
  })

  it('falls about evenly in loudness: no hundredth of the way down to -60 dB drops more than 2.5 dB', () => {
    // A linear gain falls 40 dB, from -20 dB to nothing, in its last tenth; the curve averages 0.67 dB a hundredth.
    for (let index = 1; index <= 90; index += 1) {
      const drop = db(fadeLevel(1, 0, (index - 1) / 100)) - db(fadeLevel(1, 0, index / 100))
      expect(drop).toBeLessThan(2.5)
    }
  })

  it('carries on from the level reached when a fade starts mid-fade, on the same curve', () => {
    // Out from full, interrupted at 40%, then out again from there: the same as one fade from that level.
    const reached = fadeLevel(1, 0, 0.4)
    expect(fadeLevel(reached, 0, 0)).toBeCloseTo(reached, 12)
    expect(fadeLevel(reached, 0, 0.5)).toBeCloseTo(reached * 0.125, 12)
  })

  it('pairs a crossfade at equal power', () => {
    for (const t of steps) {
      const out = fadeLevel(1, 0, t)
      expect((out ** 2) + (crossfadeIn(t) ** 2)).toBeCloseTo(1, 9)
    }
  })

  it('hands Web Audio the same curve, starting and ending where asked', () => {
    const curve = fadeCurve(0.5, 0)
    expect(curve[0]).toBeCloseTo(0.5, 6)
    expect(curve[curve.length - 1]).toBe(0)
    expect(fadeCurve(0, 1, true)[curve.length - 1]).toBeCloseTo(1, 6)
  })
})
