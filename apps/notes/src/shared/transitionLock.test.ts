import { describe, expect, it } from 'vitest'
import { createTransitionLock } from './transitionLock'

describe('the note transition lock', () => {
  it('lets the next one in when it is let go, in order and one at a time', async () => {
    const lock = createTransitionLock()
    const done: string[] = []
    let running = 0
    const work = async (name: string) => {
      await lock.whenFree()
      lock.current = true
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
    await Promise.all(all)
    expect(done).toEqual(['first', 'second', 'third'])
  })

  it('is free at once when nobody holds it', async () => {
    await expect(createTransitionLock().whenFree()).resolves.toBeUndefined()
  })
})
