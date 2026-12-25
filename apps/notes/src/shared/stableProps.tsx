import { memo, useRef, type ComponentType, type FC } from 'react'
import { useStableCallbacks } from './useStableCallbacks'

/**
 * `Component`, rendered again only when a prop that is not a function changed.
 *
 * Plain `memo` cannot do this for a component handed callbacks: a parent that
 * writes `onClose={() => close(id)}` passes a new function every time, which
 * reads as a change. Here every function prop goes through a wrapper of fixed
 * identity that calls the latest one (useStableCallbacks.ts), so a new
 * function neither renders the component nor leaves it calling an old one.
 *
 * So a function prop must be something the component CALLS on an event or in
 * an effect. One whose answer it draws would leave the old answer on screen;
 * pass the answer instead.
 */
export function memoWithStableCallbacks<P extends object>(Component: ComponentType<P>): FC<P> {
  const Memoized = memo(Component) as unknown as ComponentType<P>
  const Stable: FC<P> = (props) => <Memoized {...useStableCallbacks(props)} />
  Stable.displayName = `Stable(${Component.displayName ?? Component.name})`
  return Stable
}

/**
 * `value` with its functions replaced as above, and the object itself the one
 * from the last render while nothing else in it changed: what lets a bundle of
 * values and actions a hook returns be ONE prop of a memoized component.
 */
export function useStableBundle<T extends object>(value: T): T {
  return useUnchanged(useStableCallbacks(value))
}

/** `value`, or the one from the last render while every field in it is the same. */
export function useUnchanged<T extends object>(value: T): T {
  const keptRef = useRef(value)
  if (!hasSameFields(keptRef.current, value)) keptRef.current = value
  return keptRef.current
}

export function hasSameFields(a: object, b: object): boolean {
  if (a === b) return true
  const keys = Object.keys(a)
  if (keys.length !== Object.keys(b).length) return false
  return keys.every((key) => Object.is((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]))
}
