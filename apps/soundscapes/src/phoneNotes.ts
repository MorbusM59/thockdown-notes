/**
 * The desktop's note rules on the phone's database (notesDatabase.ts), run in
 * its worker. Every question to the database waits for its answer, some 13 ms
 * each on Joe's phone, so what is asked often asks little: the list is
 * filtered from memory, and a save asks two things.
 */
import { sha256 } from '@noble/hashes/sha2'
import { bytesToHex } from '@noble/hashes/utils'
import { imageReferencesIn } from '@thockdown/notes/images/images'
import { NoteIndex } from '@thockdown/notes/store/noteIndex'
import { NoteLifecycleService } from '@thockdown/notes/store/noteLifecycleService'
import type { NotePlatform } from '@thockdown/notes/store/notePlatform'
import { NoteStore } from '@thockdown/notes/store/noteStore'
import type { UndoStepsChange } from '@thockdown/notes/store/undoSteps'
import type { SqlDatabase } from '@thockdown/notes/store/sqlDatabase'
import type { NotesDatabase, StoredPicture } from './notesDatabase'

const noFiles = () => { throw new Error('No note here is a file') }

const platform: NotePlatform = {
  sha256: (data) => bytesToHex(sha256(data)),
  utf8Length: (text) => new TextEncoder().encode(text).length,
  isSealed: () => false,
  files: { nameOf: noFiles, read: noFiles, save: noFiles },
}

const BUILD_KEY = 'phoneNotesBuild'

class PhoneNoteStore extends NoteStore {
  constructor(db: SqlDatabase, build: string) {
    super(platform)
    this.db = db
    // Looking whether every table is as this build has it asks some fifty questions: once for each build.
    if (!this.wasOpenedBy(build)) {
      this.ensureNoteSchema()
      this.setAppMeta(BUILD_KEY, build)
    }
    this.trackNoteChanges()
  }

  private wasOpenedBy(build: string): boolean {
    const isNew = this.requireDb().prepare("SELECT 1 FROM sqlite_master WHERE name = 'app_meta'").get() === undefined
    return !isNew && this.getAppMeta(BUILD_KEY) === build
  }
}

export function openNotes(db: SqlDatabase, build: string): NotesDatabase {
  const store = new PhoneNoteStore(db, build)
  const notes = new NoteLifecycleService(store)
  const index = new NoteIndex()
  let listed: number | undefined
  /** Whether a note may have changed since `listed`. */
  let changed = true
  /**
   * Notes whose last save failed. A save says what it changed in the undo steps
   * SINCE THE ONE BEFORE, and one asked for before that failure was known would
   * be added to steps it does not follow: undoing them puts text in wrong places.
   */
  const failed = new Set<string>()
  const save = (id: string, text: string, undo: UndoStepsChange | null): boolean => {
    const keepsNone = undo !== null && [undo.done, undo.undone].every((stack) => stack !== null && stack.from === stack.keptTo)
    const follows = !failed.has(id) || keepsNone
    failed.add(id)
    const stepsCount = notes.savePlainNote(id, text, follows ? undo : null)
    failed.delete(id)
    return stepsCount && follows
  }
  const changing = <T>(work: () => T): T => {
    changed = true
    return work()
  }
  const upToDate = (): NoteIndex => {
    if (!changed) return index
    const listing = store.readNoteListing(listed)
    if (listing.isWhole) index.clear()
    for (const id of listing.deletedIds) index.remove(id)
    for (const { record, text, tags, lastUndoStep } of listing.notes) {
      if (!record.chapterOnly) index.set({ id: record.id, text, tags, updatedAtMs: record.updatedAtMs, lastUndoStep })
    }
    listed = listing.revision
    changed = false
    return index
  }
  const picturesOf = (ids: readonly string[]): Map<string, StoredPicture> => new Map(Object.entries(store.resolveImages([...ids]))
    .flatMap(([id, found]) => (found ? [[id, { hash: found.hash, mime: found.mime, width: found.width, height: found.height }] as const] : [])))
  return {
    list: (query, inTrash) => upToDate().list(query, inTrash),
    read: (id) => store.readNoteWithUndoSteps(id),
    save: (id, text, undo) => changing(() => save(id, text, undo)),
    create: (texts) => changing(() => notes.createPlainNotes(texts)),
    setTrashed: (id, trashed) => changing(() => { if (trashed) store.addTagToNote(id, 'deleted', 0); else store.removeTagFromNote(id, 'deleted') }),
    restore: (id, text, over, undo) => changing(() => {
      if ((store.readNoteWithUndoSteps(id)?.text ?? null) !== over) return false
      store.transact(() => {
        if (over === null) {
          notes.recreatePlainNote(id, text)
          return
        }
        // Its steps were worked out from the stored ones, whatever became of a save before.
        notes.savePlainNote(id, text, undo)
        store.removeTagFromNote(id, 'deleted')
      })
      failed.delete(id)
      return true
    }),
    remove: (id) => changing(() => { store.deleteNote(id) }),
    readToWrite: (id) => {
      const text = upToDate().get(id)?.text
      return text === undefined ? null : { text, hash: platform.sha256(text), pictures: picturesOf(imageReferencesIn(text)) }
    },
    statesOf: (ids) => new Map(ids.flatMap((id) => {
      const note = upToDate().get(id)
      return note ? [[id, { hash: platform.sha256(note.text), inTrash: note.tags.includes('deleted') }] as const] : []
    })),
    storePictures: (pictures) => pictures.map((bytes) => {
      const stored = store.importImage({ bytes, origin: null })
      return stored.ok ? stored.id : null
    }),
    picturesOf,
    readPicture: (hash) => {
      const data = store.readImageBlob(hash)?.data
      return data ? new Uint8Array(data) : null
    },
  }
}
