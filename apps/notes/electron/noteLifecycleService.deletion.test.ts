// verify: reads-temp (scripts/verify.mjs, "what a test reads from disk")
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseService } from './databaseService'
import { NoteLifecycleService } from '@thockdown/notes/store/noteLifecycleService'

// A view of a note in the renderer can outlive the note: its last save may
// still be on its way when another view deletes it. The service announces
// the deletion so open views let go, and refuses a save of a note that no
// longer exists rather than writing a row back into being.
describe('NoteLifecycleService deletion', () => {
  let dataRoot: string
  let db: DatabaseService
  let lifecycle: NoteLifecycleService
  let deleted: string[]

  beforeEach(async () => {
    dataRoot = mkdtempSync(path.join(tmpdir(), 'thockdown-deletion-test-'))
    db = new DatabaseService(dataRoot)
    await db.initialize()
    deleted = []
    lifecycle = new NoteLifecycleService(db, { onNoteDeleted: (id) => deleted.push(id) })
  })

  afterEach(() => {
    db.close()
    rmSync(dataRoot, { recursive: true, force: true })
  })

  it('announces a deleted note and its chapters, once each, and nothing for a note that did not exist', async () => {
    const note = await lifecycle.createNote({ initialText: 'gone soon' })
    const chapterIds = db.listChaptersForNote(note.id).map((chapter) => chapter.chapterNoteId)
    await lifecycle.deleteNote({ id: note.id })
    await lifecycle.deleteNote({ id: note.id })
    await lifecycle.deleteNote({ id: 'never-existed' })
    expect([...deleted].sort()).toEqual([note.id, ...chapterIds].sort())
  })

  it.each([undefined, '/somewhere/file.md'])('takes a chapter in the trash along with its note, and announces it (external path: %s)', async (externalPath) => {
    const note = await lifecycle.createNote({ initialText: 'gone soon', externalPath })
    const chapter = await lifecycle.createChapterNote(note.id)
    await lifecycle.detachChapter(note.id, chapter.id)
    await lifecycle.deleteNote({ id: note.id })
    expect(db.getNoteRecord(chapter.id)).toBeNull()
    expect(deleted).toContain(chapter.id)
    expect(new Set(deleted).size).toBe(deleted.length)
  })

  it('announces an id it is asked to load and does not have, so a stale reference is let go of', async () => {
    await expect(lifecycle.loadNote({ id: 'never-existed' })).rejects.toThrow('does not exist')
    expect(deleted).toEqual(['never-existed'])
  })

  it('refuses a save that arrives after the note was deleted', async () => {
    const note = await lifecycle.createNote({ initialText: 'gone soon' })
    await lifecycle.deleteNote({ id: note.id })
    await expect(lifecycle.saveNote({ id: note.id, text: 'late typing' })).rejects.toThrow(/does not exist/)
    expect(db.getNoteRecord(note.id)).toBeFalsy()
  })
})
