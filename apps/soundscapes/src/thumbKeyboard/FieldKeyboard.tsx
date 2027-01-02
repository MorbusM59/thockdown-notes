/**
 * THE THUMB KEYBOARD FOR A TEXT FIELD, wherever one is typed into and the dock
 * has no keyboard already. In the dock it takes the place of what is below the
 * field, or below the context bar for a field in the page: that stays exactly
 * where it is, and the dock only grows where there is less room than the keys
 * need. Over the visualizer it lies on its foot. With a connected keyboard
 * there is none.
 *
 * It is the same keyboard as the Editor's with a setup of its own, which the
 * reader is not offered; sound, feel and colors are the reader's.
 */
import { useLayoutEffect, useRef } from 'react'
import { frameRect } from '@thockdown/interaction/screenFrame'
import { writeScrollTop } from '@thockdown/interaction/scrollWrites'
import { useConnectedKeyboard } from '../connectedKeyboard'
import { useTypedField } from '../typedField'
import { PAGE_KEY } from './keyBar'
import { Keys, type KeyboardSetup } from './Keys'

/** Its own, whatever the presets start from: it just fits below a field in the dock. */
const FIELD_SETUP: KeyboardSetup = {
  shape: { keySize: 8.6, letterSize: 0.5, radius: null, touch: 1, pitch: 11.5, lineGap: 9.6, shift: 0, bend: 0, angle: 0, edgeGap: 6.5 },
  slantedLetters: true,
  keyBar: [PAGE_KEY, PAGE_KEY, ' ', ' ', ' ', ' ', 'Backspace', 'Enter'].map((tap) => ({ tap })),
}

/** Kept free between the field and what would cover it. */
const FIELD_GAP_PX = 8

/** Lays `keyboard` over the part of `dock` that gives way to it; what it returns undoes that. */
function takePlaceIn(dock: HTMLElement, keyboard: HTMLElement, field: HTMLElement): () => void {
  const place = () => {
    const kept = dock.contains(field) ? field.closest('.sidebar-section-row') ?? field : dock.querySelector('.soundkeeper-dock-bar')
    const { top, height } = frameRect(dock)
    const keptTo = kept ? frameRect(kept) : { top, height: 0 }
    const freed = Math.max(0, top + height - (keptTo.top + keptTo.height))
    dock.style.clipPath = `inset(0 0 ${freed}px 0)`
    keyboard.style.marginTop = `${-freed}px`
    // Out to the screen's edge, beyond where the dock ends.
    keyboard.style.minHeight = `calc(${freed}px + var(--spacing-regular))`
  }
  place()
  const observer = new ResizeObserver(place)
  observer.observe(dock)
  return () => {
    observer.disconnect()
    dock.style.removeProperty('clip-path')
  }
}

export function FieldKeyboard({ over }: { over: 'dock' | 'visualizer' }) {
  const field = useTypedField()
  const isConnected = useConnectedKeyboard()
  const ref = useRef<HTMLDivElement | null>(null)
  const shown = field !== null && !isConnected
  useLayoutEffect(() => {
    const keyboard = ref.current
    const dock = over === 'dock' ? keyboard?.previousElementSibling : null
    return field && keyboard && dock instanceof HTMLElement ? takePlaceIn(dock, keyboard, field) : undefined
  }, [field, shown, over])
  // After that, which decides what is in sight.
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
      <Keys shown forField={FIELD_SETUP} />
    </div>
  )
}
