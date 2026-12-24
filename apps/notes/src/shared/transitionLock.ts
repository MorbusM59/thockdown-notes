/**
 * One note transition at a time (App.tsx's `noteTransitionLockRef`): creating,
 * switching, archiving and deleting each take it, and a press that comes
 * while another holds it is dropped, since it was aimed at what is on screen
 * now and will not be. Work that must not be dropped (a file the system asked
 * the app to open, a tag typed) takes it with `acquire` instead, in its turn.
 */
export interface TransitionLock {
  current: boolean
  /**
   * Takes the lock, once it is the caller's turn; the caller lets it go with
   * `current = false`. It passes from one holder to the next without being
   * free in between, so nothing can take it ahead of who is waiting.
   */
  acquire: () => Promise<void>
  /** Resolves once whoever holds the lock now lets it go, at once if nobody does. For work that does not take it. */
  whenLetGo: () => Promise<void>
}

export function createTransitionLock(): TransitionLock {
  let isHeld = false
  const taking: Array<() => void> = []
  let watching: Array<() => void> = []
  return {
    get current() {
      return isHeld
    },
    set current(held) {
      if (held) {
        isHeld = true
        return
      }
      const next = taking.shift()
      isHeld = next !== undefined
      next?.()
      const told = watching
      watching = []
      for (const tell of told) tell()
    },
    async acquire() {
      if (!isHeld) {
        isHeld = true
        return
      }
      await new Promise<void>((resolve) => { taking.push(resolve) })
    },
    async whenLetGo() {
      if (isHeld) await new Promise<void>((resolve) => { watching.push(resolve) })
    },
  }
}
