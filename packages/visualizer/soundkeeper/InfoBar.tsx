import { type RefObject, useEffect, useState } from 'react'
import { BlankButton } from '@thockdown/interaction/BlankButton'
import { controlStepperOf } from '@thockdown/interaction/controlSteppers'
import { decodeTooltip } from '@thockdown/interaction/tooltipContent'
import { useHoldToAdjust } from '@thockdown/interaction/useHoldToAdjust'
import { CHIP, DockBar } from './dockPieces'
import { useInfoTarget } from './infoTarget'

/**
 * THE INFO BAR (the phone, on top of a section's dock, always there): what
 * the control the reader last touched is, as the desktop's tooltip (its
 * intention) and its `description` in italics, a slider's led by its name and
 * value, followed live
 * from the moment the finger lands, so a slider's value moves as it is
 * dragged. A stepped control (controlSteppers.ts) is stepped by the minus and
 * plus at the bar's ends. The bar keeps its height whatever it holds.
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

function StepButton({ target, direction }: { target: Element; direction: -1 | 1 }) {
  // Asked again at every step: the control may have gone since it was touched.
  const range = controlStepperOf(target)?.read()
  const handlers = useHoldToAdjust({
    getValue: () => controlStepperOf(target)?.read().value ?? 0,
    onChange: (next) => controlStepperOf(target)?.commit(next),
    min: range?.min ?? 0,
    max: range?.max ?? 1,
    step: range?.step ?? 1,
    directionForButton: (button) => (button === 0 ? direction : 0),
    disabled: !range,
  })
  return (
    <button type="button" className={CHIP} aria-label={direction < 0 ? 'Lower' : 'Raise'} {...handlers} data-secondary-press="none">
      <span className={`fa-solid ${direction < 0 ? 'fa-minus' : 'fa-plus'}`} aria-hidden="true" />
    </button>
  )
}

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

  const stepped = target !== null && controlStepperOf(target) !== undefined
  return (
    <DockBar>
      {stepped ? <StepButton key="lower" target={target} direction={-1} /> : <BlankButton key="lower-blank" />}
      <div className="options-curve-cell options-curve-display soundkeeper-info-text" aria-live="polite">
        <span>
          {snapshot ? <strong>{snapshot.title}</strong> : <em>Touch a control to see what it does.</em>}
          {snapshot?.description ? <> <em>{snapshot.description}</em></> : null}
        </span>
      </div>
      {stepped ? <StepButton key="raise" target={target} direction={1} /> : <BlankButton key="raise-blank" />}
    </DockBar>
  )
}
