/**
 * THE THUMB KEYBOARD FOR A TEXT FIELD, wherever one is typed into and the dock
 * has no keyboard already: the lowest thing on the screen, under the dock, or
 * over the foot of the visualizer. The page gives way to it, and the field is
 * brought to where it can be seen. With a connected keyboard there is none.
 */
import { useLayoutEffect, useRef } from 'react'
import { frameRect } from '@thockdown/interaction/screenFrame'
import { writeScrollTop } from '@thockdown/interaction/scrollWrites'
import { useConnectedKeyboard } from '../connectedKeyboard'
import { useTypedField } from '../typedField'
import { KeyboardButtonRow } from './KeyboardButtonRow'
import { useKeyPageButton } from './keyPage'
import { Keys } from './Keys'

/** Kept free between the field and what would cover it. */
const FIELD_GAP_PX = 8

export function FieldKeyboard({ over }: { over: 'dock' | 'visualizer' }) {
  const field = useTypedField()
  const isConnected = useConnectedKeyboard()
  const ref = useRef<HTMLDivElement | null>(null)
  const shown = field !== null && !isConnected
  useLayoutEffect(() => {
    if (!shown) return undefined
    const at = frameRect(field)
    const scene = field.closest<HTMLElement>('.visualizer-page')
    if (scene && ref.current) {
      // Its layout stays: a scene a third shorter has no room for the field.
      const lift = at.top + at.height + FIELD_GAP_PX - frameRect(ref.current).top
      if (lift <= 0) return undefined
      scene.style.transform = `translateY(${-lift}px)`
      return () => { scene.style.removeProperty('transform') }
    }
    const scroller = field.closest<HTMLElement>('.sidebar-content')
    if (!scroller) return undefined
    const pane = frameRect(scroller)
    const below = at.top + at.height + FIELD_GAP_PX - (pane.top + pane.height)
    const above = pane.top + FIELD_GAP_PX - at.top
    if (below > 0) writeScrollTop(scroller, scroller.scrollTop + below)
    else if (above > 0) writeScrollTop(scroller, scroller.scrollTop - above)
    return undefined
  }, [field, shown])
  if (!shown) return null
  return (
    <div ref={ref} className={`mobile-field-keyboard is-over-${over}`}>
      <FieldBar />
      <Keys shown forField />
    </div>
  )
}

/** The bar above the keys, with what a field has a use for. */
function FieldBar() {
  return <KeyboardButtonRow buttons={[useKeyPageButton()]} />
}
