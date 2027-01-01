// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installTouchSwipe } from './touchScroll'

/** jsdom has no PointerEvent: a mouse event carrying a finger's fields. */
class FingerEvent extends MouseEvent {
  readonly pointerId: number
  readonly pointerType = 'touch'
  readonly isPrimary = true
  constructor(type: string, init: PointerEventInit = {}) {
    super(type, { bubbles: true, cancelable: true, ...init })
    this.pointerId = init.pointerId ?? 1
  }
}

describe('a finger landing on a list', () => {
  let list: HTMLElement
  let item: HTMLElement
  let gliding = false
  let uninstall = () => {}
  const pressed = vi.fn()
  const moved = vi.fn()

  beforeEach(() => {
    vi.stubGlobal('PointerEvent', FingerEvent)
    vi.clearAllMocks()
    document.body.innerHTML = '<div><button></button></div>'
    list = document.querySelector('div')!
    item = document.querySelector('button')!
    item.addEventListener('pointerdown', pressed)
    item.addEventListener('click', pressed)
    uninstall = installTouchSwipe(list, {
      land: () => { const was = gliding; gliding = false; return was },
      move: moved,
      end: () => {},
    })
  })
  afterEach(() => { uninstall(); vi.unstubAllGlobals() })

  const finger = (type: string, y = 0) => item.dispatchEvent(new FingerEvent(type, { clientY: y }))
  const tap = () => { finger('pointerdown'); finger('pointerup'); item.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })) }

  it('that glides only stops it; the next tap presses', () => {
    gliding = true
    tap()
    expect(pressed).not.toHaveBeenCalled()
    tap()
    expect(pressed).toHaveBeenCalledTimes(2)
  })

  it('that glides takes the keyboard to no field under it', () => {
    gliding = true
    expect(finger('pointerdown')).toBe(false)
    finger('pointerup')
    expect(finger('pointerdown')).toBe(true)
  })

  it('that glides may swipe on at once', () => {
    gliding = true
    finger('pointerdown')
    finger('pointermove', 2)
    expect(moved).toHaveBeenCalledTimes(1)
    finger('pointerup', 2)
  })
})
