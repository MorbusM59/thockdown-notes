import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { decodeTooltip } from '@thockdown/interaction/tooltipContent'
import { controlStepperOf } from '@thockdown/interaction/controlSteppers'
import { useHoldToAdjust } from '@thockdown/interaction/useHoldToAdjust'

/**
 * THE INFO DOCK (the phone, in place of a tab's dock while it is open): what
 * the control the reader last touched in the content pane is, as the
 * desktop's tooltip (its intention) for a title and its `description` in
 * italics, followed live from the moment the finger lands, so a slider's
 * value moves as it is dragged. A half-height row under it steps a stepped
 * control (controlSteppers.ts) with minus and plus, shows the control's value,
 * and closes the dock again.
 *
 * Which control a press reached is read from the markup every control
 * already carries (`data-tooltip` / `data-live-tooltip`, falling back to the
 * accessible name), so no control registers anything to be explained.
 */

interface InfoSnapshot {
  title: string
  description: string
  value: string
}

function snapshotOf(element: Element): InfoSnapshot {
  const raw = element.getAttribute('data-live-tooltip') ?? element.getAttribute('data-tooltip') ?? ''
  const content = decodeTooltip(raw)
  const pressed = element.getAttribute('aria-pressed')
  const value = content.value ?? (pressed === 'true' ? 'On' : pressed === 'false' ? 'Off' : '')
  return {
    title: content.intention || element.getAttribute('aria-label') || '',
    description: content.description ?? '',
    value,
  }
}

const OBSERVED = ['data-tooltip', 'data-live-tooltip', 'aria-label', 'aria-pressed']

const CHIP = 'btn-icon options-chip options-loadout-btn'

function StepButton({ target, direction }: { target: Element | null; direction: -1 | 1 }) {
  const stepper = controlStepperOf(target)
  const stepperRef = useRef(stepper)
  stepperRef.current = stepper
  const range = stepper?.read()
  const handlers = useHoldToAdjust({
    getValue: () => stepperRef.current?.read().value ?? 0,
    onChange: (next) => stepperRef.current?.commit(next),
    min: range?.min ?? 0,
    max: range?.max ?? 1,
    step: range?.step ?? 1,
    directionForButton: (button) => (button === 0 ? direction : 0),
    disabled: !stepper,
  })
  const label = direction < 0 ? 'Lower' : 'Raise'
  return (
    <button
      type="button"
      className={`${CHIP} soundkeeper-dock-text`}
      style={{ gridArea: `5 / ${direction < 0 ? 1 : 3} / span 1 / span 2` }}
      disabled={!stepper}
      aria-label={label}
      {...handlers}
      data-secondary-press="none"
    >
      {direction < 0 ? '−' : '+'}
    </button>
  )
}

export function InfoDock({ target, onClose }: { target: Element | null; onClose: () => void }) {
  const [snapshot, setSnapshot] = useState<InfoSnapshot | null>(null)
  useEffect(() => {
    if (!target) return undefined
    setSnapshot(snapshotOf(target))
    // The control's own markup is the record: a slider rewrites its tooltip
    // as it moves, a toggle its pressed state. Once the control is gone the
    // last snapshot stays.
    const observer = new MutationObserver(() => { if (target.isConnected) setSnapshot(snapshotOf(target)) })
    observer.observe(target, { attributes: true, attributeFilter: OBSERVED })
    return () => observer.disconnect()
  }, [target])

  return (
    <div className="soundkeeper-dashboard-dock soundkeeper-info-dock" role="group" aria-label="Info">
      <div className="soundkeeper-info-text" style={{ gridArea: '1 / 1 / span 4 / span 12' }} aria-live="polite">
        {snapshot ? (<>
          <strong className="soundkeeper-info-title">{snapshot.title}</strong>
          {snapshot.description ? <em className="soundkeeper-info-description">{snapshot.description}</em> : null}
        </>) : <em className="soundkeeper-info-description">Touch a control.</em>}
      </div>
      <StepButton target={target} direction={-1} />
      <StepButton target={target} direction={1} />
      <div className={`${CHIP} soundkeeper-dock-text soundkeeper-info-value`} style={{ gridArea: '5 / 5 / span 1 / span 6' }}>
        {snapshot?.value ?? ''}
      </div>
      <DockInfoButton active onToggle={onClose} style={{ gridArea: '5 / 11 / span 1 / span 2' }} />
    </div>
  )
}

/** The button that opens and closes the info dock, at the bottom right of every dock. */
export function DockInfoButton({ active, onToggle, style }: { active: boolean; onToggle: () => void; style?: CSSProperties }) {
  return (
    <button
      type="button"
      className={`${CHIP} soundkeeper-dock-info${active ? ' is-active' : ''}`}
      style={style}
      aria-pressed={active}
      aria-label={active ? 'Close the info dock' : 'Info: explain the control you touch'}
      onClick={onToggle}
    >
      <span className="fa-solid fa-circle-info" aria-hidden="true" />
    </button>
  )
}
