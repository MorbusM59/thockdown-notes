// verify: reads-temp (scripts/verify.mjs, "what a test reads from disk")
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'
import { mergeNoteListing } from '../src/shared/noteContentStore'
import { contentKeyMatcher } from '@thockdown/notes/store/snapshotFacts'
import type { NoteSummary } from '@thockdown/notes/store/noteLifecycle'
import { DatabaseService } from './databaseService'
import { NoteLifecycleService } from '@thockdown/notes/store/noteLifecycleService'

describe('what is read of the notes, and what is stored', () => {
  let dataRoot: string
  let db: DatabaseService
  let lifecycle: NoteLifecycleService

  const launch = async () => {
    db = new DatabaseService(dataRoot)
    await db.initialize()
    lifecycle = new NoteLifecycleService(db)
  }
  const raw = <T>(work: (file: Database.Database) => T): T => {
    const file = new Database(path.join(dataRoot, 'thockdown-notes.db'))
    try { return work(file) } finally { file.close() }
  }

  beforeEach(async () => {
    dataRoot = mkdtempSync(path.join(tmpdir(), 'thockdown-listing-test-'))
    await launch()
  })

  afterEach(() => {
    db.close()
    rmSync(dataRoot, { recursive: true, force: true })
  })

  it('lists only what changed since an earlier listing', async () => {
    const [a, b, c] = [await lifecycle.createNote({ initialText: '# A' }), await lifecycle.createNote({ initialText: '# B' }), await lifecycle.createNote({ initialText: '# C' })]
    const chapter = await lifecycle.createChapterNote(c.id)
    let since = (await lifecycle.listNotes()).revision
    const changed = async () => {
      const listing = await lifecycle.listNotes({ since })
      since = listing.revision
      expect(listing.isWhole).toBe(false)
      return { ids: listing.notes.map((note) => note.id).sort(), deleted: listing.deletedIds }
    }
    expect(await changed()).toEqual({ ids: [], deleted: [] })

    await lifecycle.saveNote({ id: a.id, text: '# A changed' })
    expect(await changed()).toEqual({ ids: [a.id], deleted: [] })
    await lifecycle.saveNoteUiState({ id: a.id, payload: { cursorPos: 3 } })
    expect((await changed()).ids).toEqual([])
    await lifecycle.addTagToNote({ id: a.id, tagName: 'red', position: 0 })
    await lifecycle.addTagToNote({ id: b.id, tagName: 'red', position: 0 })
    expect((await changed()).ids).toEqual([a.id, b.id].sort())
    await lifecycle.renameTag({ fromName: 'red', toName: 'blue' })
    expect((await changed()).ids).toEqual([a.id, b.id].sort())
    db.setChapterId(c.id, chapter.id, 'INTRO')
    expect((await changed()).ids).toEqual([chapter.id])
    await lifecycle.deleteNote({ id: c.id })
    const afterDeletion = await changed()
    expect(afterDeletion.ids).toEqual([])
    expect(afterDeletion.deleted).toContain(c.id)
    expect(afterDeletion.deleted).toContain(chapter.id)
  })

  it('lists everything for a revision from an earlier run', async () => {
    const { revision } = await lifecycle.listNotes()
    db.close()
    await new Promise((resolve) => setTimeout(resolve, 2))
    await launch()
    expect((await lifecycle.listNotes({ since: revision })).isWhole).toBe(true)
  })

  // The property: however many listings a window merges, it holds what a whole one says.
  it('keeps a merged list equal to a whole listing through a random run of changes', async () => {
    let seed = 7
    const random = (below: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % below }
    let listing = await lifecycle.listNotes()
    let merged: NoteSummary[] = mergeNoteListing([], listing)
    for (let step = 0; step < 60; step += 1) {
      const roots = db.listNoteRecords().filter((record) => !record.chapterOnly)
      const note = roots[random(roots.length)]
      const kind = random(6)
      if (kind === 0 || !note) await lifecycle.createNote({ initialText: `# Note ${step}` })
      else if (kind === 1) await lifecycle.saveNote({ id: note.id, text: `# Saved ${step}\n\n- [ ] item` })
      else if (kind === 2) await lifecycle.addTagToNote({ id: note.id, tagName: `tag${random(4)}`, position: 0 })
      else if (kind === 3) await lifecycle.createChapterNote(note.id)
      else if (kind === 4) await lifecycle.renameTag({ fromName: `tag${random(4)}`, toName: `tag${random(4)}` })
      else await lifecycle.deleteNote({ id: note.id })
      if (random(3) === 0) continue
      listing = await lifecycle.listNotes({ since: listing.revision })
      merged = mergeNoteListing(merged, listing)
      const byId = (notes: readonly NoteSummary[]) => new Map(notes.map((entry) => [entry.id, entry]))
      expect(byId(merged)).toEqual(byId((await lifecycle.listNotes()).notes))
      expect(merged.map((entry) => entry.updatedAtMs)).toEqual([...merged.map((entry) => entry.updatedAtMs)].sort((x, y) => y - x))
    }
  })

  it('keeps the list and the summaries that did not change', async () => {
    const a = await lifecycle.createNote({ initialText: '# A' })
    await lifecycle.createNote({ initialText: '# B' })
    const first = await lifecycle.listNotes()
    const merged = mergeNoteListing([], first)
    expect(mergeNoteListing(merged, await lifecycle.listNotes())).toBe(merged)
    expect(mergeNoteListing(merged, await lifecycle.listNotes({ since: first.revision }))).toBe(merged)
    await lifecycle.saveNote({ id: a.id, text: '# A changed' })
    const next = mergeNoteListing(merged, await lifecycle.listNotes({ since: first.revision }))
    for (const note of merged) if (note.id !== a.id) expect(next).toContain(note)
  })

  it('keeps a stored position the payload does not name, and clears one it names as null', async () => {
    const { id } = await lifecycle.createNote({ initialText: '# A' })
    await lifecycle.saveNoteUiState({ id, payload: { cursorPos: 12, anchorBlockIndex: 4 } })
    await lifecycle.saveNoteUiState({ id, payload: { anchorBlockIndex: 5 } })
    expect(await lifecycle.getNoteUiState({ id })).toMatchObject({ cursorPos: 12, anchorBlockIndex: 5 })
    await lifecycle.saveNoteUiState({ id, payload: { cursorPos: null } })
    expect(await lifecycle.getNoteUiState({ id })).toMatchObject({ cursorPos: null, anchorBlockIndex: 5 })
  })

  it('tells a snapshot by its key, one stored before keys were included', async () => {
    const { id } = await lifecycle.createNote({ initialText: '# A' })
    db.saveNoteSnapshot(id, '# A\n\ntwo words', true)
    db.saveNoteSnapshot(id, '# A\n\nthree more words', true)
    const listed = await lifecycle.listNoteSnapshots({ id })
    db.close()
    raw((file) => file.prepare('UPDATE note_snapshots SET contentKey = NULL, wordCount = NULL').run())
    await launch()
    expect(await lifecycle.listNoteSnapshots({ id })).toEqual(listed)
    const live = contentKeyMatcher('# A  \r\n\r\ntwo words')
    expect(listed.map((entry) => live.matches(entry.contentKey))).toEqual([false, true])
    expect(await lifecycle.readNoteSnapshot({ snapshotId: listed[1].id })).toBe('# A\n\ntwo words')
    await lifecycle.deleteNoteSnapshots({ snapshotIds: listed.map((entry) => entry.id) })
    expect(await lifecycle.listNoteSnapshots({ id })).toEqual([])
    expect(await lifecycle.readNoteSnapshot({ snapshotId: listed[0].id })).toBeNull()
  })

  it('gives a branch the tags of its note, in their order', async () => {
    const { id } = await lifecycle.createNote({ initialText: '# A' })
    for (const [position, tagName] of ['one', 'two', 'three'].entries()) await lifecycle.addTagToNote({ id, tagName, position })
    const snapshotId = db.saveNoteSnapshot(id, '# A old', true)
    expect((await lifecycle.branchNoteFromSnapshot({ sourceNoteId: id, snapshotId })).tags).toEqual(['one', 'two', 'three'])
  })

  it('moves the block maps of an older database out of the notes', async () => {
    const { id } = await lifecycle.createNote({ initialText: '# A' })
    db.close()
    raw((file) => {
      file.exec('ALTER TABLE notes ADD COLUMN previewBlockCache TEXT; DROP TABLE note_block_maps;')
      file.prepare('UPDATE notes SET previewBlockCache = ? WHERE id = ?').run('{"v":1}', id)
    })
    await launch()
    expect(db.getNoteUiState(id)?.previewBlockCache).toBe('{"v":1}')
    db.close()
    expect(raw((file) => (file.pragma('table_info(notes)') as Array<{ name: string }>).map((column) => column.name))).not.toContain('previewBlockCache')
    await launch()
  })
})
