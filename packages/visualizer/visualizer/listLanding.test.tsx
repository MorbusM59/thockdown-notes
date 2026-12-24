// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { publishNowPlaying, readNowPlaying, type NowPlaying } from '../sound/nowPlaying'
import { BucketList } from './BucketList'
import { LIST_RETURN_GRACE_MS } from './listWindow'
import type { VisualizerLayout } from './visualizerLayout'

/** jsdom has no PointerEvent: a mouse event carrying a finger's fields. */
class FingerEvent extends MouseEvent {
  readonly pointerId = 1
  readonly pointerType = 'touch'
  readonly isPrimary = true
}

describe('a finger on the visualizer\'s set list', () => {
  const selectSlot = vi.fn()
  let unmount = () => {}
  let list: HTMLElement
  const before = readNowPlaying()

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'] })
    vi.stubGlobal('PointerEvent', FingerEvent)
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    selectSlot.mockClear()
    const slots = Array.from({ length: 30 }, (_, index) => index + 1)
    publishNowPlaying({
      ...before, selectSlot,
      musicSets: slots.map((slot) => ({ slot, name: `Set ${slot}`, icon: null })),
      pool: { active: [], counts: Object.fromEntries(slots.map((slot) => [slot, 1])), filter: { query: '', enabled: false }, playMode: 'mix', playOrder: 'mix', tags: [] },
    } as unknown as NowPlaying)
    document.body.innerHTML = '<div class="visualizer-scene"></div>'
    const root = createRoot(document.querySelector('.visualizer-scene')!)
    const layout = { boxPx: 20, originXPx: 0, originYPx: 0 } as VisualizerLayout
    act(() => root.render(<BucketList layout={layout} area={{ column: 0, row: 0, columns: 20, rows: 11, slots: 6 }} glyphFont="16px monospace" />))
    unmount = () => act(() => root.unmount())
    list = document.querySelector('.visualizer-bucket-hit')!
  })
  afterEach(() => { unmount(); publishNowPlaying(before); vi.unstubAllGlobals(); vi.useRealTimers() })

  const finger = (type: string) => list.dispatchEvent(new FingerEvent(type, { bubbles: type !== 'pointerenter' && type !== 'pointerleave', cancelable: true }))
  const tap = () => { for (const type of ['pointerenter', 'pointerdown', 'pointerup', 'pointerleave']) finger(type) }

  it('only stops it on its way back to the top; the next tap presses', () => {
    const shown = () => [...document.querySelectorAll('.visualizer-letter')].map((letter) => letter.textContent).join('')
    const top = shown()
    // On the second row: the first only says that there is more above.
    list.getBoundingClientRect = () => new DOMRect(0, -60, 400, 240)
    list.dispatchEvent(new WheelEvent('wheel', { deltaY: 1000, bubbles: true, cancelable: true }))
    finger('pointerleave')
    vi.advanceTimersByTime(LIST_RETURN_GRACE_MS + 40)
    expect(shown()).not.toBe(top)
    tap()
    expect(selectSlot).not.toHaveBeenCalled()
    const stopped = shown()
    vi.advanceTimersByTime(200)
    expect(shown()).toBe(stopped)
    tap()
    expect(selectSlot).toHaveBeenCalledTimes(1)
  })
})
