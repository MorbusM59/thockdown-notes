/** What the docks of the notes and the Library are made of. */
import { dismissNotesNotice, useNotes } from './noteStore'

export const CHIP = 'btn-icon options-chip options-loadout-btn'

/** `dimmed`: there is nothing for it to do now. */
export function DockButton({ className, label, icon, active, dimmed, onTap }: { className: string; label: string; icon: string; active?: boolean; dimmed?: boolean; onTap: () => void }) {
  return (
    <button type="button" className={`${CHIP} ${className}${active ? ' is-active' : ''}${dimmed ? ' is-dimmed' : ''}`} aria-disabled={dimmed} aria-label={label} aria-pressed={active} onClick={onTap}>
      <span className={`fa-solid ${icon}`} aria-hidden="true" />
    </button>
  )
}

/** What the reader asked for and did not get, above the dock's row until it is tapped. */
export function NotesNotice() {
  const { notice } = useNotes()
  if (notice === null) return null
  return (
    <button type="button" className="options-curve-cell options-curve-button options-music-add-notice" onClick={dismissNotesNotice}>
      <span role="alert">{notice}</span>
    </button>
  )
}
