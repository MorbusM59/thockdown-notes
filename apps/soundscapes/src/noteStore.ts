/**
 * NOTES AND THE LIBRARY as the app shows them: the list of each, the text open
 * from it, where the reader is in each text, and the fonts of the Reader and
 * the Editor, which are two modes of one note. One store, read by the lists,
 * the docks, the Reader and the Editor alike; `shelf` says which of the two it
 * shows now.
 *
 * A NOTE lives in the database (notesDatabase.ts). It is saved, with its undo
 * steps, a moment after an edit and whenever it or the app is left. A text in
 * the LIBRARY is a file (noteLibrary.ts), read when it is opened and again
 * whenever the app comes back. A note is SENT there as a file of its own
 * (sentVersions.ts); no file that is there is ever changed.
 *
 * The text is not part of the state; the state names it (`textKey`) and
 * `readNoteText` hands it out, because a text kept in React state stays in
 * memory once for every render that saw it (docs/working-rules.md on
 * document-size values; the desktop's useDisplayedNoteText.ts does the same).
 */
import { useMemo, useSyncExternalStore } from 'react'
import { hasDateFilter, matchesDateFilter, NO_DATE_FILTER, type DateFilter } from '@thockdown/notes/list/dateFilter'
import { chapterAt, lastLineOfText, listChapters, type NoteChapter } from '@thockdown/notes/text/chapters'
import { sanitizeSpeedReadingSettings } from '@thockdown/notes/speedReading/speedReadingSettings'
import { commitSpeedReadingSettings, getSpeedReadingSettings, onSpeedReadingSettingsCommit, setSpeedReadingSettings } from '@thockdown/notes/speedReading/speedReadingStore'
import { sanitizeReaderFont, type ReaderFont } from '@thockdown/notes/reader/readerFont'
import { sanitizeEditorFont, type EditorFont } from '@thockdown/notes/editor/editorFont'
import type { EditorSelectionState } from '@thockdown/notes/editor/EditorContract'
import type { PageEdges } from '@thockdown/notes/reader/readerPages'
import { sanitizeReaderPlace, START_OF_NOTE, type ReaderPlace } from '@thockdown/notes/reader/readerPlace'
import { reportActionFailure } from '@thockdown/interaction/actionFailures'
import type { NoteSurroundings } from '@thockdown/notes/reader/besideNote'
import { imageFilesIn, importNoteText } from '@thockdown/notes/images/imageFiles'
import { forgetStoredImages, installStoredImages } from '@thockdown/notes/images/storedImages'
import { resolveAnchorSourceLine } from '@thockdown/notes/text/anchorLines'
import { decodeTextFile } from '@thockdown/notes/text/textFileForm'
import { normalizeInternalText } from '@thockdown/notes/text/TextPolicy'
import { listTitleOf, type ListedNote } from '@thockdown/notes/store/noteIndex'
import { EMPTY_UNDO_STEPS, type StoredUndoSteps, type UndoStepsChange } from '@thockdown/notes/store/undoSteps'
import { noteFiles, type FolderListing, type NoteFiles, type PickedSource } from './noteFiles'
import { entryOfVersion, findNote, hasVersion, isNoteFileName, noteGroups, sanitizeLibrary, noteBeside, pictureAt, pictureBeside, scanNotes, SINGLE_FILES, versionsOf, withFiles, withFolder, withoutSources, type NoteEntry, type NoteLibrary, type Shelf } from './noteLibrary'
import { hasNotesDatabase, notesDatabase, type NoteState } from './notesDatabase'
import { sendNote, type SentRecord } from './sentVersions'
import { readLibraryFolder, retryBackup, takeLibraryFolder } from './libraryFolder'
import { isOwnFile, unsavedTextOf } from './oldNotes'
import { loadTab } from './mobileTabList'
import { sanitizeLibrarySection, vaultOf, type LibrarySection } from './librarySections'
import { notesOfSection, sanitizeNoteSection, type NoteSection } from './noteSections'
import { readStored, writeStored } from './storedText'
import { activePreset, editActivePreset } from '@thockdown/interaction/presetList'
import { sanitizePickedAccents, type PickedAccents } from './thumbKeyboard/keyboardKeys'
import type { SectionRange } from './thumbKeyboard/keyBar'
import { initialScreenCorner, sanitizeScreenCorner } from './thumbKeyboard/screenCorners'
import { KEYBOARD_KIND, keyboardPresetsFrom, sanitizeKeyboardPresets, type KeyboardPresets, type KeyboardSettings } from './thumbKeyboard/keyboardPresets'

export interface OpenNote {
  id: string
  /** What it is called: a note by its first line, a file by its name. */
  title: string
  status: 'loading' | 'ready' | 'failed'
  /** Names the text `readNoteText` hands out: another key is another text. */
  textKey: string
  /** Names the text as it was last read; edits leave it. */
  fileKey: string
  /** The chapters of that text (chapters.ts), and which of them the reader is in. */
  chapters: readonly NoteChapter[]
  chapter: number
}

/** Whether there is more than one place in the note to go to by its contents. */
export const hasChapters = (open: OpenNote): boolean => open.chapters.length > 1 || (open.chapters[0]?.sections.length ?? 0) > 0

/** A note whose text is not read yet. */
const unread = (id: string, title = ''): OpenNote => ({ id, title, status: 'loading', textKey: '', fileKey: '', chapters: [], chapter: 0 })

/** A list as it was read: a moment after its section is chosen, or its filter typed. */
export interface NoteList {
  section: NoteSection
  /** Whether a filter chose its notes. */
  isFiltered: boolean
  notes: readonly ListedNote[]
}

export interface NotesState {
  /** The section of Notes chosen, and the filter typed: what `list` is read for. */
  section: NoteSection
  filter: string
  /** The months and years chosen, which narrow it further. */
  dates: DateFilter
  /** The list shown; null until the notes were first read. */
  list: NoteList | null
  library: NoteLibrary
  /** Of the notes the Library's documents were sent from, those that are there. */
  sentNotes: ReadonlyMap<string, NoteState>
  /** The note on its way to the Library, by its id. */
  sending: string | null
  /** The list shown, which `open` and `openGroup` are of: the other's wait (`showShelf`). */
  shelf: Shelf
  open: OpenNote | null
  /**
   * The note last open in Notes, for as long as the list is shown in its
   * place: saved, its text and undo history still held, its page built and
   * hidden (MobileSoundscapeApp.tsx), so the way back to it reads and builds
   * nothing. There is one text held, so it is let go of when any other opens.
   */
  kept: OpenNote | null
  font: ReaderFont
  editorFont: EditorFont
  /** Whether notes are read page by page rather than scrolled, and which pages there are to turn to (null while none is shown). */
  paged: boolean
  pageEdges: PageEdges | null
  /** Whether the open note is speed read: the Reader's page glides, the Editor shows a few words at a time in its boxes. Over when the note is closed. */
  speedReading: boolean
  /** The most boxes speed reading's row in the Editor is wide (`SpeedReadingSettings.rowWidth`). */
  speedRowWidth: number
  /** How many boxes there is room for in that row, as the Editor last measured it. */
  speedRowRoom: number
  /** Whether the Editor's dock is the thumb keyboard rather than its buttons, and what the keyboard is set to: its presets (`readKeyboard` is the active one's), and whether its sounds are muted. */
  keyboardShown: boolean
  keyboards: KeyboardPresets
  keystrokesMuted: boolean
  /** How round the screen's corners are, as the reader set it, null until they do, and what it is until then (screenCorners.ts). */
  screenCorner: number | null
  initialCorner: number
  /** Whether the keyboard draws how near its keys a touch must be, while that is being set. */
  keyTouchShown: boolean
  /** While the key bar's sections are given keys: those chosen for the next one, null before any is. Null while they are not. */
  barEdit: { readonly chosen: SectionRange | null } | null
  /** The accented letter last picked on each letter's key. */
  pickedAccents: PickedAccents
  /** The section of the Library chosen. */
  librarySection: LibrarySection
  /** The picked folders being read for the first time. */
  reading: readonly string[]
  /** The Library's group unfolded in its list, which its dock acts on (`NoteGroup.key`). */
  openGroup: string | null
  /** The version the document open in the Library is shown in, null for its latest. */
  openVersion: SentRecord | null
  /** What the reader is told about the last pick, until they tap it away. */
  notice: string | null
}

const LIBRARY_KEY = 'thockdown:notes'
const PLACES_KEY = 'thockdown:note-places'
const OPEN_KEYS: Record<Shelf, string> = { notes: 'thockdown:open-note', library: 'thockdown:open-in-library' }
const LAST_OPEN_KEYS: Record<Shelf, string> = { notes: 'thockdown:last-note', library: 'thockdown:last-book' }
const NOTE_SECTION_KEY = 'thockdown:note-section'
const LIBRARY_SECTION_KEY = 'thockdown:library-section'
const FONT_KEY = 'thockdown:reader-font'
const EDITOR_FONT_KEY = 'thockdown:editor-font'
const KEYBOARD_SHOWN_KEY = 'thockdown:keyboard-shown'
const KEYBOARDS_KEY = 'thockdown:keyboards'
const KEYSTROKES_MUTED_KEY = 'thockdown:keystrokes-muted'
const SCREEN_CORNER_KEY = 'thockdown:screen-corner'
const PICKED_ACCENTS_KEY = 'thockdown:keyboard-accents'
const PAGED_KEY = 'thockdown:reader-paged'
const SPEED_READING_KEY = 'thockdown:speed-reading'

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
const firstShelf: Shelf = loadTab() === 'library' ? 'library' : 'notes'
const places = new Map(Object.entries(load(PLACES_KEY) ?? {}).flatMap(([id, place]) => {
  const sound = sanitizeReaderPlace(place)
  return sound ? [[id, sound] as const] : []
}))

/** What was open on the list not shown. */
const views: Record<Shelf, OpenNote | null> = { notes: storedOpen('notes'), library: storedOpen('library') }
function storedOpen(shelf: Shelf): OpenNote | null {
  const id = load(OPEN_KEYS[shelf])
  if (typeof id !== 'string') return null
  if (shelf === 'notes') return unread(id)
  const found = findNote(noteGroups(library), id)
  return found && unread(id, found.note.title)
}
const libraryGroupAtStart = (): string | null => {
  const groups = noteGroups(library)
  return (views.library && findNote(groups, views.library.id)?.group.key) ?? (groups.length === 1 ? groups[0].key : null)
}

/** The keyboard's presets; before there were any, what its parts were set to, each under a key of its own. */
function storedKeyboards(): KeyboardPresets {
  const stored = load(KEYBOARDS_KEY)
  if (stored !== null) return sanitizeKeyboardPresets(stored)
  return keyboardPresetsFrom({
    sounds: load('thockdown:keystroke-sounds'),
    shape: load('thockdown:keyboard-shape'),
    slantedLetters: load('thockdown:keyboard-slanted-letters'),
    tapMarks: load('thockdown:keyboard-tap-marks'),
    haptics: load('thockdown:haptics'),
  })
}

let state: NotesState = {
  section: sanitizeNoteSection(load(NOTE_SECTION_KEY)),
  filter: '',
  dates: NO_DATE_FILTER,
  list: null,
  library,
  sentNotes: new Map(),
  sending: null,
  librarySection: sanitizeLibrarySection(load(LIBRARY_SECTION_KEY)),
  shelf: firstShelf,
  open: views[firstShelf],
  kept: null,
  openGroup: libraryGroupAtStart(),
  font: sanitizeReaderFont(load(FONT_KEY)),
  editorFont: sanitizeEditorFont(load(EDITOR_FONT_KEY)),
  paged: load(PAGED_KEY) === true,
  pageEdges: null,
  speedReading: false,
  speedRowWidth: getSpeedReadingSettings().rowWidth,
  speedRowRoom: Number.POSITIVE_INFINITY,
  keyboardShown: load(KEYBOARD_SHOWN_KEY) === true,
  keyboards: storedKeyboards(),
  keystrokesMuted: load(KEYSTROKES_MUTED_KEY) === true,
  screenCorner: sanitizeScreenCorner(load(SCREEN_CORNER_KEY)),
  initialCorner: initialScreenCorner(0),
  keyTouchShown: false,
  barEdit: null,
  pickedAccents: sanitizePickedAccents(load(PICKED_ACCENTS_KEY)),
  reading: [],
  notice: null,
  openVersion: null,
}

const listeners = new Set<() => void>()

function publish(change: Partial<NotesState>): void {
  const before = state
  state = { ...state, ...change }
  if (state.library !== before.library) store(LIBRARY_KEY, state.library)
  if (state.shelf === before.shelf && state.open?.id !== before.open?.id) store(OPEN_KEYS[state.shelf], state.open?.id ?? null)
  if (state.section !== before.section) store(NOTE_SECTION_KEY, state.section)
  if (state.librarySection !== before.librarySection) store(LIBRARY_SECTION_KEY, state.librarySection)
  if (state.font !== before.font) store(FONT_KEY, state.font)
  if (state.editorFont !== before.editorFont) store(EDITOR_FONT_KEY, state.editorFont)
  if (state.keyboardShown !== before.keyboardShown) store(KEYBOARD_SHOWN_KEY, state.keyboardShown)
  if (state.keyboards !== before.keyboards) store(KEYBOARDS_KEY, state.keyboards)
  if (state.pickedAccents !== before.pickedAccents) store(PICKED_ACCENTS_KEY, state.pickedAccents)
  if (state.keystrokesMuted !== before.keystrokesMuted) store(KEYSTROKES_MUTED_KEY, state.keystrokesMuted)
  if (state.screenCorner !== before.screenCorner) store(SCREEN_CORNER_KEY, state.screenCorner)
  if (state.paged !== before.paged) store(PAGED_KEY, state.paged)
  for (const listener of listeners) listener()
}

export const readNotes = (): NotesState => state

/** The Library's list. */
const libraryGroups = () => noteGroups(state.library)

function subscribeNotes(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export const useNotes = (): NotesState => useSyncExternalStore(subscribeNotes, readNotes)
export const useKeyboard = (): KeyboardSettings => useSyncExternalStore(subscribeNotes, readKeyboard)

/** The Library's list as shown (`noteGroups`), worked out again only when it changed. */
export function useLibraryGroups() {
  const { library: shown } = useNotes()
  return useMemo(() => noteGroups(shown), [shown])
}

/** The open text's neighbors on its list; of a book opened from the Vault, those there. */
export function useBesideOpen(): { previous: Pick<NoteEntry, 'id' | 'title'> | null; next: Pick<NoteEntry, 'id' | 'title'> | null } {
  const { open, list, shelf, librarySection } = useNotes()
  const groups = useLibraryGroups()
  if (!open) return { previous: null, next: null }
  if (shelf === 'library' && librarySection === 'vault') return besideIn(vaultOf(groups), open.id)
  if (shelf === 'library') return findNote(groups, open.id) ?? { previous: null, next: null }
  return besideIn(list?.notes ?? [], open.id)
}

function besideIn<Entry extends { id: string }>(entries: readonly Entry[], id: string): { previous: Entry | null; next: Entry | null } {
  const at = entries.findIndex((entry) => entry.id === id)
  return at < 0 ? { previous: null, next: null } : { previous: entries[at - 1] ?? null, next: entries[at + 1] ?? null }
}

/** The versions of the document open in the Library, the latest first, and the one that is shown; none for any other text. */
export function useOpenVersions(): { versions: readonly SentRecord[]; shown: SentRecord | null } {
  const { open, library, openVersion } = useNotes()
  const groups = useLibraryGroups()
  return useMemo(() => {
    const entry = findNote(groups, open?.id ?? '')?.note
    const versions = entry ? versionsOf(library, entry) : []
    return { versions, shown: openVersion ?? versions[0] ?? null }
  }, [groups, library, open?.id, openVersion])
}

export const setOpenNoteGroup = (openGroup: string | null): void => publish({ openGroup })

// ---- The Library's folders and files ----

/** Says `notice` over the dock until it is tapped away. */
export const showNotesNotice = (notice: string): void => publish({ notice })
export const dismissNotesNotice = (): void => publish({ notice: null })

const scans = new Map<string, Promise<void>>()

/** Reads a picked folder again. A folder that cannot be read now keeps the notes it had: a card or a cloud folder is away for a moment. */
function scan(source: PickedSource): Promise<void> {
  const files = noteFiles()
  const running = scans.get(source.uri)
  if (running || !files) return running ?? Promise.resolve()
  const before = state.library.folders.find((folder) => folder.uri === source.uri)?.sent
  const run = scanNotes((folders) => files.list(source.uri, folders), async (document) => (await files.read(source.uri, document)).bytes, before).then((found) => {
    const known = state.library.folders.find((folder) => folder.uri === source.uri)
    // Removed while it was read, or nothing new: the list stays as it is.
    if (!known || JSON.stringify([known.files, known.sent]) === JSON.stringify([found.files, found.sent])) return
    publish({ library: withFolder(state.library, { ...known, ...found }) })
    refreshSentNotes()
  }).finally(() => { scans.delete(source.uri) })
  scans.set(source.uri, run)
  return run
}

const count = (amount: number, one: string, many: string) => (amount === 1 ? `1 ${one}` : `${amount} ${many}`)

const noRoomNotice = (what: string, limit: number) =>
  `${what} not added: Android keeps at most ${limit} added songs, texts and folders. Remove some to make room. A whole folder counts as one.`

const notKeptNotice = (what: string) => `${what} not added: the app it is in allows no lasting access.`

async function adding(what: string, add: () => Promise<void>): Promise<void> {
  try {
    await add()
  } catch (error) {
    reportActionFailure(`${what} not added`, error)
    publish({ notice: `${what} not added: it could not be read.` })
  }
}

/** The reader picks a folder, and its files join the Library. */
export const addNoteFolder = (): Promise<void> => adding('Folder', async () => {
  const picked = await noteFiles()?.pickFolder()
  if (picked) await addPickedFolder(picked)
})

/** The reader picks the library folder (libraryFolder.ts), which joins the Library as any other does. */
export const chooseLibraryFolder = (): Promise<void> => adding('Folder', async () => {
  const picked = await noteFiles()?.pickFolder()
  if (!picked) return
  if (!await addPickedFolder(picked)) return
  const before = readLibraryFolder().folder
  publish({ notice: await takeLibraryFolder({ uri: picked.uri, name: picked.name || 'Folder' }) })
  // Notes may have come back, and with them their pictures.
  forgetStoredImages()
  refreshSentNotes()
  if (before && !isNeeded(before.uri)) void noteFiles()?.release(before.uri)
  refreshList()
})

/** Whether the permission for `uri` is still used. */
const isNeeded = (uri: string): boolean => readLibraryFolder().folder?.uri === uri || [...state.library.folders, ...state.library.files].some((source) => source.uri === uri)

/** Whether it is on the Library now, its permission kept. */
async function addPickedFolder(picked: PickedSource): Promise<boolean> {
  const files = noteFiles()
  if (!files) return false
  // Also one that is on it: settings Android brought back name folders it gave no access to.
  const { held, leftOut, limit } = await files.keep([picked.uri])
  if (!held.includes(picked.uri)) {
    publish({ notice: leftOut > 0 ? noRoomNotice('Folder', limit) : notKeptNotice('Folder') })
    return false
  }
  if (state.library.folders.some((folder) => folder.uri === picked.uri)) {
    publish({ openGroup: picked.uri, librarySection: 'folder' })
    await scan(picked)
    return true
  }
  const source = { uri: picked.uri, name: picked.name || 'Folder' }
  publish({ library: withFolder(state.library, { ...source, files: [], sent: [] }), reading: [...state.reading, source.uri], openGroup: source.uri, librarySection: 'folder', notice: null })
  try {
    await scan(source)
  } catch (error) {
    // One that was never read is not on the list: it would stand there as a folder without texts.
    removeNoteGroup(source.uri)
    throw error
  } finally {
    publish({ reading: state.reading.filter((uri) => uri !== source.uri) })
  }
  return true
}

/** The reader picks files, and those that are texts join the Library. */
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
    ...(kept.size > 0 ? { openGroup: SINGLE_FILES, librarySection: 'folder' as const } : null),
    library: withFiles(state.library, notes.filter(({ uri }) => kept.has(uri))),
    notice: leftOut > 0 ? noRoomNotice(count(leftOut, 'file', 'files'), limit)
      : refused > 0 ? notKeptNotice(count(refused, 'file', 'files'))
      : other > 0 ? `${count(other, 'file', 'files')} not added: only .md and .txt files can be.`
      : null,
  })
})

/** Takes a group off the Library and gives its permissions back. The files stay where they are. */
export function removeNoteGroup(key: string): void {
  const uris = key === SINGLE_FILES ? state.library.files.map(({ uri }) => uri) : [key]
  const left = withoutSources(state.library, uris)
  const kept = new Set(Object.values(left.ids))
  forgetPlaces(Object.values(state.library.ids).filter((id) => !kept.has(id)))
  publish({ library: left, openGroup: state.openGroup === key ? null : state.openGroup })
  for (const uri of uris) if (!isNeeded(uri)) void noteFiles()?.release(uri)
}

/** Whether a text of the Library was sent from a note that is still there, which is then the one to write in. */
export const noteOf = (entry: NoteEntry, { sentNotes }: Pick<NotesState, 'sentNotes'>): (NoteState & { id: string; isUnsent: boolean }) | null => {
  const note = entry.sent && sentNotes.get(entry.sent.note)
  return entry.sent && note ? { ...note, id: entry.sent.note, isUnsent: note.hash !== entry.sent.text } : null
}

/** The text of a file as a note has it: the pictures beside the file are stored, and named by their ids. */
async function textForNote({ name, folder, source, document }: NoteEntry, files: NoteFiles, list: (folder: string | null) => Promise<FolderListing>): Promise<string> {
  const { text: written } = decodeTextFile((await files.read(source, document)).bytes)
  if (document === null) return written
  const file = folder ? `${folder}/${name}` : name
  const pictures = new Map<string, string>()
  for (const path of imageFilesIn(written, file)) {
    try {
      const picture = await pictureAt(path.split('/'), list)
      if (picture === null) continue
      const [id] = await notesDatabase.storePictures([new Uint8Array(await (await fetch(files.pictureSrc(source, picture))).arrayBuffer())])
      if (id !== null) pictures.set(path, id)
    } catch (error) {
      // Its place in the text stays as it is written.
      reportActionFailure(`${path} not copied`, error)
    }
  }
  return importNoteText(written, file, pictures)
}

/** Lists each folder of the picked folder `source` once, with its pictures. */
function listingOnce(files: NoteFiles, source: string): (folder: string | null) => Promise<FolderListing> {
  const listed = new Map<string | null, Promise<FolderListing>>()
  return (folder) => {
    let listing = listed.get(folder)
    if (!listing) {
      listing = files.list(source, folder === null ? [] : [folder], true).then(([only]) => only)
      listed.set(folder, listing)
    }
    return listing
  }
}

/** Those of the Library's `entries` that Copy to Notes is for: one sent from a note that is still there has its note. */
export const copyable = (entries: readonly NoteEntry[], shown: Pick<NotesState, 'sentNotes'>): NoteEntry[] => entries.filter((entry) => noteOf(entry, shown) === null)

/** Makes notes of files of the Library, the first of them first in the list: their ids. The files stay as they are. */
export async function copyToNotes(given: readonly NoteEntry[]): Promise<readonly string[]> {
  const files = noteFiles()
  const entries = copyable(given, state)
  if (!files || entries.length === 0) return []
  const texts: string[] = []
  let failed = 0
  const listings = new Map<string, ReturnType<typeof listingOnce>>()
  for (const entry of entries) {
    const list = listings.get(entry.source) ?? listingOnce(files, entry.source)
    listings.set(entry.source, list)
    try {
      texts.unshift(await textForNote(entry, files, list))
    } catch (error) {
      failed += 1
      reportActionFailure(`${entry.name} not copied`, error)
    }
  }
  try {
    const ids = texts.length > 0 ? await notesDatabase.create(texts) : []
    forgetStoredImages()
    const copied = entries.length === 1 ? `${entries[0].title} is` : `${count(texts.length, 'text is', 'texts are')}`
    publish({ notice: texts.length === 0 ? 'Nothing was copied: it could not be read.'
      : `${copied} in Notes now. ${failed > 0 ? `${count(failed, 'file', 'files')} could not be read.` : 'What you write there leaves the file as it is.'}` })
    return ids
  } catch (error) {
    reportActionFailure('Copy to Notes', error)
    publish({ notice: 'Nothing was copied: the notes could not be written.' })
    return []
  }
}

/** The books being made notes of, by id: a second tap on one makes no second note. */
const copying = new Set<string>()

/**
 * A text of the Library is written in: Notes shows the note it was sent from,
 * or else a new one made of it. False when there is none to show, or the
 * reader has left the Library's list meanwhile (`isListShown`).
 */
export async function writeIn(entry: NoteEntry, isListShown: () => boolean): Promise<boolean> {
  if (copying.has(entry.id)) return false
  copying.add(entry.id)
  const isWaiting = () => isListShown() && state.shelf === 'library' && state.open === null
  try {
    if (entry.sent) {
      // Asked for now: what the list knows of it may be old, or not read yet.
      const { note } = entry.sent
      const now = (await notesDatabase.statesOf([note])).get(note)
      const sentNotes = new Map(state.sentNotes)
      if (now) sentNotes.set(note, now)
      else sentNotes.delete(note)
      publish({ sentNotes })
    }
    const note = noteOf(entry, state)
    if (note) {
      if (!isWaiting()) return false
      openNoteOf(note)
      return true
    }
    const [id] = await copyToNotes([entry])
    if (id === undefined || !isWaiting()) return false
    openNoteOf({ id, inTrash: false })
    return true
  } catch (error) {
    reportActionFailure('Note of a book not opened', error)
    publish({ notice: 'The note could not be opened: the notes could not be read.' })
    return false
  } finally {
    copying.delete(entry.id)
  }
}

// ---- Sending a note to the Library ----

let sentLists = 0

/** Asks again how the notes of the documents are now; the last one asked for counts. */
function refreshSentNotes(): void {
  if (!hasNotesDatabase()) return
  const ids = [...new Set(state.library.folders.flatMap(({ sent }) => sent.map(({ note }) => note)))]
  sentLists += 1
  const ticket = sentLists
  notesDatabase.statesOf(ids).then(
    (sentNotes) => { if (ticket === sentLists) publish({ sentNotes }) },
    (error: unknown) => reportActionFailure('Notes of the Library not found', error),
  )
}

/** What was said of the note sent last: true of its text as it was then, so it goes when that is edited or left. */
let sentNotice: string | null = null
function endSentNotice(): void {
  if (sentNotice === null) return
  if (state.notice === sentNotice) publish({ notice: null })
  sentNotice = null
}

/** Sends a note to the library folder, as it is now: a new version of its document, or its first. */
export async function sendToLibrary(id: string): Promise<void> {
  if (state.sending !== null) return
  // Of one that is open or kept the text is here, and may be newer than the database's.
  const held = read?.id === id
  const files = noteFiles()
  const { folder } = readLibraryFolder()
  if (!files || !folder) {
    publish({ notice: 'Choose your library folder first, in the Options under Library Folder. Notes are sent there.' })
    return
  }
  publish({ sending: id, notice: null })
  try {
    saveUnsaved()
    const wanted = held ? text : null
    const note = await notesDatabase.readToWrite(id)
    if (!note || unsaved.has(id) || (wanted !== null && note.text !== wanted && note.text !== normalizeInternalText(wanted))) throw new Error('the note could not be saved')
    if (note.text.trim() === '') {
      publish({ notice: 'There is nothing to send yet: the note is empty.' })
      return
    }
    // One taken off the list is on it again: what is sent there has to be found.
    if (!state.library.folders.some(({ uri }) => uri === folder.uri)) publish({ library: withFolder(state.library, { ...folder, files: [], sent: [] }) })
    const look = async () => {
      // One that began before may not have seen the last thing sent.
      await scans.get(folder.uri)?.catch(() => {})
      await scan(folder)
      return state.library.folders.find(({ uri }) => uri === folder.uri)!
    }
    const found = await look()
    const outcome = await sendNote({ files, source: folder.uri, records: found.sent, isThere: hasVersion(found), id, note, readPicture: notesDatabase.readPicture, now: new Date() })
    const title = listTitleOf(note.text)
    sentNotice = outcome === 'unchanged' ? `The Library has "${title}" as it is now.`
      : outcome.version === 1 ? `"${title}" is in the Library now.` : `"${title}" is in the Library now, as version ${outcome.version}.`
    publish({ notice: sentNotice })
    // It is there; a list that cannot be read now is read when the Library is next seen.
    await look().catch((error: unknown) => reportActionFailure('Library not read', error))
  } catch (error) {
    reportActionFailure('Note not sent', error)
    publish({ notice: 'The note could not be sent. The library folder may be gone or full.' })
  } finally {
    publish({ sending: null })
  }
}

/** The text open in the Library, or the version of it that is shown. */
function openEntry(id: string): NoteEntry | null {
  const entry = findNote(libraryGroups(), id)?.note ?? null
  return entry && state.openVersion ? entryOfVersion(state.library, entry, state.openVersion) : entry
}

/** The open document is shown as it was in one of its versions; `latest` is what it opens as. */
export function showVersion(version: SentRecord, latest: SentRecord): void {
  const { open } = state
  const openVersion = version.record === latest.record ? null : version
  if (!open || openVersion?.record === state.openVersion?.record) return
  leaveText()
  publish({ openVersion, open: unread(open.id, version.title) })
  void loadOpenNote(false)
}

/**
 * The note of the open document has the text of `version` again: as one more
 * step where it is still there, and as the note it was where it was deleted.
 * Whether it was done, and Notes shows it.
 */
export async function restoreVersion(version: SentRecord): Promise<boolean> {
  const files = noteFiles()
  const document = state.open && findNote(libraryGroups(), state.open.id)?.note
  const entry = document && entryOfVersion(state.library, document, version)
  if (!files || !entry) return false
  const id = version.note
  const which = `version ${version.number} of "${version.title}"`
  try {
    // Loaded with the Editor otherwise.
    const { stepTo } = await import('./noteUndo')
    const text = normalizeInternalText(await textForNote(entry, files, listingOnce(files, entry.source)))
    saveUnsaved()
    const now = await notesDatabase.read(id)
    if (unsaved.has(id)) throw new Error('what was written last could not be saved')
    if (!await notesDatabase.restore(id, text, now?.text ?? null, now && stepTo(now, text))) throw new Error('the note was changed meanwhile')
    // Opened in Notes meanwhile, it was read before: it is read anew.
    if (read?.id === id) {
      leaveText()
      publish({ open: null, kept: null })
    }
    forgetStoredImages()
    refreshSentNotes()
    showShelf('notes')
    showSection(state.section === 'trash' ? 'date' : state.section)
    openNote(id)
    sentNotice = now === null ? `"${version.title}" is back in Notes, as it was in version ${version.number}.`
      : now.text === text ? `The note has the text of ${which} already.` : `The note is ${which} again. Undo takes you back to the text before.`
    publish({ notice: sentNotice })
    return true
  } catch (error) {
    reportActionFailure('Version not restored', error)
    publish({ notice: 'The version could not be restored. Your note is as it was.' })
    return false
  }
}

/** Notes shows the note the text open in the Library was sent from: opened, or in the Trash. */
export function openNoteOf({ id, inTrash }: { id: string; inTrash: boolean }): void {
  showShelf('notes')
  if (!inTrash) {
    openNote(id)
    return
  }
  publish(NO_FILTER)
  showSection('trash')
  publish({ notice: 'The note is in the Trash. Restore it to open it.' })
}

/** The pictures of the notes, as the Reader asks for them; the bytes are handed to the page once. */
const pictureAddresses = new Map<string, Promise<string | null>>()
function pictureAddress(hash: string, mime: string): Promise<string | null> {
  let address = pictureAddresses.get(hash)
  if (!address) {
    address = notesDatabase.readPicture(hash).then((bytes) => bytes && URL.createObjectURL(new Blob([bytes], { type: mime })))
    pictureAddresses.set(hash, address)
    address.catch(() => pictureAddresses.delete(hash))
  }
  return address
}
installStoredImages({
  resolveImages: async (ids) => {
    const found = await notesDatabase.picturesOf(ids)
    return Object.fromEntries(await Promise.all([...found].map(async ([id, { hash, mime, width, height }]) => {
      const src = await pictureAddress(hash, mime)
      return [id, src === null ? null : { src, width, height, origin: null, trashed: false }] as const
    })))
  },
})

let tidied = false

/** The list shown is read again: called when it opens, and when the app comes back to it. */
export function refreshNotes(): void {
  if (hasNotesDatabase() && !tidied) {
    tidied = true
    void moveOldNotes().catch((error: unknown) => {
      tidied = false
      reportActionFailure('Older notes not moved', error)
    }).finally(refreshList)
  }
  saveUnsaved()
  retryBackup()
  if (state.shelf === 'notes') {
    // The list stands still while a note from it is open: its neighbors are the ones it was opened beside.
    if (state.open === null || state.list === null) refreshList()
    return
  }
  scanLibrary()
}

function scanLibrary(): void {
  refreshSentNotes()
  for (const folder of state.library.folders) {
    scan(folder).catch((error: unknown) => reportActionFailure(`Folder ${folder.name} not read`, error))
  }
}

/** What the app itself still holds from before the database becomes notes (oldNotes.ts); permissions nothing on the list needs go back. */
async function moveOldNotes(): Promise<void> {
  const files = noteFiles()
  if (!files) return
  for (const draft of await files.drafts()) {
    const unsaved = unsavedTextOf(draft)
    if (unsaved !== null) await notesDatabase.create([unsaved])
    await files.dropDraft(draft.key)
  }
  for (const file of state.library.files.filter(isOwnFile)) {
    let bytes: Uint8Array
    try {
      bytes = (await files.read(file.uri, null)).bytes
    } catch (error) {
      // It stays on the list, and holds up none of the others.
      reportActionFailure(`${file.name} not moved to Notes`, error)
      continue
    }
    await notesDatabase.create([decodeTextFile(bytes).text])
    publish({ library: withoutSources(state.library, [file.uri]) })
    await files.release(file.uri)
  }
  // One kept by a pick the app was closed in the middle of.
  const { held } = await files.keep([])
  for (const uri of held) if (!isNeeded(uri)) void files.release(uri)
}

// ---- The list of notes ----

let lists = 0

/** Reads the list again; the last one asked for counts. */
function refreshList(): void {
  if (!hasNotesDatabase()) {
    publish({ list: { section: state.section, isFiltered: false, notes: [] } })
    return
  }
  lists += 1
  const ticket = lists
  const { section, filter, dates } = state
  notesDatabase.list(filter, section === 'trash').then(
    (notes) => { if (ticket === lists) publish({ list: { section, isFiltered: isFiltered({ filter, dates }), notes: notesOfSection(section, notes.filter(({ updatedAtMs }) => matchesDateFilter(dates, updatedAtMs))) } }) },
    (error: unknown) => {
      reportActionFailure('Notes not listed', error)
      if (ticket === lists) publish({ notice: 'The notes could not be read. Close the app and open it again.' })
    },
  )
}

/** Whether the lists leave anything out: by words or by dates, one filter for all of them. */
export const isFiltered = ({ filter, dates }: Pick<NotesState, 'filter' | 'dates'>): boolean => filter.trim() !== '' || hasDateFilter(dates)
const NO_FILTER = { filter: '', dates: NO_DATE_FILTER }

export function setNotesFilter(filter: string): void {
  publish({ filter })
  refreshList()
}

export function setNotesDates(change: Partial<DateFilter>): void {
  publish({ dates: { ...state.dates, ...change } })
  refreshList()
}

export function clearNotesFilter(): void {
  publish(NO_FILTER)
  refreshList()
}

/** Notes lists `section`, in the place of the open note too. */
export function showSection(section: NoteSection): void {
  publish({ section })
  closeNote()
}

/** The Library lists `section`, in the place of the open book too. */
export function showLibrarySection(librarySection: LibrarySection): void {
  publish({ librarySection })
  closeNote()
}

let creating = false
let lastMade: string | null = null

/**
 * Makes an empty note and opens it; false when it could not, or the reader has
 * gone over to the Library meanwhile, where the note waits for them in Notes.
 * An open note with nothing in it is that note already.
 */
export async function createNote(): Promise<boolean> {
  if (creating) return false
  const { open } = state
  if (state.shelf === 'notes' && open && (open.status === 'ready' ? text === '' : open.status === 'loading' && open.id === lastMade)) return true
  creating = true
  try {
    const [id] = await notesDatabase.create([''])
    lastMade = id
    if (state.shelf !== 'notes') {
      views.notes = unread(id)
      return false
    }
    // It is neither pinned nor in the Trash, so closing it would lead to a list without it.
    if (state.section === 'pinned' || state.section === 'trash') publish({ section: 'date' })
    publish(NO_FILTER)
    openNote(id)
    return true
  } catch (error) {
    reportActionFailure('New note not made', error)
    publish({ notice: 'No new note: the notes could not be written.' })
    return false
  } finally {
    creating = false
  }
}

async function changing(what: string, change: () => Promise<unknown>): Promise<void> {
  try {
    await change()
  } catch (error) {
    reportActionFailure(what, error)
    publish({ notice: `${what}: the notes could not be written.` })
  }
  refreshList()
}

export const setNoteTrashed = (id: string, trashed: boolean): Promise<void> =>
  changing(trashed ? 'Not moved to the Trash' : 'Not restored', async () => {
    if (!trashed) return notesDatabase.setTrashed(id, false)
    letGoOf(id)
    return notReturnedTo(id, () => notesDatabase.setTrashed(id, true))
  })

/** Deletes a note for good, with its undo steps. */
export const deleteNote = (id: string): Promise<void> => changing('Not deleted', async () => {
  letGoOf(id)
  await notReturnedTo(id, () => notesDatabase.remove(id))
  unsaved.delete(id)
  forgetPlaces([id])
})

/** While `remove` takes the note `id` away, and after, the way back to the last note does not lead to it; it does again if that fails. */
async function notReturnedTo(id: string, remove: () => Promise<void>): Promise<void> {
  const wasLast = id === lastOpen.notes
  if (wasLast) setLastOpen('notes', null)
  try {
    await remove()
  } catch (error) {
    if (wasLast && lastOpen.notes === null) setLastOpen('notes', id)
    throw error
  }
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

// ---- Saving a note ----

/** How long after an edit a note is saved, as on the desktop. */
const SAVE_AFTER_MS = 350
/** And how long at the latest, while the typing never rests: what Android closes the app on is lost. */
const SAVE_WITHIN_MS = 1000

/** The undo history of the open note, as the Editor holds it (noteUndo.ts). */
export interface UndoKeeper {
  /** What to store of the history as it is now, null when there is none; counted as stored from then on. */
  takeChange(id: string): UndoStepsChange | null
  /** The next opening starts from what is stored. */
  forget(id: string): void
  /** Nothing of it is stored: the next change is the whole of it. */
  startOver(id: string): void
}

let undoKeeper: UndoKeeper | null = null
export const installUndoKeeper = (keeper: UndoKeeper): void => { undoKeeper = keeper }

/** The open note as it was read, with the undo steps leading to that text. */
let read: { id: string; text: string; steps: StoredUndoSteps } | null = null
export const readStoredUndo = (id: string): { text: string; steps: StoredUndoSteps } | null => (read?.id === id ? read : null)

let saveTimer = 0
/** When the first edit was made that is not saved. */
let unsavedSince = 0
/** Texts the database did not take, by note: tried again until it does. */
const unsaved = new Map<string, string>()
let saves = 0
/** Of each note being saved, the save asked for last: one before it that fails has nothing left to say. */
const latestSaves = new Map<string, number>()

/**
 * The open note is saved as it is now, unless it is. What is to be saved is
 * handed to the worker before this returns, since a page in the background may
 * not go on.
 */
function saveOpenNote(): void {
  if (!read) return
  const { id } = read
  if (saveTimer === 0 && !unsaved.has(id)) return
  window.clearTimeout(saveTimer)
  saveTimer = 0
  save(id, text, undoKeeper?.takeChange(id) ?? null)
}

function save(id: string, edited: string, undo: UndoStepsChange | null): void {
  unsaved.delete(id)
  saves += 1
  const ticket = saves
  latestSaves.set(id, ticket)
  const isLatest = () => latestSaves.get(id) === ticket && latestSaves.delete(id)
  notesDatabase.save(id, edited, undo).then(
    (stepsCount) => {
      isLatest()
      if (!stepsCount) undoKeeper?.startOver(id)
    },
    (error: unknown) => {
      undoKeeper?.startOver(id)
      reportActionFailure('Note not saved', error)
      // A newer text is on its way, and must not be followed by this one.
      if (!isLatest()) return
      unsaved.set(id, edited)
      publish({ notice: 'The note could not be saved. It is kept while the app is open, and saved again when you edit or open a note.' })
    },
  )
}

/** Everything not saved yet, of the open note and of others: when a note or the app is left. */
export function saveUnsaved(): void {
  saveOpenNote()
  for (const [id, edited] of [...unsaved]) save(id, edited, null)
}

// ---- Opening ----

/** Reads what is open. `reopened` keeps what is shown until its text is known to differ. */
async function loadOpenNote(reopened: boolean): Promise<void> {
  const { open: asked, shelf } = state
  // Nothing but the app changes a note.
  if (!asked || (shelf === 'notes' && reopened)) return
  const { id } = asked
  loads += 1
  const ticket = loads
  let status: OpenNote['status'] = 'failed'
  let title = asked.title
  try {
    if (shelf === 'notes') {
      const note = await notesDatabase.read(id)
      if (ticket !== loads) return
      if (!note) {
        forgetPlaces([id])
        if (id === lastOpen.notes) setLastOpen('notes', null)
        closeNote()
        return
      }
      undoKeeper?.forget(id)
      const newer = unsaved.get(id)
      read = newer === undefined ? { id, ...note } : { id, text: newer, steps: EMPTY_UNDO_STEPS }
      text = read.text
      title = listTitleOf(text)
      setLastOpen('notes', id)
      if (newer !== undefined) save(id, newer, null)
    } else {
      const note = openEntry(id)
      const files = noteFiles()
      if (!note || !files) throw new Error('it is not in the Library anymore')
      title = note.title
      const file = await files.read(note.source, note.document)
      if (ticket !== loads || (reopened && fileVersion === file.version)) return
      fileVersion = file.version
      setLastOpen('library', id)
      text = normalizeInternalText(decodeTextFile(file.bytes).text)
    }
    status = 'ready'
    const line = linkedPlace === null ? null : resolveAnchorSourceLine(text, linkedPlace)
    linkedPlace = null
    if (line !== null) {
      setNotePlace(id, { line, into: 0 })
      carets.delete(id)
    }
  } catch (error) {
    if (ticket !== loads) return
    reportActionFailure(`${title || 'Note'} not opened`, error)
    // What is on screen is still what the file said; only one with nothing to show has failed.
    if (reopened && state.open?.status === 'ready') return
  }
  window.clearTimeout(editedTimer)
  editedTimer = 0
  texts += 1
  const chapters = status === 'ready' ? listChapters(text) : []
  const key = `${id}:${texts}`
  publish({ open: { id, title, status, textKey: key, fileKey: key, chapters, chapter: chapterAt(chapters, notePlace(id).line) } })
}

/** The version of the open file whose text is shown. */
let fileVersion: string | null = null

let editedTimer = 0
/** How long after an edit the note's chapters are worked out again. */
const EDITED_REST_MS = 500

/** The open note's text is now `edited`, by the Editor. What is worked out from the text follows once the typing rests (`settleEdits`). */
export function editNote(edited: string): void {
  if (!read || edited === text) return
  text = edited
  endSentNotice()
  const now = performance.now()
  if (saveTimer === 0) unsavedSince = now
  window.clearTimeout(saveTimer)
  saveTimer = window.setTimeout(saveOpenNote, Math.max(0, Math.min(SAVE_AFTER_MS, unsavedSince + SAVE_WITHIN_MS - now)))
  window.clearTimeout(editedTimer)
  editedTimer = window.setTimeout(settleEdits, EDITED_REST_MS)
}

/** Gives the edited text its key, and the note its chapters: when typing rests, and when the Editor is left. */
export function settleEdits(): void {
  if (editedTimer === 0) return
  window.clearTimeout(editedTimer)
  editedTimer = 0
  // An edit begun before the list was shown can land after it: a paste waits for the clipboard.
  const edited = state.open ?? state.kept
  if (edited?.status !== 'ready' || edited.id !== read?.id) return
  texts += 1
  const chapters = listChapters(text)
  const settled = { ...edited, title: listTitleOf(text), textKey: `${edited.id}:${texts}`, chapters, chapter: chapterAt(chapters, notePlace(edited.id).line) }
  publish(state.open ? { open: settled } : { kept: settled })
}

/** What is open, or kept, is left for good, a note saved. */
function leaveText(): void {
  endSentNotice()
  page?.rememberPlace()
  window.clearTimeout(editedTimer)
  editedTimer = 0
  saveOpenNote()
  read = null
  fileVersion = null
  // One the text never came to go to.
  linkedPlace = null
  text = ''
  saveUnsaved()
}

export function openNote(id: string): void {
  trail = []
  show(id, null)
}

/** What was last open on each list, across launches: a note until it is moved to the Trash, a book for as long as it is in the Library. */
const lastOpen: Record<Shelf, string | null> = { notes: storedLast('notes'), library: storedLast('library') }
function storedLast(shelf: Shelf): string | null {
  const stored = load(LAST_OPEN_KEYS[shelf])
  return typeof stored === 'string' ? stored : null
}
function setLastOpen(shelf: Shelf, id: string | null): void {
  if (id === lastOpen[shelf]) return
  lastOpen[shelf] = id
  store(LAST_OPEN_KEYS[shelf], id)
}

/** From a list, back to the note or the book last open. */
export function openLast(): void {
  const id = lastOpen[state.shelf]
  if (state.open !== null || id === null || (state.shelf === 'library' && !findNote(libraryGroups(), id))) return
  openNote(id)
}

function show(id: string, place: string | null): void {
  if (state.open?.id === id) return
  const { kept } = state
  if (kept?.id === id) {
    publish({ open: { ...kept, chapter: chapterAt(kept.chapters, notePlace(id).line) }, kept: null })
    // What the database did not take is offered to it again, as at any opening.
    saveUnsaved()
    return
  }
  leaveText()
  linkedPlace = place
  const title = (state.shelf === 'notes' ? state.list?.notes.find((note) => note.id === id) : findNote(libraryGroups(), id)?.note)?.title
  publish({ open: unread(id, title), kept: null, openVersion: null })
  void loadOpenNote(false)
}

/** A link in the open note is followed to the file `path` names beside it, and there to `place`. True when that file is the open note itself, whose Reader goes to the place. */
export function followNoteLink(path: string, place: string | null): boolean {
  const groups = libraryGroups()
  const from = state.open && findNote(groups, state.open.id)
  if (!from) {
    // A note is no file, so there is none beside it.
    publish({ notice: `${path} not opened: links to files work in the Library.` })
    return false
  }
  const to = noteBeside(groups, state.library, from.note, path)
  if (!to) {
    publish({ notice: from.note.document === null ? `${path} not opened: add the folder it is in, and links between its files work.` : `${path} not opened: it is not among the texts of this folder.` })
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
  if (from !== undefined && findNote(libraryGroups(), from)) show(from, null)
  else closeNote()
}

/** Finds the address of a picture beside the note `id` (besideNote.ts), listing each folder once. */
export function notePictures(id: string): NoteSurroundings['imageSrc'] {
  const note = findNote(libraryGroups(), id)?.note
  const files = noteFiles()
  if (!note || !files) return () => null
  const list = listingOnce(files, note.source)
  return async (path) => {
    const document = await pictureBeside(note, path, list)
    return document === null ? null : files.pictureSrc(note.source, document)
  }
}

/** Goes over to the other list, and to the note that was open there. */
export function showShelf(shelf: Shelf): void {
  if (shelf === state.shelf) return
  leaveText()
  trail = []
  loads += 1
  views[state.shelf] = state.open && unread(state.open.id, state.open.title)
  const open = views[shelf]
  // Its folder may have gone off the list meanwhile.
  const still = open && (shelf === 'notes' || findNote(libraryGroups(), open.id)) ? open : null
  publish({ shelf, open: still, kept: null, openVersion: null, speedReading: false })
  if (still) void loadOpenNote(false)
  // Something may have been copied to the notes, and the folders' files may have changed.
  if (shelf === 'library') scanLibrary()
  else if (!still) refreshList()
}

/** The list is shown. A note is kept behind it, a file of the Library closed. */
export function closeNote(): void {
  const { open, shelf, kept } = state
  const keeps = shelf === 'notes' && open?.status === 'ready'
  if (keeps) {
    endSentNotice()
    page?.rememberPlace()
    settleEdits()
    saveUnsaved()
  } else if (open) leaveText()
  trail = []
  loads += 1
  publish({ open: null, kept: keeps ? state.open : kept, openVersion: null, speedReading: false })
  if (state.shelf === 'notes') refreshList()
}

/** The note `id` is not to be returned to. */
function letGoOf(id: string): void {
  if (state.kept?.id !== id) return
  leaveText()
  publish({ kept: null })
}

/** The open file is read again: on the app's return, and for the note the app was closed in or could not read. */
export function reloadOpenNote(): void {
  if (state.open) void loadOpenNote(state.open.status === 'ready')
}

// ---- Places and font ----

export const notePlace = (id: string): ReaderPlace => places.get(id) ?? START_OF_NOTE

function forgetPlaces(ids: readonly string[]): void {
  for (const id of ids) {
    places.delete(id)
    carets.delete(id)
  }
  store(PLACES_KEY, Object.fromEntries(places))
}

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

/** The page of the open note while it is on screen, and not while it is kept behind the list: the Reader's (MobileReader.tsx) or the Editor's (MobileEditor.tsx). */
export interface NotePage {
  /** Remembers the place the page stands at now. */
  rememberPlace: () => void
  /** Whether the text of source line `line` begins on the page. */
  showsStartOf: (line: number) => boolean
  /** Goes to the note's place (`notePlace`). */
  goToPlace: () => void
  /** Makes exactly what is on screen the note's place, moved there by the reader or not: for a look elsewhere that comes back to it. The Editor's alone. */
  keepView?: () => void
  /** Turns to the next page or the one before, or scrolls by a screen where the text is scrolled. The Reader's alone. */
  turn?: (direction: 1 | -1) => void
  /** Speed reading goes one step slower (-1) or faster (1), and on until `null`. */
  changePace?: (direction: 1 | -1 | null) => void
  /** Speed reading goes on by itself, or stands. The Editor's alone, as is the next. */
  play?: (on: boolean) => void
  /** Speed reading goes to the words before, and on backwards until `false`. */
  goBack?: (on: boolean) => void
}

let page: NotePage | null = null

/** The Reader and the Editor hand their page over while they are shown. Returns what takes it back. */
export function installNotePage(shown: NotePage): () => void {
  page = shown
  return () => { if (page === shown) page = null }
}

/** Before something else takes the open note's place for a while. */
export const keepNoteView = (): void => page?.keepView?.()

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

export function setSpeedRowWidth(speedRowWidth: number): void {
  commitSpeedReadingSettings({ ...getSpeedReadingSettings(), rowWidth: speedRowWidth })
  publish({ speedRowWidth })
}

export function setSpeedRowRoom(speedRowRoom: number): void {
  if (speedRowRoom !== state.speedRowRoom) publish({ speedRowRoom })
}

export const changePace = (direction: 1 | -1 | null): void => page?.changePace?.(direction)
export const playWords = (on: boolean): void => page?.play?.(on)
export const goBackInWords = (on: boolean): void => page?.goBack?.(on)

export const setPaged = (paged: boolean): void => publish({ paged })

export function setPageEdges(pageEdges: PageEdges | null): void {
  const known = state.pageEdges
  if (known?.hasPrevious === pageEdges?.hasPrevious && known?.hasNext === pageEdges?.hasNext) return
  publish({ pageEdges })
}

export const setReaderFont = (change: Partial<ReaderFont>): void => publish({ font: { ...state.font, ...change } })

export const setEditorFont = (change: Partial<EditorFont>): void => publish({ editorFont: { ...state.editorFont, ...change } })
export const setKeyboardShown = (keyboardShown: boolean): void => publish({ keyboardShown })
export const setScreenCorner = (screenCorner: number | null): void => publish({ screenCorner })
/** Android has said how round the screen's corners are. */
export const setReportedCorner = (reported: number): void => publish({ initialCorner: initialScreenCorner(reported) })
export const setKeyboards = (keyboards: KeyboardPresets): void => publish({ keyboards })
/** What the thumb keyboard is set to: the active preset's settings. */
export const readKeyboard = (): KeyboardSettings => activePreset(KEYBOARD_KIND, state.keyboards).settings
/** An edit of them, written into that preset. */
export function editKeyboard(change: (now: KeyboardSettings) => Partial<KeyboardSettings>): void {
  const now = readKeyboard()
  setKeyboards(editActivePreset(KEYBOARD_KIND, state.keyboards, { ...now, ...change(now) }))
}
export const pickAccent = (letter: string, accent: string): void => {
  if (state.pickedAccents[letter] !== accent) publish({ pickedAccents: { ...state.pickedAccents, [letter]: accent } })
}
export const setKeyTouchShown = (keyTouchShown: boolean): void => publish({ keyTouchShown })
export const setBarEdit = (barEdit: NotesState['barEdit']): void => publish({ barEdit })
export const setKeystrokesMuted = (keystrokesMuted: boolean): void => publish({ keystrokesMuted })
