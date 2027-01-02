// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import type { SpeedReadingSession } from './speedReadingSession'
import { installSpeedReadingKeys } from './speedReadingKeys'

function fakeSession() {
  const calls: string[] = []
  const log = (name: string) => (...args: unknown[]) => { calls.push([name, ...args].join(' ')) }
  const session: SpeedReadingSession = {
    hold: log('hold'), release: log('release'), play: log('play'), back: log('back'), startBack: log('startBack'), endBack: log('endBack'), startPaceChange: log('pace'),
    endPaceChange: log('paceEnd'), leave: log('leave'), end: log('end'), refit: log('refit'),
  }
  return { session, calls }
}

/** Presses or lets go of a key, and answers whether it was taken. */
const press = (type: 'keydown' | 'keyup', key: string, code = key, on: EventTarget = document.body, init: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent(type, { key, code, bubbles: true, cancelable: true, ...init })
  on.dispatchEvent(event)
  return event.defaultPrevented
}

let remove = () => {}
afterEach(() => { remove() })

describe('the keys of a speed reading session', () => {
  it('holds while either advance key is down, and changes the pace while an arrow is', () => {
    const { session, calls } = fakeSession()
    remove = installSpeedReadingKeys(session, 'edit')
    press('keydown', ' ', 'Space')
    press('keydown', ' ', 'Space', document.body, { repeat: true })
    press('keydown', 'ArrowDown')
    press('keyup', ' ', 'Space')
    expect(calls).toEqual(['hold', 'hold'])
    press('keyup', 'ArrowDown')
    expect(calls.pop()).toBe('release')
    calls.length = 0
    press('keydown', 'ArrowLeft')
    press('keyup', 'ArrowLeft')
    press('keydown', 'ArrowUp')
    press('keydown', 'Escape')
    expect(calls).toEqual(['paceEnd', 'pace -1', 'paceEnd', 'back', 'leave'])
  })

  it('leaves the keys typed into a field to the field, and typing to the render view', () => {
    const field = document.body.appendChild(document.createElement('input'))
    remove = installSpeedReadingKeys(fakeSession().session, 'edit')
    expect([press('keydown', 'a', 'KeyA', field), press('keydown', ' ', 'Space', field), press('keydown', 'ArrowLeft', 'ArrowLeft', field)]).toEqual([false, false, false])
    expect([press('keydown', 'a', 'KeyA'), press('keydown', 'ArrowLeft')]).toEqual([true, true])
    remove()
    remove = installSpeedReadingKeys(fakeSession().session, 'render')
    expect([press('keydown', 'a', 'KeyA'), press('keydown', 'z', 'KeyZ', document.body, { ctrlKey: true })]).toEqual([false, false])
    field.remove()
  })

  it('lets go of everything when the window loses the keyboard', () => {
    const { session, calls } = fakeSession()
    remove = installSpeedReadingKeys(session, 'render')
    press('keydown', ' ', 'Space')
    window.dispatchEvent(new Event('blur'))
    expect(calls).toEqual(['hold', 'release', 'paceEnd'])
  })
})
