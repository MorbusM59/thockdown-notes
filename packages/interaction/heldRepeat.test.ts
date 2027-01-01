import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { startHeldRepeat } from './heldRepeat'
import { HOLD_CONFIRM_MS } from './holdTiming'

describe('repeating while held', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it.each([0, 50, 200, HOLD_CONFIRM_MS, 1000])('never repeats for a tap at an interval of %d ms', (intervalMs) => {
    const repeat = vi.fn()
    const stop = startHeldRepeat(repeat, intervalMs)
    vi.advanceTimersByTime(HOLD_CONFIRM_MS - 1)
    stop()
    vi.advanceTimersByTime(10_000)
    expect(repeat).not.toHaveBeenCalled()
  })

  it('waits out the hold once, then keeps to the interval', () => {
    const at: number[] = []
    const start = Date.now()
    const stop = startHeldRepeat(() => at.push(Date.now() - start), 50)
    vi.advanceTimersByTime(HOLD_CONFIRM_MS + 100)
    stop()
    vi.advanceTimersByTime(10_000)
    expect(at).toEqual([HOLD_CONFIRM_MS, HOLD_CONFIRM_MS + 50, HOLD_CONFIRM_MS + 100])
  })

  it('keeps an interval longer than the hold from the first repeat on', () => {
    const at: number[] = []
    const start = Date.now()
    const stop = startHeldRepeat(() => at.push(Date.now() - start), 1000)
    vi.advanceTimersByTime(2000)
    stop()
    expect(at).toEqual([1000, 2000])
  })

  it('can be ended from inside its first repeat', () => {
    const repeat = vi.fn(() => stop())
    const stop = startHeldRepeat(repeat, 50)
    vi.advanceTimersByTime(10_000)
    expect(repeat).toHaveBeenCalledTimes(1)
  })
})
