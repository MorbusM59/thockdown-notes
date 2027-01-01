/**
 * The pieces a dock on the dashboard's grid (dockGrid.ts) is built from,
 * shared by the dashboard's own dock (Dashboard.tsx) and ThockQuest's on the
 * phone (apps/soundscapes/src/QuestDock.tsx). Styles: soundkeeper.css.
 */
import { type CSSProperties, type ReactNode, useEffect, useRef } from 'react'
import { SectionRow } from '@thockdown/interaction/SectionSelector'

export const CHIP = 'btn-icon options-chip options-loadout-btn'

/** A dock chip that is one cell of a fold's row: pressed while it is the active choice. */
export interface DockChoice {
  id: string
  label: string
  active: boolean
  face: ReactNode
  onPick: () => void
}

export function ChoiceChip({ choice, style }: { choice: DockChoice; style?: CSSProperties }) {
  return (
    <button
      type="button"
      className={`${CHIP}${choice.active ? ' is-active' : ''}`}
      style={style}
      aria-label={choice.label}
      aria-pressed={choice.active}
      onClick={choice.onPick}
    >
      {choice.face}
    </button>
  )
}

/** The title field (DOCK.title): a line of title over one of detail, neither wrapped, each ending in an ellipsis when it runs out of room. */
export function DockTitle({ title, detail, style, onTap }: { title: string; detail: string | null; style: CSSProperties; onTap: () => void }) {
  return (
    <div
      role="button"
      style={style}
      className={`options-curve-cell options-curve-display options-dock-entry-name soundkeeper-dock-song ui-btn${detail ? ' has-detail' : ''}`}
      aria-label={[title, detail].filter(Boolean).join(', ')}
      onClick={onTap}
    >
      <span className="options-dock-entry-title">{title}</span>
      {detail ? <span className="options-dock-entry-detail">{detail}</span> : null}
    </div>
  )
}

/** The dock's BAR on the phone: one line of text (`.soundkeeper-dock-line`) in a section row's frame, above the dock's grid. */
export function DockBar({ children }: { children: ReactNode }) {
  return <div className="soundkeeper-dock-bar"><SectionRow>{children}</SectionRow></div>
}

/**
 * A row of choices in place of what stands there, up until its host takes it
 * down. A press anywhere outside it closes it (the press still does what it
 * does). One opened by a HOLD (`byHold`) is mounted while the finger that opened
 * it is still down, so the click that ends that press is not a choice and is
 * swallowed. Without a place of its own (`style`) it takes no box, and each
 * choice stands on the dock's grid (`holdChoice`).
 */
export function DockChoiceRow({ label, byHold = false, style, onClose, children }: { label: string; byHold?: boolean; style?: CSSProperties; onClose: () => void; children: ReactNode }) {
  const rowRef = useRef<HTMLDivElement | null>(null)
  const swallowClickRef = useRef(byHold)
  const onCloseRef = useRef(onClose)
  useEffect(() => { onCloseRef.current = onClose })
  useEffect(() => {
    const onPress = (event: PointerEvent) => {
      if (event.target instanceof Node && rowRef.current?.contains(event.target)) return
      onCloseRef.current()
    }
    window.addEventListener('pointerdown', onPress, true)
    return () => window.removeEventListener('pointerdown', onPress, true)
  }, [])
  return (
    <div
      ref={rowRef}
      className={style ? 'soundkeeper-dock-sort' : 'soundkeeper-dock-presets'}
      style={style}
      role="group"
      aria-label={label}
      onPointerDownCapture={() => { swallowClickRef.current = false }}
      onClickCapture={(event) => {
        if (!swallowClickRef.current) return
        swallowClickRef.current = false
        event.preventDefault()
        event.stopPropagation()
      }}
    >
      {children}
    </div>
  )
}
