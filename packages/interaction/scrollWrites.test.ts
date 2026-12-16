// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { followScroll, writeScrollTop } from './scrollWrites'

/** A scroller that clamps `scrollTop` to `0..max`, as a laid-out one does; jsdom has no layout. */
function createScroller(max: number): HTMLElement {
  const element = document.createElement('div')
  let position = 0
  Object.defineProperty(element, 'scrollTop', {
    configurable: true,
    get: () => position,
    set: (value: number) => { position = Math.max(0, Math.min(max, value)) },
  })
  return element
}

describe('followScroll', () => {
  it('has every follower read before any follower writes', () => {
    const scroller = createScroller(1000)
    const log: string[] = []
    for (const name of ['a', 'b']) {
      followScroll(scroller, {
        onEngineWrite: (scrollTopPx) => {
          log.push(`${name} read ${scrollTopPx}`)
          return () => { log.push(`${name} write`) }
        },
        onNativeScroll: () => { log.push(`${name} native`) },
      })
    }
    writeScrollTop(scroller, 300)
    expect(log).toEqual(['a read 300', 'b read 300', 'a write', 'b write'])
  })

  it('hands followers where the scroller landed, not what was asked', () => {
    const scroller = createScroller(500)
    const heard: number[] = []
    followScroll(scroller, { onEngineWrite: (scrollTopPx) => { heard.push(scrollTopPx) }, onNativeScroll: () => {} })
    writeScrollTop(scroller, 900)
    expect(heard).toEqual([500])
  })

  it('swallows the scroll event an engine write causes, and passes on the browser\'s own', () => {
    const scroller = createScroller(1000)
    let native = 0
    followScroll(scroller, { onEngineWrite: () => {}, onNativeScroll: () => { native += 1 } })
    writeScrollTop(scroller, 100)
    writeScrollTop(scroller, 200)
    scroller.dispatchEvent(new Event('scroll'))
    expect(native).toBe(0)
    scroller.dispatchEvent(new Event('scroll'))
    expect(native).toBe(1)
  })

  it('leaves nothing to swallow after a write that did not move the scroller', () => {
    const scroller = createScroller(1000)
    let engine = 0
    let native = 0
    followScroll(scroller, { onEngineWrite: () => { engine += 1 }, onNativeScroll: () => { native += 1 } })
    writeScrollTop(scroller, 0)
    expect(engine).toBe(0)
    scroller.dispatchEvent(new Event('scroll'))
    expect(native).toBe(1)
  })

  it('stops hearing a scroller once its last follower leaves', () => {
    const scroller = createScroller(1000)
    let heard = 0
    const stop = followScroll(scroller, { onEngineWrite: () => { heard += 1 }, onNativeScroll: () => { heard += 1 } })
    stop()
    writeScrollTop(scroller, 100)
    scroller.dispatchEvent(new Event('scroll'))
    expect(heard).toBe(0)
    expect(scroller.scrollTop).toBe(100)
  })
})
