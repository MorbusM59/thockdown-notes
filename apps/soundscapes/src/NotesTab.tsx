/**
 * THE LIBRARY AND THE OPEN TEXT: the list of the files in the folders and
 * files picked for the Library, its dock, the docks of the open note or file
 * in the Reader and the Editor, and the help. The list of notes is
 * NotesList.tsx's, the text itself MobileReader.tsx's and MobileEditor.tsx's;
 * what all of them show is noteStore.ts's.
 */
import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useRef, useSyncExternalStore, type RefObject } from 'react'
import { AccordionCount, AccordionGroup, AccordionSection } from '@thockdown/interaction/AccordionSection'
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
import { SINGLE_FILES, findNote, shownFolderOf, type NoteEntry, type NoteGroup } from './noteLibrary'
import { sayWhen } from './libraryFolder'
import { CHIP, DockButton, NotesNotice } from './noteDock'
import { addNoteFiles, addNoteFolder, changePace, closeNote, copyable, copyOpenToNotes, copyToNotes, goToLine, hasChapters, noteOf, openNote, openNoteOf, removeNoteGroup, restoreVersion, sendOpenNote, setEditorFont, setKeyboardShown, setOpenNoteGroup, setPaged, setReaderFont, setSpeedReading, setSpeedRowWidth, showVersion, stepChapter, turnPage, useBesideOpen, useLibraryGroups, useNotes, useOpenVersions } from './noteStore'

// ---- The list ----

/** Where the list was scrolled to when a text was opened from it, for the way back. */
let leftAt = 0

/** `onOpen`: a text was opened from it. */
export function LibraryList({ scrollerRef, onOpen }: { scrollerRef: RefObject<HTMLElement | null>; onOpen: () => void }) {
  const groups = useLibraryGroups()
  if (groups.length === 0) {
    return (
      <p className="mobile-notes-empty">
        The Library is for reading: .md and .txt files on this device, which it never changes. Add a folder with <span className="fa-solid fa-folder-plus" aria-hidden="true" /> or single files with <span className="fa-solid fa-file-circle-plus" aria-hidden="true" /> below. They stay where they are.
      </p>
    )
  }
  return <NoteGroups groups={groups} scrollerRef={scrollerRef} onOpen={onOpen} />
}

/** The groups, mounted with the first: the row window measures a list that is there (rowWindow.ts). */
function NoteGroups({ groups, scrollerRef, onOpen }: { groups: readonly NoteGroup[]; scrollerRef: RefObject<HTMLElement | null>; onOpen: () => void }) {
  const { openGroup, reading, sentNotes } = useNotes()
  const listRef = useRef<HTMLDivElement | null>(null)
  const probeRef = useRef<HTMLDivElement | null>(null)
  const driver = useRowWindowDriver(scrollerRef, listRef, probeRef)
  // Every row is as tall as every other (windowedRows.tsx), so all have the second line as soon as one has something to say there.
  const twoRows = groups.some(({ notes }) => notes.some((note) => detailOf(note, false) !== ''))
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
      <div ref={listRef} className="options-content sidebar-options-content" aria-label="Library">
        <div className="windowed-rows-probe" aria-hidden="true">
          <div className="options-curve-rows">
            <div ref={probeRef} className="options-curve-row-probe"><NoteCard note={PROBE_NOTE} twoRows={twoRows} isUnsent={false} onOpen={undefined} /></div>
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
                  <WindowedRows count={group.notes.length} renderRow={(index) => <NoteCard note={group.notes[index]} twoRows={twoRows} isUnsent={noteOf(group.notes[index], { sentNotes })?.isUnsent ?? false} onOpen={open} />} />
                </div>
              ) : <p className="mobile-notes-empty">{reading.includes(group.key) ? 'Reading the folder...' : 'No .md or .txt files in this folder.'}</p>}
            </AccordionSection>
          ))}
        </AccordionGroup>
      </div>
    </RowWindowProvider>
  )
}

const PROBE_NOTE: NoteEntry = { id: '', title: 'Probe', name: 'Probe.md', folder: 'Probe', source: '', document: null, sent: null }

/** The second line of a text on the list: the subfolder it is in, and of a note that was sent when that was, and whether it went on since. */
const detailOf = (note: NoteEntry, isUnsent: boolean): string =>
  [shownFolderOf(note), note.sent ? `sent ${sayWhen(note.sent.sentAt)}` : '', isUnsent ? 'note changed since' : ''].filter(Boolean).join(' | ')

/** One text: its title, and under it what there is to say of it. Drawn as a song's card is (MusicLibraryPanel.tsx). */
const NoteCard = memo(function NoteCard({ note, twoRows, isUnsent, onOpen }: { note: NoteEntry; twoRows: boolean; isUnsent: boolean; onOpen: ((id: string) => void) | undefined }) {
  return (
    <div className={`options-curve-row options-music-song-row${twoRows ? ' is-two-row' : ''}`}>
      <div
        role="button"
        className="options-curve-cell options-curve-display options-music-set-name"
        data-hover-host=""
        onClick={onOpen ? () => onOpen(note.id) : undefined}
      >
        <span className="options-music-song-title">{note.title}</span>
        {twoRows ? <span className="options-music-song-facts"><span className="options-music-song-likes mobile-note-folder">{detailOf(note, isUnsent) || '\u00a0'}</span></span> : null}
      </div>
    </div>
  )
})

export function LibraryDock({ info, onInfo }: { info: boolean; onInfo: () => void }) {
  const { openGroup, sentNotes } = useNotes()
  const groups = useLibraryGroups()
  const group = groups.find(({ key }) => key === openGroup)
  const total = groups.reduce((sum, { notes: held }) => sum + held.length, 0)
  return (
    <div className="options-curve-rows options-dock-rows mobile-notes-dock">
      <NotesNotice />
      <div className="options-curve-row preset-dock-row mobile-notes-dock-row">
        <div className="options-curve-cell options-curve-display options-dock-entry-name has-suffix">
          <span className="options-dock-entry-title">{group?.name ?? 'Library'}</span>
          <span className="options-dock-entry-suffix">{` (${group?.notes.length ?? total})`}</span>
        </div>
        <CopyToNotesButton label={group ? `Copy the texts of ${group.name} to Notes: hold` : 'Copy to Notes: open a folder first'} dimmed={!group || copyable(group.notes, { sentNotes }).length === 0} onHold={() => { if (group) void copyToNotes(group.notes) }} />
        <DockButton className="mobile-notes-add-files" label="Add files" icon="fa-file-circle-plus" onTap={() => { void addNoteFiles() }} />
        <DockButton className="mobile-notes-add-folder" label="Add a folder" icon="fa-folder-plus" onTap={() => { void addNoteFolder() }} />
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

function CopyToNotesButton({ label, dimmed, onHold }: { label: string; dimmed?: boolean; onHold: () => void }) {
  return (
    <TapHoldButton hold="confirm" className="mobile-copy-to-notes" label={label} active={false} dimmed={dimmed} onTap={() => {}} onHold={onHold}>
      <span className="fa-solid fa-file-import" aria-hidden="true" />
    </TapHoldButton>
  )
}

/** Sends the open note to the Library, from the Editor and the Reader alike. */
function SendButton() {
  const { sending } = useNotes()
  return (
    <TapHoldButton hold="confirm" className="mobile-send-note" label="Send to the Library: hold" active={sending} onTap={() => {}} onHold={() => { void sendOpenNote() }}>
      <span className="fa-solid fa-file-export" aria-hidden="true" />
    </TapHoldButton>
  )
}

/** What a text of the Library has to do with Notes: the note it was sent from, or else Copy to Notes. `onOpened`: Notes shows that note. */
function LibraryTextButton({ onOpened }: { onOpened: () => void }) {
  const { open, sentNotes } = useNotes()
  const entry = findNote(useLibraryGroups(), open?.id ?? '')?.note
  const note = entry && noteOf(entry, { sentNotes })
  if (!note) return <CopyToNotesButton label="Copy to Notes: hold" onHold={() => { void copyOpenToNotes() }} />
  return (
    <DockButton
      className="mobile-open-its-note"
      label={note.isUnsent ? 'Open its note, which has changed since it was sent' : 'Open its note'}
      icon="fa-pen-to-square"
      active={note.isUnsent}
      onTap={() => {
        openNoteOf(note)
        onOpened()
      }}
    />
  )
}

// ---- The open note's dock ----

/** The contents of the open note, in place of its text: its chapters, and the sections of the one the reader is in. */
export function NoteContents({ onPick }: { onPick: () => void }) {
  const { open } = useNotes()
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
              <span>{label ?? open.title}</span>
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

/** The versions of the open document, in place of its text. `onRestored`: Notes shows its note, which has the text of one again. */
export function DocumentVersions({ onPick, onRestored }: { onPick: () => void; onRestored: () => void }) {
  const { versions, shown } = useOpenVersions()
  return (
    <div className="mobile-note-versions" role="group" aria-label="Versions">
      {versions.map((version) => {
        const current = version.record === shown?.record
        const name = `Version ${version.number}`
        return (
          <Fragment key={version.record}>
            <button
              type="button"
              className={`${CHIP}${current ? ' is-active' : ''}`}
              aria-current={current || undefined}
              onClick={() => {
                showVersion(version, versions[0])
                onPick()
              }}
            >
              <span className="mobile-note-version-title">{version.title}</span>
              <span className="mobile-note-version-facts">{`${name} | sent ${sayWhen(version.sentAt)}`}</span>
            </button>
            <TapHoldButton hold="commit" className="" label={`Make ${name} the note again: hold`} active={false} onTap={() => {}} onHold={() => { void restoreVersion(version).then((done) => { if (done) onRestored() }) }}>
              <span className="fa-solid fa-rotate-left" aria-hidden="true" />
            </TapHoldButton>
          </Fragment>
        )
      })}
    </div>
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
  versionsOpen: boolean
  onVersionsToggle: () => void
  fontOpen: boolean
  onFontToggle: () => void
  info: boolean
  onInfo: () => void
}

/** The chapter the reader is in, which opens the contents, or the name of a text without any. */
function NoteName({ contentsOpen, onContentsToggle }: { contentsOpen: boolean; onContentsToggle: () => void }) {
  const { open, openVersion } = useNotes()
  const { versions } = useOpenVersions()
  if (!open) return null
  // An older version is never taken for the document.
  const label = openVersion ? `Version ${openVersion.number} of ${versions[0]?.number ?? openVersion.number}` : null
  if (!hasChapters(open)) return <div className="options-curve-cell options-curve-display mobile-reader-name"><span className="options-dock-entry-title">{label ?? open.title}</span></div>
  return (
    <button type="button" className={`${CHIP} mobile-reader-name${contentsOpen ? ' is-active' : ''}`} aria-label={`Contents of ${open.title}`} aria-pressed={contentsOpen} onClick={onContentsToggle}>
      <span className="fa-solid fa-bars-staggered" aria-hidden="true" />
      <span className="options-dock-entry-title">{label ?? (open.chapters[open.chapter].label || open.title)}</span>
    </button>
  )
}

/** To the note beside the open one, or a page on while there are pages to turn; held, a chapter on. */
function StepButton({ direction, to, pages }: { direction: 1 | -1; to: Pick<NoteEntry, 'id' | 'title'> | null; pages: { more: boolean } | null }) {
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

/** The Reader's dock, and while a note is speed read the Editor's too: `mode` is the tab it is under. `onNoteOpened`: Notes shows the note the text was sent from. */
export function ReaderDock({ mode, onModeSwitch, onNoteOpened, fullScreen, onFullScreenToggle, contentsOpen, onContentsToggle, versionsOpen, onVersionsToggle, fontOpen, onFontToggle, info, onInfo }: NoteDockProps & { mode: NoteTab; onModeSwitch: () => void; onNoteOpened: () => void; fullScreen: boolean; onFullScreenToggle: () => void }) {
  const { font, paged, pageEdges, speedReading, shelf } = useNotes()
  const { previous, next } = useBesideOpen()
  const { versions } = useOpenVersions()
  return (
    <div className="mobile-reader-dock">
      <NotesNotice />
      {!fontOpen ? null : mode === 'editor' ? <EditorFontControls /> : <div className="mobile-reader-font"><FontControls {...readerFontControls(font, setReaderFont, DEFAULT_READER_FONT.sizePx)} /></div>}
      {speedReading && mode === 'editor' ? <RowWidthSlider /> : null}
      <div className="mobile-reader-dock-row">
        <DockButton className="mobile-reader-font-button" label={mode === 'editor' ? 'Editor font' : 'Reader font'} icon="fa-font" active={fontOpen} onTap={onFontToggle} />
        {speedReading ? <PaceReadout mode={mode} /> : <NoteName contentsOpen={contentsOpen} onContentsToggle={onContentsToggle} />}
        {versions.length > 0 ? <DockButton className="mobile-versions-button" label="Versions" icon="fa-clock-rotate-left" active={versionsOpen} onTap={onVersionsToggle} /> : null}
        {shelf === 'library' ? <LibraryTextButton onOpened={onNoteOpened} /> : <SendButton />}
        <DockButton className="mobile-reader-full" label="Full screen" icon={fullScreen ? 'fa-compress' : 'fa-expand'} active={fullScreen} onTap={onFullScreenToggle} />
        <DockButton className="mobile-reader-back" label="Back to the list" icon="fa-list" onTap={closeNote} />
        {speedReading ? <PaceButton direction={-1} className="mobile-reader-previous" /> : <StepButton direction={-1} to={previous} pages={paged ? { more: pageEdges?.hasPrevious ?? false } : null} />}
        {speedReading
          ? <DockButton className="mobile-reader-paged" label="Words in boxes" icon="fa-ellipsis" active={mode === 'editor'} onTap={onModeSwitch} />
          : <DockButton className="mobile-reader-paged" label="Page by page" icon="fa-book-open" active={paged} onTap={() => setPaged(!paged)} />}
        <DockButton className="mobile-reader-speed" label="Speed reading" icon="fa-book-open-reader" active={speedReading} onTap={() => setSpeedReading(!speedReading)} />
        {speedReading ? <PaceButton direction={1} className="mobile-reader-next" /> : <StepButton direction={1} to={next} pages={paged ? { more: pageEdges?.hasNext ?? false } : null} />}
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
  const { previous, next } = useBesideOpen()
  return (
    <div className="mobile-reader-dock">
      <NotesNotice />
      {fontOpen ? <EditorFontControls /> : null}
      {formatsOpen ? <FormatButtons /> : null}
      <div className="mobile-reader-dock-row is-editor">
        <DockButton className="mobile-reader-font-button" label="Editor font" icon="fa-font" active={fontOpen} onTap={onFontToggle} />
        <NoteName contentsOpen={contentsOpen} onContentsToggle={onContentsToggle} />
        <SendButton />
        <DockButton className="mobile-editor-keyboard" label="Keyboard" icon="fa-keyboard" onTap={() => setKeyboardShown(true)} />
        <DockButton className="mobile-editor-undo" label="Undo" icon="fa-rotate-left" dimmed={!canUndo} onTap={undo} />
        <DockButton className="mobile-editor-redo" label="Redo" icon="fa-rotate-right" dimmed={!canRedo} onTap={redo} />
        <DockButton className="mobile-editor-cut" label="Cut" icon="fa-scissors" dimmed={!hasSelection} onTap={() => { void cut() }} />
        <DockButton className="mobile-editor-copy" label="Copy" icon="fa-copy" dimmed={!hasSelection} onTap={() => { void copy() }} />
        <DockButton className="mobile-editor-paste" label="Paste" icon="fa-paste" onTap={() => { void paste() }} />
        <DockButton className="mobile-editor-format" label="Text formats" icon="fa-paragraph" active={formatsOpen} onTap={onFormatsToggle} />
        <DockButton className="mobile-reader-back" label="Back to the list" icon="fa-list" onTap={closeNote} />
        <StepButton direction={-1} to={previous} pages={null} />
        <DockButton className="mobile-reader-speed" label="Speed reading" icon="fa-book-open-reader" onTap={() => setSpeedReading(true)} />
        <StepButton direction={1} to={next} pages={null} />
        <DockInfoButton active={info} onToggle={onInfo} />
      </div>
    </div>
  )
}

// ---- The help ----

/** The help of the Reader, the Editor and the Library, in place of the list or the note while info is on, the shown one's part first: what needs explaining is the docks, as on the dashboard (DashboardHelp.tsx). */
export function NotesHelp({ mode }: { mode: NoteTab | 'library' }) {
  const inLibrary = mode === 'library'
  const notes = (
    <HelpSection key="notes" heading="Notes" entries={[
      ['fa-file-lines', 'Notes', 'What you write, the last edited first. ***Tap:*** Opens a note in the Editor. A note is called by its first line, and saves itself.'],
      ['fa-filter', 'Filter', 'Above the list. Shows the notes with all the words you type, wherever they are in a note, and the line they were found in. ***Quotes*** keep words together. ***#*** looks for a tag. Escape on a keyboard clears it.'],
      ['fa-plus', 'New note', '***Tap:*** Makes an empty note and opens it in the Editor.'],
      ['fa-file-export', 'Send to the Library', '***Hold:*** Puts the open note, as it is now, into your library folder as a file, with its pictures. Send it again later and the Library shows the new version. Go on writing here: what you sent stays as it was.'],
      ['fa-trash-can', 'Trash', '***Hold*** it on a note: moves the note to the Trash. ***Tap*** it in the dock: shows the Trash, and goes back. A note there can be restored, with all of its undo steps, or deleted for good by holding its cross.'],
    ]} />
  )
  const library = (
    <HelpSection key="library" heading="Library" entries={[
      ['fa-book', 'Library', 'What you read: the .md and .txt files of the folders and files you added here, and the notes you sent. Nothing in the Library changes a file.'],
      ['fa-pen-to-square', 'A note you sent', 'Opens as you last sent it, however often that was. ***Tap*** the pen: opens its note in Notes, which is where you write. The pen is lit when the note has changed since you sent it.'],
      ['fa-clock-rotate-left', 'Versions', 'Of a note you sent, every version you sent. ***Tap*** one: reads it. ***Hold*** the arrow beside it, longer than other buttons: makes its note that version again, also when the note was deleted for good. Undo in the Editor takes you back to what you had written since.'],
      ['fa-folder', 'Folders', '***Tap:*** Opens a folder and closes the others. Files in subfolders are listed too, with the subfolder under the name. Hidden folders are passed over.'],
      ['fa-file-circle-plus', 'Add files', '***Tap:*** Picks single files. They share one group at the end of the list.'],
      ['fa-folder-plus', 'Add a folder', '***Tap:*** Picks a folder and everything below it. New files in it join the list by themselves.'],
      ['fa-file-import', 'Copy to Notes', '***Hold:*** Makes a note of the open file, or of every file in the open folder, for you to write in, with the pictures of that folder. Notes you sent are left out while their note is still there. The file stays as it is, and the note goes its own way.'],
      ['fa-xmark', 'Remove', '***Hold:*** Takes the open folder off the list. Its files are not touched.'],
    ]} />
  )
  const editor = (
    <HelpSection key="editor" heading="Editor" entries={[
      ['fa-pen-to-square', 'One note, two views', 'The row under the tabs has both: the Editor (a pen) shows the open note as plain text in a grid of boxes, the Reader (glasses) shows it as a page. Switching, or Escape on a keyboard, stays at the text you are at.'],
      ['fa-keyboard', 'Typing', 'With a connected keyboard you type at the caret, which a tap puts where you want it. The note saves itself.'],
      ['fa-keyboard', 'Thumb keyboard', '***Tap:*** Puts a keyboard for two thumbs in place of the buttons. A thumb has to land near the middle of a key: between two keys it types nothing. ***Hold Backspace:*** Goes on deleting. ***123:*** Numbers, symbols and umlauts.'],
      ['fa-arrows-up-down-left-right', 'Slides on a key', 'There is no Shift key. A key types as you touch it, and a slide before you lift changes what it typed. The directions follow the line the key stands in. ***Up, across the line:*** The capital, or the small character in the corner of the key. ***Along the line, to the middle:*** The accents of the letter, shown above it. Slide on to the one you want and lift. ***Down, across the line:*** The accent you last picked on that key, at first ä, ö, ü or ß. ***Along the line, outwards:*** Makes the last such letter before it a capital instead, in this word or the one before. ***Back to where you started:*** The plain letter again.'],
      ['fa-table-cells', 'Editing buttons', 'In the row above the keyboard, with undo and paste. ***Tap:*** Brings the buttons back. So does the back gesture.'],
      ['fa-sliders', 'Keyboard settings', 'In the row above the keyboard. ***Tap:*** Opens the Keyboard tab, with a few empty rows above the keys to try each change on. What you type there is not kept. The back gesture, or the Notes tab, returns to the note where you left it. ***Shape:*** How large the keys are drawn (keys) and how near their middle a touch must be (touch), which draws the circles that take a touch while you hold its slider. Neither moves a key. How strong the marks are that show where your thumb landed (marks) and how long they take to fade (fade). A tap that hit no key leaves one without a glow, with the circle of the key it came nearest to. How far apart the keys of a line (gap) and the lines (lines) are, how far each line starts beyond the one above it (shift), how far from the sides they start (edge), how much the lines bend (bend) and how steep they are (slope). The keys turn with their line, and so do the letters on them, unless you choose upright ones. Where a gap would not fit the screen, the keys stand as far apart as they can.'],
      ['fa-star', 'Keyboard presets', 'In the Keyboard tab. A preset holds everything set there: sound, shape, letters, marks and haptic feedback, and whatever you change is kept in the one in use. ***The row under the tabs:*** The presets that come with the app; tap one, then type to try it. The crossed circle is silence. ***Your Keyboards:*** The plus copies the one in use into one of your own. ***The row above the keys:*** The one in use. Tap its icon for another, hold its name to rename it. The circle clears it: no sound, and the keyboard as it ships. ***Hold the last button:*** Brings a preset that comes with the app back as it was, or trashes one of yours.'],
      ['fa-volume-high', 'Keystroke sounds', 'In the Keyboard tab, the same as on the desktop. ***Channels:*** What a sound is made of. Tap one for its sliders, hold it to turn it on or off. ***Mix:*** What all of them go through. They follow the media volume, and come from the phone while the music goes to a wireless or HDMI output, where each would come too late.'],
      ['fa-hand-pointer', 'Haptic feedback', 'In the Keyboard tab. Three kinds of tap to choose from and how strong they are, off at 0. The touch feedback setting of Android does not apply to them.'],
      ['fa-table-list', 'Keys', '***Tab / Shift + Tab:*** Indents a line or a list item, or takes it back; in a table, goes to the next cell or the one before. ***Ctrl + B, I, Shift + X:*** Bold, italic, struck through. ***Ctrl + T, U, O:*** Heading, bulleted list, numbered list. ***Ctrl + Z, Y:*** Undo, redo. ***Shift + arrows:*** Selects. ***Ctrl + C, X, V:*** Copies, cuts, pastes.'],
      ['fa-i-cursor', 'Caret', '***Tap:*** Puts the caret on the box under your finger. The arrow keys of a connected keyboard move it.'],
      ['fa-hand-pointer', 'Selecting', '***Hold:*** Selects the word under your finger. Hold on it again for more: the clause, the sentence, the line, the paragraph; in a table, the cell, the row, the table. ***Hold, then drag:*** Selects from that word to your finger, and scrolls at the top and bottom edge. ***Tap:*** Lets go of the selection.'],
      ['fa-scissors', 'Editing', 'The row under the note\'s name undoes, redoes, cuts, copies and pastes. What has nothing to do right now is dimmed. Undo goes back past the last time you closed the app, and typing after it takes no older text away.'],
      ['fa-paragraph', 'Text formats', '***Tap:*** Shows the formats: bold, headings, lists, a table and more. Each works on the selection, or where the caret is. A format the caret is in is pressed in, and undo takes any of them back.'],
      ['fa-font', 'Editor font', '***Tap:*** Shows the fonts of the Editor, their size, and the width (x-box) and height (y-box) of the boxes. The Reader keeps its own font.'],
    ]} />
  )
  const reading = (
    <HelpSection key="reading" heading="Reading" entries={[
      ['fa-list', 'Back to the list', '***Tap:*** Closes the note. It opens again where you left it. The back gesture does the same, or returns to the note whose link you followed.'],
      ['fa-bars-staggered', 'Contents', 'Shows the chapter you are in. ***Tap:*** Lists the chapters, which are the note\'s headings, and the sections of this one. Tap one to go there. A note without chapters shows its title here.'],
      ['fa-chevron-left', 'Previous and next', '***Tap:*** Opens the note before or after this one in the list. ***Hold:*** Goes to the next chapter, or back to the start of this one, and from there to the one before.'],
      ['fa-book-open', 'Page by page', '***Tap:*** Shows the note a page at a time instead of scrolling it. Previous and next then turn the pages. So does a swipe to the side, or a tap on the left or right third of the text; a hold there moves by chapter. The scrollbar still works.'],
      ['fa-book-open-reader', 'Speed reading', '***Tap:*** The text glides up at your words per minute, which take the place of the chapter, with the time left at that pace. A finger on the text stops it for as long as it stays, and can move the text meanwhile. The screen stays on. The back gesture or another tap here ends it where you got to. ' + (inLibrary ? '' : 'In the Editor it shows the words in boxes instead.')],
      ['fa-ellipsis', 'Words in boxes', 'In place of page by page while speed reading. ***Tap:*** Goes on a few words at a time in one row of boxes, at a pace of its own; another tap goes back to the gliding page. A finger held on the text reads on for as long as it stays. A tap shows the next words, one on the left third the words before. The slider above the buttons sets how many boxes the row is wide, as far as the screen has room. ' + (inLibrary ? 'When it ends you are back on the page, at the last words.' : 'When it ends you are in the Editor, with the caret after the last words.')],
      ['fa-plus-minus', 'Slower and faster', 'In place of previous and next while speed reading. ***Tap:*** 5 words per minute. ***Hold:*** Goes on changing.'],
      ['fa-keyboard', 'Speed reading keys', 'On a connected keyboard. ***Space or down:*** Held, stops the gliding page, or reads on in the boxes. ***Up:*** The words before. ***Left / right:*** Slower, faster. ***Escape:*** The other way of the two, reading on.'],
      ['fa-expand', 'Full screen', '***Tap:*** Gives the text the whole screen. There, a tap in the middle of the text shows this dock, and another hides it. The back gesture leaves full screen; while speed reading it shows the dock first.'],
      ['fa-font', 'Reader font', '***Tap:*** Shows the fonts, and the size, spacing and line height of the text. Tap again to hide them.'],
      ...(!inLibrary ? [] : [['fa-link', 'Pictures and links', 'A file in a folder you added shows the pictures in that folder, and its links to other files there open them. A file added by itself has neither, because Android gives access to that file alone.']] as HelpEntry[]),
    ]} />
  )
  return <>{inLibrary ? [library, reading] : mode === 'editor' ? [editor, notes, reading] : [notes, reading, editor]}</>
}
