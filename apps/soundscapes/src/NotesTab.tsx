/**
 * NOTES AND THE LIBRARY: the list of the notes in the folders and files picked
 * for each, which stands there while none is open, its dock, the docks of the
 * open note in the Reader and the Editor, and their help. The note itself is
 * MobileReader.tsx's and MobileEditor.tsx's; what all of them show is
 * noteStore.ts's.
 */
import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import { AccordionCount, AccordionGroup, AccordionSection } from '@thockdown/interaction/AccordionSection'
import { NameField } from '@thockdown/interaction/DockEntryRow'
import { CompactScrollbarSlider } from '@thockdown/interaction/CompactScrollbarSlider'
import { FontControls } from '@thockdown/interaction/FontControls'
import { onPressLeave } from '@thockdown/interaction/holdTiming'
import { TapHoldButton } from '@thockdown/interaction/TapHoldButton'
import { RowWindowProvider, WindowedRows } from '@thockdown/visualizer/library/windowedRows'
import { useRowWindowDriver } from '@thockdown/visualizer/library/rowWindow'
import { DockInfoButton } from '@thockdown/visualizer/soundkeeper/InfoDock'
import { DEFAULT_EDITOR_FONT, editorFontControls } from '@thockdown/notes/editor/editorFont'
import { DEFAULT_READER_FONT, readerFontControls } from '@thockdown/notes/reader/readerFont'
import { formatClock } from '@thockdown/notes/speedReading/speedReadingPace'
import { DEFAULT_SPEED_READING_SETTINGS, SPEED_READING_ROW_WIDTH_MAX, SPEED_READING_ROW_WIDTH_MIN } from '@thockdown/notes/speedReading/speedReadingSettings'
import { getSpeedReadingDisplay, getSpeedReadingSettings, subscribeSpeedReadingDisplay } from '@thockdown/notes/speedReading/speedReadingStore'
import type { SelectionFormats } from '@thockdown/notes/editor/selectionFormats'
import { applyFormat, copy, cut, paste, redo, undo, useEditorActions, useSelectionFormats, type FormatName } from './editorActions'
import { HelpSection, type HelpEntry } from './HelpSection'
import type { NoteTab } from './mobileTabList'
import { findNote, SINGLE_FILES, type NoteEntry, type NoteGroup, type Shelf } from './noteLibrary'
import { addNoteFiles, addNoteFolder, canRenameOpenNote, changePace, closeNote, createNote, dismissNotesNotice, folderForNewNote, goToLine, hasChapters, openNote, removeNoteGroup, renameOpenNote, setEditorFont, setKeyboardShown, setOpenNoteGroup, setPaged, setReaderFont, setSpeedReading, setSpeedRowWidth, stepChapter, turnPage, useNoteGroups, useNotes } from './noteStore'

// ---- The list ----

/** Where each list was scrolled to when a note was opened from it, for the way back. */
const leftAt: Record<Shelf, number> = { notes: 0, library: 0 }

const INTRO: Record<Shelf, string> = {
  notes: 'Notes are .md and .txt files on this device, for you to write in.',
  library: 'The Library is for reading: .md and .txt files on this device, which it never changes.',
}

/** `onOpen`: a note was opened from it. */
export function NotesList({ scrollerRef, onOpen }: { scrollerRef: RefObject<HTMLElement | null>; onOpen: () => void }) {
  const { shelf } = useNotes()
  const groups = useNoteGroups()
  if (groups.length === 0) {
    return (
      <p className="mobile-notes-empty">
        {INTRO[shelf]} Add a folder with <span className="fa-solid fa-folder-plus" aria-hidden="true" /> or single files with <span className="fa-solid fa-file-circle-plus" aria-hidden="true" /> below. They stay where they are.
      </p>
    )
  }
  return <NoteGroups groups={groups} scrollerRef={scrollerRef} onOpen={onOpen} />
}

/** The groups, mounted with the first: the row window measures a list that is there (rowWindow.ts). */
function NoteGroups({ groups, scrollerRef, onOpen }: { groups: readonly NoteGroup[]; scrollerRef: RefObject<HTMLElement | null>; onOpen: () => void }) {
  const { openGroup, reading, shelf } = useNotes()
  const listRef = useRef<HTMLDivElement | null>(null)
  const probeRef = useRef<HTMLDivElement | null>(null)
  const driver = useRowWindowDriver(scrollerRef, listRef, probeRef)
  // Every row is as tall as every other (windowedRows.tsx), so all have the second line as soon as one note is in a subfolder.
  const twoRows = groups.some(({ notes }) => notes.some(({ folder }) => folder !== ''))
  const open = useCallback((id: string) => {
    leftAt[shelf] = scrollerRef.current?.scrollTop ?? 0
    openNote(id)
    onOpen()
  }, [shelf, scrollerRef, onOpen])
  // Once the rows have their height, in the frame that first shows them.
  const measured = driver.pitch > 0
  useLayoutEffect(() => {
    if (!measured || leftAt[shelf] === 0) return
    scrollerRef.current?.scrollTo({ top: leftAt[shelf] })
    leftAt[shelf] = 0
  }, [measured, scrollerRef, shelf])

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

const PROBE_NOTE: NoteEntry = { id: '', title: 'Probe', name: 'Probe.md', folder: 'Probe', source: '', document: null }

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
export function NotesNotice() {
  const { notice } = useNotes()
  if (notice === null) return null
  return (
    <button type="button" className="options-curve-cell options-curve-button options-music-add-notice" onClick={dismissNotesNotice}>
      <span role="alert">{notice}</span>
    </button>
  )
}

/** `onNewNote`: one was made and is open. */
export function NotesListDock({ info, onInfo, onNewNote }: { info: boolean; onInfo: () => void; onNewNote: () => void }) {
  const notes = useNotes()
  const { openGroup, shelf } = notes
  const groups = useNoteGroups()
  const group = groups.find(({ key }) => key === openGroup)
  const total = groups.reduce((sum, { notes: held }) => sum + held.length, 0)
  return (
    <div className="options-curve-rows options-dock-rows mobile-notes-dock">
      <NotesNotice />
      <div className={`options-curve-row preset-dock-row mobile-notes-dock-row${shelf === 'library' ? ' is-library' : ''}`}>
        <div className="options-curve-cell options-curve-display options-dock-entry-name has-suffix">
          <span className="options-dock-entry-title">{group?.name ?? (shelf === 'library' ? 'Library' : 'Notes')}</span>
          <span className="options-dock-entry-suffix">{` (${group?.notes.length ?? total})`}</span>
        </div>
        {shelf === 'library' ? null : <DockButton className="mobile-notes-new" label="New note" icon="fa-plus" dimmed={!folderForNewNote(notes)} onTap={() => { void createNote().then((made) => { if (made) onNewNote() }) }} />}
        <button type="button" className="options-curve-cell options-curve-button mobile-notes-add-files" aria-label="Add files" onClick={() => { void addNoteFiles() }}>
          <span className="fa-solid fa-file-circle-plus" aria-hidden="true" />
        </button>
        <button type="button" className="options-curve-cell options-curve-button mobile-notes-add-folder" aria-label="Add a folder" onClick={() => { void addNoteFolder() }}>
          <span className="fa-solid fa-folder-plus" aria-hidden="true" />
        </button>
        <TapHoldButton
          hold="confirm"
          className="mobile-notes-remove"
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
function PaceReadout({ mode }: { mode: NoteTab }) {
  const display = useSyncExternalStore(subscribeSpeedReadingDisplay, getSpeedReadingDisplay)
  const settings = getSpeedReadingSettings()
  return (
    <div className="options-curve-cell options-curve-display mobile-reader-name">
      <span className="options-dock-entry-title">{`${display?.wpm ?? (mode === 'editor' ? settings.editWpm : settings.renderWpm)}${display ? ` | ${formatClock(display.secondsLeft)}` : ''}`}</span>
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

/** What the docks of the open note share: the font controls folded out above the row, the contents and the help in place of the text. */
export interface NoteDockProps {
  contentsOpen: boolean
  onContentsToggle: () => void
  fontOpen: boolean
  onFontToggle: () => void
  info: boolean
  onInfo: () => void
}

/** `dimmed`: there is nothing for it to do now. */
function DockButton({ className, label, icon, active, dimmed, onTap }: { className: string; label: string; icon: string; active?: boolean; dimmed?: boolean; onTap: () => void }) {
  return (
    <button type="button" className={`${CHIP} ${className}${active ? ' is-active' : ''}${dimmed ? ' is-dimmed' : ''}`} aria-disabled={dimmed} aria-label={label} aria-pressed={active} onClick={onTap}>
      <span className={`fa-solid ${icon}`} aria-hidden="true" />
    </button>
  )
}

/** The chapter the reader is in, which opens the contents, or the name of a note without any; held, it renames the note. */
function NoteName({ title, contentsOpen, onContentsToggle }: { title: string; contentsOpen: boolean; onContentsToggle: () => void }) {
  const { open, shelf } = useNotes()
  const [renaming, setRenaming] = useState(false)
  if (renaming) return <NameField className="mobile-reader-name" name={title} takenNames={[]} onRename={renameOpenNote} onDone={() => setRenaming(false)} maxLength={200} />
  const listed = open !== null && hasChapters(open)
  return (
    <TapHoldButton
      hold="confirm"
      className="mobile-reader-name"
      label={`${listed ? `Contents of ${title}` : title}${shelf === 'library' ? '' : '. Hold: rename'}`}
      active={contentsOpen}
      onTap={() => { if (listed) onContentsToggle() }}
      onHold={() => { if (canRenameOpenNote()) setRenaming(true) }}
    >
      {listed ? <span className="fa-solid fa-bars-staggered" aria-hidden="true" /> : null}
      <span className="options-dock-entry-title">{(listed && open.chapters[open.chapter].label) || title}</span>
    </TapHoldButton>
  )
}

/** To the note beside the open one, or a page on while there are pages to turn; held, a chapter on. */
function StepButton({ direction, to, pages }: { direction: 1 | -1; to: NoteEntry | null | undefined; pages: { more: boolean } | null }) {
  const label = direction === 1 ? 'Next' : 'Previous'
  return (
    <TapHoldButton
      hold="confirm"
      className={direction === 1 ? 'mobile-reader-next' : 'mobile-reader-previous'}
      active={false}
      dimmed={pages ? !pages.more : !to}
      label={`${pages ? `${label} page` : to ? `${label} note: ${to.title}` : `${label} note`}. Hold: ${label.toLowerCase()} chapter`}
      onTap={() => { if (pages) turnPage(direction); else if (to) openNote(to.id) }}
      onHold={() => stepChapter(direction)}
    >
      <span className={`fa-solid ${direction === 1 ? 'fa-chevron-right' : 'fa-chevron-left'}`} aria-hidden="true" />
    </TapHoldButton>
  )
}

const useOpenNoteEntry = () => {
  const { open } = useNotes()
  const groups = useNoteGroups()
  return open ? findNote(groups, open.id) : null
}

/** The Reader's dock, and while a note is speed read the Editor's too: `mode` is the tab it is under. */
export function ReaderDock({ mode, onModeSwitch, fullScreen, onFullScreenToggle, contentsOpen, onContentsToggle, fontOpen, onFontToggle, info, onInfo }: NoteDockProps & { mode: NoteTab; onModeSwitch: () => void; fullScreen: boolean; onFullScreenToggle: () => void }) {
  const { font, paged, pageEdges, speedReading } = useNotes()
  const found = useOpenNoteEntry()
  return (
    <div className="mobile-reader-dock">
      <NotesNotice />
      {!fontOpen ? null : mode === 'editor' ? <EditorFontControls /> : <div className="mobile-reader-font"><FontControls {...readerFontControls(font, setReaderFont, DEFAULT_READER_FONT.sizePx)} /></div>}
      {speedReading && mode === 'editor' ? <RowWidthSlider /> : null}
      <div className="mobile-reader-dock-row">
        <DockButton className="mobile-reader-font-button" label={mode === 'editor' ? 'Editor font' : 'Reader font'} icon="fa-font" active={fontOpen} onTap={onFontToggle} />
        {speedReading ? <PaceReadout mode={mode} /> : <NoteName key={found?.note.id} title={found?.note.title ?? ''} contentsOpen={contentsOpen} onContentsToggle={onContentsToggle} />}
        <DockButton className="mobile-reader-full" label="Full screen" icon={fullScreen ? 'fa-compress' : 'fa-expand'} active={fullScreen} onTap={onFullScreenToggle} />
        <DockButton className="mobile-reader-back" label="Back to the list" icon="fa-list" onTap={closeNote} />
        {speedReading ? <PaceButton direction={-1} className="mobile-reader-previous" /> : <StepButton direction={-1} to={found?.previous} pages={paged ? { more: pageEdges?.hasPrevious ?? false } : null} />}
        {speedReading
          ? <DockButton className="mobile-reader-paged" label="Words in boxes" icon="fa-ellipsis" active={mode === 'editor'} onTap={onModeSwitch} />
          : <DockButton className="mobile-reader-paged" label="Page by page" icon="fa-book-open" active={paged} onTap={() => setPaged(!paged)} />}
        <DockButton className="mobile-reader-speed" label="Speed reading" icon="fa-book-open-reader" active={speedReading} onTap={() => setSpeedReading(!speedReading)} />
        {speedReading ? <PaceButton direction={1} className="mobile-reader-next" /> : <StepButton direction={1} to={found?.next} pages={paged ? { more: pageEdges?.hasNext ?? false } : null} />}
        <DockInfoButton active={info} onToggle={onInfo} />
      </div>
    </div>
  )
}

const FORMAT_BUTTONS: readonly (readonly [name: FormatName, label: string, icon: string, isOn?: (formats: SelectionFormats) => boolean])[] = [
  ['bold', 'Bold', 'fa-bold', (on) => on.bold],
  ['italic', 'Italic', 'fa-italic', (on) => on.italic],
  ['strikethrough', 'Strikethrough', 'fa-strikethrough', (on) => on.strikethrough],
  ['inlineCode', 'Inline code', 'fa-code', (on) => on.inlineCode],
  ['link', 'Link', 'fa-link'],
  ['heading1', 'Heading 1', 'fa-heading', (on) => on.headingLevel === 1],
  ['heading2', 'Heading 2', 'fa-heading', (on) => on.headingLevel === 2],
  ['heading3', 'Heading 3', 'fa-heading', (on) => on.headingLevel === 3],
  ['blockquote', 'Blockquote', 'fa-quote-left', (on) => on.blockquote],
  ['codeBlock', 'Code block', 'fa-terminal', (on) => on.codeBlock],
  ['bulletedList', 'Bulleted list', 'fa-list', (on) => on.bulletedList],
  ['numberedList', 'Numbered list', 'fa-list-ol', (on) => on.numberedList],
  ['checklist', 'Checklist', 'fa-square-check', (on) => on.checklist],
  ['table', 'Table', 'fa-table', (on) => on.table],
  ['horizontalRule', 'Horizontal rule', 'fa-window-minimize'],
]

/** The text formats, folded out above the row; pressed in is what the caret is in. */
function FormatButtons() {
  const formats = useSelectionFormats()
  return (
    <div className="mobile-editor-formats">
      {FORMAT_BUTTONS.map(([name, label, icon, isOn]) => (
        <DockButton key={name} className={`is-${name}`} label={label} icon={icon} active={isOn && formats ? isOn(formats) : undefined} onTap={() => applyFormat(name)} />
      ))}
    </div>
  )
}

function EditorFontControls() {
  const { editorFont } = useNotes()
  return <div className="mobile-reader-font"><FontControls {...editorFontControls(editorFont, setEditorFont, DEFAULT_EDITOR_FONT.sizePx)} /></div>
}

/** How many boxes the row of words is wide, up to what the screen has room for. */
function RowWidthSlider() {
  const { speedRowWidth, speedRowRoom } = useNotes()
  const max = Math.max(SPEED_READING_ROW_WIDTH_MIN + 1, Math.min(SPEED_READING_ROW_WIDTH_MAX, speedRowRoom))
  return (
    <div className="typography-sliders mobile-speed-reading-row-width">
      <CompactScrollbarSlider
        id="speed-reading-row-width"
        min={SPEED_READING_ROW_WIDTH_MIN}
        max={max}
        step={1}
        value={Math.min(speedRowWidth, max)}
        trackLabel="row width"
        ariaLabel="Width of the speed reading row in boxes"
        defaultValue={Math.min(DEFAULT_SPEED_READING_SETTINGS.rowWidth, max)}
        onCommit={(value) => setSpeedRowWidth(Math.round(value))}
      />
    </div>
  )
}

/** The open note's dock in the Editor: the Reader's, with a row for editing in place of page by page. */
export function EditorDock({ contentsOpen, onContentsToggle, fontOpen, onFontToggle, formatsOpen, onFormatsToggle, info, onInfo }: NoteDockProps & { formatsOpen: boolean; onFormatsToggle: () => void }) {
  const { hasSelection, canUndo, canRedo } = useEditorActions()
  const found = useOpenNoteEntry()
  return (
    <div className="mobile-reader-dock">
      <NotesNotice />
      {fontOpen ? <EditorFontControls /> : null}
      {formatsOpen ? <FormatButtons /> : null}
      <div className="mobile-reader-dock-row is-editor">
        <DockButton className="mobile-reader-font-button" label="Editor font" icon="fa-font" active={fontOpen} onTap={onFontToggle} />
        <NoteName key={found?.note.id} title={found?.note.title ?? ''} contentsOpen={contentsOpen} onContentsToggle={onContentsToggle} />
        <DockButton className="mobile-editor-keyboard" label="Keyboard" icon="fa-keyboard" onTap={() => setKeyboardShown(true)} />
        <DockButton className="mobile-editor-undo" label="Undo" icon="fa-rotate-left" dimmed={!canUndo} onTap={undo} />
        <DockButton className="mobile-editor-redo" label="Redo" icon="fa-rotate-right" dimmed={!canRedo} onTap={redo} />
        <DockButton className="mobile-editor-cut" label="Cut" icon="fa-scissors" dimmed={!hasSelection} onTap={() => { void cut() }} />
        <DockButton className="mobile-editor-copy" label="Copy" icon="fa-copy" dimmed={!hasSelection} onTap={() => { void copy() }} />
        <DockButton className="mobile-editor-paste" label="Paste" icon="fa-paste" onTap={() => { void paste() }} />
        <DockButton className="mobile-editor-format" label="Text formats" icon="fa-paragraph" active={formatsOpen} onTap={onFormatsToggle} />
        <DockButton className="mobile-reader-back" label="Back to the list" icon="fa-list" onTap={closeNote} />
        <StepButton direction={-1} to={found?.previous} pages={null} />
        <DockButton className="mobile-reader-speed" label="Speed reading" icon="fa-book-open-reader" onTap={() => setSpeedReading(true)} />
        <StepButton direction={1} to={found?.next} pages={null} />
        <DockInfoButton active={info} onToggle={onInfo} />
      </div>
    </div>
  )
}

// ---- The help ----

/** The help of the Reader, the Editor and the Library, in place of the list or the note while info is on, the shown one's part first: what needs explaining is the docks, as on the dashboard (DashboardHelp.tsx). */
export function NotesHelp({ mode }: { mode: NoteTab | 'library' }) {
  const inLibrary = mode === 'library'
  const files = (
    <HelpSection key="notes" heading={inLibrary ? 'Library' : 'Notes'} entries={[
      inLibrary
        ? ['fa-book', 'Library', 'What you read: the .md and .txt files of the folders and files you added here. Nothing in the Library changes a file. It and Notes each have a list of their own; a folder can be on both.']
        : ['fa-file-lines', 'Notes', 'What you write: the .md and .txt files of the folders and files you added. Tap one to open it in the Editor. They stay where they are: nothing is copied, and a file another app changes shows its new text here.'],
      ['fa-folder', 'Folders', '***Tap:*** Opens a folder and closes the others. Notes in subfolders are listed too, with the subfolder under the name. Hidden folders are passed over.'],
      ['fa-file-circle-plus', 'Add files', '***Tap:*** Picks single files. They share one group at the end of the list.'],
      ['fa-folder-plus', 'Add a folder', '***Tap:*** Picks a folder and everything below it. New files in it join the list by themselves.'],
      ...(inLibrary ? [] : [
        ['fa-plus', 'New note', '***Tap:*** Makes an empty note in the open folder and opens it in the Editor. It is called New note until you rename it.'],
        ['fa-signature', 'Rename', '***Hold the name*** of the open note, in the dock of the Reader or the Editor: renames its file. Enter, or a tap anywhere else, keeps the new name. Links to it in other notes still have the old one. A file added by itself cannot be renamed.'],
      ] as HelpEntry[]),
      ['fa-xmark', 'Remove', '***Hold:*** Takes the open folder off the list. Its files are not touched.' + (inLibrary ? '' : ' With the single files go the ones the app itself kept, for a file that was gone or that another app had changed.')],
    ]} />
  )
  const editor = (
    <HelpSection key="editor" heading="Editor" entries={[
      ['fa-pen-to-square', 'One note, two views', 'The row under the tabs has both: the Editor (a pen) shows the open note as plain text in a grid of boxes, the Reader (glasses) shows it as a page. Switching, or Escape on a keyboard, stays at the text you are at.'],
      ['fa-keyboard', 'Typing', 'With a connected keyboard you type at the caret, which a tap puts where you want it. The note saves itself: into its file two seconds after you stop typing, and whenever you leave the note or the app. If another app changed the file while you were editing, your text stays, and the other version is kept beside it as a note of its own, or among the single files if you picked the file by itself.'],
      ['fa-keyboard', 'Thumb keyboard', '***Tap:*** Puts a keyboard for two thumbs in place of the buttons. A thumb has to land near the middle of a key: between two keys it types nothing. ***Hold Backspace:*** Goes on deleting. ***123:*** Numbers, symbols and umlauts.'],
      ['fa-arrows-up-down-left-right', 'Slides on a key', 'There is no Shift key. A key types as you touch it, and a slide before you lift changes what it typed. The directions follow the line the key stands in. ***Up, across the line:*** The capital, or the small character in the corner of the key. ***Along the line, to the middle:*** The accents of the letter, shown above it. Slide on to the one you want and lift. ***Down, across the line:*** The accent you last picked on that key, at first ä, ö, ü or ß. ***Along the line, outwards:*** Makes the last such letter before it a capital instead, in this word or the one before. ***Back to where you started:*** The plain letter again.'],
      ['fa-table-cells', 'Editing buttons', 'In the row above the keyboard, with undo and paste. ***Tap:*** Brings the buttons back. So does the back gesture.'],
      ['fa-sliders', 'Keyboard settings', 'In the row above the keyboard. ***Tap:*** Opens the Keyboard tab, with a few empty rows above the keys to try each change on. What you type there is not kept. ***Tap again:*** Back to the note where you left it. So does the back gesture. ***Shape:*** How large the keys are drawn (keys) and how near their middle a touch must be (touch), which draws the circles that take a touch while you hold its slider. Neither moves a key. How strong the marks are that show where your thumb landed (marks) and how long they take to fade (fade). A tap that hit no key leaves one without a glow, with the circle of the key it came nearest to. How far apart the keys of a line (gap) and the lines (lines) are, how far each line starts beyond the one above it (shift), how far from the sides they start (edge), how much the lines bend (bend) and how steep they are (slope). The keys turn with their line, and so do the letters on them, unless you choose upright ones. Where a gap would not fit the screen, the keys stand as far apart as they can.'],
      ['fa-volume-high', 'Keystroke sounds', 'In the Keyboard tab, the same as on the desktop. ***Presets:*** Tap one, then type to hear it. The crossed circle is silence. ***Channels:*** What a sound is made of. Tap one for its sliders, hold it to turn it on or off. ***Mix:*** What all of them go through. They follow the media volume, and come from the phone while the music goes to a wireless or HDMI output, where each would come too late.'],
      ['fa-hand-pointer', 'Haptic feedback', 'In the Keyboard tab. Three kinds of tap to choose from and how strong they are, off at 0. The touch feedback setting of Android does not apply to them.'],
      ['fa-table-list', 'Keys', '***Tab / Shift + Tab:*** Indents a line or a list item, or takes it back; in a table, goes to the next cell or the one before. ***Ctrl + B, I, Shift + X:*** Bold, italic, struck through. ***Ctrl + T, U, O:*** Heading, bulleted list, numbered list. ***Ctrl + Z, Y:*** Undo, redo. ***Shift + arrows:*** Selects. ***Ctrl + C, X, V:*** Copies, cuts, pastes.'],
      ['fa-i-cursor', 'Caret', '***Tap:*** Puts the caret on the box under your finger. The arrow keys of a connected keyboard move it.'],
      ['fa-hand-pointer', 'Selecting', '***Hold:*** Selects the word under your finger. Hold on it again for more: the clause, the sentence, the line, the paragraph; in a table, the cell, the row, the table. ***Hold, then drag:*** Selects from that word to your finger, and scrolls at the top and bottom edge. ***Tap:*** Lets go of the selection.'],
      ['fa-scissors', 'Editing', 'The row under the note\'s name undoes, redoes, cuts, copies and pastes. What has nothing to do right now is dimmed.'],
      ['fa-paragraph', 'Text formats', '***Tap:*** Shows the formats: bold, headings, lists, a table and more. Each works on the selection, or where the caret is. A format the caret is in is pressed in, and undo takes any of them back.'],
      ['fa-font', 'Editor font', '***Tap:*** Shows the fonts of the Editor, their size, and the width (x-box) and height (y-box) of the boxes. The Reader keeps its own font.'],
    ]} />
  )
  const reading = (
    <HelpSection key="reading" heading="Reading" entries={[
      ['fa-list', 'Back to the list', '***Tap:*** Closes the note. It opens again where you left it. The back gesture does the same, or returns to the note whose link you followed.'],
      ['fa-bars-staggered', 'Contents', 'Shows the chapter you are in. ***Tap:*** Lists the chapters, which are the note\'s headings, and the sections of this one. Tap one to go there. A note without chapters shows its title here.'],
      ['fa-chevron-left', 'Previous and next', '***Tap:*** Opens the note before or after this one in its folder. ***Hold:*** Goes to the next chapter, or back to the start of this one, and from there to the one before.'],
      ['fa-book-open', 'Page by page', '***Tap:*** Shows the note a page at a time instead of scrolling it. Previous and next then turn the pages. So does a swipe to the side, or a tap on the left or right third of the text; a hold there moves by chapter. The scrollbar still works.'],
      ['fa-book-open-reader', 'Speed reading', '***Tap:*** The text glides up at your words per minute, which take the place of the chapter, with the time left at that pace. A finger on the text stops it for as long as it stays, and can move the text meanwhile. The screen stays on. The back gesture or another tap here ends it where you got to. ' + (inLibrary ? '' : 'In the Editor it shows the words in boxes instead.')],
      ['fa-ellipsis', 'Words in boxes', 'In place of page by page while speed reading. ***Tap:*** Goes on a few words at a time in one row of boxes, at a pace of its own; another tap goes back to the gliding page. A finger held on the text reads on for as long as it stays. A tap shows the next words, one on the left third the words before. The slider above the buttons sets how many boxes the row is wide, as far as the screen has room. ' + (inLibrary ? 'When it ends you are back on the page, at the last words.' : 'When it ends you are in the Editor, with the caret after the last words.')],
      ['fa-plus-minus', 'Slower and faster', 'In place of previous and next while speed reading. ***Tap:*** 5 words per minute. ***Hold:*** Goes on changing.'],
      ['fa-keyboard', 'Speed reading keys', 'On a connected keyboard. ***Space or down:*** Held, stops the gliding page, or reads on in the boxes. ***Up:*** The words before. ***Left / right:*** Slower, faster. ***Escape:*** The other way of the two, reading on.'],
      ['fa-expand', 'Full screen', '***Tap:*** Gives the text the whole screen. There, a tap in the middle of the text shows this dock, and another hides it. The back gesture leaves full screen; while speed reading it shows the dock first.'],
      ['fa-font', 'Reader font', '***Tap:*** Shows the fonts, and the size, spacing and line height of the text. Tap again to hide them.'],
      ['fa-link', 'Pictures and links', 'A note in a folder you added shows the pictures in that folder, and its links to other notes there open them. A file added by itself has neither, because Android gives access to that file alone.'],
    ]} />
  )
  return <>{inLibrary ? [files, reading] : mode === 'editor' ? [editor, files, reading] : [files, reading, editor]}</>
}
