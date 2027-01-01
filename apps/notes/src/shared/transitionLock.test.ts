import { describe, expect, it } from 'vitest'
import { createTransitionLock } from './transitionLock'

describe('the note transition lock', () => {
  it('is handed on when it is let go, in order and one at a time', async () => {
    const lock = createTransitionLock()
    const done: string[] = []
    let running = 0
    const work = async (name: string) => {
      await lock.acquire()
      expect(lock.current).toBe(true)
      running += 1
      expect(running).toBe(1)
      await Promise.resolve()
      done.push(name)
      running -= 1
      lock.current = false
    }
    lock.current = true
    const all = [work('first'), work('second'), work('third')]
    await Promise.resolve()
    expect(done).toEqual([])
    lock.current = false
    expect(lock.current).toBe(true)
    await Promise.all(all)
    expect(done).toEqual(['first', 'second', 'third'])
    expect(lock.current).toBe(false)
  })

  it('reaches who waits to take it past work that only waits for it to be let go', async () => {
    const lock = createTransitionLock()
    const done: string[] = []
    lock.current = true
    const watcher = lock.whenLetGo().then(() => { done.push('watcher') })
    const taker = lock.acquire().then(() => { done.push('taker'); lock.current = false })
    lock.current = false
    await Promise.all([watcher, taker])
    expect(done.sort()).toEqual(['taker', 'watcher'])
    expect(lock.current).toBe(false)
  })

  it('is taken, or found let go, at once when nobody holds it', async () => {
    const lock = createTransitionLock()
    await lock.whenLetGo()
    expect(lock.current).toBe(false)
    await lock.acquire()
    expect(lock.current).toBe(true)
  })
})
