import type { WheelEvent as ReactWheelEvent } from 'react'

/**
 * Hands a wheel over something beside or on top of a scroller (its scrollbar,
 * the scroll cage's handles) to the scroller, so that it gets the scroller's
 * own notches and coast: a rail is not inside the box it scrolls, and a wheel
 * over it would otherwise scroll nothing. Ctrl + wheel is not handed over: it
 * sizes text, and only over the text itself (editorSection/typographyWheel.ts).
 */
export function handWheelTo(scroller: HTMLElement | null | undefined, event: ReactWheelEvent): void {
  if (!scroller || event.ctrlKey) return
  scroller.dispatchEvent(new WheelEvent('wheel', event.nativeEvent))
}
