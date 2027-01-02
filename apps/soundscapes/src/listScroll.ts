import { useLayoutEffect, type RefObject } from 'react'

/** Where each list was scrolled to when something else was shown in its place, and in which of its sections. */
const left = new Map<string, { section: string; top: number }>()

/** A list comes back where it was left, once its rows are `measured`: in the frame that first shows them. In another section it starts at the top. */
export function useListScroll(list: 'notes' | 'library', section: string, measured: boolean, scrollerRef: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const scroller = scrollerRef.current
    if (!measured || !scroller) return undefined
    const before = left.get(list)
    left.delete(list)
    if (before?.section === section) scroller.scrollTo({ top: before.top })
    return () => { left.set(list, { section, top: scroller.scrollTop }) }
  }, [list, section, measured, scrollerRef])
}
