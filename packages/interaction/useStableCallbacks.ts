import { useRef } from 'react'

/**
 * `props` with every function replaced by a wrapper whose identity never
 * changes and which always calls the latest function passed under that name.
 * Everything that is not a function passes through unchanged.
 *
 * A function that is no longer passed stays reachable through its wrapper:
 * whoever took the wrapper may still owe it a call. React does for a callback
 * ref, which it detaches by calling it with null in the commit AFTER the
 * render that stopped passing it.
 *
 * WHY: a component's memoized callbacks keep the render scope they were
 * created in, and that scope holds every value captured there -- including
 * a parent's callback props. A parent that passes a fresh arrow on every
 * render (`onClearSection={() => handleClearSection(entry.id)}`) therefore
 * hands each child render a closure over THAT parent render's scope, which
 * holds the parent's own view of the child (its section handle) and so the
 * child's older callbacks, which hold older parent closures... a chain across
 * the two components that grows with every render. Measured on EditorSection
 * and App: ~20KB per cycle of typing, with no end.
 *
 * A wrapper built here captures only a cell holding one function, so a child's memoized
 * callbacks never reach a parent's render scope, whatever the parent passes.
 * The trade: a prop's identity is no longer a signal that it changed, so a
 * function prop that is MEANT to re-run an effect or a memo when it changes
 * must not go through this.
 */
export function useStableCallbacks<T extends object>(props: T): T {
  const entriesRef = useRef(new Map<string, StableCallback>())
  const result = { ...props } as Record<string, unknown>
  for (const [key, value] of Object.entries(props)) {
    if (typeof value !== 'function') continue
    let entry = entriesRef.current.get(key)
    if (entry) entry.latest.current = value as AnyFunction
    else {
      entry = stableCallback(value as AnyFunction)
      entriesRef.current.set(key, entry)
    }
    result[key] = entry.wrapper
  }
  return result as T
}

type AnyFunction = (...args: unknown[]) => unknown
interface StableCallback { latest: { current: AnyFunction }; wrapper: AnyFunction }

// Module-level on purpose: a closure created inside the hook would share the
// hook's render scope, and with it the very props this exists to let go of.
function stableCallback(callback: AnyFunction): StableCallback {
  const latest = { current: callback }
  return { latest, wrapper: (...args) => latest.current(...args) }
}
