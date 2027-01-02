/**
 * THE LIBRARY AND THE OPEN TEXT: the list of the files in the folders and
 * files picked for the Library, its dock, the docks of the open note or file
 * in the Reader and the Editor. The list of notes is
 * NotesList.tsx's, the text itself MobileReader.tsx's and MobileEditor.tsx's;
 * what all of them show is noteStore.ts's.
 */
import { Fragment, useEffect, useRef, useSyncExternalStore, type ReactNode, type RefObject } from 'react'
import { AccordionCount, AccordionGroup, AccordionSection } from '@thockdown/interaction/AccordionSection'
import { CompactScrollbarSlider } from '@thockdown/interaction/CompactScrollbarSlider'
import { FontControls } from '@thockdown/interaction/FontControls'
import { onPressLeave } from '@thockdown/interaction/holdTiming'
import { TapHoldButton } from '@thockdown/interaction/TapHoldButton'
import { RowWindowProvider, WindowedRows } from '@thockdown/visualizer/library/windowedRows'
import { useRowWindowDriver } from '@thockdown/visualizer/library/rowWindow'
import { BlankButton } from '@thockdown/interaction/BlankButton'
import { ContentsList } from './ContentsList'
import { useListScroll } from './listScroll'
import { DEFAULT_EDITOR_FONT, editorFontControls } from '@thockdown/notes/editor/editorFont'
import { DEFAULT_READER_FONT, readerFontControls } from '@thockdown/notes/reader/readerFont'
import { DockBar } from '@thockdown/visualizer/soundkeeper/dockPieces'
import { formatClock } from '@thockdown/notes/speedReading/speedReadingPace'
import { DEFAULT_SPEED_READING_SETTINGS, SPEED_READING_ROW_WIDTH_MAX, SPEED_READING_ROW_WIDTH_MIN } from '@thockdown/notes/speedReading/speedReadingSettings'
import { getSpeedReadingDisplay, getSpeedReadingSettings, subscribeSpeedReadingDisplay } from '@thockdown/notes/speedReading/speedReadingStore'
import { applyFormat, copy, cut, paste, redo, undo, useEditorActions, useSelectionFormats } from './editorActions'
import { FORMAT_BUTTONS } from './formatButtons'
import { nameOfLibrarySection, vaultOf } from './librarySections'
import type { NoteTab } from './mobileTabList'
import { SINGLE_FILES, shownFolderOf, type NoteEntry, type NoteGroup } from './noteLibrary'
import { sayWhen } from './libraryFolder'
import { CHIP, DockButton, NotesNotice } from './noteDock'
import { addNoteFiles, addNoteFolder, changePace, closeNote, copyable, copyToNotes, goBackInWords, goToLine, hasChapters, noteOf, openNote, playWords, removeNoteGroup, restoreVersion, sendToLibrary, setEditorFont, setOpenNoteGroup, setPaged, setReaderFont, setSpeedRowWidth, showVersion, stepChapter, turnPage, useBesideOpen, useLibraryGroups, useNotes, useOpenVersions, writeIn } from './noteStore'

// ---- The list ----

/** What is done to a text from its card: `onWrite`, Notes shows its note, unless the list `isShown` no more by then; `onVersions`, its versions are listed. */
interface BookActions {
  isShown: () => boolean
  onWrite: () => void
  onVersions: (id: string) => void
}

export function LibraryList({ scrollerRef, ...actions }: BookActions & { scrollerRef: RefObject<HTMLElement | null> }) {
  const { librarySection: section } = useNotes()
  const groups = useLibraryGroups()
  if (section === 'pinned') return <p className="mobile-notes-empty">No pinned books yet.</p>
  if (section === 'tag') return <p className="mobile-notes-empty">No books with tags yet.</p>
  if (section === 'vault' && vaultOf(groups).length === 0) {
    return <p className="mobile-notes-empty">The Vault is empty. What you send here from Notes with <span className="fa-solid fa-file-export" aria-hidden="true" /> is in it.</p>
  }
  if (groups.length === 0) {
    return (
      <p className="mobile-notes-empty">
        The Library is for reading: .md and .txt files on this device, which it never changes. Add a folder with <span className="fa-solid fa-folder-plus" aria-hidden="true" /> or single files with <span className="fa-solid fa-file-circle-plus" aria-hidden="true" /> below. They stay where they are.
      </p>
    )
  }
  return <Books key={section} section={section} groups={groups} scrollerRef={scrollerRef} {...actions} />
}

/** The books of a section, mounted with the first: the row window measures a list that is there (rowWindow.ts). */
function Books({ section, groups, scrollerRef, isShown, onWrite, onVersions }: BookActions & { section: 'folder' | 'vault'; groups: readonly NoteGroup[]; scrollerRef: RefObject<HTMLElement | null> }) {
  const { openGroup, reading, sentNotes } = useNotes()
  const listRef = useRef<HTMLDivElement | null>(null)
  const probeRef = useRef<HTMLDivElement | null>(null)
  const driver = useRowWindowDriver(scrollerRef, listRef, probeRef)
  // Every row is as tall as every other (windowedRows.tsx), so all have the second line as soon as one has something to say there.
  const twoRows = groups.some(({ notes }) => notes.some((note) => detailOf(note, false) !== ''))
  useListScroll('library', section, driver.pitch > 0, scrollerRef)
  const openVersions = (id: string) => {
    openNote(id)
    onVersions(id)
  }
  const write = (note: NoteEntry) => { void writeIn(note, isShown).then((shown) => { if (shown) onWrite() }) }
  const card = (note: NoteEntry) => {
    const source = noteOf(note, { sentNotes })
    return (
      <BookCard note={note} twoRows={twoRows} isUnsent={source?.isUnsent ?? false} onOpen={openNote}>
        {note.sent ? <DockButton className="mobile-book-versions" label={`Versions of ${note.title}`} icon="fa-clock-rotate-left" onTap={() => openVersions(note.id)} /> : null}
        <DockButton className="mobile-book-write" label={source ? `Open the note of ${note.title}` : `Make a note of ${note.title}`} icon="fa-pen-to-square" active={source?.isUnsent} onTap={() => write(note)} />
      </BookCard>
    )
  }
  const rows = (notes: readonly NoteEntry[]) => (
    <div className="options-curve-rows">
      <WindowedRows count={notes.length} renderRow={(index) => card(notes[index])} />
    </div>
  )

  return (
    <RowWindowProvider driver={driver}>
      <div ref={listRef} className="options-content sidebar-options-content" aria-label={nameOfLibrarySection(section)}>
        <div className="windowed-rows-probe" aria-hidden="true">
          <div className="options-curve-rows">
            <div ref={probeRef} className="options-curve-row-probe"><BookCard note={PROBE_NOTE} twoRows={twoRows} isUnsent={false} onOpen={undefined}>{null}</BookCard></div>
          </div>
        </div>
        {section === 'vault' ? rows(vaultOf(groups)) : (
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
                {group.notes.length > 0 ? rows(group.notes) : <p className="mobile-notes-empty">{reading.includes(group.key) ? 'Reading the folder...' : 'No .md or .txt files in this folder.'}</p>}
              </AccordionSection>
            ))}
          </AccordionGroup>
        )}
      </div>
    </RowWindowProvider>
  )
}

const PROBE_NOTE: NoteEntry = { id: '', title: 'Probe', name: 'Probe.md', folder: 'Probe', source: '', document: null, sent: null }

/** The second line of a text on the list: the subfolder it is in, and of a note that was sent when that was, and whether it went on since. */
const detailOf = (note: NoteEntry, isUnsent: boolean): string =>
  [shownFolderOf(note), note.sent ? `sent ${sayWhen(note.sent.sentAt)}` : '', isUnsent ? 'note changed since' : ''].filter(Boolean).join(' | ')

/** One text: its title, under it what there is to say of it, and beside it what can be done to it (`children`). Drawn as a song's card is (MusicLibraryPanel.tsx). */
function BookCard({ note, twoRows, isUnsent, onOpen, children }: { note: NoteEntry; twoRows: boolean; isUnsent: boolean; onOpen: ((id: string) => void) | undefined; children: ReactNode }) {
  return (
    <div className={`options-curve-row options-music-song-row mobile-book-card${twoRows ? ' is-two-row' : ''}`}>
      <div
        role="button"
        className="options-curve-cell options-curve-display options-music-set-name"
        data-hover-host=""
        onClick={onOpen ? () => onOpen(note.id) : undefined}
      >
        <span className="options-music-song-title">{note.title}</span>
        {twoRows ? <span className="mobile-note-detail"><span className="mobile-note-folder">{detailOf(note, isUnsent) || '\u00a0'}</span></span> : null}
      </div>
      {children}
    </div>
  )
}

export function LibraryDock() {
  const { openGroup, sentNotes, librarySection: section } = useNotes()
  const groups = useLibraryGroups()
  // A folder is acted on where it is seen to be open.
  const group = section === 'folder' ? groups.find(({ key }) => key === openGroup) : undefined
  const listed = section === 'folder' ? groups.reduce((sum, { notes: held }) => sum + held.length, 0) : section === 'vault' ? vaultOf(groups).length : 0
  return (
    <div className="options-curve-rows options-dock-rows mobile-notes-dock">
      <NotesNotice />
      <div className="options-curve-row preset-dock-row mobile-notes-dock-row">
        <div className="options-curve-cell options-curve-display options-dock-entry-name has-suffix">
          <span className="options-dock-entry-title">{group?.name ?? nameOfLibrarySection(section)}</span>
          <span className="options-dock-entry-suffix">{` (${group?.notes.length ?? listed})`}</span>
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

/** Sends the open note to the Library. In the list its card does (NotesList.tsx). */
function SendButton() {
  const { open, sending } = useNotes()
  return (
    <TapHoldButton hold="confirm" className="mobile-send-note" label="Send to the Library: hold" active={sending !== null && sending === open?.id} onTap={() => {}} onHold={() => { if (open?.status === 'ready') void sendToLibrary(open.id) }}>
      <span className="fa-solid fa-file-export" aria-hidden="true" />
    </TapHoldButton>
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

/** Words per minute | time left. */
function PaceReadout({ mode }: { mode: NoteTab }) {
  const display = useSyncExternalStore(subscribeSpeedReadingDisplay, getSpeedReadingDisplay)
  const settings = getSpeedReadingSettings()
  return (
    <div className="options-curve-cell options-curve-display soundkeeper-dock-line mobile-reader-line">
      <span>{`${display?.wpm ?? (mode === 'editor' ? settings.editWpm : settings.renderWpm)}${display ? ` | ${formatClock(display.secondsLeft)}` : ''}`}</span>
    </div>
  )
}

/** The context bar while a note is speed read: its pace, and over the words in boxes, which stand until they are played, what has them go back and on. */
function SpeedReadingBar({ mode }: { mode: NoteTab }) {
  const playing = useSyncExternalStore(subscribeSpeedReadingDisplay, () => getSpeedReadingDisplay()?.playing ?? false)
  if (mode !== 'editor') return <DockBar><PaceReadout mode={mode} /></DockBar>
  return (
    <DockBar>
      <PressButton className="mobile-reader-bar-button" label="Words before" icon="fa-backward" start={startGoingBack} end={endGoingBack} />
      <PaceReadout mode={mode} />
      <DockButton className="mobile-reader-bar-button" label="Play" icon="fa-play" active={playing} onTap={() => playWords(!playing)} />
    </DockBar>
  )
}

const startGoingBack = () => goBackInWords(true)
const endGoingBack = () => goBackInWords(false)
const slower = () => changePace(-1)
const faster = () => changePace(1)
const keepPace = () => changePace(null)

/** A step at the press, and on from there while held: `start` and `end`, which stay the same functions. */
function PressButton({ className, label, icon, start, end }: { className: string; label: string; icon: string; start: () => void; end: () => void }) {
  useEffect(() => end, [end])
  return (
    <button type="button" className={`${CHIP} ${className}`} aria-label={label} onPointerDown={start} onPointerUp={end} onPointerCancel={end} onPointerLeave={onPressLeave(end)}>
      <span className={`fa-solid ${icon}`} aria-hidden="true" />
    </button>
  )
}

/** What the docks of the open note share: the font controls folded out above the row, the contents in place of the text. */
export interface NoteDockProps {
  contentsOpen: boolean
  onContentsToggle: () => void
  fontOpen: boolean
  onFontToggle: () => void
  landscape: boolean
  /** Turns the screen on its side for the open note, and back; null for a text of the Library. */
  onLandscape: (() => void) | null
  /** Speed reads the open text in the one way or the other (`SpeedReadingButtons`), null: no more. */
  onSpeedReading: (mode: NoteTab | null) => void
}

function LandscapeButton({ landscape, onLandscape }: Pick<NoteDockProps, 'landscape' | 'onLandscape'>) {
  const className = 'mobile-landscape-button'
  return onLandscape ? <DockButton className={className} label="Landscape" icon="fa-mobile-screen mobile-landscape-glyph" active={landscape} onTap={onLandscape} /> : <BlankButton className={className} />
}

/** What is said of where the reader is: the chapter, or the name of a text without any; of an older version, which it is, so that it is never taken for the document. */
function usePlaceName(): string {
  const { open, openVersion } = useNotes()
  const { versions } = useOpenVersions()
  if (!open) return ''
  if (openVersion) return `Version ${openVersion.number} of ${versions[0]?.number ?? openVersion.number}`
  return (hasChapters(open) && open.chapters[open.chapter].label) || open.title
}

type ContentsProps = Pick<NoteDockProps, 'contentsOpen' | 'onContentsToggle'>

/** The Reader's context bar: where the reader is. A tap opens the contents. */
function ChapterBar({ contentsOpen, onContentsToggle }: ContentsProps) {
  const { open } = useNotes()
  const name = usePlaceName()
  const line = 'options-curve-cell options-curve-display soundkeeper-dock-line mobile-reader-line'
  if (!open || !hasChapters(open)) return <div className={line}><span>{name || '\u00a0'}</span></div>
  return (
    <div role="button" className={`${line} ui-btn${contentsOpen ? ' is-active' : ''}`} aria-label={`Contents of ${open.title}`} aria-pressed={contentsOpen} onClick={onContentsToggle}>
      <span>{name}</span>
    </div>
  )
}

/** The same in a button's place, in the Editor's dock. */
function NoteName({ contentsOpen, onContentsToggle }: ContentsProps) {
  const { open } = useNotes()
  const name = usePlaceName()
  if (!open) return null
  if (!hasChapters(open)) return <div className="options-curve-cell options-curve-display mobile-reader-name"><span className="options-dock-entry-title">{name}</span></div>
  return (
    <button type="button" className={`${CHIP} mobile-reader-name${contentsOpen ? ' is-active' : ''}`} aria-label={`Contents of ${open.title}`} aria-pressed={contentsOpen} onClick={onContentsToggle}>
      <span className="fa-solid fa-bars-staggered" aria-hidden="true" />
      <span className="options-dock-entry-title">{name}</span>
    </button>
  )
}

/** The two ways of speed reading, one or the other: words in the Editor's boxes over the Reader's gliding page. */
function SpeedReadingButtons({ mode, onSpeedReading }: { mode: NoteTab | null; onSpeedReading: NoteDockProps['onSpeedReading'] }) {
  const toggle = (to: NoteTab) => () => onSpeedReading(mode === to ? null : to)
  return <>
    <DockButton className="mobile-reader-boxes" label="Words in boxes" icon="td-glyph td-glyph-word-boxes" active={mode === 'editor'} onTap={toggle('editor')} />
    <DockButton className="mobile-reader-glide" label="Auto scroll" icon="fa-angles-down" active={mode === 'notes'} onTap={toggle('notes')} />
  </>
}

/** Full screen; held, for a note, the screen on its side. */
function FullScreenButton({ fullScreen, onFullScreenToggle, onLandscape }: { fullScreen: boolean; onFullScreenToggle: () => void; onLandscape: (() => void) | null }) {
  const icon = fullScreen ? 'fa-compress' : 'fa-expand'
  if (!onLandscape) return <DockButton className="mobile-reader-full" label="Full screen" icon={icon} active={fullScreen} onTap={onFullScreenToggle} />
  return (
    <TapHoldButton hold="confirm" className="mobile-reader-full" label="Full screen. Hold for landscape" active={fullScreen} onTap={onFullScreenToggle} onHold={onLandscape}>
      <span className={`fa-solid ${icon}`} aria-hidden="true" />
    </TapHoldButton>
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

/** The Reader's dock, and while a note is speed read the Editor's too: `mode` is the one it is under. */
export function ReaderDock({ mode, onSpeedReading, fullScreen, onFullScreenToggle, contentsOpen, onContentsToggle, fontOpen, onFontToggle, onLandscape }: NoteDockProps & { mode: NoteTab; fullScreen: boolean; onFullScreenToggle: () => void }) {
  const { font, paged, pageEdges, speedReading } = useNotes()
  const { previous, next } = useBesideOpen()
  return (
    <div className="mobile-reader-dock">
      <NotesNotice />
      {speedReading ? <SpeedReadingBar mode={mode} /> : <DockBar><ChapterBar contentsOpen={contentsOpen} onContentsToggle={onContentsToggle} /></DockBar>}
      {!fontOpen ? null : mode === 'editor' ? <EditorFontControls /> : <div className="mobile-reader-font"><FontControls {...readerFontControls(font, setReaderFont, DEFAULT_READER_FONT.sizePx)} /></div>}
      {speedReading && mode === 'editor' ? <RowWidthSlider /> : null}
      <div className="mobile-reader-dock-row is-reader">
        <SpeedReadingButtons mode={speedReading ? mode : null} onSpeedReading={onSpeedReading} />
        {speedReading ? <PressButton className="mobile-reader-previous" label="Slower" icon="fa-minus" start={slower} end={keepPace} /> : <StepButton direction={-1} to={previous} pages={paged ? { more: pageEdges?.hasPrevious ?? false } : null} />}
        <DockButton className="mobile-reader-font-button" label={mode === 'editor' ? 'Editor font' : 'Reader font'} icon="fa-font" active={fontOpen} onTap={onFontToggle} />
        {speedReading ? <PressButton className="mobile-reader-next" label="Faster" icon="fa-plus" start={faster} end={keepPace} /> : <StepButton direction={1} to={next} pages={paged ? { more: pageEdges?.hasNext ?? false } : null} />}
        <FullScreenButton fullScreen={fullScreen} onFullScreenToggle={onFullScreenToggle} onLandscape={onLandscape} />
        {/* Speed reading has no pages. */}
        <DockButton className="mobile-reader-paged" label="Page by page" icon="fa-book-open" active={paged} dimmed={speedReading} onTap={() => { if (!speedReading) setPaged(!paged) }} />
      </div>
    </div>
  )
}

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

/** The open note's dock in the Editor: the Reader's, with a row for editing in place of page by page. `onKeyboard` puts the thumb keyboard in its place; null while nothing could be typed on it. */
export function EditorDock({ contentsOpen, onContentsToggle, fontOpen, onFontToggle, formatsOpen, onFormatsToggle, landscape, onLandscape, onSpeedReading, onKeyboard }: NoteDockProps & { formatsOpen: boolean; onFormatsToggle: () => void; onKeyboard: (() => void) | null }) {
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
        <LandscapeButton landscape={landscape} onLandscape={onLandscape} />
        <DockButton className="mobile-editor-undo" label="Undo" icon="fa-rotate-left" dimmed={!canUndo} onTap={undo} />
        <DockButton className="mobile-editor-redo" label="Redo" icon="fa-rotate-right" dimmed={!canRedo} onTap={redo} />
        <DockButton className="mobile-editor-cut" label="Cut" icon="fa-scissors" dimmed={!hasSelection} onTap={() => { void cut() }} />
        <DockButton className="mobile-editor-copy" label="Copy" icon="fa-copy" dimmed={!hasSelection} onTap={() => { void copy() }} />
        <DockButton className="mobile-editor-paste" label="Paste" icon="fa-paste" onTap={() => { void paste() }} />
        <DockButton className="mobile-editor-format" label="Text formats" icon="fa-paragraph" active={formatsOpen} onTap={onFormatsToggle} />
        <DockButton className="mobile-reader-back" label="Back to the list" icon="fa-list" onTap={closeNote} />
        <StepButton direction={-1} to={previous} pages={null} />
        <DockButton className="mobile-reader-speed" label="Speed reading" icon="fa-book-open-reader" onTap={() => onSpeedReading('editor')} />
        <StepButton direction={1} to={next} pages={null} />
        <DockButton className="mobile-editor-keyboard" label="Keyboard" icon="fa-keyboard" dimmed={!onKeyboard} onTap={() => onKeyboard?.()} />
      </div>
    </div>
  )
}
