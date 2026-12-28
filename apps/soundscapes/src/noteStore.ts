/**
 * THE PHONE'S NOTES: the list (noteLibrary.ts), the open note, where the
 * reader is in each note, and the fonts of the Reader and the Editor, which
 * are two modes of that one note. One store, read by the list, the docks, the
 * Reader and the Editor alike.
 *
 * A note's text is never stored: it is read from its file when the note is
 * opened, and again whenever the app comes back, so a file changed by another
 * program shows its new text. The text is not part of the state either; the
 * state names it (`textKey`) and `readNoteText` hands it out, because a text
 * kept in React state stays in memory once for every render that saw it
 * (docs/working-rules.md on document-size values; the desktop's
 * useDisplayedNoteText.ts does the same).
 */
import { useMemo, useSyncExternalStore } from 'react'
import { decodeTextFile } from '@thockdown/notes/text/textFileForm'
import { chapterAt, lastLineOfText, listChapters, type NoteChapter } from '@thockdown/notes/text/chapters'
import { normalizeInternalText } from '@thockdown/notes/text/TextPolicy'
import { sanitizeSpeedReadingSettings } from '@thockdown/notes/speedReading/speedReadingSettings'
import { onSpeedReadingSettingsCommit, setSpeedReadingSettings } from '@thockdown/notes/speedReading/speedReadingStore'
import { sanitizeReaderFont, type ReaderFont } from '@thockdown/notes/reader/readerFont'
import { sanitizeEditorFont, type EditorFont } from '@thockdown/notes/editor/editorFont'
import type { EditorSelectionState } from '@thockdown/notes/editor/EditorContract'
import type { PageEdges } from '@thockdown/notes/reader/readerPages'
import { sanitizeReaderPlace, START_OF_NOTE, type ReaderPlace } from '@thockdown/notes/reader/readerPlace'
import { reportActionFailure } from '@thockdown/interaction/actionFailures'
import type { NoteSurroundings } from '@thockdown/notes/reader/besideNote'
import { resolveAnchorSourceLine } from '@thockdown/notes/text/anchorLines'
import { noteFiles, type FolderListing, type PickedSource } from './noteFiles'
import { findNote, isNoteFileName, noteGroups, sanitizeLibrary, noteBeside, pictureBeside, scanNotes, SINGLE_FILES, withFiles, withFolder, withoutSources, type NoteLibrary } from './noteLibrary'
import { readStored, writeStored } from './storedText'

export interface OpenNote {
  id: string
  status: 'loading' | 'ready' | 'failed'
  /** Names the text `readNoteText` hands out: another key is another text. */
  textKey: string
  /** The chapters of that text (chapters.ts), and which of them the reader is in. */
  chapters: readonly NoteChapter[]
  chapter: number
}

/** Whether there is more than one place in the note to go to by its contents. */
export const hasChapters = (open: OpenNote): boolean => open.chapters.length > 1 || (open.chapters[0]?.sections.length ?? 0) > 0

/** A note whose text is not read yet. */
const unread = (id: string): OpenNote => ({ id, status: 'loading', textKey: '', chapters: [], chapter: 0 })

export interface NotesState {
  library: NoteLibrary
  open: OpenNote | null
  font: ReaderFont
  editorFont: EditorFont
  /** Whether notes are read page by page rather than scrolled, and which pages there are to turn to (null while none is shown). */
  paged: boolean
  pageEdges: PageEdges | null
  /** Whether the open note is speed read, in place of either; over when the note is closed. */
  speedReading: boolean
  /** Speed reading shows a few words at a time in one row, rather than the page gliding. */
  speedInRow: boolean
  /** The picked folders being read for the first time. */
  reading: readonly string[]
  /** The group unfolded in the list, which its dock acts on (`NoteGroup.key`). */
  openGroup: string | null
  /** What the reader is told about the last pick, until they tap it away. */
  notice: string | null
}

const LIBRARY_KEY = 'thockdown:notes'
const PLACES_KEY = 'thockdown:note-places'
const OPEN_KEY = 'thockdown:open-note'
const FONT_KEY = 'thockdown:reader-font'
const EDITOR_FONT_KEY = 'thockdown:editor-font'
const PAGED_KEY = 'thockdown:reader-paged'
const SPEED_READING_KEY = 'thockdown:speed-reading'
const SPEED_IN_ROW_KEY = 'thockdown:speed-reading-in-row'

function load(key: string): unknown {
  try {
    return JSON.parse(readStored(key) ?? 'null')
  } catch {
    // Storage refused, or not JSON: as if nothing were stored.
    return null
  }
}

function store(key: string, value: unknown): void {
  try {
    writeStored(key, JSON.stringify(value))
  } catch (error) {
    reportActionFailure('Notes not saved', error)
  }
}

// The pace and the feel of speed reading, kept as the reader changes them.
setSpeedReadingSettings(sanitizeSpeedReadingSettings(load(SPEED_READING_KEY)))
onSpeedReadingSettingsCommit((settings) => store(SPEED_READING_KEY, settings))

const library = sanitizeLibrary(load(LIBRARY_KEY))
const storedOpen = load(OPEN_KEY)
const places = new Map(Object.entries(load(PLACES_KEY) ?? {}).flatMap(([id, place]) => {
  const sound = sanitizeReaderPlace(place)
  return sound ? [[id, sound] as const] : []
}))

const reopened = typeof storedOpen === 'string' ? findNote(noteGroups(library), storedOpen) : null

let state: NotesState = {
  library,
  open: reopened ? unread(reopened.note.id) : null,
  font: sanitizeReaderFont(load(FONT_KEY)),
  editorFont: sanitizeEditorFont(load(EDITOR_FONT_KEY)),
  paged: load(PAGED_KEY) === true,
  pageEdges: null,
  speedReading: false,
  speedInRow: load(SPEED_IN_ROW_KEY) === true,
  reading: [],
  openGroup: reopened?.group.key ?? (library.folders.length === 1 ? library.folders[0].uri : null),
  notice: null,
}

const listeners = new Set<() => void>()

function publish(change: Partial<NotesState>): void {
  const before = state
  state = { ...state, ...change }
  if (state.library !== before.library) store(LIBRARY_KEY, state.library)
  if (state.open?.id !== before.open?.id) store(OPEN_KEY, state.open?.id ?? null)
  if (state.font !== before.font) store(FONT_KEY, state.font)
  if (state.editorFont !== before.editorFont) store(EDITOR_FONT_KEY, state.editorFont)
  if (state.paged !== before.paged) store(PAGED_KEY, state.paged)
  if (state.speedInRow !== before.speedInRow) store(SPEED_IN_ROW_KEY, state.speedInRow)
  for (const listener of listeners) listener()
}

export const readNotes = (): NotesState => state

function subscribeNotes(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export const useNotes = (): NotesState => useSyncExternalStore(subscribeNotes, readNotes)

/** The list as shown (`noteGroups`), worked out again only when the library changed. */
export function useNoteGroups() {
  const { library: shown } = useNotes()
  return useMemo(() => noteGroups(shown), [shown])
}

export const setOpenNoteGroup = (openGroup: string | null): void => publish({ openGroup })

// ---- Folders and files ----

export const dismissNotesNotice = (): void => publish({ notice: null })

const scans = new Map<string, Promise<void>>()

/** Reads a picked folder again. A folder that cannot be read now keeps the notes it had: a card or a cloud folder is away for a moment. */
function scan(source: PickedSource): Promise<void> {
  const files = noteFiles()
  const running = scans.get(source.uri)
  if (running || !files) return running ?? Promise.resolve()
  const run = scanNotes((folders) => files.list(source.uri, folders)).then((found) => {
    const known = state.library.folders.find((folder) => folder.uri === source.uri)
    // Removed while it was read, or nothing new: the list stays as it is.
    if (!known || JSON.stringify(known.files) === JSON.stringify(found)) return
    publish({ library: withFolder(state.library, { ...known, files: found }) })
  }).finally(() => { scans.delete(source.uri) })
  scans.set(source.uri, run)
  return run
}

const count = (amount: number, one: string, many: string) => (amount === 1 ? `1 ${one}` : `${amount} ${many}`)

const noRoomNotice = (what: string, limit: number) =>
  `${what} not added: Android keeps at most ${limit} added songs, notes and folders. Remove some to make room. A whole folder counts as one.`

const notKeptNotice = (what: string) => `${what} not added: the app it is in allows no lasting access.`

async function adding(what: string, add: () => Promise<void>): Promise<void> {
  try {
    await add()
  } catch (error) {
    reportActionFailure(`${what} not added`, error)
    publish({ notice: `${what} not added: it could not be read.` })
  }
}

/** The reader picks a folder, and its notes join the list. */
export const addNoteFolder = (): Promise<void> => adding('Folder', async () => {
  const files = noteFiles()
  const picked = await files?.pickFolder()
  if (!files || !picked) return
  if (state.library.folders.some((folder) => folder.uri === picked.uri)) {
    await scan(picked)
    return
  }
  const { held, leftOut, limit } = await files.keep([picked.uri])
  if (!held.includes(picked.uri)) {
    publish({ notice: leftOut > 0 ? noRoomNotice('Folder', limit) : notKeptNotice('Folder') })
    return
  }
  const source = { uri: picked.uri, name: picked.name || 'Folder' }
  publish({ library: withFolder(state.library, { ...source, files: [] }), reading: [...state.reading, source.uri], openGroup: source.uri, notice: null })
  try {
    await scan(source)
  } finally {
    publish({ reading: state.reading.filter((uri) => uri !== source.uri) })
  }
})

/** The reader picks files, and those that are notes join the list. */
export const addNoteFiles = (): Promise<void> => adding('Files', async () => {
  const files = noteFiles()
  const picked = await files?.pickFiles() ?? []
  if (!files || picked.length === 0) return
  // Android offers what it knows no type for, so any file can be picked.
  const notes = picked.filter(({ name }) => isNoteFileName(name))
  const { held, leftOut, limit } = notes.length > 0 ? await files.keep(notes.map(({ uri }) => uri)) : { held: [], leftOut: 0, limit: 0 }
  const kept = new Set(held)
  const refused = notes.length - leftOut - notes.filter(({ uri }) => kept.has(uri)).length
  const other = picked.length - notes.length
  publish({
    openGroup: kept.size > 0 ? SINGLE_FILES : state.openGroup,
    library: withFiles(state.library, notes.filter(({ uri }) => kept.has(uri))),
    notice: leftOut > 0 ? noRoomNotice(count(leftOut, 'file', 'files'), limit)
      : refused > 0 ? notKeptNotice(count(refused, 'file', 'files'))
      : other > 0 ? `${count(other, 'file', 'files')} not added: notes are .md and .txt files.`
      : null,
  })
})

/** Takes a group off the list and gives its permissions back. The files stay where they are. */
export function removeNoteGroup(key: string): void {
  const uris = key === SINGLE_FILES ? state.library.files.map(({ uri }) => uri) : [key]
  const left = withoutSources(state.library, uris)
  const kept = new Set(Object.values(left.ids))
  for (const id of places.keys()) if (!kept.has(id)) places.delete(id)
  store(PLACES_KEY, Object.fromEntries(places))
  publish({ library: left, openGroup: state.openGroup === key ? null : state.openGroup })
  for (const uri of uris) void noteFiles()?.release(uri)
}

let tidied = false

/** What was picked is read again: called when the Notes tab opens, and when the app comes back to it. */
export function refreshNotes(): void {
  for (const folder of state.library.folders) {
    scan(folder).catch((error: unknown) => reportActionFailure(`Folder ${folder.name} not read`, error))
  }
  if (tidied) return
  tidied = true
  // A permission kept by a pick the app was closed in the middle of has nothing in the list.
  void noteFiles()?.keep([]).then(({ held }) => {
    const known = new Set([...state.library.folders, ...state.library.files].map(({ uri }) => uri))
    for (const uri of held) if (!known.has(uri)) void noteFiles()?.release(uri)
  })
}

// ---- The open note ----

let text = ''
let texts = 0
let loads = 0

/** The text `OpenNote.textKey` names. */
export const readNoteText = (): string => text

/** The place a link that opened the note goes to, once its text is read. */
let linkedPlace: string | null = null
/** The notes followed from by a link, for the way back. */
let trail: string[] = []

/** Reads the open note from its file. `reopened` keeps what is shown until the file's text is known to differ. */
async function loadOpenNote(reopened: boolean): Promise<void> {
  const id = state.open?.id
  const found = id === undefined ? null : findNote(noteGroups(state.library), id)
  if (id === undefined || !found) return
  loads += 1
  const ticket = loads
  let status: OpenNote['status'] = 'failed'
  try {
    const bytes = await noteFiles()?.read(found.note.source, found.note.document)
    // Another note was opened, or this one asked for again, while the file was read.
    if (ticket !== loads) return
    if (bytes) {
      const read = normalizeInternalText(decodeTextFile(bytes).text)
      if (reopened && state.open?.status === 'ready' && read === text) return
      text = read
      status = 'ready'
      const line = linkedPlace === null ? null : resolveAnchorSourceLine(read, linkedPlace)
      linkedPlace = null
      if (line !== null) {
        setNotePlace(id, { line, into: 0 })
        carets.delete(id)
      }
    }
  } catch (error) {
    if (ticket !== loads) return
    reportActionFailure(`${found.note.title} not opened`, error)
    // What is on screen is still what the file said; only a note with nothing to show has failed.
    if (reopened && state.open?.status === 'ready') return
  }
  texts += 1
  const chapters = status === 'ready' ? listChapters(text) : []
  publish({ open: { id, status, textKey: `${id}:${texts}`, chapters, chapter: chapterAt(chapters, notePlace(id).line) } })
}

export function openNote(id: string): void {
  trail = []
  show(id, null)
}

function show(id: string, place: string | null): void {
  if (state.open?.id === id) return
  page?.rememberPlace()
  text = ''
  linkedPlace = place
  publish({ open: unread(id) })
  void loadOpenNote(false)
}

/** A link in the open note is followed to the file `path` names beside it, and there to `place`. True when that file is the open note itself, whose Reader goes to the place. */
export function followNoteLink(path: string, place: string | null): boolean {
  const groups = noteGroups(state.library)
  const from = state.open && findNote(groups, state.open.id)
  if (!from) return false
  const to = noteBeside(groups, state.library, from.note, path)
  if (!to) {
    publish({ notice: from.note.document === null ? `${path} not opened: add the folder it is in, and links between its notes work.` : `${path} not opened: it is not among the notes of this folder.` })
    return false
  }
  if (to.id === from.note.id) return true
  trail.push(from.note.id)
  show(to.id, place)
  return false
}

/** One step back: to the note a link was followed from, or to the list. */
export function leaveNote(): void {
  const from = trail.pop()
  if (from !== undefined && findNote(noteGroups(state.library), from)) show(from, null)
  else closeNote()
}

/** Finds the address of a picture beside the note `id` (besideNote.ts), listing each folder once. */
export function notePictures(id: string): NoteSurroundings['imageSrc'] {
  const note = findNote(noteGroups(state.library), id)?.note
  const files = noteFiles()
  if (!note || !files) return () => null
  const listed = new Map<string | null, Promise<FolderListing>>()
  const list = (folder: string | null) => {
    let listing = listed.get(folder)
    if (!listing) {
      listing = files.list(note.source, folder === null ? [] : [folder], true).then(([only]) => only)
      listed.set(folder, listing)
    }
    return listing
  }
  return async (path) => {
    const document = await pictureBeside(note, path, list)
    return document === null ? null : files.pictureSrc(note.source, document)
  }
}

export function closeNote(): void {
  page?.rememberPlace()
  trail = []
  loads += 1
  text = ''
  publish({ open: null, speedReading: false })
}

/** The open note's file is read again: on the app's return, and for the note the app was closed in. */
export function reloadOpenNote(): void {
  if (state.open) void loadOpenNote(state.open.status !== 'loading')
}

// ---- Places and font ----

export const notePlace = (id: string): ReaderPlace => places.get(id) ?? START_OF_NOTE

export function setNotePlace(id: string, place: ReaderPlace): void {
  const known = places.get(id)
  if (known?.line === place.line && known.into === place.into) return
  places.set(id, place)
  store(PLACES_KEY, Object.fromEntries(places))
  const { open } = state
  if (open?.id !== id) return
  const chapter = chapterAt(open.chapters, place.line)
  if (chapter !== open.chapter) publish({ open: { ...open, chapter } })
}

/**
 * Where the reader left the caret in each note opened in the Editor since the
 * app started; without one it goes to the place. A caret counts for the text
 * it was placed in: a file changed by another program has it at the place.
 */
const carets = new Map<string, { caret: EditorSelectionState; textLength: number }>()

export function noteCaret(id: string): EditorSelectionState | null {
  const left = carets.get(id)
  return left?.textLength === text.length ? left.caret : null
}

export const setNoteCaret = (id: string, caret: EditorSelectionState): void => { carets.set(id, { caret, textLength: text.length }) }

/** The page of the open note while it is on screen: the Reader's (MobileReader.tsx) or the Editor's (MobileEditor.tsx). */
export interface NotePage {
  /** Remembers the place the page stands at now. */
  rememberPlace: () => void
  /** Whether the text of source line `line` begins on the page. */
  showsStartOf: (line: number) => boolean
  /** Goes to the note's place (`notePlace`). */
  goToPlace: () => void
  /** Turns to the next page or the one before, page by page. The Reader's alone, as is the next. */
  turn?: (direction: 1 | -1) => void
  /** Speed reading goes one step slower (-1) or faster (1), and on until `null`. */
  changePace?: (direction: 1 | -1 | null) => void
}

let page: NotePage | null = null

/** The Reader and the Editor hand their page over while they are mounted. Returns what takes it back. */
export function installNotePage(shown: NotePage): () => void {
  page = shown
  return () => { if (page === shown) page = null }
}

/** Puts the reader, and the caret, at the start of source line `line` of the open note, on its page or for when it is next shown. */
export function goToLine(line: number): void {
  if (!state.open) return
  setNotePlace(state.open.id, { line, into: 0 })
  carets.delete(state.open.id)
  page?.goToPlace()
}

/** To the next chapter, past the last one to the note's end; or back to the start of this one, and from its first page to the one before. */
export function stepChapter(direction: 1 | -1): void {
  if (state.open?.status !== 'ready') return
  page?.rememberPlace()
  const { id, chapters, chapter } = state.open
  if (chapters.length === 0) return
  if (direction === 1) {
    goToLine(chapters[chapter + 1]?.line ?? lastLineOfText(text))
    return
  }
  const { line } = chapters[chapter]
  const onFirstPage = page ? page.showsStartOf(line) : notePlace(id).line === line
  goToLine(chapters[onFirstPage ? Math.max(0, chapter - 1) : chapter].line)
}

export const turnPage = (direction: 1 | -1): void => page?.turn?.(direction)

export const setSpeedReading = (speedReading: boolean): void => publish({ speedReading })

export const setSpeedInRow = (speedInRow: boolean): void => publish({ speedInRow })

export const changePace = (direction: 1 | -1 | null): void => page?.changePace?.(direction)

export const setPaged = (paged: boolean): void => publish({ paged })

export function setPageEdges(pageEdges: PageEdges | null): void {
  const known = state.pageEdges
  if (known?.hasPrevious === pageEdges?.hasPrevious && known?.hasNext === pageEdges?.hasNext) return
  publish({ pageEdges })
}

export const setReaderFont = (change: Partial<ReaderFont>): void => publish({ font: { ...state.font, ...change } })

export const setEditorFont = (change: Partial<EditorFont>): void => publish({ editorFont: { ...state.editorFont, ...change } })
