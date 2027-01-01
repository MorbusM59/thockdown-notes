import { useEffect, useState } from 'react'
import type { RefObject } from 'react'

// Which control the phone's context bar (InfoBar.tsx) explains: the one the
// reader last pressed on the page or its dock, read from the markup every
// control already carries, so no control registers anything to be explained.

/** The control a press inside `root` is about, or null for none (the bar's own explain nothing). */
export function infoTargetOf(target: EventTarget | null, root: Element): Element | null {
  if (!(target instanceof Element) || !root.contains(target) || target.closest('.soundkeeper-dock-bar')) return null
  const element = target.closest('[data-tooltip], [data-live-tooltip], [role="slider"], button[aria-label], input[aria-label]')
  return element && root.contains(element) ? element : null
}

/**
 * Follows the control the reader presses inside `rootRef`'s element: the press is seen in the capture phase and never stopped, so the
 * control does what it always does.
 */
export function useInfoTarget(rootRef: RefObject<Element | null>): Element | null {
  const [target, setTarget] = useState<Element | null>(null)
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const root = rootRef.current
      if (!root) return
      const element = infoTargetOf(event.target, root)
      if (element) setTarget(element)
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    return () => window.removeEventListener('pointerdown', onPointerDown, true)
  }, [rootRef])
  return target
}

