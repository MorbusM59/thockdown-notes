/**
 * THE LIBRARY FOLDER: the one folder of the reader's the app writes to. The
 * notes are BACKED UP there, at most once a day and only when something
 * changed, so that they outlive the app; an app without notes gets them back
 * from it. The copies themselves are the native side's (NoteBackups.java).
 * Notes the reader sends go there too (sentVersions.ts).
 */
import { useSyncExternalStore } from 'react'
import { reportActionFailure } from '@thockdown/interaction/actionFailures'
import { exportNoteText, imageExtensionFor, safeName } from '@thockdown/notes/images/imageFiles'
import { readStored, writeStored } from './storedText'
import { noteFiles, type NoteFiles, type PickedSource } from './noteFiles'
import { dayAndTime, fileNameOf, namesBesides, PICTURES_FOLDER } from './sentVersions'
import { backUpNotes, notesDatabase, restoreNotes, watchNotesDatabase } from './notesDatabase'

export interface LibraryFolder {
  folder: PickedSource | null
  /** When the last backup was made, in ms; null before the first. */
  backedUpAt: number | null
  /** Whether a note changed since. */
  changed: boolean
  /** Whether the last backup went wrong, until one goes well. */
  failed: boolean
  /** Whether the reader has tapped away what Notes says of that. */
  failureSeen: boolean
  working: 'backup' | 'export' | null
}

const WHEN = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
export const sayWhen = (ms: number): string => WHEN.format(ms)

const KEY = 'thockdown:library-folder'
const DAY_MS = 24 * 60 * 60 * 1000

function stored(): Pick<LibraryFolder, 'folder' | 'backedUpAt' | 'changed' | 'failed'> {
  let read: Record<string, unknown> = {}
  try {
    read = JSON.parse(readStored(KEY) ?? '{}') as Record<string, unknown>
  } catch { /* As if none were chosen. */ }
  const folder = read.folder as Partial<PickedSource> | null | undefined
  return {
    folder: typeof folder?.uri === 'string' && typeof folder.name === 'string' ? { uri: folder.uri, name: folder.name } : null,
    backedUpAt: typeof read.backedUpAt === 'number' ? read.backedUpAt : null,
    changed: read.changed !== false,
    failed: read.failed === true,
  }
}

let state: LibraryFolder = { ...stored(), failureSeen: false, working: null }
const listeners = new Set<() => void>()

function publish(change: Partial<LibraryFolder>): void {
  state = { ...state, ...change }
  const { folder, backedUpAt, changed, failed, working } = state
  try {
    // A backup under way is not one: closed in the middle of it, the app has it still to make.
    writeStored(KEY, JSON.stringify({ folder, backedUpAt, changed: changed || working === 'backup', failed }))
  } catch (error) {
    reportActionFailure('Library folder not saved', error)
  }
  for (const listener of listeners) listener()
}

export const readLibraryFolder = (): LibraryFolder => state
export const useLibraryFolder = (): LibraryFolder => useSyncExternalStore((listener) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}, readLibraryFolder)

/** Counts what `state.changed` tells of. */
let changes = 0
const noteChange = (): void => {
  changes += 1
  if (!state.changed) publish({ changed: true })
}

watchNotesDatabase({
  changing: noteChange,
  // Said again: a backup made meanwhile may be from before it.
  changed: () => {
    noteChange()
    backUpIfDue()
  },
})

/** Makes the day's backup, if it is due and there is something new to back up. */
export function backUpIfDue(): void {
  const { folder, backedUpAt, changed, working, failed } = state
  // One that failed is tried again when the app is next come back to (`retryBackup`), not with every edit.
  if (!folder || !changed || working || failed) return
  // A clock set back must not put it off.
  if (backedUpAt !== null && Math.abs(Date.now() - backedUpAt) < DAY_MS) return
  void backUpNow()
}

export function retryBackup(): void {
  // It is said to have failed until it has not.
  if (state.failed) void backUpNow()
  else backUpIfDue()
}

export const dismissBackupFailure = (): void => publish({ failureSeen: true })

/** The backup or export under way, or the last one. */
let underWay: Promise<unknown> = Promise.resolve()

/** Whether the folder has copies of another app's notes too; null when no backup was made. */
export function backUpNow(): Promise<boolean | null> {
  const { folder, working } = state
  if (!folder || working) return Promise.resolve(null)
  const backup = backUpTo(folder)
  underWay = backup
  return backup
}

async function backUpTo(folder: PickedSource): Promise<boolean | null> {
  // What changes from here on is not in it.
  publish({ working: 'backup', changed: false })
  try {
    const others = await backUpNotes(folder.uri)
    publish({ working: null, failed: false, failureSeen: false, backedUpAt: Date.now() })
    return others
  } catch (error) {
    reportActionFailure('Notes not backed up', error)
    publish({ working: null, failed: true, changed: true })
    return null
  }
}

/** Whether there is not one note, in the Trash or out of it. */
const hasNoNotes = async (): Promise<boolean> => (await notesDatabase.list('', false)).length === 0 && (await notesDatabase.list('', true)).length === 0

/** Makes `folder`, whose permission is kept, the library folder: its notes come back into an app without any, and those there are, are backed up. What to tell the reader. */
export function takeLibraryFolder(folder: PickedSource): Promise<string | null> {
  const taken = taking.then(() => take(folder))
  taking = taken.catch(() => {})
  return taken
}

/** One folder after the other, in the order they were chosen. */
let taking: Promise<unknown> = Promise.resolve()

async function take(folder: PickedSource): Promise<string | null> {
  const before = changes
  const restored = await hasNoNotes() ? await restoreNotes(folder.uri) : null
  // What is under way is of the folder before, and so is what it says when it is done.
  while (state.working) await underWay
  publish({ folder, backedUpAt: null, changed: true, failed: false })
  if (restored !== null) {
    // Nothing but what was written since is not in the backup.
    publish({ backedUpAt: Date.now(), changed: changes !== before })
    return `Your notes are back, as they were on ${sayWhen(restored)}.`
  }
  const others = await backUpNow()
  if (others === null) return 'The notes could not be backed up to this folder. Choose another one.'
  return others ? 'This folder has a backup of other notes as well. It is kept, but only an app without notes takes it back.' : null
}

/** Writes every note that is not in the Trash as a Markdown file into a new folder of the library folder; what to tell the reader. */
export function exportNotes(): Promise<string> {
  const { folder, working } = state
  const files = noteFiles()
  if (!folder || !files || working) return Promise.resolve('Choose a library folder first.')
  const done = exportTo(folder, files)
  underWay = done
  return done
}

async function exportTo(folder: PickedSource, files: NoteFiles): Promise<string> {
  publish({ working: 'export' })
  try {
    const notes = await notesDatabase.list('', false)
    if (notes.length === 0) return 'There are no notes to export.'
    const name = `Notes ${dayAndTime(new Date(), '')}`
    const into = await files.createFolder(folder.uri, null, name)
    const nextName = namesBesides([])
    const pictures = new Map<string, string>()
    const nextPicture = namesBesides([])
    let pictureFolder: string | null = null
    let count = 0
    for (const { id } of notes) {
      const note = await notesDatabase.readToWrite(id)
      if (!note) continue
      for (const [picture, { hash, mime }] of note.pictures) {
        if (pictures.has(picture)) continue
        const bytes = await notesDatabase.readPicture(hash)
        if (!bytes) continue
        const file = nextPicture(safeName(picture, 'Picture'), `.${imageExtensionFor(mime)}`)
        pictureFolder ??= await files.createFolder(folder.uri, into, PICTURES_FOLDER)
        await files.create(folder.uri, pictureFolder, file, bytes)
        pictures.set(picture, `${PICTURES_FOLDER}/${file}`)
      }
      const file = nextName(fileNameOf(note.text), '.md')
      await files.create(folder.uri, into, file, new TextEncoder().encode(exportNoteText(note.text, file, pictures)))
      count += 1
    }
    return `${count === 1 ? '1 note is' : `${count} notes are`} in the folder "${name}" now.`
  } catch (error) {
    reportActionFailure('Notes not exported', error)
    return 'Not all notes could be exported.'
  } finally {
    publish({ working: null })
  }
}
