/**
 * THE PHONE'S LIST OF NOTES: the folders and files the reader picked
 * (SOURCES), the note files found in them, and the id each file's note goes
 * by. Pure; noteStore.ts keeps it and fills it.
 *
 * A note is not its file: it goes by an ID of its own, so that what the app
 * keeps about it (where the reader is in it, and later more) does not hang on
 * an address. A file is one note however it is reached: a folder picked
 * together with its parent, or a file picked beside its folder, shows the
 * note once, under the first source that reaches it, folders before files.
 */
import { fileKeyOf } from './musicLibrary'
import { namesBeside } from '@thockdown/notes/reader/besideNote'
import type { FolderListing, NamedDocument, PickedSource } from './noteFiles'

/** A note file in a picked folder: its document id there, its file name, and the folders it is in below the picked one ("Travel/Norway", "" for none). */
export interface NoteFile {
  document: string
  name: string
  folder: string
}

/** The two lists a source can be on: Notes, which are written, and the Library, which is only read. */
export type Shelf = 'notes' | 'library'

/** A picked folder or file, with the lists it was picked for: at least one, and a file is the same note on both. */
export interface ShelvedSource extends PickedSource {
  shelves: readonly Shelf[]
}

export interface FolderSource extends ShelvedSource {
  files: NoteFile[]
}

export interface NoteLibrary {
  folders: FolderSource[]
  files: ShelvedSource[]
  /** The id of each file's note, by the file (`fileKeyOf`). */
  ids: Record<string, string>
  nextId: number
}

export const EMPTY_LIBRARY: NoteLibrary = { folders: [], files: [], ids: {}, nextId: 1 }

/** A note as the list shows it. */
export interface NoteEntry {
  id: string
  /** The file's name without its ending. */
  title: string
  /** The file's name. */
  name: string
  folder: string
  source: string
  /** Null for a file picked by itself. */
  document: string | null
}

export interface NoteGroup {
  /** The picked folder's address, or `SINGLE_FILES`. */
  key: string
  name: string
  notes: NoteEntry[]
}

/** The key of the group holding the files picked one by one. */
export const SINGLE_FILES = 'files'

const NOTE_ENDING = /\.(md|txt)$/i

/** The name of `note`'s file once its title is `title`: its ending stays. */
export const fileNameFor = (note: NoteEntry, title: string): string => `${title}${NOTE_ENDING.exec(note.name)?.[0] ?? ''}`

export const isNoteFileName = (name: string): boolean => NOTE_ENDING.test(name)

/** The document's address as Android writes it, which is what names its file. */
const documentKey = (tree: string, document: string) => fileKeyOf(`${tree}/document/${encodeURIComponent(document)}`)

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

const on = (shelf: Shelf) => ({ shelves }: ShelvedSource) => shelves.includes(shelf)
const withShelf = <T extends ShelvedSource>(source: T, shelf: Shelf): T => (on(shelf)(source) ? source : { ...source, shelves: [...source.shelves, shelf] })

/** The list on `shelf`, by picked folder in the order they were added, then the single files. */
export function noteGroups(library: NoteLibrary, shelf: Shelf): NoteGroup[] {
  const shown = new Set<string>()
  const entry = (key: string, note: Omit<NoteEntry, 'id' | 'title' | 'name'>, name: string): NoteEntry[] => {
    const id = library.ids[key]
    if (id === undefined || shown.has(key)) return []
    shown.add(key)
    return [{ ...note, id, name, title: name.replace(NOTE_ENDING, '') }]
  }
  const sorted = (notes: NoteEntry[]) => notes.sort((a, b) => byName.compare(a.folder, b.folder) || byName.compare(a.title, b.title))
  const groups: NoteGroup[] = library.folders.filter(on(shelf)).map((source) => ({
    key: source.uri,
    name: source.name,
    notes: sorted(source.files.flatMap((file) => entry(documentKey(source.uri, file.document), { folder: file.folder, source: source.uri, document: file.document }, file.name))),
  }))
  const single = sorted(library.files.filter(on(shelf)).flatMap((file) => entry(fileKeyOf(file.uri), { folder: '', source: file.uri, document: null }, file.name)))
  return single.length > 0 ? [...groups, { key: SINGLE_FILES, name: 'Single files', notes: single }] : groups
}

/** The library with an id for every file in it. An id is kept while its file is away: a file being synced is gone for a moment. */
function withIds(library: NoteLibrary): NoteLibrary {
  const keys = [
    ...library.folders.flatMap((source) => source.files.map((file) => documentKey(source.uri, file.document))),
    ...library.files.map((file) => fileKeyOf(file.uri)),
  ]
  const ids = { ...library.ids }
  let { nextId } = library
  for (const key of keys) {
    if (ids[key] !== undefined) continue
    ids[key] = `n${nextId}`
    nextId += 1
  }
  return { ...library, ids, nextId }
}

/** What a scan of the picked folder `source` found: added to the library, or in place of what the last scan found. */
export function withFolder(library: NoteLibrary, source: FolderSource): NoteLibrary {
  const known = library.folders.some((folder) => folder.uri === source.uri)
  return withIds({
    ...library,
    folders: known ? library.folders.map((folder) => (folder.uri === source.uri ? source : folder)) : [...library.folders, source],
  })
}

/** The library with the files `picked` for `shelf`. */
export function withFiles(library: NoteLibrary, picked: readonly PickedSource[], shelf: Shelf): NoteLibrary {
  const known = new Set(library.files.map((file) => file.uri))
  const wanted = new Set(picked.map((file) => file.uri))
  return withIds({
    ...library,
    files: [
      ...library.files.map((file) => (wanted.has(file.uri) ? withShelf(file, shelf) : file)),
      ...picked.filter((file) => !known.has(file.uri)).map(({ uri, name }) => ({ uri, name, shelves: [shelf] })),
    ],
  })
}

/** The library with its folder `uri` on `shelf` as well. */
export const withFolderOn = (library: NoteLibrary, uri: string, shelf: Shelf): NoteLibrary =>
  ({ ...library, folders: library.folders.map((folder) => (folder.uri === uri ? withShelf(folder, shelf) : folder)) })

/** The library with a note file just made at the top of the picked folder `source`. */
export function withNewNote(library: NoteLibrary, source: string, { id, name }: NamedDocument): NoteLibrary {
  return withIds({
    ...library,
    folders: library.folders.map((folder) => (folder.uri === source
      ? { ...folder, files: [...folder.files.filter(({ document }) => document !== id), { document: id, name, folder: '' }] }
      : folder)),
  })
}

/**
 * The library after the file `document` of the picked folder `source` was
 * renamed to `to`: the same note, wherever a picked folder reaches the file.
 * One picked by itself as well is off the list when its address changed,
 * since Android's permission was for the old one.
 */
export function withRenamed(library: NoteLibrary, source: string, document: string, to: NamedDocument): NoteLibrary {
  const from = documentKey(source, document)
  const key = documentKey(source, to.id)
  const { [from]: id, ...ids } = library.ids
  return withIds({
    ...library,
    ids: id === undefined ? library.ids : { ...ids, [key]: id },
    folders: library.folders.map((folder) => {
      const keyIn = (file: NoteFile) => documentKey(folder.uri, file.document)
      // Not there when a scan has met the new name already.
      const renamed = folder.files.find((file) => keyIn(file) === from)
      return renamed
        ? { ...folder, files: [...folder.files.filter((file) => keyIn(file) !== from && keyIn(file) !== key), { ...renamed, document: to.id, name: to.name }] }
        : folder
    }),
    files: library.files.flatMap((file) => (fileKeyOf(file.uri) !== from ? [file] : from === key ? [{ ...file, name: to.name }] : [])),
  })
}

/** The other note in `note`'s folder a file called `name` would clash with; capitals make no difference to Android's storage. */
export function noteNamed(groups: readonly NoteGroup[], note: NoteEntry, name: string): NoteEntry | undefined {
  const beside = groups.flatMap(({ notes }) => notes).filter((other) => other.id !== note.id && other.source === note.source && other.folder === note.folder)
  return sameName(beside, name, (other) => other.name)
}

/** The library with the sources `uris` off `shelf`: without those on no other, and without the ids only they held. */
export function withoutSources(library: NoteLibrary, uris: readonly string[], shelf: Shelf): NoteLibrary {
  const leaving = new Set(uris)
  const without = <T extends ShelvedSource>(sources: readonly T[]): T[] => sources
    .map((source) => (leaving.has(source.uri) ? { ...source, shelves: source.shelves.filter((held) => held !== shelf) } : source))
    .filter(({ shelves }) => shelves.length > 0)
  const left = { ...library, folders: without(library.folders), files: without(library.files) }
  const held = new Set([
    ...left.folders.flatMap((source) => source.files.map((file) => documentKey(source.uri, file.document))),
    ...left.files.map((file) => fileKeyOf(file.uri)),
  ])
  return { ...left, ids: Object.fromEntries(Object.entries(library.ids).filter(([key]) => held.has(key))) }
}

/** Where a note is in the list, with the notes before and after it in its group. */
export function findNote(groups: readonly NoteGroup[], id: string): { note: NoteEntry; group: NoteGroup; previous: NoteEntry | null; next: NoteEntry | null } | null {
  for (const group of groups) {
    const index = group.notes.findIndex((note) => note.id === id)
    if (index >= 0) return { note: group.notes[index], group, previous: group.notes[index - 1] ?? null, next: group.notes[index + 1] ?? null }
  }
  return null
}

/**
 * The note in the file `path` names beside `note` (besideNote.ts), or null
 * when the list has none there. A file picked by itself has nothing beside
 * it: Android gave access to that file alone.
 */
export function noteBeside(groups: readonly NoteGroup[], library: NoteLibrary, note: NoteEntry, path: string): NoteEntry | null {
  const names = note.document === null ? null : namesBeside(foldersOf(note), path)
  const files = library.folders.find((source) => source.uri === note.source)?.files
  if (!names || !files) return null
  const wanted = names.join('/')
  const pathOf = (file: NoteFile) => (file.folder ? `${file.folder}/${file.name}` : file.name)
  const found = sameName(files, wanted, pathOf)
  const id = found && library.ids[documentKey(note.source, found.document)]
  return id ? findNote(groups, id)?.note ?? null : null
}

/** The picture `path` names beside `note`: its document in the note's picked folder, or null. `list` is asked for one folder of the way after another. */
export async function pictureBeside(note: NoteEntry, path: string, list: (folder: string | null) => Promise<FolderListing>): Promise<string | null> {
  const names = note.document === null ? null : namesBeside(foldersOf(note), path)
  const picture = names?.pop()
  if (!names || picture === undefined) return null
  const folder = await folderDocument(names, list)
  return folder === undefined ? null : sameName((await list(folder)).files, picture, (entry) => entry.name)?.id ?? null
}

/** The document of the folder `names` lead to from the picked one, which is null itself; undefined when there is none. */
export async function folderDocument(names: readonly string[], list: (folder: string | null) => Promise<FolderListing>): Promise<string | null | undefined> {
  let folder: string | null = null
  for (const name of names) {
    const next: { id: string; name: string } | undefined = sameName((await list(folder)).folders, name, (entry) => entry.name)
    if (!next) return undefined
    folder = next.id
  }
  return folder
}

export const foldersOf = (note: Pick<NoteEntry, 'folder'>): string[] => (note.folder === '' ? [] : note.folder.split('/'))

/** The entry of that name, or else the one whose name differs in its capitals alone: a note written on Windows need not have them right. */
function sameName<T>(entries: readonly T[], name: string, nameOf: (entry: T) => string): T | undefined {
  const folded = name.normalize().toLowerCase()
  return entries.find((entry) => nameOf(entry) === name) ?? entries.find((entry) => nameOf(entry).normalize().toLowerCase() === folded)
}

/** Folders listed per call: each is a round trip to the folder's provider, which answers several at once. */
const LIST_BATCH = 8

/** Every note file below a picked folder. Hidden folders (`.git`, `.obsidian`) hold a program's files, not the reader's, and are passed over. */
export async function scanNotes(list: (folders: readonly string[]) => Promise<FolderListing[]>): Promise<NoteFile[]> {
  const files: NoteFile[] = []
  // The first call names no folder, which is the picked one itself.
  let pending: Array<{ id: string | null; path: string }> = [{ id: null, path: '' }]
  while (pending.length > 0) {
    const batch = pending.slice(0, LIST_BATCH)
    pending = pending.slice(LIST_BATCH)
    const listings = await list(batch.flatMap(({ id }) => (id === null ? [] : [id])))
    batch.forEach(({ path }, index) => {
      const listing = listings[index]
      for (const file of listing.files) if (isNoteFileName(file.name)) files.push({ document: file.id, name: file.name, folder: path })
      for (const folder of listing.folders) {
        if (!folder.name.startsWith('.')) pending.push({ id: folder.id, path: path ? `${path}/${folder.name}` : folder.name })
      }
    })
  }
  return files
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const listOf = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.filter(isRecord) : [])
const text = (value: unknown): value is string => typeof value === 'string'

/** A stored library, keeping whatever of it is sound. */
export function sanitizeLibrary(stored: unknown): NoteLibrary {
  if (!isRecord(stored)) return EMPTY_LIBRARY
  const source = ({ uri, name, shelves }: Record<string, unknown>): ShelvedSource[] => {
    const both: readonly Shelf[] = ['notes', 'library']
    const held = both.filter((shelf) => Array.isArray(shelves) && shelves.includes(shelf))
    // One picked before there was a Library is on both.
    return text(uri) && text(name) ? [{ uri, name, shelves: held.length > 0 ? held : both }] : []
  }
  const ids = Object.fromEntries(Object.entries(isRecord(stored.ids) ? stored.ids : {}).filter((entry): entry is [string, string] => text(entry[1]) && /^n\d+$/.test(entry[1])))
  return withIds({
    folders: listOf(stored.folders).flatMap((folder) => source(folder).map((picked) => ({
      ...picked,
      files: listOf(folder.files).flatMap(({ document, name, folder: path }) => (text(document) && text(name) && text(path) ? [{ document, name, folder: path }] : [])),
    }))),
    files: listOf(stored.files).flatMap(source),
    ids,
    // Past every id in use, so that a damaged count never gives one out twice.
    nextId: Object.values(ids).reduce((next, id) => Math.max(next, Number(id.slice(1)) + 1), typeof stored.nextId === 'number' && Number.isInteger(stored.nextId) ? Math.max(1, stored.nextId) : 1),
  })
}
