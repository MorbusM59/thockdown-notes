import { describe, expect, it } from 'vitest'
import { edgeScroll, extendHeldRange } from './fingerSelection'

describe('extendHeldRange', () => {
  const boxEndOf = (pos: number) => pos + 1
  const held = { start: 10, end: 15 }

  it('reaches through the box after the held word', () => expect(extendHeldRange(held, 20, boxEndOf)).toEqual({ anchor: 10, head: 21 }))
  it('reaches from the box before it, the word included', () => expect(extendHeldRange(held, 4, boxEndOf)).toEqual({ anchor: 15, head: 4 }))
  it('is the word again when the finger comes back to it', () => expect(extendHeldRange(held, 12, boxEndOf)).toEqual({ anchor: 10, head: 15 }))
  it('goes on from an empty line', () => expect(extendHeldRange({ start: 10, end: 10 }, 10, (pos) => pos)).toEqual({ anchor: 10, head: 10 }))
})

describe('edgeScroll', () => {
  it('leaves the text still away from the edges', () => expect(edgeScroll(300, 100, 500, 20)).toBeNull())
  it('scrolls up at the top and down at the bottom', () => {
    expect(edgeScroll(110, 100, 500, 20)?.direction).toBe(-1)
    expect(edgeScroll(490, 100, 500, 20)?.direction).toBe(1)
  })
  it('scrolls faster the further out the finger is, and never faster than its least step', () => {
    const near = edgeScroll(480, 100, 500, 20)!.stepMs
    const past = edgeScroll(560, 100, 500, 20)!.stepMs
    expect(past).toBeLessThan(near)
    expect(edgeScroll(5000, 100, 500, 20)!.stepMs).toBe(30)
  })
})
