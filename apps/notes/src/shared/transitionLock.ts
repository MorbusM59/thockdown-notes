/**
 * One note transition at a time (App.tsx's `noteTransitionLockRef`): creating,
 * switching, archiving and deleting each take it, and a press that comes
 * while another holds it is dropped, since it was aimed at what is on screen
 * now and will not be. Work that must not be dropped (a file the system asked
 * the app to open) waits for `whenFree` instead.
 */
export interface TransitionLock {
  current: boolean
  /** Resolves once the lock is free, at once if it is now. Waiters go in order, each only when the one before is done. */
  whenFree: () => Promise<void>
}

export function createTransitionLock(): TransitionLock {
  let isHeld = false
  const waiting: Array<() => void> = []
  return {
    get current() {
      return isHeld
    },
    set current(held) {
      isHeld = held
      if (!held) waiting.shift()?.()
    },
    async whenFree() {
      while (isHeld) await new Promise<void>((resolve) => { waiting.push(resolve) })
    },
  }
}
