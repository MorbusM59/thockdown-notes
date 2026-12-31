import { type RefObject, useEffect, useState } from 'react'
import { decodeTooltip } from '@thockdown/interaction/tooltipContent'
import { DockBar } from './dockPieces'
import { useInfoTarget } from './infoTarget'

/**
 * THE INFO BAR (the phone, on top of a section's dock, always there): what
 * the control the reader last touched is, as the desktop's tooltip (its
 * intention) and its `description` in italics, a slider's led by its name and
 * value, followed live from the moment the finger lands, so a slider's value
 * moves as it is dragged. Text only, over the bar's whole width: the bar holds
 * no control and keeps its height whatever it says.
 *
 * Which control a press reached is read from the markup every control
 * already carries (`data-tooltip` / `data-live-tooltip`, falling back to the
 * accessible name), so no control registers anything to be explained.
 */

interface InfoSnapshot {
  title: string
  description: string
}

function snapshotOf(element: Element): InfoSnapshot {
  const raw = element.getAttribute('data-live-tooltip') ?? element.getAttribute('data-tooltip') ?? ''
  const content = decodeTooltip(raw)
  const intention = content.intention ?? ''
  const name = content.name || intention || element.getAttribute('aria-label')
  return {
    title: [name, content.value].filter(Boolean).join(': '),
    description: content.description ?? (name === intention ? '' : intention),
  }
}

const OBSERVED = ['data-tooltip', 'data-live-tooltip', 'aria-label']

/** `rootRef`: the element whose controls it explains; its own are left out. */
export function InfoBar({ rootRef }: { rootRef: RefObject<Element | null> }) {
  const target = useInfoTarget(rootRef)
  const [snapshot, setSnapshot] = useState<InfoSnapshot | null>(null)
  useEffect(() => {
    if (!target) return undefined
    setSnapshot(snapshotOf(target))
    // The control's own markup is the record: a slider rewrites its tooltip
    // as it moves, a toggle its name. Once the control is gone the last
    // snapshot stays; so it does from a scroll on, for a control that is not
    // a slider: a long list gives a row it reuses to another entry.
    const observer = new MutationObserver(() => { if (target.isConnected) setSnapshot(snapshotOf(target)) })
    observer.observe(target, { attributes: true, attributeFilter: OBSERVED })
    const stop = () => observer.disconnect()
    if (target.getAttribute('role') !== 'slider') window.addEventListener('scroll', stop, { capture: true, once: true })
    return () => {
      stop()
      window.removeEventListener('scroll', stop, true)
    }
  }, [target])

  return (
    <DockBar>
      <div className="soundkeeper-info-text" aria-live="polite">
        <span>
          {snapshot ? <strong>{snapshot.title}</strong> : <em>Touch a control to see what it does.</em>}
          {snapshot?.description ? <> <em>{snapshot.description}</em></> : null}
        </span>
      </div>
    </DockBar>
  )
}
