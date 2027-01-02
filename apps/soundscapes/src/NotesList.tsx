/**
 * THE LISTS OF NOTES, one for each section (noteSections.ts): the pinned ones
 * as a grid of cards, those by date and the Trash as cards below each other,
 * those by category under their tags as the pool's songs are under their
 * artists; and the dock below them. The Library's list of files is
 * NotesTab.tsx's; what both show is noteStore.ts's.
 */
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { TapHoldButton } from '@thockdown/interaction/TapHoldButton'
import { armPressHold, holdOnSecondaryPress } from '@thockdown/interaction/pressHold'
import { useLeaveFieldOnPressOutside } from '@thockdown/interaction/useLeaveFieldOnPressOutside'
import { FILTER_MONTHS, filterYears, type FilterYear } from '@thockdown/notes/list/dateFilter'
import { ModifiedDateLabel } from '@thockdown/notes/list/ModifiedDateLabel'
import type { ListedNote } from '@thockdown/notes/store/noteIndex'
import { GENERAL_SECONDARY_NAME } from '@thockdown/notes/store/tagHierarchy'
import { RowWindowProvider, WindowedRows } from '@thockdown/visualizer/library/windowedRows'
import { useRowWindowDriver } from '@thockdown/visualizer/library/rowWindow'
import { DockBar } from '@thockdown/visualizer/soundkeeper/dockPieces'
import { DockButton, NotesListNotice } from './noteDock'
import { categoriesOf, nameOfSection, type NoteSection } from './noteSections'
import { clearNotesFilter, createNote, deleteNote, openNote, setNotesDates, setNotesFilter, setNoteTrashed, useNotes, type NoteList } from './noteStore'

/** Where a list was scrolled to when a note was opened from it, for the way back. */
let left: { section: NoteSection; top: number } | null = null

type Open = (id: string) => void

export function NotesList({ scrollerRef }: { scrollerRef: RefObject<HTMLElement | null> }) {
  const { list } = useNotes()
  // Nothing said while it is read: it is there in a moment.
  if (list === null) return null
  return (
    <div className="options-content sidebar-options-content" aria-label={nameOfSection(list.section)}>
      {list.notes.length > 0 ? <NoteCards key={list.section} list={list} scrollerRef={scrollerRef} /> : (
        <p className="mobile-notes-empty">{list.isFiltered ? 'No note here matches the filter.' : EMPTY[list.section]}</p>
      )}
    </div>
  )
}

const NO_NOTES = <>
  No notes yet. Write one with <span className="fa-solid fa-plus" aria-hidden="true" /> below, or copy one from the Library. If you had notes before, choose your library folder in the Options, and they come back from its backup.
</>

const EMPTY: Record<NoteSection, ReactNode> = {
  pinned: 'No pinned notes yet.',
  date: NO_NOTES,
  category: NO_NOTES,
  trash: 'The Trash is empty.',
}

/** How many cards the grid of pinned notes has beside each other. */
const GRID_COLUMNS = 3

/** The notes of a list, those near the screen alone: in every section one row is as high as any other (windowedRows.tsx). */
function NoteCards({ list: { section, notes }, scrollerRef }: { list: NoteList; scrollerRef: RefObject<HTMLElement | null> }) {
  const listRef = useRef<HTMLDivElement | null>(null)
  const probeRef = useRef<HTMLDivElement | null>(null)
  const driver = useRowWindowDriver(scrollerRef, listRef, probeRef)
  const open = useCallback<Open>((id) => {
    left = { section, top: scrollerRef.current?.scrollTop ?? 0 }
    openNote(id)
  }, [section, scrollerRef])
  // Once the rows have their height, in the frame that first shows them.
  const measured = driver.pitch > 0
  useLayoutEffect(() => {
    if (!measured || left === null) return
    if (left.section === section) scrollerRef.current?.scrollTo({ top: left.top })
    left = null
  }, [measured, section, scrollerRef])
  const rows = (listed: readonly ListedNote[]) => <WindowedRows count={rowCount(section, listed)} renderRow={(index) => noteRow(section, listed, index, open)} />
  return (
    <RowWindowProvider driver={driver}>
      <div ref={listRef} className="mobile-note-list">
        <div className="windowed-rows-probe" aria-hidden="true">
          <div className={ROWS}><div ref={probeRef} className="options-curve-row-probe">{noteRow(section, PROBE_NOTES, 0, undefined)}</div></div>
        </div>
        {section === 'category' ? <Categories notes={notes} rows={rows} /> : <div className={ROWS}>{rows(notes)}</div>}
      </div>
    </RowWindowProvider>
  )
}

const ROWS = 'options-curve-rows mobile-note-rows'
const PROBE_NOTES: readonly ListedNote[] = [{ id: '', title: 'Probe', updatedAtMs: 0, line: null, lastChange: 'Probe', tags: [] }]

const rowCount = (section: NoteSection, notes: readonly ListedNote[]) => (section === 'pinned' ? Math.ceil(notes.length / GRID_COLUMNS) : notes.length)

function noteRow(section: NoteSection, notes: readonly ListedNote[], index: number, onOpen: Open | undefined): ReactNode {
  if (section === 'category') return <NoteRow note={notes[index]} onOpen={onOpen} />
  if (section !== 'pinned') return <NoteCard note={notes[index]} inTrash={section === 'trash'} actions onOpen={onOpen} />
  const first = index * GRID_COLUMNS
  return (
    <div className="mobile-note-grid">
      {notes.slice(first, first + GRID_COLUMNS).map((note) => <NoteCard key={note.id} note={note} onOpen={onOpen} />)}
    </div>
  )
}

/** A subsection for each primary tag, a divider in it for each secondary one. */
function Categories({ notes, rows }: { notes: readonly ListedNote[]; rows: (notes: readonly ListedNote[]) => ReactNode }) {
  const categories = useMemo(() => categoriesOf(notes), [notes])
  return (
    <div className="mobile-note-categories">
      {categories.map(({ name, secondary }) => (
        <section key={name} className="options-section sidebar-options-section" aria-label={name}>
          <div className="sidebar-options-accordion">
            <div className="sidebar-options-section-heading has-count">
              <span className="fa-solid fa-tag" aria-hidden="true" />
              <span className="options-music-song-heading">{name}</span>
              <span className="options-divider-count">({secondary.reduce((sum, { items }) => sum + items.length, 0)})</span>
            </div>
            <div className="sidebar-options-accordion-body">
              {secondary.map((group) => (
                <div key={group.name} className="options-divider">
                  {group.name === GENERAL_SECONDARY_NAME ? null : (
                    <div className="options-subsection-label options-divider-label">
                      <span className="options-divider-count">({group.items.length})</span>
                      <span className="pool-list-album-name">{group.name}</span>
                    </div>
                  )}
                  <div className={ROWS}>{rows(group.items)}</div>
                </div>
              ))}
            </div>
          </div>
        </section>
      ))}
    </div>
  )
}

/** A note under its tags, as the pool has a song: one row, its title and when it was last edited. */
const NoteRow = memo(function NoteRow({ note: { id, title, updatedAtMs }, onOpen }: { note: ListedNote; onOpen: Open | undefined }) {
  return (
    <div role="button" className="options-curve-row options-music-song-row options-song-card" data-hover-host="" onClick={onOpen ? () => onOpen(id) : undefined}>
      <div className="options-curve-cell options-curve-display ui-btn options-music-set-name">
        <span className="options-music-song-title">{title}</span>
        <span className="options-music-song-duration"><ModifiedDateLabel timestampMs={updatedAtMs} /></span>
      </div>
    </div>
  )
})

/**
 * A note's card, a subsection of its own: its title, when it was last edited,
 * and what was last written in it, or the line a filter met. `actions`: with
 * what can be done to it from here beside the title.
 */
const NoteCard = memo(function NoteCard({ note, inTrash = false, actions = false, onOpen }: { note: ListedNote; inTrash?: boolean; actions?: boolean; onOpen: Open | undefined }) {
  const { id, title, updatedAtMs, line, lastChange } = note
  return (
    <section className="options-section sidebar-options-section mobile-note-card" aria-label={title}>
      <div className="sidebar-options-accordion" role={inTrash ? undefined : 'button'} onClick={onOpen && !inTrash ? () => onOpen(id) : undefined}>
        <div className="sidebar-options-section-heading is-fixed">
          <span className="mobile-note-title">{title}</span>
          {actions ? <NoteActions id={id} title={title} inTrash={inTrash} /> : null}
        </div>
        <div className="sidebar-options-accordion-body">
          <div className="options-subsection-label options-divider-label"><ModifiedDateLabel timestampMs={updatedAtMs} /></div>
          <p className="mobile-note-text">{line ?? lastChange}</p>
        </div>
      </div>
    </section>
  )
})

/** A press on one of them is none on the card. */
function NoteActions({ id, title, inTrash }: { id: string; title: string; inTrash: boolean }) {
  return (
    <span className="mobile-note-actions" onClick={(event) => event.stopPropagation()}>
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
    </span>
  )
}

/**
 * What the lists are narrowed to, on the dock's bar as the Dashboard's has how
 * the pool was built: the words and the dates, or the list's own name while
 * there are none. A tap puts the field for the words in its place, a hold
 * takes the whole filter off.
 */
function FilterBar() {
  const { list, section, filter, dates } = useNotes()
  const [writing, setWriting] = useState(false)
  if (writing) return <DockBar><FilterField filter={filter} onClose={() => setWriting(false)} /></DockBar>
  const words = filter.trim()
  const named = [
    words && `"${words.replaceAll('"', '')}"`,
    FILTER_MONTHS.filter((month) => dates.months.has(month)).map((month) => MONTH_NAMES[month - 1]).join(', '),
    filterYears().filter((year) => dates.years.has(year)).map(nameOfYear).join(', '),
  ].filter(Boolean).join(' | ')
  const text = named || nameOfSection(section)
  return (
    <DockBar>
      <div
        role="button"
        className="options-curve-cell options-curve-display soundkeeper-dock-line ui-btn"
        aria-label={`${text}: tap to filter${named ? ', hold to show all notes' : ''}`}
        data-secondary-press="action"
        onClick={() => setWriting(true)}
        onPointerDown={(event) => armPressHold(event.nativeEvent, clearNotesFilter)}
        onContextMenu={(event) => holdOnSecondaryPress(event, clearNotesFilter)}
      >
        <span>{`${text}${list?.section === section ? ` (${list.notes.length})` : ''}`}</span>
      </div>
    </DockBar>
  )
}

/** The list follows it as it is typed into, and keeps to it when it is left; Escape empties it. */
function FilterField({ filter, onClose }: { filter: string; onClose: () => void }) {
  const input = useRef<HTMLInputElement | null>(null)
  useLeaveFieldOnPressOutside(input)
  useEffect(() => { input.current?.focus() }, [])
  return (
    <input
      ref={input}
      className="options-curve-cell options-curve-field soundkeeper-dock-field"
      type="text"
      value={filter}
      placeholder="Filter notes..."
      aria-label="Filter notes"
      enterKeyHint="done"
      spellCheck={false}
      autoComplete="off"
      autoCapitalize="off"
      onChange={(event) => setNotesFilter(event.currentTarget.value)}
      onBlur={onClose}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== 'Escape') return
        event.preventDefault()
        if (event.key === 'Escape') setNotesFilter('')
        event.currentTarget.blur()
      }}
    />
  )
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const nameOfYear = (year: FilterYear): string => (year === 'older' ? 'Older' : `${year}`)

/** The desktop's date filter. A tap adds a button or takes it out, a hold chooses it alone, as with the sets of songs. */
function DateButtons<Value extends FilterYear>({ values, chosen, name, label, className, onChange }: { values: readonly Value[]; chosen: ReadonlySet<FilterYear>; name: (value: Value) => string; label: (value: Value) => string; className: string; onChange: (chosen: Set<Value>) => void }) {
  return (
    <div className={className} role="group">
      {values.map((value) => (
        <TapHoldButton
          key={value}
          hold="confirm"
          active={chosen.has(value)}
          label={`Notes of ${label(value)}. Hold: these alone`}
          onTap={() => onChange(new Set(values.filter((one) => chosen.has(one) !== (one === value))))}
          onHold={() => onChange(new Set([value]))}
        >
          <span>{name(value)}</span>
        </TapHoldButton>
      ))}
    </div>
  )
}

/** `onNewNote`: one was made and is open. */
export function NotesListDock({ onNewNote }: { onNewNote: () => void }) {
  const { dates } = useNotes()
  return (
    <div className="options-curve-rows options-dock-rows mobile-notes-dock">
      <NotesListNotice />
      <FilterBar />
      <div className="options-curve-row preset-dock-row mobile-notes-dock-row">
        <DateButtons className="mobile-notes-months" values={FILTER_MONTHS} chosen={dates.months} name={String} label={(month) => MONTH_NAMES[month - 1]} onChange={(months) => setNotesDates({ months })} />
        <DateButtons className="mobile-notes-years" values={filterYears()} chosen={dates.years} name={nameOfYear} label={(year) => (year === 'older' ? 'older years' : `${year}`)} onChange={(years) => setNotesDates({ years })} />
        <DockButton className="mobile-notes-new" label="New note" icon="fa-plus" onTap={() => { void createNote().then((made) => { if (made) onNewNote() }) }} />
      </div>
    </div>
  )
}
