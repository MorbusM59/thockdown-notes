import { useEffect, type RefObject } from 'react'

/**
 * No mouse press or click follows a touch on the element: after one that takes
 * the keyboard away it would land on what comes up in its place. React's own
 * touchstart listener is passive, so it cannot say so.
 */
export function useTakesTouch(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const element = ref.current
    const take = (event: TouchEvent) => event.preventDefault()
    element?.addEventListener('touchstart', take, { passive: false })
    return () => element?.removeEventListener('touchstart', take)
  }, [ref])
}
