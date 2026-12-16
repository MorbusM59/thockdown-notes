import { useEffect, useState } from 'react'
import type { RefObject } from 'react'

// Which control the phone's info dock (InfoDock.tsx) explains: the one the
// reader last pressed inside the content pane, read from the markup every
// control already carries, so no control registers anything to be explained.

/** The element a press inside the content pane is about, or null for none. */
export function infoTargetOf(target: EventTarget | null, root: Element): Element | null {
  if (!(target instanceof Element) || !root.contains(target)) return null
  const element = target.closest('[data-tooltip], [data-live-tooltip], [role="slider"], button[aria-label], input[aria-label]')
  return element && root.contains(element) ? element : null
}

/**
 * Follows the control the reader presses inside `rootRef`'s element while
 * `active`: the press is seen in the capture phase and never stopped, so the
 * control does what it always does.
 */
export function useInfoTarget(rootRef: RefObject<Element | null>, active: boolean): Element | null {
  const [target, setTarget] = useState<Element | null>(null)
  useEffect(() => {
    if (!active) return undefined
    const onPointerDown = (event: PointerEvent) => {
      const root = rootRef.current
      if (!root) return
      const element = infoTargetOf(event.target, root)
      if (element) setTarget(element)
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    return () => window.removeEventListener('pointerdown', onPointerDown, true)
  }, [active, rootRef])
  return active ? target : null
}

