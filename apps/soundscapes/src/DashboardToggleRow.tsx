/**
 * The dashboard dock's TOGGLE ROW: one row of six cells, above the volumes.
 *
 * Each toggle is a button with a TAP of its own (the timer on and off, dark
 * mode, the EQ, the visualizer), and a SWIPE UP from it opens the toggle's
 * PICKER as the dashboard's content page (dashboardPage.ts), drawn by
 * `DashboardTogglePicker`. A toggle that is only a menu (the play mode) opens
 * its picker on a tap too. Picking an option, Back, or another page returns
 * to the dashboard's own content.
 */
import { useRef, useSyncExternalStore, type ReactNode } from 'react'
import { readDashboardPage, showDashboardPage, subscribeDashboardPage, toggleDashboardPage, type DashboardPage } from './dashboardPage'

/** How far up a finger travels from a toggle before it is a swipe rather than a tap. */
const SWIPE_UP_PX = 15

export interface DashboardToggle {
  id: string
  label: string
  /** Pressed in. */
  active: boolean
  /** The dashboard page this toggle unfolds, marked by a dashed frame while shown; a picker's own page by default. */
  page?: DashboardPage
  /** The button's face: an icon or a short value. */
  face: ReactNode
  /** Extra classes on the button (a text face's sizing). */
  className?: string
  /** What a tap does: its own action, or 'picker' to open the picker as a swipe up does; nothing without it. */
  onTap?: (() => void) | 'picker'
  /** The picker's cells; `close` returns to the dashboard. Without one, a swipe up does nothing. */
  picker?: (close: () => void) => ReactNode
}

const pickerPage = (id: string) => `picker:${id}` as const

export function DashboardToggleRow({ toggles }: { toggles: readonly DashboardToggle[] }) {
  return (
    <div className="options-loadout-grid mobile-dashboard-toggles" role="group" aria-label="Dashboard">
      {toggles.map((toggle) => <SwipeUpButton key={toggle.id} toggle={toggle} />)}
    </div>
  )
}

function SwipeUpButton({ toggle }: { toggle: DashboardToggle }) {
  const startYRef = useRef<number | null>(null)
  const unfolded = useSyncExternalStore(subscribeDashboardPage, readDashboardPage) === (toggle.page ?? pickerPage(toggle.id))
  const swallowRef = useRef(false)
  return (
    <button
      type="button"
      className={`btn-icon options-color-swatch options-loadout-btn mobile-dashboard-toggle${toggle.className ? ` ${toggle.className}` : ''}${toggle.active ? ' is-active' : ''}${unfolded ? ' is-unfolded' : ''}`}
      aria-label={toggle.label}
      aria-pressed={toggle.active}
      data-secondary-press="none"
      onClick={() => {
        if (swallowRef.current) {
          swallowRef.current = false
          return
        }
        if (toggle.onTap === 'picker') toggleDashboardPage(pickerPage(toggle.id))
        else toggle.onTap?.()
      }}
      onPointerDown={(event) => {
        swallowRef.current = false
        startYRef.current = event.clientY
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerMove={(event) => {
        if (startYRef.current === null || startYRef.current - event.clientY < SWIPE_UP_PX) return
        startYRef.current = null
        swallowRef.current = true
        if (toggle.picker) showDashboardPage(pickerPage(toggle.id))
      }}
      onPointerUp={() => { startYRef.current = null }}
      onPointerCancel={() => { startYRef.current = null }}
      onContextMenu={(event) => event.preventDefault()}
    >
      {toggle.face}
    </button>
  )
}

/** A toggle's picker as the dashboard's content page, its cells in the options grid. */
export function DashboardTogglePicker({ toggle }: { toggle: DashboardToggle }) {
  return (
    <div className="options-loadout-grid mobile-dashboard-picker" role="group" aria-label={toggle.label}>
      {toggle.picker?.(() => showDashboardPage('main'))}
    </div>
  )
}
