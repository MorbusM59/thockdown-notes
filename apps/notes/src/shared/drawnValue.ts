import { useSyncExternalStore } from 'react'

/**
 * A value one component measures (a position, a list of rectangles) and a
 * small component of its own draws. Changing it renders only what draws it,
 * and setting it to what it already is renders nothing. For a value that
 * changes per keystroke or per scroll frame inside a large component.
 */
export interface DrawnValue<T> {
  read: () => T
  set: (next: T) => void
  subscribe: (listener: () => void) => () => void
}

export function createDrawnValue<T>(initial: T, isSame: (a: T, b: T) => boolean): DrawnValue<T> {
  let value = initial
  const listeners = new Set<() => void>()
  return {
    read: () => value,
    set(next) {
      if (isSame(value, next)) return
      value = next
      for (const listener of listeners) listener()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
}

export function useDrawnValue<T>(drawn: DrawnValue<T>): T {
  return useSyncExternalStore(drawn.subscribe, drawn.read)
}

/** Whether two lists hold items with the same fields, in the same order. */
export function isSameRows<T extends object>(a: readonly T[], b: readonly T[]): boolean {
  if (a === b) return true
  if (a.length !== b.length) return false
  return a.every((row, index) => {
    const other = b[index]
    return (Object.keys(row) as (keyof T)[]).every((key) => Object.is(row[key], other[key]))
  })
}
