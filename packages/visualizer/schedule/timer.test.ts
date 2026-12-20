import { describe, expect, it } from 'vitest'
import { compactRemainingText, DURATIONS_SEC, TIMER_GRID, durationLabel, remainingText, activeTimerSeconds, sanitizeTimer } from './timer'

describe('timer', () => {
  it('offers four rows of six: 23 distinct durations and off', () => {
    expect(TIMER_GRID).toHaveLength(24)
    expect(new Set(DURATIONS_SEC).size).toBe(24)
  })

  it('labels seconds up to 90, minutes up to 90, hours from 2', () => {
    expect(durationLabel(90)).toBe('90 s')
    expect(durationLabel(2 * 60)).toBe('2 m')
    expect(durationLabel(90 * 60)).toBe('90 m')
    expect(durationLabel(8 * 3600)).toBe('8 h')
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

describe('compactRemainingText', () => {
  it('rounds down, through seconds, minutes, tenths of hours and hours', () => {
    const at = (h: number, m: number, s: number) => compactRemainingText(((h * 60 + m) * 60 + s) * 1000)
    expect(at(12, 40, 0)).toBe('12h')
    expect(at(10, 2, 22)).toBe('10h')
    expect(at(9, 6, 0)).toBe('9.1h')
    expect(at(9, 5, 0)).toBe('9.0h')
    expect(at(1, 39, 59)).toBe('99m')
    expect(at(1, 40, 0)).toBe('1.6h')
    expect(at(1, 0, 0)).toBe('60m')
    expect(at(0, 20, 59)).toBe('20m')
    expect(at(0, 2, 30)).toBe('2m')
    expect(at(0, 1, 39)).toBe('99s')
    expect(compactRemainingText(500)).toBe('0s')
  })
})
