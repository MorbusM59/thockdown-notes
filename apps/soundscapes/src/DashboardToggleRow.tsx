/**
 * The dashboard dock's TOGGLE ROW: one row of six cells, above the volumes.
 *
 * Each button shows its current selection (the timer's length, the layout,
 * the soundstage, the play mode), and a tap opens its PICKER as the
 * dashboard's content page (dashboardPage.ts), drawn by
 * `DashboardTogglePicker`, or closes it again. A dashed frame marks the
 * button whose page is open; nothing else on the button is a state.
 * Picking an option, Back, or another page returns to the dashboard's own
 * content.
 */
import { useSyncExternalStore, type ReactNode } from 'react'
import { readDashboardPage, showDashboardPage, subscribeDashboardPage, toggleDashboardPage, type DashboardPage } from './dashboardPage'

export interface DashboardToggle {
  id: string
  label: string
  /** The dashboard page this button opens; the picker's own page by default. */
  page?: Exclude<DashboardPage, 'main'>
  /** The button's face: the current selection, an icon or a short value. */
  face: ReactNode
  /** Extra classes on the button (a text face's sizing). */
  className?: string
  /** The picker's cells; `close` returns to the dashboard. */
  picker?: (close: () => void) => ReactNode
}

const pageOf = (toggle: DashboardToggle) => toggle.page ?? (`picker:${toggle.id}` as const)

export function DashboardToggleRow({ toggles }: { toggles: readonly DashboardToggle[] }) {
  const page = useSyncExternalStore(subscribeDashboardPage, readDashboardPage)
  return (
    <div className="options-loadout-grid mobile-dashboard-toggles" role="group" aria-label="Dashboard">
      {toggles.map((toggle) => {
        const open = page === pageOf(toggle)
        return (
          <button
            key={toggle.id}
            type="button"
            className={`btn-icon options-color-swatch options-loadout-btn${toggle.className ? ` ${toggle.className}` : ''}${open ? ' is-unfolded' : ''}`}
            aria-label={toggle.label}
            aria-expanded={open}
            onClick={() => toggleDashboardPage(pageOf(toggle))}
          >
            {toggle.face}
          </button>
        )
      })}
    </div>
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
