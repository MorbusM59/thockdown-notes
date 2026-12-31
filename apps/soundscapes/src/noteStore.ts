/**
 * THE PHONE'S NOTES: the list (noteLibrary.ts), the open note, where the
 * reader is in each note, and the fonts of the Reader and the Editor, which
 * are two modes of that one note. The Library is a second list, with an open
 * file of its own; `shelf` says which of the two the store shows now. One
 * store, read by the list, the docks, the Reader and the Editor alike.
 *
 * A note's text is read from its file when the note is opened, and again
 * whenever the app comes back, so a file changed by another program shows its
 * new text. An edited one is saved into the file by its keeper (noteSaving.ts),
 * which keeps it in the app's storage until it is there. The text is not part of the state either; the
 * state names it (`textKey`) and `readNoteText` hands it out, because a text
 * kept in React state stays in memory once for every render that saw it
 * (docs/working-rules.md on document-size values; the desktop's
 * useDisplayedNoteText.ts does the same).
 */
import { useMemo, useSyncExternalStore } from 'react'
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
import { resolveAnchorSourceLine } from '@thockdown/notes/text/anchorLines'
import { noteFiles, type FolderListing, type NoteFiles, type PickedSource, type StoredDraft } from './noteFiles'
import { fileNameFor, findNote, folderDocument, foldersOf, isNoteFileName, noteGroups, noteNamed, sanitizeLibrary, noteBeside, pictureBeside, scanNotes, SINGLE_FILES, withFiles, withFolder, withFolderOn, withNewNote, withoutSources, withRenamed, type NoteFile, type NoteLibrary, type Shelf } from './noteLibrary'
import { draftAddress, draftedFile, openDraft, openFile, type KeeperOptions, type NoteAddress, type NoteKeeper } from './noteSaving'
import { loadTab } from './mobileTabList'
import { readStored, writeStored } from './storedText'
import { sanitizeKeystrokeSoundPreferences, type KeystrokeSoundPreferences } from '@thockdown/keystrokes/keystrokeSounds'
import { sanitizeHaptics, type HapticSettings } from './haptics'
import { sanitizePickedAccents, type PickedAccents } from './thumbKeyboard/keyboardKeys'
import { sanitizeTapMarks, type TapMarkSettings } from './thumbKeyboard/tapMarks'
import { sanitizeKeyboardShape, type KeyboardShape } from './thumbKeyboard/keyboardShape'

export interface OpenNote {
  id: string
  status: 'loading' | 'ready' | 'failed'
  /** Names the text `readNoteText` hands out: another key is another text. */
  textKey: string
  /** Names the text as it last came out of the file; edits leave it. */
  fileKey: string
  /** The chapters of that text (chapters.ts), and which of them the reader is in. */
  chapters: readonly NoteChapter[]
  chapter: number
}

/** Whether there is more than one place in the note to go to by its contents. */
export const hasChapters = (open: OpenNote): boolean => open.chapters.length > 1 || (open.chapters[0]?.sections.length ?? 0) > 0

/** A note whose text is not read yet. */
const unread = (id: string): OpenNote => ({ id, status: 'loading', textKey: '', fileKey: '', chapters: [], chapter: 0 })

export interface NotesState {
  library: NoteLibrary
  /** The list shown, which `open` and `openGroup` are of: the other's wait (`showShelf`). */
  shelf: Shelf
  open: OpenNote | null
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
  /** Whether the Editor's dock is the thumb keyboard rather than its buttons, and the keyboard's shape. */
  keyboardShown: boolean
  keyboardShape: KeyboardShape
  /** Whether the letters turn with their keys. */
  slantedLetters: boolean
  /** Whether the keyboard draws how near its keys a touch must be, while that is being set. */
  keyTouchShown: boolean
  /** How the keyboard marks where a thumb landed. */
  tapMarks: TapMarkSettings
  /** The accented letter last picked on each letter's key. */
  pickedAccents: PickedAccents
  /** What its keys sound like, whether they are muted, and what they feel like. */
  keystrokeSounds: KeystrokeSoundPreferences
  keystrokesMuted: boolean
  haptics: HapticSettings
  /** The picked folders being read for the first time. */
  reading: readonly string[]
  /** The group unfolded in the list, which its dock acts on (`NoteGroup.key`). */
  openGroup: string | null
  /** What the reader is told about the last pick, until they tap it away. */
  notice: string | null
}

const LIBRARY_KEY = 'thockdown:notes'
const PLACES_KEY = 'thockdown:note-places'
const OPEN_KEYS: Record<Shelf, string> = { notes: 'thockdown:open-note', library: 'thockdown:open-in-library' }
const FONT_KEY = 'thockdown:reader-font'
const EDITOR_FONT_KEY = 'thockdown:editor-font'
const KEYBOARD_SHOWN_KEY = 'thockdown:keyboard-shown'
const KEYBOARD_SHAPE_KEY = 'thockdown:keyboard-shape'
const KEYSTROKE_SOUNDS_KEY = 'thockdown:keystroke-sounds'
const KEYSTROKES_MUTED_KEY = 'thockdown:keystrokes-muted'
const SLANTED_LETTERS_KEY = 'thockdown:keyboard-slanted-letters'
const TAP_MARKS_KEY = 'thockdown:keyboard-tap-marks'
const PICKED_ACCENTS_KEY = 'thockdown:keyboard-accents'
const HAPTICS_KEY = 'thockdown:haptics'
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

/** What was open and unfolded on the list not shown. */
interface ShelfView { open: OpenNote | null; openGroup: string | null }
function storedView(shelf: Shelf): ShelfView {
  const groups = noteGroups(library, shelf)
  const id = load(OPEN_KEYS[shelf])
  const found = typeof id === 'string' ? findNote(groups, id) : null
  return { open: found && unread(found.note.id), openGroup: found?.group.key ?? (groups.length === 1 ? groups[0].key : null) }
}
const views: Record<Shelf, ShelfView> = { notes: storedView('notes'), library: storedView('library') }

let state: NotesState = {
  library,
  shelf: firstShelf,
  ...views[firstShelf],
  font: sanitizeReaderFont(load(FONT_KEY)),
  editorFont: sanitizeEditorFont(load(EDITOR_FONT_KEY)),
  paged: load(PAGED_KEY) === true,
  pageEdges: null,
  speedReading: false,
  speedRowWidth: getSpeedReadingSettings().rowWidth,
  speedRowRoom: Number.POSITIVE_INFINITY,
  keyboardShown: load(KEYBOARD_SHOWN_KEY) === true,
  keyboardShape: sanitizeKeyboardShape(load(KEYBOARD_SHAPE_KEY)),
  slantedLetters: load(SLANTED_LETTERS_KEY) !== false,
  keyTouchShown: false,
  tapMarks: sanitizeTapMarks(load(TAP_MARKS_KEY)),
  pickedAccents: sanitizePickedAccents(load(PICKED_ACCENTS_KEY)),
  keystrokeSounds: sanitizeKeystrokeSoundPreferences(load(KEYSTROKE_SOUNDS_KEY)),
  keystrokesMuted: load(KEYSTROKES_MUTED_KEY) === true,
  haptics: sanitizeHaptics(load(HAPTICS_KEY)),
  reading: [],
  notice: null,
}

const listeners = new Set<() => void>()

function publish(change: Partial<NotesState>): void {
  const before = state
  state = { ...state, ...change }
  if (state.library !== before.library) store(LIBRARY_KEY, state.library)
  if (state.shelf === before.shelf && state.open?.id !== before.open?.id) store(OPEN_KEYS[state.shelf], state.open?.id ?? null)
  if (state.font !== before.font) store(FONT_KEY, state.font)
  if (state.editorFont !== before.editorFont) store(EDITOR_FONT_KEY, state.editorFont)
  if (state.keyboardShown !== before.keyboardShown) store(KEYBOARD_SHOWN_KEY, state.keyboardShown)
  if (state.keyboardShape !== before.keyboardShape) store(KEYBOARD_SHAPE_KEY, state.keyboardShape)
  if (state.slantedLetters !== before.slantedLetters) store(SLANTED_LETTERS_KEY, state.slantedLetters)
  if (state.tapMarks !== before.tapMarks) store(TAP_MARKS_KEY, state.tapMarks)
  if (state.pickedAccents !== before.pickedAccents) store(PICKED_ACCENTS_KEY, state.pickedAccents)
  if (state.keystrokeSounds !== before.keystrokeSounds) store(KEYSTROKE_SOUNDS_KEY, state.keystrokeSounds)
  if (state.keystrokesMuted !== before.keystrokesMuted) store(KEYSTROKES_MUTED_KEY, state.keystrokesMuted)
  if (state.haptics !== before.haptics) store(HAPTICS_KEY, state.haptics)
  if (state.paged !== before.paged) store(PAGED_KEY, state.paged)
  for (const listener of listeners) listener()
}

export const readNotes = (): NotesState => state

/** The list shown now. */
const shownGroups = () => noteGroups(state.library, state.shelf)

function subscribeNotes(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export const useNotes = (): NotesState => useSyncExternalStore(subscribeNotes, readNotes)

/** The list as shown (`noteGroups`), worked out again only when the library changed. */
export function useNoteGroups() {
  const { library: shown, shelf } = useNotes()
  return useMemo(() => noteGroups(shown, shelf), [shown, shelf])
}

export const setOpenNoteGroup = (openGroup: string | null): void => publish({ openGroup })

// ---- Folders and files ----

/** Says `notice` over the dock until it is tapped away. */
export const showNotesNotice = (notice: string): void => publish({ notice })
export const dismissNotesNotice = (): void => publish({ notice: null })

const scans = new Map<string, Promise<void>>()
/** Counts the files the app itself made or renamed: a scan begun before one may not know of it, and is made again. */
let fileChanges = 0

/** Reads a picked folder again. A folder that cannot be read now keeps the notes it had: a card or a cloud folder is away for a moment. */
function scan(source: PickedSource): Promise<void> {
  const files = noteFiles()
  const running = scans.get(source.uri)
  if (running || !files) return running ?? Promise.resolve()
  const look = async (): Promise<NoteFile[]> => {
    const before = fileChanges
    const found = await scanNotes((folders) => files.list(source.uri, folders))
    return before === fileChanges ? found : look()
  }
  const run = look().then((found) => {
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
  const { shelf } = state
  const picked = await files?.pickFolder()
  if (!files || !picked) return
  if (state.library.folders.some((folder) => folder.uri === picked.uri)) {
    publish({ library: withFolderOn(state.library, picked.uri, shelf), openGroup: picked.uri })
    await scan(picked)
    return
  }
  const { held, leftOut, limit } = await files.keep([picked.uri])
  if (!held.includes(picked.uri)) {
    publish({ notice: leftOut > 0 ? noRoomNotice('Folder', limit) : notKeptNotice('Folder') })
    return
  }
  const source = { uri: picked.uri, name: picked.name || 'Folder' }
  publish({ library: withFolder(state.library, { ...source, shelves: [shelf], files: [] }), reading: [...state.reading, source.uri], openGroup: source.uri, notice: null })
  try {
    await scan(source)
  } finally {
    publish({ reading: state.reading.filter((uri) => uri !== source.uri) })
  }
})

/** The reader picks files, and those that are notes join the list. */
export const addNoteFiles = (): Promise<void> => adding('Files', async () => {
  const files = noteFiles()
  const { shelf } = state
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
    library: withFiles(state.library, notes.filter(({ uri }) => kept.has(uri)), shelf),
    notice: leftOut > 0 ? noRoomNotice(count(leftOut, 'file', 'files'), limit)
      : refused > 0 ? notKeptNotice(count(refused, 'file', 'files'))
      : other > 0 ? `${count(other, 'file', 'files')} not added: only .md and .txt files can be.`
      : null,
  })
})

/** The picked folder a new note goes into: the open one, or the only one. */
export const folderForNewNote = ({ library, openGroup }: NotesState): PickedSource | undefined => {
  const folders = library.folders.filter(({ shelves }) => shelves.includes('notes'))
  return folders.find(({ uri }) => uri === openGroup) ?? (openGroup === null && folders.length === 1 ? folders[0] : undefined)
}

/** Makes an empty note in the open folder and opens it; false when there is none. */
export async function createNote(): Promise<boolean> {
  const files = noteFiles()
  const folder = folderForNewNote(state)
  if (!files || !folder) {
    publish({ notice: 'Open one of your folders first. The new note goes into it.' })
    return false
  }
  try {
    // One of that name is there already: Android numbers the new one.
    const made = await files.create(folder.uri, null, 'New note.md', new Uint8Array())
    fileChanges += 1
    const grown = withNewNote(state.library, folder.uri, made)
    const note = noteGroups(grown, 'notes').flatMap(({ notes }) => notes).find(({ source, document }) => source === folder.uri && document === made.id)
    publish({ library: grown, openGroup: folder.uri, notice: null })
    if (!note) return false
    // An id is kept for a file that went, and this may be its name.
    setNotePlace(note.id, START_OF_NOTE)
    carets.delete(note.id)
    openNote(note.id)
    return true
  } catch (error) {
    reportActionFailure('New note not made', error)
    publish({ notice: `No new note: ${folder.name} takes no new files.` })
    return false
  }
}

/**
 * Whether the open note's file can be renamed: never in the Library, which
 * changes no file. Says why not where the reader could expect it: Android
 * gives a file picked by itself no other name.
 */
export function canRenameOpenNote(): boolean {
  const note = state.open && findNote(shownGroups(), state.open.id)?.note
  if (!note || state.open?.status !== 'ready' || state.shelf === 'library') return false
  if (note.document !== null) return true
  publish({ notice: `${note.name} was added by itself. Only notes in a folder you added can be renamed.` })
  return false
}

/** Gives the open note's file the name `title`, its ending kept. */
export async function renameOpenNote(title: string): Promise<void> {
  const files = noteFiles()
  const groups = shownGroups()
  const note = state.open && findNote(groups, state.open.id)?.note
  const held = keeper
  if (!files || !note || note.document === null || held?.address.id !== note.id) return
  const { source, document } = note
  const name = fileNameFor(note, title.trim())
  if (title.trim() === '' || name === note.name) return
  if (noteNamed(groups, note, name)) {
    publish({ notice: `Not renamed: there is a note called ${name} in this folder already.` })
    return
  }
  const run = held.move(async () => {
    let named = { id: document, name: note.name }
    const give = async (next: string) => {
      const from = named.id
      named = await files.rename(source, from, next)
      fileChanges += 1
      const { library: before } = state
      const after = withRenamed(before, source, from, named)
      publish({ library: after, notice: null })
      const listed = new Set(after.files.map(({ uri }) => uri))
      for (const { uri } of before.files) if (!listed.has(uri)) void files.release(uri)
    }
    if (name.toLowerCase() === note.name.toLowerCase()) {
      // To Android's storage the name is taken, by this very file.
      await give(fileNameFor(note, `${title.trim()}~`))
      await give(name).catch((error: unknown) => {
        reportActionFailure(`${named.name} not renamed`, error)
        publish({ notice: `Android refused the last step of the new name. The note is called ${named.name} now.` })
      })
    } else {
      await give(name)
    }
    return { ...held.address, document: named.id, name: named.name }
  }).catch((error: unknown) => {
    reportActionFailure(`${note.name} not renamed`, error)
    publish({ notice: `${note.name} could not be renamed. Its folder may not allow it.` })
  })
  until(note.id, run)
  await run
}

/** Takes a group off the list shown and gives the permissions back that the other does not need. The files stay where they are. */
export function removeNoteGroup(key: string): void {
  const { shelf } = state
  const left = withoutSources(state.library, key === SINGLE_FILES ? state.library.files.map(({ uri }) => uri) : [key], shelf)
  // Off both lists: nothing holds them now.
  const listed = new Set([...left.folders, ...left.files].map(({ uri }) => uri))
  const uris = [...state.library.folders, ...state.library.files].map(({ uri }) => uri).filter((uri) => !listed.has(uri))
  const kept = new Set(Object.values(left.ids))
  for (const id of places.keys()) if (!kept.has(id)) places.delete(id)
  store(PLACES_KEY, Object.fromEntries(places))
  publish({ library: left, openGroup: state.openGroup === key ? null : state.openGroup })
  // What is still on its way into them needs the permission.
  void Promise.all(leaving.values()).then(async () => {
    const files = noteFiles()
    if (!files) return
    // An edit that could not be saved has no note in the list to come back to.
    for (const draft of await files.drafts()) if (uris.includes(draftAddress(draft)?.source ?? '')) await rescueDraft(files, draft)
    for (const uri of uris) void files.release(uri)
  }).catch((error: unknown) => reportActionFailure('Unsaved changes not kept', error))
}

let tidied = false

/** What was picked is read again: called when Notes or the Library opens, and when the app comes back to it. */
export function refreshNotes(): void {
  for (const folder of state.library.folders) {
    scan(folder).catch((error: unknown) => reportActionFailure(`Folder ${folder.name} not read`, error))
  }
  if (tidied) return
  tidied = true
  void settleDrafts()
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

/** Saves the open note; null while its text is not read. */
let keeper: NoteKeeper | null = null
/** What is under way with a note's file: the edits of one that was left, a new name. A note is not read before that is through. */
const leaving = new Map<string, Promise<void>>()

function until(id: string, work: Promise<void>): void {
  const done = Promise.all([leaving.get(id), work]).then(() => {}).finally(() => { if (leaving.get(id) === done) leaving.delete(id) })
  leaving.set(id, done)
}

const addressOf = ({ id, source, document, name, folder }: NoteAddress): NoteAddress => ({ id, source, document, name, folder })

function keeperOptions(files: NoteFiles): KeeperOptions {
  return {
    files,
    keepOther: (address, bytes) => keepOther(files, address, bytes),
    onFailure: ({ name }, error) => {
      reportActionFailure(`${name} not saved`, error)
      publish({ notice: `${name} could not be saved into its file. Your changes are kept in the app, which tries again when you edit or open the note.` })
    },
  }
}

/** What another program wrote into an edited note's file, kept beside the note; in the app itself where its folder takes no new files, and for a file picked by itself, which has no folder. */
async function keepOther(files: NoteFiles, address: NoteAddress, bytes: Uint8Array): Promise<void> {
  const name = address.name.replace(/(\.[^.]*)?$/, ' (other version)$1')
  publish({ notice: `${address.name} was changed by another program while you edited it. Its version is kept as ${name}.` })
  if (address.document !== null) {
    try {
      const folder = await folderDocument(foldersOf(address), async (parent) => (await files.list(address.source, parent === null ? [] : [parent]))[0])
      if (folder === undefined) throw new Error('its folder is gone')
      await files.create(address.source, folder, name, bytes)
      const source = state.library.folders.find(({ uri }) => uri === address.source)
      if (source) void scan(source).catch(() => {})
      return
    } catch (error) {
      reportActionFailure(`${name} kept in the app instead of the folder`, error)
    }
  }
  await keepInApp(files, name, bytes)
}

async function keepInApp(files: NoteFiles, name: string, bytes: Uint8Array): Promise<void> {
  const own = await files.createOwn(name, bytes)
  // The list as it is by now.
  publish({ library: withFiles(state.library, [own], 'notes') })
}

/** The edits of a note whose file is gone, or can no longer be reached, become a note of the app's own. */
async function rescueDraft(files: NoteFiles, draft: StoredDraft): Promise<void> {
  const edited = draftedFile(draft)
  if (edited) {
    const { name } = edited.address
    await keepInApp(files, name, edited.bytes)
    publish({ notice: `${name} can no longer be read, so the version with your changes is kept in the app, among the single files.` })
  }
  await files.dropDraft(draft.key)
}

/** The drafts the app was closed with are finished: each note's edits go into its file. */
async function settleDrafts(): Promise<void> {
  const files = noteFiles()
  for (const draft of await files?.drafts() ?? []) {
    const address = draftAddress(draft)
    if (!files) return
    if (!address) {
      await files.dropDraft(draft.key)
      continue
    }
    // The open note takes its own up as it is read.
    if (state.open?.id === address.id || leaving.has(address.id)) continue
    until(address.id, settleDraft(files, address, draft))
  }
}

async function settleDraft(files: NoteFiles, address: NoteAddress, draft: StoredDraft): Promise<void> {
  const options = keeperOptions(files)
  try {
    const file = await files.read(address.source, address.document).catch(() => null)
    if (!file) return await rescueDraft(files, draft)
    const opened = await openDraft(address, draft, file, () => '', options)
    await opened?.keeper.finish(opened.text)
  } catch (error) {
    options.onFailure(address, error)
  }
}

/** Reads the open note from its file. `reopened` keeps what is shown until the file's text is known to differ. */
async function loadOpenNote(reopened: boolean): Promise<void> {
  const id = state.open?.id
  const listed = () => (id === undefined ? null : findNote(shownGroups(), id))
  let found = listed()
  const files = noteFiles()
  if (id === undefined || !found || !files) return
  loads += 1
  const ticket = loads
  let status: OpenNote['status'] = 'failed'
  try {
    await leaving.get(id)
    // It may have another name by now.
    found = listed() ?? found
    if (ticket !== loads) return
    // Edits not in the file yet go there, where another program's version is noticed.
    if (reopened && keeper?.isUnsaved()) return void keeper.save()
    const { source, document } = found.note
    let draft = reopened && keeper ? undefined : (await files.drafts()).find(({ key }) => key === id)
    const drafted = draft && draftAddress(draft)
    if (draft && drafted && (drafted.source !== source || drafted.document !== document)) {
      // For a file of another address: the app was closed in the middle of a
      // rename, or the number is from another list of notes. This note's own
      // edits would take its place.
      await settleDraft(files, drafted, draft)
      draft = undefined
    }
    const file = await files.read(source, document).catch(async (error: unknown) => {
      if (draft && ticket === loads) await rescueDraft(files, draft)
      throw error
    })
    // Its file was given another name meanwhile.
    if (ticket === loads && (leaving.has(id) || listed()?.note.document !== document)) return void await loadOpenNote(reopened)
    // Another note was opened, this one asked for again, or edited, while the file was read.
    if (ticket !== loads || (reopened && keeper && (keeper.isUnsaved() || keeper.version() === file.version))) return
    const address = addressOf(found.note)
    const options = keeperOptions(files)
    const taken = draft ? await openDraft(address, draft, file, readNoteText, options) : null
    if (ticket !== loads) return
    const opened = taken ?? openFile(address, file, readNoteText, options)
    if (keeper) void keeper.finish(text)
    keeper = opened.keeper
    text = opened.text
    status = 'ready'
    if (taken) void keeper.save()
    const line = linkedPlace === null ? null : resolveAnchorSourceLine(text, linkedPlace)
    linkedPlace = null
    if (line !== null) {
      setNotePlace(id, { line, into: 0 })
      carets.delete(id)
    }
  } catch (error) {
    if (ticket !== loads) return
    reportActionFailure(`${found.note.title} not opened`, error)
    // What is on screen is still what the file said; only a note with nothing to show has failed.
    if (reopened && state.open?.status === 'ready') return
  }
  window.clearTimeout(editedTimer)
  editedTimer = 0
  texts += 1
  const chapters = status === 'ready' ? listChapters(text) : []
  const key = `${id}:${texts}`
  publish({ open: { id, status, textKey: key, fileKey: key, chapters, chapter: chapterAt(chapters, notePlace(id).line) } })
}

let editedTimer = 0
/** How long after an edit the note's chapters are worked out again. */
const EDITED_REST_MS = 500

/** The open note's text is now `edited`, by the Editor. What is worked out from the text follows once the typing rests (`settleEdits`). */
export function editNote(edited: string): void {
  if (!keeper || edited === text) return
  text = edited
  keeper.changed()
  window.clearTimeout(editedTimer)
  editedTimer = window.setTimeout(settleEdits, EDITED_REST_MS)
}

/** Gives the edited text its key, and the note its chapters: when typing rests, and when the Editor is left. */
export function settleEdits(): void {
  if (editedTimer === 0) return
  window.clearTimeout(editedTimer)
  editedTimer = 0
  const { open } = state
  if (open?.status !== 'ready') return
  texts += 1
  const chapters = listChapters(text)
  publish({ open: { ...open, textKey: `${open.id}:${texts}`, chapters, chapter: chapterAt(chapters, notePlace(open.id).line) } })
}

/** The open note goes into its file now: the app is being left. */
export function saveOpenNote(): void {
  void keeper?.save()
}

/** The open note is left: what was edited goes into its file. */
function leaveText(): void {
  page?.rememberPlace()
  window.clearTimeout(editedTimer)
  editedTimer = 0
  if (keeper) until(keeper.address.id, keeper.finish(text))
  keeper = null
  text = ''
}

export function openNote(id: string): void {
  trail = []
  show(id, null)
}

function show(id: string, place: string | null): void {
  if (state.open?.id === id) return
  leaveText()
  linkedPlace = place
  publish({ open: unread(id) })
  void loadOpenNote(false)
}

/** A link in the open note is followed to the file `path` names beside it, and there to `place`. True when that file is the open note itself, whose Reader goes to the place. */
export function followNoteLink(path: string, place: string | null): boolean {
  const groups = shownGroups()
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
  if (from !== undefined && findNote(shownGroups(), from)) show(from, null)
  else closeNote()
}

/** Finds the address of a picture beside the note `id` (besideNote.ts), listing each folder once. */
export function notePictures(id: string): NoteSurroundings['imageSrc'] {
  const note = findNote(shownGroups(), id)?.note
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

/** Goes over to the other list, and to the note that was open there. */
export function showShelf(shelf: Shelf): void {
  if (shelf === state.shelf) return
  leaveText()
  trail = []
  loads += 1
  views[state.shelf] = { open: state.open && unread(state.open.id), openGroup: state.openGroup }
  const { open, openGroup } = views[shelf]
  // Its folder may have gone off the list meanwhile.
  const still = open && findNote(noteGroups(state.library, shelf), open.id) ? open : null
  publish({ shelf, open: still, openGroup, speedReading: false })
  if (still) void loadOpenNote(false)
}

export function closeNote(): void {
  leaveText()
  trail = []
  loads += 1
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
  /** Makes exactly what is on screen the note's place, moved there by the reader or not: for a look elsewhere that comes back to it. The Editor's alone. */
  keepView?: () => void
  /** Turns to the next page or the one before, page by page. The Reader's alone. */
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

export const setPaged = (paged: boolean): void => publish({ paged })

export function setPageEdges(pageEdges: PageEdges | null): void {
  const known = state.pageEdges
  if (known?.hasPrevious === pageEdges?.hasPrevious && known?.hasNext === pageEdges?.hasNext) return
  publish({ pageEdges })
}

export const setReaderFont = (change: Partial<ReaderFont>): void => publish({ font: { ...state.font, ...change } })

export const setEditorFont = (change: Partial<EditorFont>): void => publish({ editorFont: { ...state.editorFont, ...change } })
export const setKeyboardShown = (keyboardShown: boolean): void => publish({ keyboardShown })
export const setKeyboardShape = (change: Partial<KeyboardShape>): void => publish({ keyboardShape: { ...state.keyboardShape, ...change } })
export const setKeystrokeSounds = (keystrokeSounds: KeystrokeSoundPreferences): void => publish({ keystrokeSounds })
export const setSlantedLetters = (slantedLetters: boolean): void => publish({ slantedLetters })
export const setTapMarks = (change: Partial<TapMarkSettings>): void => publish({ tapMarks: { ...state.tapMarks, ...change } })
export const pickAccent = (letter: string, accent: string): void => {
  if (state.pickedAccents[letter] !== accent) publish({ pickedAccents: { ...state.pickedAccents, [letter]: accent } })
}
export const setKeyTouchShown = (keyTouchShown: boolean): void => publish({ keyTouchShown })
export const setKeystrokesMuted = (keystrokesMuted: boolean): void => publish({ keystrokesMuted })
export const setHaptics = (change: Partial<HapticSettings>): void => publish({ haptics: { ...state.haptics, ...change } })
