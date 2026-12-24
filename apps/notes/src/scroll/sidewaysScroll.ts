/**
 * Sideways scrolling in the reader. A code block or a table wider than the
 * page scrolls in a box of its own, and the page itself never moves sideways.
 *
 * The surface's wheel driver takes every wheel event (`continuousWheel.ts`),
 * so the browser never gets to scroll such a box and it is done here.
 */

/** The box around `node`, inside `within`, that has more than its own width to show. */
function sidewaysBoxAround(node: Node | null, within: HTMLElement): Element | null {
  let element = node instanceof Element ? node : node?.parentElement ?? null
  for (; element && element !== within; element = element.parentElement) {
    if (element.scrollWidth <= element.clientWidth) continue
    const { overflowX } = getComputedStyle(element)
    if (overflowX === 'auto' || overflowX === 'scroll') return element
  }
  return null
}

/** How far a wheel event scrolls sideways, in pixels; 0 for one that scrolls up or down. */
export function sidewaysWheelPx(event: Pick<WheelEvent, 'deltaX' | 'deltaY' | 'shiftKey'>): number {
  if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) return event.deltaX
  // Shift + wheel: macOS reports it as deltaX, Windows and Linux leave it in deltaY.
  return event.shiftKey ? event.deltaY : 0
}

/**
 * The sideways half of a surface's wheel. The returned function scrolls the
 * box under the pointer and says whether it took the event; without such a
 * box, or for an up-and-down event, the event is the surface's own.
 */
export function createSidewaysWheel(surface: HTMLElement): (event: WheelEvent) => boolean {
  // A position takes whole pixels only, and a slow finger on a trackpad sends less than one.
  let owedPx = 0
  return (event) => {
    const deltaPx = sidewaysWheelPx(event)
    if (deltaPx === 0) return false
    const box = sidewaysBoxAround(event.target as Node | null, surface)
    if (!box) return false
    const wantedPx = box.scrollLeft + owedPx + deltaPx
    box.scrollLeft = wantedPx
    const leftPx = wantedPx - box.scrollLeft
    owedPx = Math.abs(leftPx) < 1 ? leftPx : 0
    return true
  }
}

/** Scrolls the box `range` stands in until it shows, where it does not already. */
export function revealSideways(range: Range, within: HTMLElement): void {
  const box = sidewaysBoxAround(range.startContainer, within)
  if (!box) return
  const at = range.getBoundingClientRect()
  const shown = box.getBoundingClientRect()
  if (at.left >= shown.left && at.right <= shown.right) return
  box.scrollLeft += at.left - shown.left - Math.max(0, (shown.width - at.width) / 2)
}
