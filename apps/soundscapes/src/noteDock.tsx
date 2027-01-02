/** What the docks of the notes and the Library are made of. */
import { iconClassOf } from './iconClass'
import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { dismissBackupFailure, useLibraryFolder } from './libraryFolder'
import { dismissNotesNotice, useNotes } from './noteStore'

export const CHIP = 'btn-icon options-chip options-loadout-btn'

/** The dock below a page. That of an open note tells the note's page its height, for while the page is kept without it (mobile.css). */
export function DockFrame({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement | null>(null)
  useLayoutEffect(() => {
    const dock = ref.current
    const page = dock?.closest<HTMLElement>('.mobile-note-page')
    if (!dock || !page) return undefined
    const observer = new ResizeObserver(() => page.style.setProperty('--note-dock-height', `${dock.offsetHeight}px`))
    observer.observe(dock)
    return () => observer.disconnect()
  }, [])
  return <div ref={ref} className="sidebar-plain-dock">{children}</div>
}

/** `dimmed`: there is nothing for it to do now. */
export function DockButton({ className, label, icon, active, dimmed, onTap }: { className: string; label: string; icon: string; active?: boolean; dimmed?: boolean; onTap: () => void }) {
  return (
    <button type="button" className={`${CHIP} ${className}${active ? ' is-active' : ''}${dimmed ? ' is-dimmed' : ''}`} aria-disabled={dimmed} aria-label={label} aria-pressed={active} onClick={onTap}>
      <span className={iconClassOf(icon)} aria-hidden="true" />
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
