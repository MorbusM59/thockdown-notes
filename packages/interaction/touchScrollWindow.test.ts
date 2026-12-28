// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { scrollSpaceChanged } from './scrollWrites'
import { installTouchScroll } from './touchScroll'

/** jsdom has no PointerEvent: a mouse event carrying a finger's fields. */
class FingerEvent extends MouseEvent {
  readonly pointerId = 1
  readonly pointerType = 'touch'
  readonly isPrimary = true
  readonly timeStamp: number
  constructor(type: string, init: MouseEventInit & { at?: number } = {}) {
    super(type, { bubbles: true, cancelable: true, ...init })
    this.timeStamp = init.at ?? 0
  }
}

/** A page 100 high holding a WINDOW of its content, 500 high, which can be exchanged under the finger. */
describe('a finger on a page that holds a window of its content', () => {
  let page: HTMLElement
  let uninstall = () => {}
  let frames: Array<(now: number) => void> = []
  let atDocumentEdge = false

  beforeEach(() => {
    vi.stubGlobal('PointerEvent', FingerEvent)
    frames = []
    vi.stubGlobal('requestAnimationFrame', (frame: (now: number) => void) => frames.push(frame))
    vi.stubGlobal('cancelAnimationFrame', () => { frames = [] })
    vi.spyOn(performance, 'now').mockReturnValue(0)
    document.body.innerHTML = '<div></div>'
    page = document.querySelector('div')!
    Object.defineProperty(page, 'scrollHeight', { value: 500 })
    Object.defineProperty(page, 'clientHeight', { value: 100 })
    atDocumentEdge = false
    uninstall = installTouchScroll(page, { isAtDocumentEdge: () => atDocumentEdge })
  })
  afterEach(() => { uninstall(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

  const finger = (type: string, y: number, at = 0) => page.dispatchEvent(new FingerEvent(type, { clientY: y, at }))
  const frame = (now: number) => { const due = frames; frames = []; for (const run of due) run(now) }

  it('goes on from where the page was put when its content was exchanged', () => {
    page.scrollTop = 300
    finger('pointerdown', 400)
    finger('pointermove', 350)
    expect(page.scrollTop).toBe(350)
    // 200 px of content dropped above the reader.
    page.scrollTop = 150
    scrollSpaceChanged(page)
    finger('pointermove', 340)
    expect(page.scrollTop).toBe(160)
  })

  const fling = () => {
    page.scrollTop = 380
    finger('pointerdown', 400, 0)
    finger('pointermove', 380, 10)
    finger('pointermove', 340, 20)
    finger('pointerup', 340, 21)
  }

  it('coasts on through the end of the window', () => {
    fling()
    frame(36)
    expect(page.scrollTop).toBe(400)
    page.scrollTop = 200
    scrollSpaceChanged(page)
    frame(52)
    expect(page.scrollTop).toBeGreaterThan(200)
  })

  it('stops at the end of the document', () => {
    atDocumentEdge = true
    fling()
    frame(36)
    expect(frames).toHaveLength(0)
  })

  it('never steps back as a coast begins', () => {
    atDocumentEdge = true
    page.scrollTop = 0
    finger('pointerdown', 400, 0)
    finger('pointermove', 380, 10)
    finger('pointermove', 340, 20)
    finger('pointerup', 340, 21)
    const lifted = page.scrollTop
    // The frame the lift was handled in began before it.
    frame(16)
    expect(page.scrollTop).toBe(lifted)
    frame(32)
    expect(page.scrollTop).toBeGreaterThan(lifted)
  })
})
