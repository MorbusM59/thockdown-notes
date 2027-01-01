/**
 * THE LIST OF NOTES, last edited first, with its filter above it, or the TRASH
 * in the same place; and its dock. The Library's list of files is
 * NotesTab.tsx's; what both show is noteStore.ts's.
 */
import { memo, useCallback, useLayoutEffect, useRef, type RefObject } from 'react'
import { TapHoldButton } from '@thockdown/interaction/TapHoldButton'
import type { ListedNote } from '@thockdown/notes/store/noteIndex'
import { RowWindowProvider, WindowedRows } from '@thockdown/visualizer/library/windowedRows'
import { useRowWindowDriver } from '@thockdown/visualizer/library/rowWindow'
import { BlankButton } from '@thockdown/interaction/BlankButton'
import { DockButton, NotesListNotice } from './noteDock'
import { createNote, deleteNote, openNote, setNotesFilter, setNoteTrashed, showTrash, useNotes } from './noteStore'

/** Where the list was scrolled to when a note was opened from it, for the way back. */
let leftAt = 0

/** `onOpen`: a note was opened from it. */
export function NotesList({ scrollerRef, onOpen }: { scrollerRef: RefObject<HTMLElement | null>; onOpen: () => void }) {
  const { notes, notesFiltered, filter, inTrash } = useNotes()
  // Nothing said while it is read: it is there in a moment.
  if (notes === null) return null
  // The field stays while the notes for an emptied filter are read: it is being typed into.
  const filtered = filter !== '' || notesFiltered
  return (
    <div className="options-content sidebar-options-content" aria-label={inTrash ? 'Trash' : 'Notes'}>
      {notes.length > 0 || filtered ? <NotesFilter filter={filter} /> : null}
      {notes.length > 0 ? <NoteRows key={String(inTrash)} notes={notes} twoRows={filter !== ''} inTrash={inTrash} scrollerRef={scrollerRef} onOpen={onOpen} /> : (
        <p className="mobile-notes-empty">
          {filtered ? 'No note has all of these words.' : inTrash ? 'The Trash is empty.' : <>
            No notes yet. Write one with <span className="fa-solid fa-plus" aria-hidden="true" /> below, or copy one from the Library. If you had notes before, choose your library folder in the Options, and they come back from its backup.
          </>}
        </p>
      )}
    </div>
  )
}

function NotesFilter({ filter }: { filter: string }) {
  const input = useRef<HTMLInputElement | null>(null)
  return (
    <div className="mobile-notes-filter">
      <input
        ref={input}
        className="options-curve-cell options-curve-field"
        type="text"
        value={filter}
        placeholder="Filter notes..."
        aria-label="Filter notes"
        enterKeyHint="done"
        spellCheck={false}
        autoComplete="off"
        autoCapitalize="off"
        onChange={(event) => setNotesFilter(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' && event.key !== 'Escape') return
          event.preventDefault()
          if (event.key === 'Escape') setNotesFilter('')
          event.currentTarget.blur()
        }}
      />
      {filter === '' ? null : <DockButton className="mobile-notes-filter-clear" label="Clear the filter" icon="fa-xmark" onTap={() => setNotesFilter('')} />}
    </div>
  )
}

function NoteRows({ notes, twoRows, inTrash, scrollerRef, onOpen }: { notes: readonly ListedNote[]; twoRows: boolean; inTrash: boolean; scrollerRef: RefObject<HTMLElement | null>; onOpen: () => void }) {
  const listRef = useRef<HTMLDivElement | null>(null)
  const probeRef = useRef<HTMLDivElement | null>(null)
  const driver = useRowWindowDriver(scrollerRef, listRef, probeRef)
  const open = useCallback((id: string) => {
    leftAt = scrollerRef.current?.scrollTop ?? 0
    openNote(id)
    onOpen()
  }, [scrollerRef, onOpen])
  // Once the rows have their height, in the frame that first shows them.
  const measured = driver.pitch > 0
  useLayoutEffect(() => {
    if (!measured || leftAt === 0) return
    scrollerRef.current?.scrollTo({ top: leftAt })
    leftAt = 0
  }, [measured, scrollerRef])
  return (
    <RowWindowProvider driver={driver}>
      <div ref={listRef}>
        <div className="windowed-rows-probe" aria-hidden="true">
          <div className="options-curve-rows">
            <div ref={probeRef} className="options-curve-row-probe"><NoteRow note={PROBE_NOTE} twoRows={twoRows} inTrash={inTrash} onOpen={undefined} /></div>
          </div>
        </div>
        <div className="options-curve-rows">
          <WindowedRows count={notes.length} renderRow={(index) => <NoteRow note={notes[index]} twoRows={twoRows} inTrash={inTrash} onOpen={open} />} />
        </div>
      </div>
    </RowWindowProvider>
  )
}

const PROBE_NOTE: ListedNote = { id: '', title: 'Probe', updatedAtMs: 0, line: 'Probe' }

/** One note: its title, under it while filtering the line that was met, and beside it what can be done with it from here. */
const NoteRow = memo(function NoteRow({ note, twoRows, inTrash, onOpen }: { note: ListedNote; twoRows: boolean; inTrash: boolean; onOpen: ((id: string) => void) | undefined }) {
  const { id, title, line } = note
  return (
    <div className={`options-curve-row options-music-song-row mobile-note-row${twoRows ? ' is-two-row' : ''}${inTrash ? ' is-in-trash' : ''}`}>
      <div
        role={inTrash ? undefined : 'button'}
        className="options-curve-cell options-curve-display options-music-set-name"
        data-hover-host=""
        onClick={onOpen && !inTrash ? () => onOpen(id) : undefined}
      >
        <span className="options-music-song-title">{title}</span>
        {twoRows ? <span className="mobile-note-detail"><span className="mobile-note-folder">{line ?? '\u00a0'}</span></span> : null}
      </div>
      {inTrash ? <DockButton className="mobile-note-restore" label={`Restore ${title}`} icon="fa-rotate-left" onTap={() => { void setNoteTrashed(id, false) }} /> : null}
      <TapHoldButton
        hold={inTrash ? 'commit' : 'confirm'}
        className="mobile-note-trash"
        label={inTrash ? `Delete ${title} for good: hold` : `Move ${title} to the Trash: hold`}
        active={false}
        onTap={() => {}}
        onHold={() => { void (inTrash ? deleteNote(id) : setNoteTrashed(id, true)) }}
      >
        <span className={`fa-solid ${inTrash ? 'fa-xmark' : 'fa-trash-can'}`} aria-hidden="true" />
      </TapHoldButton>
    </div>
  )
})

/** `onNewNote`: one was made and is open. */
export function NotesListDock({ onNewNote }: { onNewNote: () => void }) {
  const { notes, inTrash } = useNotes()
  return (
    <div className="options-curve-rows options-dock-rows mobile-notes-dock">
      <NotesListNotice />
      <div className="options-curve-row preset-dock-row mobile-notes-dock-row is-notes">
        <div className="options-curve-cell options-curve-display options-dock-entry-name has-suffix">
          <span className="options-dock-entry-title">{inTrash ? 'Trash' : 'Notes'}</span>
          <span className="options-dock-entry-suffix">{notes ? ` (${notes.length})` : ''}</span>
        </div>
        <DockButton className="mobile-notes-new" label="New note" icon="fa-plus" onTap={() => { void createNote().then((made) => { if (made) onNewNote() }) }} />
        <DockButton className="mobile-notes-trash" label="Trash" icon="fa-trash-can" active={inTrash} onTap={() => showTrash(!inTrash)} />
        <BlankButton className="mobile-dock-spare" />
      </div>
    </div>
  )
}
