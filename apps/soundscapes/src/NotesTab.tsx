/**
 * THE NOTES TAB: the list of the notes in the picked folders and files, its
 * dock, the dock under an open note, and the tab's help. The note itself is
 * MobileReader.tsx's; what all of them show is noteStore.ts's.
 */
import { Fragment, memo, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import { AccordionCount, AccordionGroup, AccordionSection } from '@thockdown/interaction/AccordionSection'
import { FontControls } from '@thockdown/interaction/FontControls'
import { onPressLeave } from '@thockdown/interaction/holdTiming'
import { TapHoldButton } from '@thockdown/interaction/TapHoldButton'
import { RowWindowProvider, WindowedRows } from '@thockdown/visualizer/library/windowedRows'
import { useRowWindowDriver } from '@thockdown/visualizer/library/rowWindow'
import { DockInfoButton } from '@thockdown/visualizer/soundkeeper/InfoDock'
import { DEFAULT_READER_FONT, readerFontControls } from '@thockdown/notes/reader/readerFont'
import { formatClock } from '@thockdown/notes/speedReading/speedReadingPace'
import { getSpeedReadingDisplay, getSpeedReadingSettings, subscribeSpeedReadingDisplay } from '@thockdown/notes/speedReading/speedReadingStore'
import { HelpSection } from './HelpSection'
import { findNote, SINGLE_FILES, type NoteEntry, type NoteGroup } from './noteLibrary'
import { addNoteFiles, addNoteFolder, changePace, closeNote, dismissNotesNotice, goToLine, hasChapters, openNote, removeNoteGroup, setOpenNoteGroup, setPaged, setReaderFont, setSpeedInRow, setSpeedReading, stepChapter, turnPage, useNoteGroups, useNotes } from './noteStore'

// ---- The list ----

/** Where the list was scrolled to when a note was opened from it, for the way back. */
let leftAt = 0

export function NotesList({ scrollerRef }: { scrollerRef: RefObject<HTMLElement | null> }) {
  const groups = useNoteGroups()
  if (groups.length === 0) {
    return (
      <p className="mobile-notes-empty">
        Notes are .md and .txt files on this device. Add a folder with <span className="fa-solid fa-folder-plus" aria-hidden="true" /> or single files with <span className="fa-solid fa-file-circle-plus" aria-hidden="true" /> below. They stay where they are.
      </p>
    )
  }
  return <NoteGroups groups={groups} scrollerRef={scrollerRef} />
}

/** The groups, mounted with the first: the row window measures a list that is there (rowWindow.ts). */
function NoteGroups({ groups, scrollerRef }: { groups: readonly NoteGroup[]; scrollerRef: RefObject<HTMLElement | null> }) {
  const { openGroup, reading } = useNotes()
  const listRef = useRef<HTMLDivElement | null>(null)
  const probeRef = useRef<HTMLDivElement | null>(null)
  const driver = useRowWindowDriver(scrollerRef, listRef, probeRef)
  // Every row is as tall as every other (windowedRows.tsx), so all have the second line as soon as one note is in a subfolder.
  const twoRows = groups.some(({ notes }) => notes.some(({ folder }) => folder !== ''))
  const [open] = useState(() => (id: string) => {
    leftAt = scrollerRef.current?.scrollTop ?? 0
    openNote(id)
  })
  // Once the rows have their height, in the frame that first shows them.
  const measured = driver.pitch > 0
  useLayoutEffect(() => {
    if (!measured || leftAt === 0) return
    scrollerRef.current?.scrollTo({ top: leftAt })
    leftAt = 0
  }, [measured, scrollerRef])

  return (
    <RowWindowProvider driver={driver}>
      <div ref={listRef} className="options-content sidebar-options-content" aria-label="Notes">
        <div className="windowed-rows-probe" aria-hidden="true">
          <div className="options-curve-rows">
            <div ref={probeRef} className="options-curve-row-probe"><NoteCard note={PROBE_NOTE} twoRows={twoRows} onOpen={undefined} /></div>
          </div>
        </div>
        <AccordionGroup>
          {groups.map((group) => (
            <AccordionSection
              key={group.key}
              open={openGroup === group.key}
              onRequestOpenChange={(next) => setOpenNoteGroup(next ? group.key : null)}
              exclusive
              lazy
              heading={<span className="options-music-song-heading">{group.name}</span>}
              ariaLabel={group.name}
              iconClass={group.key === SINGLE_FILES ? 'fa-file-lines' : 'fa-folder'}
              marker={<AccordionCount count={group.notes.length} />}
            >
              {group.notes.length > 0 ? (
                <div className="options-curve-rows">
                  <WindowedRows count={group.notes.length} renderRow={(index) => <NoteCard note={group.notes[index]} twoRows={twoRows} onOpen={open} />} />
                </div>
              ) : <p className="mobile-notes-empty">{reading.includes(group.key) ? 'Reading the folder...' : 'No .md or .txt files in this folder.'}</p>}
            </AccordionSection>
          ))}
        </AccordionGroup>
      </div>
    </RowWindowProvider>
  )
}

const PROBE_NOTE: NoteEntry = { id: '', title: 'Probe', folder: 'Probe', source: '', document: null }

/** One note: its title, and under it the subfolder it is in. Drawn as a song's card is (MusicLibraryPanel.tsx). */
const NoteCard = memo(function NoteCard({ note, twoRows, onOpen }: { note: NoteEntry; twoRows: boolean; onOpen: ((id: string) => void) | undefined }) {
  return (
    <div className={`options-curve-row options-music-song-row${twoRows ? ' is-two-row' : ''}`}>
      <div
        role="button"
        className="options-curve-cell options-curve-display options-music-set-name"
        data-hover-host=""
        onClick={onOpen ? () => onOpen(note.id) : undefined}
      >
        <span className="options-music-song-title">{note.title}</span>
        {twoRows ? <span className="options-music-song-facts"><span className="options-music-song-likes mobile-note-folder">{note.folder || '\u00a0'}</span></span> : null}
      </div>
    </div>
  )
})

/** What the reader asked for and did not get, above the dock's row until it is tapped. */
function NotesNotice() {
  const { notice } = useNotes()
  if (notice === null) return null
  return (
    <button type="button" className="options-curve-cell options-curve-button options-music-add-notice" onClick={dismissNotesNotice}>
      <span role="alert">{notice}</span>
    </button>
  )
}

export function NotesListDock({ info, onInfo }: { info: boolean; onInfo: () => void }) {
  const { openGroup } = useNotes()
  const groups = useNoteGroups()
  const group = groups.find(({ key }) => key === openGroup)
  const total = groups.reduce((sum, { notes }) => sum + notes.length, 0)
  return (
    <div className="options-curve-rows options-dock-rows mobile-notes-dock">
      <NotesNotice />
      <div className="options-curve-row preset-dock-row">
        <div className="options-curve-cell options-curve-display options-dock-entry-name has-suffix">
          <span className="options-dock-entry-title">{group?.name ?? 'Notes'}</span>
          <span className="options-dock-entry-suffix">{` (${group?.notes.length ?? total})`}</span>
        </div>
        <button type="button" className="options-curve-cell options-curve-button" aria-label="Add files" onClick={() => { void addNoteFiles() }}>
          <span className="fa-solid fa-file-circle-plus" aria-hidden="true" />
        </button>
        <button type="button" className="options-curve-cell options-curve-button" aria-label="Add a folder" onClick={() => { void addNoteFolder() }}>
          <span className="fa-solid fa-folder-plus" aria-hidden="true" />
        </button>
        <TapHoldButton
          hold="confirm"
          label={group ? `Remove ${group.name} from the list: hold` : 'Remove: open a folder first'}
          active={false}
          dimmed={!group}
          onTap={() => {}}
          onHold={() => { if (group) removeNoteGroup(group.key) }}
        >
          <span className="fa-solid fa-xmark" aria-hidden="true" />
        </TapHoldButton>
        <DockInfoButton active={info} onToggle={onInfo} />
      </div>
    </div>
  )
}

// ---- The open note's dock ----

const CHIP = 'btn-icon options-chip options-loadout-btn'

/** The contents of the open note, in place of its text: its chapters, and the sections of the one the reader is in. */
export function NoteContents({ onPick }: { onPick: () => void }) {
  const { open } = useNotes()
  const groups = useNoteGroups()
  const currentRef = useRef<HTMLButtonElement | null>(null)
  useLayoutEffect(() => { currentRef.current?.scrollIntoView({ block: 'center' }) }, [])
  if (!open) return null
  const go = (line: number) => {
    goToLine(line)
    onPick()
  }
  return (
    <nav className="mobile-note-contents" aria-label="Contents">
      {open.chapters.map(({ label, line, sections }, index) => {
        const current = index === open.chapter
        return (
          <Fragment key={line}>
            <button ref={current ? currentRef : undefined} type="button" className={`${CHIP}${current ? ' is-active' : ''}`} aria-current={current || undefined} onClick={() => go(line)}>
              <span>{label ?? findNote(groups, open.id)?.note.title}</span>
            </button>
            {current ? sections.map((section) => (
              <button key={section.line} type="button" className={`${CHIP} is-section`} onClick={() => go(section.line)}><span>{section.label}</span></button>
            )) : null}
          </Fragment>
        )
      })}
    </nav>
  )
}

/** Words per minute | time left, in place of the note's name while it is speed read. */
function PaceReadout({ inRow }: { inRow: boolean }) {
  const display = useSyncExternalStore(subscribeSpeedReadingDisplay, getSpeedReadingDisplay)
  const settings = getSpeedReadingSettings()
  return (
    <div className="options-curve-cell options-curve-display mobile-reader-name">
      <span className="options-dock-entry-title">{`${display?.wpm ?? (inRow ? settings.editWpm : settings.renderWpm)}${display ? ` | ${formatClock(display.secondsLeft)}` : ''}`}</span>
    </div>
  )
}

/** Slower or faster: a step at the press, and on from there while held. */
function PaceButton({ direction, className }: { direction: 1 | -1; className: string }) {
  const end = () => changePace(null)
  useEffect(() => () => changePace(null), [])
  return (
    <button type="button" className={`${CHIP} ${className}`} aria-label={direction === 1 ? 'Faster' : 'Slower'} onPointerDown={() => changePace(direction)} onPointerUp={end} onPointerCancel={end} onPointerLeave={onPressLeave(end)}>
      <span className={`fa-solid ${direction === 1 ? 'fa-plus' : 'fa-minus'}`} aria-hidden="true" />
    </button>
  )
}

export function ReaderDock({ fullScreen, onFullScreenToggle, contentsOpen, onContentsToggle, fontOpen, onFontToggle, info, onInfo }: { fullScreen: boolean; onFullScreenToggle: () => void; contentsOpen: boolean; onContentsToggle: () => void; fontOpen: boolean; onFontToggle: () => void; info: boolean; onInfo: () => void }) {
  const { open, font, paged, pageEdges, speedReading, speedInRow } = useNotes()
  const groups = useNoteGroups()
  const found = open ? findNote(groups, open.id) : null
  const title = found?.note.title ?? ''
  const step = (to: NoteEntry | null | undefined, hasPage: boolean | undefined, direction: 1 | -1, className: string, icon: string, label: string) => (
    <TapHoldButton
      hold="confirm"
      className={className}
      active={false}
      dimmed={paged ? !hasPage : !to}
      label={`${paged ? `${label} page` : to ? `${label} note: ${to.title}` : `${label} note`}. Hold: ${label.toLowerCase()} chapter`}
      onTap={() => { if (paged) turnPage(direction); else if (to) openNote(to.id) }}
      onHold={() => stepChapter(direction)}
    >
      <span className={`fa-solid ${icon}`} aria-hidden="true" />
    </TapHoldButton>
  )
  return (
    <div className="mobile-reader-dock">
      <NotesNotice />
      {fontOpen ? <div className="mobile-reader-font"><FontControls {...readerFontControls(font, setReaderFont, DEFAULT_READER_FONT.sizePx)} /></div> : null}
      <div className="mobile-reader-dock-row">
        <button type="button" className={`${CHIP} mobile-reader-font-button${fontOpen ? ' is-active' : ''}`} aria-label="Reader font" aria-pressed={fontOpen} onClick={onFontToggle}>
          <span className="fa-solid fa-font" aria-hidden="true" />
        </button>
        {speedReading ? <PaceReadout inRow={speedInRow} /> : open && hasChapters(open) ? (
          <button type="button" className={`${CHIP} mobile-reader-name${contentsOpen ? ' is-active' : ''}`} aria-label={`Contents of ${title}`} aria-pressed={contentsOpen} onClick={onContentsToggle}>
            <span className="fa-solid fa-bars-staggered" aria-hidden="true" />
            <span className="options-dock-entry-title">{open.chapters[open.chapter].label ?? title}</span>
          </button>
        ) : (
          <div className="options-curve-cell options-curve-display mobile-reader-name">
            <span className="options-dock-entry-title">{title}</span>
          </div>
        )}
        <button type="button" className={`${CHIP} mobile-reader-full${fullScreen ? ' is-active' : ''}`} aria-label="Full screen" aria-pressed={fullScreen} onClick={onFullScreenToggle}>
          <span className={`fa-solid ${fullScreen ? 'fa-compress' : 'fa-expand'}`} aria-hidden="true" />
        </button>
        <button type="button" className={`${CHIP} mobile-reader-back`} aria-label="Back to the list" onClick={closeNote}>
          <span className="fa-solid fa-list" aria-hidden="true" />
        </button>
        {speedReading ? <PaceButton direction={-1} className="mobile-reader-previous" /> : step(found?.previous, pageEdges?.hasPrevious, -1, 'mobile-reader-previous', 'fa-chevron-left', 'Previous')}
        {speedReading ? (
          <button type="button" className={`${CHIP} mobile-reader-paged${speedInRow ? ' is-active' : ''}`} aria-label="Words in one row" aria-pressed={speedInRow} onClick={() => setSpeedInRow(!speedInRow)}>
            <span className="fa-solid fa-ellipsis" aria-hidden="true" />
          </button>
        ) : (
          <button type="button" className={`${CHIP} mobile-reader-paged${paged ? ' is-active' : ''}`} aria-label="Page by page" aria-pressed={paged} onClick={() => setPaged(!paged)}>
            <span className="fa-solid fa-book-open" aria-hidden="true" />
          </button>
        )}
        <button type="button" className={`${CHIP} mobile-reader-speed${speedReading ? ' is-active' : ''}`} aria-label="Speed reading" aria-pressed={speedReading} onClick={() => setSpeedReading(!speedReading)}>
          <span className="fa-solid fa-book-open-reader" aria-hidden="true" />
        </button>
        {speedReading ? <PaceButton direction={1} className="mobile-reader-next" /> : step(found?.next, pageEdges?.hasNext, 1, 'mobile-reader-next', 'fa-chevron-right', 'Next')}
        <DockInfoButton active={info} onToggle={onInfo} />
      </div>
    </div>
  )
}

// ---- The help ----

/** The tab's help, in place of the list or the note while info is on: what needs explaining is the docks, as on the dashboard (DashboardHelp.tsx). */
export function NotesHelp() {
  return (<>
    <HelpSection heading="Notes" entries={[
      ['fa-file-lines', 'Notes', 'The .md and .txt files of the folders and files you added. They stay where they are: nothing is copied, and a file another app changes shows its new text here. Notes are read here for now, not edited.'],
      ['fa-folder', 'Folders', '***Tap:*** Opens a folder and closes the others. Notes in subfolders are listed too, with the subfolder under the name. Hidden folders are passed over.'],
      ['fa-file-circle-plus', 'Add files', '***Tap:*** Picks single files. They share one group at the end of the list.'],
      ['fa-folder-plus', 'Add a folder', '***Tap:*** Picks a folder and everything below it. New files in it join the list by themselves.'],
      ['fa-xmark', 'Remove', '***Hold:*** Takes the open folder off the list. Its files are not touched.'],
    ]} />
    <HelpSection heading="Reading" entries={[
      ['fa-list', 'Back to the list', '***Tap:*** Closes the note. It opens again where you left it. The back gesture does the same, or returns to the note whose link you followed.'],
      ['fa-bars-staggered', 'Contents', 'Shows the chapter you are in. ***Tap:*** Lists the chapters, which are the note\'s headings, and the sections of this one. Tap one to go there. A note without chapters shows its title here.'],
      ['fa-chevron-left', 'Previous and next', '***Tap:*** Opens the note before or after this one in its folder. ***Hold:*** Goes to the next chapter, or back to the start of this one, and from there to the one before.'],
      ['fa-book-open', 'Page by page', '***Tap:*** Shows the note a page at a time instead of scrolling it. Previous and next then turn the pages. So does a swipe to the side, or a tap on the left or right third of the text; a hold there moves by chapter. The scrollbar still works.'],
      ['fa-book-open-reader', 'Speed reading', '***Tap:*** The text glides up at your words per minute, which take the place of the chapter, with the time left at that pace. A finger on the text stops it for as long as it stays, and can move the text meanwhile. The screen stays on. The back gesture or another tap here ends it where you got to.'],
      ['fa-ellipsis', 'Words in one row', 'In place of page by page while speed reading. ***Tap:*** Shows a few words at a time in one row instead of the gliding page, at a pace of its own. A finger held on the text reads on for as long as it stays. A tap shows the next words, one on the left third the words before.'],
      ['fa-plus-minus', 'Slower and faster', 'In place of previous and next while speed reading. ***Tap:*** 5 words per minute. ***Hold:*** Goes on changing.'],
      ['fa-expand', 'Full screen', '***Tap:*** Gives the text the whole screen. There, a tap in the middle of the text shows this dock, and another hides it. The back gesture leaves full screen; while speed reading it shows the dock first.'],
      ['fa-font', 'Reader font', '***Tap:*** Shows the fonts, and the size, spacing and line height of the text. Tap again to hide them.'],
      ['fa-link', 'Pictures and links', 'A note in a folder you added shows the pictures in that folder, and its links to other notes there open them. A file added by itself has neither, because Android gives access to that file alone.'],
    ]} />
  </>)
}
