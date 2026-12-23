import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CLOCK_CHECK_MS, setWallClockTimeout } from './wallClockTimeout'

const HOUR = 3_600_000

describe('a timeout by the clock', () => {
  beforeEach(() => { vi.useFakeTimers({ now: 1_000_000 }) })
  afterEach(() => { vi.useRealTimers() })

  it('comes at its moment, once', () => {
    const callback = vi.fn()
    setWallClockTimeout(callback, Date.now() + HOUR)
    vi.advanceTimersByTime(HOUR - 1)
    expect(callback).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(callback).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(HOUR)
    expect(callback).toHaveBeenCalledTimes(1)
  })

  it('comes soon after waking when its moment passed asleep, not later by the sleep', () => {
    const callback = vi.fn()
    setWallClockTimeout(callback, Date.now() + HOUR)
    vi.advanceTimersByTime(HOUR / 2)
    // Asleep: the clock moves on, the timers do not.
    vi.setSystemTime(Date.now() + 2 * HOUR)
    vi.advanceTimersByTime(CLOCK_CHECK_MS)
    expect(callback).toHaveBeenCalledTimes(1)
  })

  it('waits on when the clock was set back', () => {
    const callback = vi.fn()
    const at = Date.now() + HOUR
    setWallClockTimeout(callback, at)
    vi.advanceTimersByTime(HOUR - 1000)
    vi.setSystemTime(Date.now() - HOUR)
    vi.advanceTimersByTime(HOUR)
    expect(callback).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1000)
    expect(callback).toHaveBeenCalledTimes(1)
    expect(Date.now()).toBe(at)
  })

  it('is over when cancelled', () => {
    const callback = vi.fn()
    const cancel = setWallClockTimeout(callback, Date.now() + HOUR)
    vi.advanceTimersByTime(HOUR / 2)
    cancel()
    vi.advanceTimersByTime(HOUR)
    expect(callback).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })
})
