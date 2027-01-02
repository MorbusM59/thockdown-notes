import { type RefObject, useEffect, useState } from 'react'
import { decodeTooltip } from '@thockdown/interaction/tooltipContent'
import { NumberKeys } from '@thockdown/interaction/NumberKeys'
import { setBarFieldPlace } from '@thockdown/interaction/barField'
import { useNumberKeysPlace } from '@thockdown/interaction/numberKeysRegister'
import { DockBar } from './dockPieces'
import { useInfoTarget } from './infoTarget'

/**
 * THE CONTEXT BAR'S EXPLANATION (the phone, the top of a section's dock, always there): what
 * the control the reader last touched is for: its `description`, or else the
 * desktop tooltip's intention, followed live. Its name and value are left to
 * the control, which shows them itself. Text only, over the bar's whole
 * width: the bar holds no control and keeps its height whatever it says.
 * A name in the dock below is typed in the text's place (barField.ts).
 *
 * Which control a press reached is read from the markup every control
 * already carries (`data-tooltip` / `data-live-tooltip`, falling back to the
 * accessible name), so no control registers anything to be explained.
 */

/** The explanation alone: a control's name and value are on the control. One with no explanation has only its name to say. */
function explanationOf(element: Element): string {
  const content = decodeTooltip(element.getAttribute('data-live-tooltip') ?? element.getAttribute('data-tooltip') ?? '')
  return content.description || content.intention || content.name || element.getAttribute('aria-label') || ''
}

const OBSERVED = ['data-tooltip', 'data-live-tooltip', 'aria-label']

/** `rootRef`: the element whose controls it explains; its own are left out. */
export function InfoBar({ rootRef }: { rootRef: RefObject<Element | null> }) {
  const target = useInfoTarget(rootRef)
  const [explanation, setExplanation] = useState('')
  useEffect(() => {
    if (!target) return undefined
    setExplanation(explanationOf(target))
    // The control's own markup is the record: a toggle rewrites its
    // tooltip as it changes. Once the control is gone the last text stays; so it does from a scroll on, for a control that is not
    // a slider: a long list gives a row it reuses to another entry.
    const observer = new MutationObserver(() => { if (target.isConnected) setExplanation(explanationOf(target)) })
    observer.observe(target, { attributes: true, attributeFilter: OBSERVED })
    const stop = () => observer.disconnect()
    if (target.getAttribute('role') !== 'slider') window.addEventListener('scroll', stop, { capture: true, once: true })
    return () => {
      stop()
      window.removeEventListener('scroll', stop, true)
    }
  }, [target])

  // While a number field is typed into, its keys stand in the text's place.
  const numberField = useNumberKeysPlace()
  if (numberField) return <DockBar><NumberKeys field={numberField} /></DockBar>

  return (
    <DockBar>
      <div ref={setBarFieldPlace} className="soundkeeper-bar-field" />
      <div className="soundkeeper-info-text" aria-live="polite">
        <span>
          {explanation || <em>Touch a control to see what it does.</em>}
        </span>
      </div>
    </DockBar>
  )
}
