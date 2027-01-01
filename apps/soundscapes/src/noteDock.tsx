/** What the docks of the notes and the Library are made of. */
import { dismissBackupFailure, useLibraryFolder } from './libraryFolder'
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
  return notice === null ? null : <Notice text={notice} onTap={dismissNotesNotice} />
}

/** The same in the list of notes, where a backup nobody asked for is said to have failed, too. */
export function NotesListNotice() {
  const { notice } = useNotes()
  const { folder, failed, failureSeen } = useLibraryFolder()
  if (notice === null && failed && !failureSeen && folder) {
    return <Notice text={`The notes could not be backed up to "${folder.name}". The folder may be gone or full. You can choose another one in the Options.`} onTap={dismissBackupFailure} />
  }
  return <NotesNotice />
}

function Notice({ text, onTap }: { text: string; onTap: () => void }) {
  return (
    <button type="button" className="options-curve-cell options-curve-button options-music-add-notice" onClick={onTap}>
      <span role="alert">{text}</span>
    </button>
  )
}
