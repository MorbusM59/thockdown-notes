import { beforeAll, describe, expect, it } from 'vitest'
import { createRestingWrite, watchPresses } from './restingWrite'

/** A page of listeners alone: what `watchPresses` hears, fired by hand. */
const listeners = new Map<string, (event: { pointerId: number; isPrimary: boolean }) => void>()
const listen = (type: string, listener: (event: { pointerId: number; isPrimary: boolean }) => void) => { listeners.set(type, listener) }
const page = { addEventListener: listen, document: { addEventListener: listen, visibilityState: 'visible' } }
const fire = (type: string, pointerId = 1, isPrimary = pointerId === 1) => listeners.get(type)!({ pointerId, isPrimary })

/** A destination as an effect drives it: each value's cleanup runs before the next one's write. */
function destination() {
  const write = createRestingWrite()
  const written: string[] = []
  let cleanup = () => {}
  return {
    written,
    set(value: string, discrete = 'same') {
      cleanup()
      cleanup = write(discrete, () => written.push(value))
    },
  }
}

describe('writes that wait for a drag to rest', () => {
  beforeAll(() => watchPresses(page as unknown as Window))

  it('writes at once with nothing pressed', () => {
    const to = destination()
    to.set('a')
    to.set('b')
    expect(to.written).toEqual(['a', 'b'])
  })

  it('writes only the last value of a drag, when it ends', () => {
    const to = destination()
    to.set('loaded')
    fire('pointerdown')
    to.set('a')
    to.set('b')
    expect(to.written).toEqual(['loaded'])
    fire('pointerup')
    expect(to.written).toEqual(['loaded', 'b'])
    to.set('c')
    expect(to.written).toEqual(['loaded', 'b', 'c'])
  })

  it('waits for the last of two fingers, and takes a cancelled press as ended', () => {
    const to = destination()
    to.set('loaded')
    fire('pointerdown', 1)
    fire('pointerdown', 2)
    to.set('a')
    fire('pointerup', 1)
    expect(to.written).toEqual(['loaded'])
    fire('pointercancel', 2)
    expect(to.written).toEqual(['loaded', 'a'])
  })

  it('forgets a press whose release never arrived at the next primary one', () => {
    const to = destination()
    to.set('loaded')
    fire('pointerdown', 7, true)
    fire('pointerdown', 8, true)
    to.set('a')
    fire('pointerup', 8)
    expect(to.written).toEqual(['loaded', 'a'])
  })

  it('writes a discrete change at once, in place of the one waiting', () => {
    const to = destination()
    to.set('loaded')
    fire('pointerdown')
    to.set('dragged')
    to.set('another soundscape', 'other')
    expect(to.written).toEqual(['loaded', 'another soundscape'])
    fire('pointerup')
    expect(to.written).toEqual(['loaded', 'another soundscape'])
  })

  it('writes what waits when the page is hidden', () => {
    const to = destination()
    to.set('loaded')
    fire('pointerdown')
    to.set('a')
    page.document.visibilityState = 'hidden'
    fire('visibilitychange')
    page.document.visibilityState = 'visible'
    expect(to.written).toEqual(['loaded', 'a'])
    fire('pointerup')
    expect(to.written).toEqual(['loaded', 'a'])
  })
})
