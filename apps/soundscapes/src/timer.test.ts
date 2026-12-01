import { describe, expect, it } from 'vitest'
import { DURATIONS_SEC, TIMER_GRID, durationLabel, fadeSecFor, remainingText, activeTimerSeconds, sanitizeTimer } from './timer'

describe('timer', () => {
  it('offers four rows of six: 23 distinct durations and off', () => {
    expect(TIMER_GRID).toHaveLength(24)
    expect(new Set(DURATIONS_SEC).size).toBe(23)
  })

  it('labels seconds up to 90, minutes up to 90, hours from 2', () => {
    expect(durationLabel(90)).toBe('90 s')
    expect(durationLabel(2 * 60)).toBe('2 m')
    expect(durationLabel(90 * 60)).toBe('90 m')
    expect(durationLabel(8 * 3600)).toBe('8 h')
  })

  it('fades over a tenth of the play time, at most five minutes', () => {
    expect(fadeSecFor(60)).toBe(6)
    expect(fadeSecFor(8 * 3600)).toBe(300)
  })

  it('shows the time left without leading zeros, and keeps stored settings on the grid', () => {
    expect(remainingText(3_909_000)).toBe('1:05:09')
    expect(remainingText(309_000)).toBe('5:09')
    expect(remainingText(8_400)).toBe('0:09')
    expect(sanitizeTimer({ seconds: 7, enabled: 'yes' })).toEqual({ seconds: 10, enabled: false })
    expect(sanitizeTimer({ durations: [60], selected: 0 })).toEqual({ seconds: 15 * 60, enabled: false })
    expect(activeTimerSeconds(sanitizeTimer({ seconds: 3600, enabled: true }))).toBe(3600)
    expect(activeTimerSeconds(sanitizeTimer({ seconds: 3600, enabled: false }))).toBe(0)
  })
})
