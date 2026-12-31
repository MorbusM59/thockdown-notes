/**
 * THE LIBRARY'S LIST: the folders and files the reader picked (SOURCES), the
 * note files found in them, and the id each file goes by. Pure; noteStore.ts
 * keeps it and fills it. The files of a note that was sent (sentVersions.ts)
 * are one DOCUMENT on the list, which opens its latest version.
 *
 * A file goes by an ID of its own, so that what the app keeps about it (where
 * the reader is in it) does not hang on an address. A file is one note however it is reached: a folder picked
 * together with its parent, or a file picked beside its folder, shows the
 * note once, under the first source that reaches it, folders before files.
 */
import { fileKeyOf } from './musicLibrary'
import { namesBeside } from '@thockdown/notes/reader/besideNote'
import type { FolderListing, PickedSource } from './noteFiles'
import { latestFirst, parseSentVersion, RECORDS_FOLDER, sentVersionOf, type SentRecord } from './sentVersions'

/** A note file in a picked folder: its document id there, its file name, and the folders it is in below the picked one ("Travel/Norway", "" for none). */
export interface NoteFile {
  document: string
  name: string
  folder: string
}

/** The two lists of the app: Notes, which are written and live in the database (notesDatabase.ts), and the Library, which is only read. */
export type Shelf = 'notes' | 'library'

export interface FolderSource extends PickedSource {
  files: NoteFile[]
  /** The records of the versions sent to it. */
  sent: SentRecord[]
}

export interface NoteLibrary {
  folders: FolderSource[]
  files: PickedSource[]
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
  /** The latest version of a note that was sent, whose file this is; null for any other file. */
  sent: SentRecord | null
}

/** The folders the list names under an entry: a document is not in a folder of its own to the reader, it is that folder. */
export const shownFolderOf = ({ folder, sent }: NoteEntry): string => (sent ? folder.split('/').slice(0, -1).join('/') : folder)

export interface NoteGroup {
  /** The picked folder's address, or `SINGLE_FILES`. */
  key: string
  name: string
  notes: NoteEntry[]
}

/** The key of the group holding the files picked one by one. */
export const SINGLE_FILES = 'files'

const NOTE_ENDING = /\.(md|txt)$/i

export const isNoteFileName = (name: string): boolean => NOTE_ENDING.test(name)

/** The document's address as Android writes it, which is what names its file. */
const documentKey = (tree: string, document: string) => fileKeyOf(`${tree}/document/${encodeURIComponent(document)}`)

const pathOf = (file: Pick<NoteFile, 'folder' | 'name'>) => (file.folder ? `${file.folder}/${file.name}` : file.name)
const versionPathOf = (record: SentRecord) => pathOf({ folder: record.folder, name: record.file })

/** Whether the text of a version is among the files of its picked folder: without it the record tells of nothing. */
export function hasVersion(source: FolderSource): (record: SentRecord) => boolean {
  const paths = new Set(source.files.map(pathOf))
  return (record) => paths.has(versionPathOf(record))
}

/** The versions of the document `entry`, the latest first; none for any other file. */
export function versionsOf({ folders }: NoteLibrary, { source: uri, sent }: Pick<NoteEntry, 'source' | 'sent'>): SentRecord[] {
  const source = sent && folders.find((folder) => folder.uri === uri)
  if (!source) return []
  return source.sent.filter((record) => record.folderDocument === sent.folderDocument && record.note === sent.note).filter(hasVersion(source)).sort(latestFirst)
}

/** The document `entry` as it was in one of its versions, or null when that is gone. */
export function entryOfVersion({ folders }: NoteLibrary, entry: NoteEntry, version: SentRecord): NoteEntry | null {
  const path = versionPathOf(version)
  const file = folders.find(({ uri }) => uri === entry.source)?.files.find((candidate) => pathOf(candidate) === path)
  return file ? { ...entry, ...file, title: version.title, sent: version } : null
}

/** What a picked folder has for the list, each with the key its id goes by: its files, those of a document as one. */
function listedIn(source: FolderSource): Array<{ key: string; file: NoteFile; sent: SentRecord | null }> {
  const latest = new Map<string, SentRecord>()
  const versions = new Set<string>()
  for (const record of source.sent.filter(hasVersion(source)).sort(latestFirst)) {
    versions.add(versionPathOf(record))
    // Named by its folder and its note, which stay as they are with every version.
    const key = `${documentKey(source.uri, record.folderDocument ?? '')}|${record.note}`
    if (!latest.has(key)) latest.set(key, record)
  }
  const byPath = new Map(source.files.map((file) => [pathOf(file), file]))
  return [
    ...source.files.filter((file) => !versions.has(pathOf(file))).map((file) => ({ key: documentKey(source.uri, file.document), file, sent: null })),
    ...[...latest].map(([key, sent]) => ({ key, file: byPath.get(versionPathOf(sent))!, sent })),
  ]
}

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/** The list, by picked folder in the order they were added, then the single files. */
export function noteGroups(library: NoteLibrary): NoteGroup[] {
  const shown = new Set<string>()
  const entry = (key: string, note: Omit<NoteEntry, 'id' | 'title'>): NoteEntry[] => {
    const id = library.ids[key]
    if (id === undefined || shown.has(key)) return []
    shown.add(key)
    return [{ ...note, id, title: note.sent?.title ?? note.name.replace(NOTE_ENDING, '') }]
  }
  const sorted = (notes: NoteEntry[]) => notes.sort((a, b) => byName.compare(shownFolderOf(a), shownFolderOf(b)) || byName.compare(a.title, b.title))
  const groups: NoteGroup[] = library.folders.map((source) => ({
    key: source.uri,
    name: source.name,
    notes: sorted(listedIn(source).flatMap(({ key, file, sent }) => entry(key, { ...file, source: source.uri, sent }))),
  }))
  const single = sorted(library.files.flatMap((file) => entry(fileKeyOf(file.uri), { name: file.name, folder: '', source: file.uri, document: null, sent: null })))
  return single.length > 0 ? [...groups, { key: SINGLE_FILES, name: 'Single files', notes: single }] : groups
}

/** The library with an id for every file in it. An id is kept while its file is away: a file being synced is gone for a moment. */
function withIds(library: NoteLibrary): NoteLibrary {
  const keys = [
    ...library.folders.flatMap((source) => listedIn(source).map(({ key }) => key)),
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

/** The library with the files `picked`. */
export function withFiles(library: NoteLibrary, picked: readonly PickedSource[]): NoteLibrary {
  const known = new Set(library.files.map((file) => file.uri))
  return withIds({ ...library, files: [...library.files, ...picked.filter((file) => !known.has(file.uri)).map(({ uri, name }) => ({ uri, name }))] })
}

/** The library without the sources `uris`, and without the ids only they held. */
export function withoutSources(library: NoteLibrary, uris: readonly string[]): NoteLibrary {
  const leaving = new Set(uris)
  const stays = ({ uri }: PickedSource) => !leaving.has(uri)
  const left = { ...library, folders: library.folders.filter(stays), files: library.files.filter(stays) }
  const held = new Set([
    ...left.folders.flatMap((source) => listedIn(source).map(({ key }) => key)),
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
  const found = sameName(files, wanted, pathOf)
  const id = found && library.ids[documentKey(note.source, found.document)]
  return id ? findNote(groups, id)?.note ?? null : null
}

/** The picture `path` names beside `note`: its document in the note's picked folder, or null. `list` is asked for one folder of the way after another. */
export const pictureBeside = async (note: NoteEntry, path: string, list: (folder: string | null) => Promise<FolderListing>): Promise<string | null> =>
  (note.document === null ? null : pictureAt(namesBeside(foldersOf(note), path), list))

/** The picture `names` lead to from the picked folder: its document, or null. */
export async function pictureAt(way: readonly string[] | null, list: (folder: string | null) => Promise<FolderListing>): Promise<string | null> {
  const names = way && [...way]
  const picture = names?.pop()
  if (!names || picture === undefined) return null
  const folder = await folderDocument(names, list)
  return folder === undefined ? null : sameName((await list(folder)).files, picture, (entry) => entry.name)?.id ?? null
}

/** The document of the folder `names` lead to from the picked one, which is null itself; undefined when there is none. */
async function folderDocument(names: readonly string[], list: (folder: string | null) => Promise<FolderListing>): Promise<string | null | undefined> {
  let folder: string | null = null
  for (const name of names) {
    const next: { id: string; name: string } | undefined = sameName((await list(folder)).folders, name, (entry) => entry.name)
    if (!next) return undefined
    folder = next.id
  }
  return folder
}

const foldersOf = (note: Pick<NoteEntry, 'folder'>): string[] => (note.folder === '' ? [] : note.folder.split('/'))

/** The entry of that name, or else the one whose name differs in its capitals alone: a note written on Windows need not have them right. */
function sameName<T>(entries: readonly T[], name: string, nameOf: (entry: T) => string): T | undefined {
  const folded = name.normalize().toLowerCase()
  return entries.find((entry) => nameOf(entry) === name) ?? entries.find((entry) => nameOf(entry).normalize().toLowerCase() === folded)
}

/** Folders listed per call: each is a round trip to the folder's provider, which answers several at once. */
const LIST_BATCH = 8

/**
 * Every note file below a picked folder, and the records of what was sent
 * there; those `known` are not read again, since none ever changes. Other
 * hidden folders (`.git`, `.obsidian`) hold a program's files, not the
 * reader's, and are passed over.
 */
export async function scanNotes(
  list: (folders: readonly string[]) => Promise<FolderListing[]>,
  read: (document: string) => Promise<Uint8Array>,
  known: readonly SentRecord[] = [],
): Promise<Pick<FolderSource, 'files' | 'sent'>> {
  const files: NoteFile[] = []
  const sent: SentRecord[] = []
  const knownRecords = new Map(known.map((record) => [record.record, record]))
  // The first call names no folder, which is the picked one itself. `recordsOf` is the document whose records a folder holds.
  let pending: Array<{ id: string | null; path: string; recordsOf?: string | null }> = [{ id: null, path: '' }]
  while (pending.length > 0) {
    const batch = pending.slice(0, LIST_BATCH)
    pending = pending.slice(LIST_BATCH)
    const listings = await list(batch.flatMap(({ id }) => (id === null ? [] : [id])))
    for (const [index, { id, path, recordsOf }] of batch.entries()) {
      const listing = listings[index]
      if (recordsOf !== undefined) {
        for (const file of listing.files.filter(({ name }) => name.endsWith('.json'))) {
          const version = knownRecords.get(file.id) ?? parseSentVersion(await read(file.id))
          if (version) sent.push({ ...version, record: file.id, folderDocument: recordsOf, folder: path })
        }
        continue
      }
      for (const file of listing.files) if (isNoteFileName(file.name)) files.push({ document: file.id, name: file.name, folder: path })
      for (const folder of listing.folders) {
        if (folder.name === RECORDS_FOLDER) pending.push({ id: folder.id, path, recordsOf: id })
        else if (!folder.name.startsWith('.')) pending.push({ id: folder.id, path: path ? `${path}/${folder.name}` : folder.name })
      }
    }
  }
  return { files, sent }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const listOf = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.filter(isRecord) : [])
const text = (value: unknown): value is string => typeof value === 'string'

/** A stored library, keeping whatever of it is sound. */
export function sanitizeLibrary(stored: unknown): NoteLibrary {
  if (!isRecord(stored)) return EMPTY_LIBRARY
  const source = ({ uri, name }: Record<string, unknown>): PickedSource[] => (text(uri) && text(name) ? [{ uri, name }] : [])
  const ids = Object.fromEntries(Object.entries(isRecord(stored.ids) ? stored.ids : {}).filter((entry): entry is [string, string] => text(entry[1]) && /^n\d+$/.test(entry[1])))
  return withIds({
    folders: listOf(stored.folders).flatMap((folder) => source(folder).map((picked) => ({
      ...picked,
      files: listOf(folder.files).flatMap(({ document, name, folder: path }) => (text(document) && text(name) && text(path) ? [{ document, name, folder: path }] : [])),
      sent: listOf(folder.sent).flatMap((stored) => {
        const version = sentVersionOf(stored)
        const { record, folderDocument, folder: path } = stored
        return version && text(record) && text(path) && (folderDocument === null || text(folderDocument)) ? [{ ...version, record, folderDocument, folder: path }] : []
      }),
    }))),
    files: listOf(stored.files).flatMap(source),
    ids,
    // Past every id in use, so that a damaged count never gives one out twice.
    nextId: Object.values(ids).reduce((next, id) => Math.max(next, Number(id.slice(1)) + 1), typeof stored.nextId === 'number' && Number.isInteger(stored.nextId) ? Math.max(1, stored.nextId) : 1),
  })
}
