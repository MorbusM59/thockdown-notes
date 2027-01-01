// verify: reads-temp (scripts/verify.mjs, "what a test reads from disk")
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseService } from './databaseService'
import { NoteLifecycleService } from '@thockdown/notes/store/noteLifecycleService'

// Regression coverage for a real crash report: "FOREIGN KEY constraint
// failed" thrown out of DatabaseService.addChapter, from inside
// NoteLifecycleService.createAutoTocChapter, for a parent note deleted in the
// meantime. The raw error came out of an IPC handler, and the chapter's note,
// created before it was linked, stayed behind as an orphan. These tests make
// each kind of chapter for a parent that doesn't exist, and assert both a
// clean, catchable error AND no orphaned note.
describe('NoteLifecycleService chapter-creation cleanup on a missing parent', () => {
  let dataRoot: string
  let db: DatabaseService
  let lifecycle: NoteLifecycleService

  beforeEach(async () => {
    dataRoot = mkdtempSync(path.join(tmpdir(), 'thockdown-chaptercreate-test-'))
    db = new DatabaseService(dataRoot)
    await db.initialize()
    lifecycle = new NoteLifecycleService(db)
  })

  afterEach(() => {
    db.close()
    rmSync(dataRoot, { recursive: true, force: true })
  })

  it('createChapterNote against a nonexistent parent throws cleanly and leaves no orphan note behind', async () => {
    const before = db.listNoteRecords().length
    await expect(lifecycle.createChapterNote('does-not-exist')).rejects.toThrow(/not found/)
    expect(db.listNoteRecords().length).toBe(before)
  })

  it('createAutoTocChapter against a nonexistent parent throws cleanly and leaves no orphan note behind', async () => {
    const before = db.listNoteRecords().length
    await expect(lifecycle.createAutoTocChapter('does-not-exist')).rejects.toThrow(/not found/)
    expect(db.listNoteRecords().length).toBe(before)
  })

  it('cloneNoteAsChapter against a nonexistent parent throws cleanly and leaves no orphan note behind', async () => {
    const source = await lifecycle.createNote({ initialText: '# Source\n\nBody.' })
    const before = db.listNoteRecords().length
    await expect(lifecycle.cloneNoteAsChapter('does-not-exist', source.id)).rejects.toThrow(/not found/)
    expect(db.listNoteRecords().length).toBe(before)
  })

  it('copies a note in as a chapter: headings under the chapter title, no note id used up', async () => {
    const parent = await lifecycle.createNote({ initialText: '# Parent' })
    const source = await lifecycle.createNote({ initialText: '# Source\n\nBody.\n\n## Part' })
    const { created } = await lifecycle.cloneNoteAsChapter(parent.id, source.id)
    expect(created.text).toBe('## Source\n\nBody.\n\n### Part')
    expect((await lifecycle.loadNote({ id: source.id })).text).toBe('# Source\n\nBody.\n\n## Part')
    const next = await lifecycle.createNote({ initialText: '# Next' })
    const idOf = (id: string) => db.listNoteRecords().find((record) => record.id === id)?.assignedId
    expect(idOf(created.id) ?? null).toBeNull()
    expect(Number(idOf(next.id)?.match(/\d+/)?.[0])).toBe(Number(idOf(source.id)?.match(/\d+/)?.[0]) + 1)
  })

  it('stores nothing of a change that fails on the way', async () => {
    const parent = await lifecycle.createNote({ initialText: '# Parent' })
    const before = db.listNoteRecords().length
    db.pinChapterAfterAutoToc = () => { throw new Error('cannot pin') }
    // The save itself stands: its open items are told of, not required.
    const reported = vi.spyOn(console, 'error').mockImplementation(() => {})
    await lifecycle.saveNote({ id: parent.id, text: '# Parent\n\n- [ ] one' })
    expect(reported).toHaveBeenCalled()
    reported.mockRestore()
    expect((await lifecycle.loadNote({ id: parent.id })).text).toBe('# Parent\n\n- [ ] one')
    expect(db.listNoteRecords().length).toBe(before)
  })
})
