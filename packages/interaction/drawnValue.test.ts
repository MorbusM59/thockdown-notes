import { describe, expect, it, vi } from 'vitest'
import { createDrawnValue, isSameRows } from './drawnValue'

describe('createDrawnValue', () => {
  it('tells its readers of a change, and of nothing else', () => {
    const drawn = createDrawnValue<readonly { top: number }[]>([], isSameRows)
    const listener = vi.fn()
    const stop = drawn.subscribe(listener)
    drawn.set([])
    expect(listener).not.toHaveBeenCalled()
    drawn.set([{ top: 1 }])
    const shown = drawn.read()
    drawn.set([{ top: 1 }])
    expect(listener).toHaveBeenCalledTimes(1)
    expect(drawn.read()).toBe(shown)
    drawn.set([{ top: 2 }])
    expect(listener).toHaveBeenCalledTimes(2)
    stop()
    drawn.set([])
    expect(listener).toHaveBeenCalledTimes(2)
  })
})
