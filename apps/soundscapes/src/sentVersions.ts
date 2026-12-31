/**
 * WHAT WAS SENT TO THE LIBRARY: a note sent is a DOCUMENT there, a folder with a
 * file for each VERSION sent, their pictures, and beside them a RECORD of each
 * version, a small file the app alone reads. The record names the note, so the
 * two find each other again on another phone and after a reinstall, and nothing
 * of it is in the reader's text:
 *
 *   Trip plan/
 *     Trip plan 2026-12-31 14.05.md
 *     Trip plan 2027-01-08 09.30.md
 *     pictures/
 *     .thockdown/                     a record per version, by the file's name
 *
 * Files are only ever added. The record goes first, the pictures next and the
 * text last, each there whole or not at all, so a version counts from the
 * moment its text is there, and one cut off before that leaves none.
 */
import { exportNoteText, imageExtensionFor, safeName } from '@thockdown/notes/images/imageFiles'
import { listTitleOf } from '@thockdown/notes/store/noteIndex'
import type { NoteFiles } from './noteFiles'
import type { NoteToWrite } from './notesDatabase'

export const RECORDS_FOLDER = '.thockdown'
export const PICTURES_FOLDER = 'pictures'
const RECORD_ENDING = '.json'

/** What a record says. */
export interface SentVersion {
  /** The note it was sent from. */
  note: string
  /** Counts the versions of the document, so that a clock set back does not make the last one an old one. */
  number: number
  /** In ms. */
  sentAt: number
  title: string
  /** The name of its file. */
  file: string
  /** Names the note's text as it was sent (NoteToWrite.hash). */
  text: string
  /** The pictures its text shows: each one's id in the note, its file in `pictures/`, and what names its bytes. */
  pictures: Array<{ id: string; file: string; hash: string }>
}

/** A record as a scan found it: its own document, and the document folder it is of (null for the picked folder itself), with the names leading there. */
export interface SentRecord extends SentVersion {
  record: string
  folderDocument: string | null
  folder: string
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

/** Null for what is no record of a version, or none this app understands. */
export function sentVersionOf(value: unknown): SentVersion | null {
  if (!isRecord(value)) return null
  const { note, number, sentAt, title, file, text, pictures } = value
  if (typeof note !== 'string' || typeof title !== 'string' || typeof file !== 'string' || typeof text !== 'string') return null
  if (typeof number !== 'number' || typeof sentAt !== 'number' || !Array.isArray(pictures)) return null
  return {
    note, number, sentAt, title, file, text,
    pictures: pictures.flatMap((picture: unknown) => {
      if (!isRecord(picture)) return []
      const { id, file: name, hash } = picture
      return typeof id === 'string' && typeof name === 'string' && typeof hash === 'string' ? [{ id, file: name, hash }] : []
    }),
  }
}

export function parseSentVersion(bytes: Uint8Array): SentVersion | null {
  try {
    return sentVersionOf(JSON.parse(new TextDecoder().decode(bytes)))
  } catch {
    return null
  }
}

/** The later version first. */
export const latestFirst = (a: SentVersion, b: SentVersion): number => b.number - a.number || b.sentAt - a.sentAt

/**
 * A file or folder name of a note's title. A document has it twice in the way
 * to its records, and Windows, where a library may be copied to, takes no way
 * of more than 260 characters; Android takes names of 255 bytes.
 */
export function fileNameOf(text: string): string {
  let name = listTitleOf(text).replace(/[\\/:*?"<>|\p{Cc}]/gu, ' ').replace(/^[. ]+/, '').slice(0, 50).replace(/[\uD800-\uDBFF]$/, '').trimEnd()
  while (new TextEncoder().encode(name).length > 200) name = [...name].slice(0, -1).join('')
  return safeName(name, 'Note')
}

const two = (value: number) => String(value).padStart(2, '0')
/** As file names have it, and sorted by name they are sorted by time. */
export const dayAndTime = (now: Date, between: string): string =>
  `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}${between}${two(now.getMinutes())}`

/** Gives out names that are not in `taken` yet, whatever their capitals: `base`, or else `base (2)`, and so on. */
export function namesBesides(taken: Iterable<string>): (base: string, ending: string) => string {
  const used = new Set([...taken].map((name) => name.toLowerCase()))
  return (base, ending) => {
    let name = `${base}${ending}`
    for (let number = 2; used.has(name.toLowerCase()); number += 1) name = `${base} (${number})${ending}`
    used.add(name.toLowerCase())
    return name
  }
}

export type SendingOutcome = 'unchanged' | { version: number }

/** Sends `note` to the picked folder `source`, where `records` were found: a new version of its document, or a new document. */
export async function sendNote({ files, source, records, isThere, id, note, readPicture, now }: {
  files: NoteFiles
  source: string
  records: readonly SentRecord[]
  /** Whether the text of a version is in the folder. */
  isThere: (record: SentRecord) => boolean
  id: string
  note: NoteToWrite
  readPicture: (hash: string) => Promise<Uint8Array | null>
  now: Date
}): Promise<SendingOutcome> {
  const ofNote = records.filter((record) => record.note === id).sort(latestFirst)
  const latest = ofNote.find(isThere)
  if (latest?.text === note.hash) return 'unchanged'

  const home = latest ?? ofNote[0]
  const beside = home ? records.filter(({ folderDocument }) => folderDocument === home.folderDocument) : []
  const title = fileNameOf(note.text)
  const document = home ? home.folderDocument : await files.createFolder(source, null, title)
  const [inDocument] = home ? await files.list(source, document === null ? [] : [document]) : [{ folders: [], files: [] }]
  const folderIn = async (name: string): Promise<string> => inDocument.folders.find((folder) => folder.name === name)?.id ?? files.createFolder(source, document, name)
  const recordsFolder = await folderIn(RECORDS_FOLDER)

  // A name a version had that never came about is not used again either: its record would count for the new file.
  const file = namesBesides([...inDocument.files.map(({ name }) => name), ...beside.map((record) => record.file)])(`${title} ${dayAndTime(now, '.')}`, '.md')

  const picturesFolder = note.pictures.size > 0 ? await folderIn(PICTURES_FOLDER) : null
  const [inPictures] = picturesFolder === null ? [{ files: [] }] : await files.list(source, [picturesFolder], true)
  const known = beside.flatMap(({ pictures }) => pictures)
  const present = new Set(inPictures.files.map(({ name }) => name))
  const newName = namesBesides([...present, ...known.map((picture) => picture.file)])
  const pictures: SentVersion['pictures'] = []
  const missing: typeof pictures = []
  for (const [pictureId, { hash, mime }] of note.pictures) {
    const same = [...known, ...pictures].find((picture) => picture.hash === hash && (present.has(picture.file) || pictures.includes(picture)))
    const picture = { id: pictureId, file: same?.file ?? newName(safeName(pictureId, 'Picture'), `.${imageExtensionFor(mime)}`), hash }
    pictures.push(picture)
    if (!same) missing.push(picture)
  }

  const number = (latest?.number ?? 0) + 1
  const version: SentVersion = { note: id, number, sentAt: now.getTime(), title: listTitleOf(note.text), file, text: note.hash, pictures }
  await files.create(source, recordsFolder, `${file}${RECORD_ENDING}`, new TextEncoder().encode(`${JSON.stringify(version, null, 2)}\n`))
  for (const picture of missing) {
    const bytes = await readPicture(picture.hash)
    if (!bytes) throw new Error(`the picture ${picture.id} is gone`)
    await files.create(source, picturesFolder, picture.file, bytes)
  }
  const pictureFiles = new Map(pictures.map((picture) => [picture.id, `${PICTURES_FOLDER}/${picture.file}`]))
  await files.create(source, document, file, new TextEncoder().encode(exportNoteText(note.text, file, pictureFiles)))
  return { version: number }
}
