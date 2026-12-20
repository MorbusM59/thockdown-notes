import { describe, expect, it } from 'vitest'
import { compactRemainingText, durationText, fieldValueAtDistance, MAX_TIMER_SECONDS, remainingText, activeTimerSeconds, sanitizeTimer } from './timer'

describe('timer', () => {
  it('writes a duration with its zero parts left out', () => {
    expect(durationText(2 * 3600 + 25 * 60 + 21)).toBe('2h 25m 21s')
    expect(durationText(2 * 3600 + 2)).toBe('2h 2s')
    expect(durationText(90)).toBe('1m 30s')
    expect(durationText(0)).toBe('0s')
  })

  it('reads a field from distance: nothing for 25px, then one every 5px (10px for hours), capped', () => {
    expect(fieldValueAtDistance(24.9, 59)).toBe(0)
    expect(fieldValueAtDistance(25, 59)).toBe(1)
    expect(fieldValueAtDistance(29.9, 59)).toBe(1)
    expect(fieldValueAtDistance(30, 59)).toBe(2)
    expect(fieldValueAtDistance(34.9, 99, 2)).toBe(1)
    expect(fieldValueAtDistance(35, 99, 2)).toBe(2)
    expect(fieldValueAtDistance(10_000, 99)).toBe(99)
  })

  it('shows the time left without leading zeros, and keeps stored settings valid', () => {
    expect(remainingText(3_909_000)).toBe('1:05:09')
    expect(remainingText(309_000)).toBe('5:09')
    expect(remainingText(8_400)).toBe('0:09')
    expect(sanitizeTimer({ seconds: 7, enabled: 'yes' })).toEqual({ seconds: 7, enabled: false, presets: [] })
    expect(sanitizeTimer({ seconds: MAX_TIMER_SECONDS + 1 }).seconds).toBe(15 * 60)
    expect(sanitizeTimer({ presets: [60, 'x', 30, 60, 0] }).presets).toEqual([30, 60])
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
