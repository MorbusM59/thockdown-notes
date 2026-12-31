/**
 * THE LIBRARY AND THE OPEN TEXT: the list of the files in the folders and
 * files picked for the Library, its dock, the docks of the open note or file
 * in the Reader and the Editor. The list of notes is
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
import { BlankButton } from '@thockdown/interaction/BlankButton'
import { ContentsList } from './ContentsList'
import { DEFAULT_EDITOR_FONT, editorFontControls } from '@thockdown/notes/editor/editorFont'
import { DEFAULT_READER_FONT, readerFontControls } from '@thockdown/notes/reader/readerFont'
import { formatClock } from '@thockdown/notes/speedReading/speedReadingPace'
import { DEFAULT_SPEED_READING_SETTINGS, SPEED_READING_ROW_WIDTH_MAX, SPEED_READING_ROW_WIDTH_MIN } from '@thockdown/notes/speedReading/speedReadingSettings'
import { getSpeedReadingDisplay, getSpeedReadingSettings, subscribeSpeedReadingDisplay } from '@thockdown/notes/speedReading/speedReadingStore'
import type { SelectionFormats } from '@thockdown/notes/editor/selectionFormats'
import { applyFormat, copy, cut, paste, redo, undo, useEditorActions, useSelectionFormats, type FormatName } from './editorActions'
import type { NoteTab } from './mobileTabList'
import { SINGLE_FILES, findNote, shownFolderOf, type NoteEntry, type NoteGroup } from './noteLibrary'
import { sayWhen } from './libraryFolder'
import { CHIP, DockButton, NotesNotice } from './noteDock'
import { useConnectedKeyboard } from './connectedKeyboard'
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
        {twoRows ? <span className="mobile-note-detail"><span className="mobile-note-folder">{detailOf(note, isUnsent) || '\u00a0'}</span></span> : null}
      </div>
    </div>
  )
})

export function LibraryDock() {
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
        <BlankButton className="mobile-dock-spare" />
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
  if (!open) return null
  return (
    <ContentsList
      entries={open.chapters.map(({ label, line, sections }) => ({ key: line, label: label ?? open.title, sections: sections.map((section) => ({ key: section.line, label: section.label })) }))}
      current={open.chapter}
      onPick={(_, line) => {
        goToLine(line)
        onPick()
      }}
    />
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

/** What the docks of the open note share: the font controls folded out above the row, the contents and the versions in place of the text. */
export interface NoteDockProps {
  contentsOpen: boolean
  onContentsToggle: () => void
  versionsOpen: boolean
  onVersionsToggle: () => void
  fontOpen: boolean
  onFontToggle: () => void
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
export function ReaderDock({ mode, onModeSwitch, onNoteOpened, fullScreen, onFullScreenToggle, contentsOpen, onContentsToggle, versionsOpen, onVersionsToggle, fontOpen, onFontToggle }: NoteDockProps & { mode: NoteTab; onModeSwitch: () => void; onNoteOpened: () => void; fullScreen: boolean; onFullScreenToggle: () => void }) {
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
        <BlankButton className="mobile-dock-spare" />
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
export function EditorDock({ contentsOpen, onContentsToggle, fontOpen, onFontToggle, formatsOpen, onFormatsToggle }: NoteDockProps & { formatsOpen: boolean; onFormatsToggle: () => void }) {
  const { hasSelection, canUndo, canRedo } = useEditorActions()
  const { previous, next } = useBesideOpen()
  // There is no keyboard on screen beside a connected one.
  const isConnected = useConnectedKeyboard()
  return (
    <div className="mobile-reader-dock">
      <NotesNotice />
      {fontOpen ? <EditorFontControls /> : null}
      {formatsOpen ? <FormatButtons /> : null}
      <div className="mobile-reader-dock-row is-editor">
        <DockButton className="mobile-reader-font-button" label="Editor font" icon="fa-font" active={fontOpen} onTap={onFontToggle} />
        <NoteName contentsOpen={contentsOpen} onContentsToggle={onContentsToggle} />
        <SendButton />
        <DockButton className="mobile-editor-keyboard" label="Keyboard" icon="fa-keyboard" dimmed={isConnected} onTap={() => { if (!isConnected) setKeyboardShown(true) }} />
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
        <BlankButton className="mobile-dock-spare" />
      </div>
    </div>
  )
}
