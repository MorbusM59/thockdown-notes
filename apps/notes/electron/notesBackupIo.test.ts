// verify: reads-temp (scripts/verify.mjs, "what a test reads from disk")
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseService } from './databaseService'
import { NoteLifecycleService } from '@thockdown/notes/store/noteLifecycleService'
import { readBackup, writeBackup } from './notesBackupIo'

const GIF = Uint8Array.from([...'GIF89a'].map((c) => c.charCodeAt(0)).concat([3, 0, 2, 0, 0, 0, 0]))
const OTHER_GIF = Uint8Array.from([...GIF.slice(0, 10), 1, 1, 1])

describe('the Markdown backup', () => {
  const roots: string[] = []
  const temp = (name: string) => {
    const dir = mkdtempSync(path.join(tmpdir(), `thockdown-backup-${name}-`))
    roots.push(dir)
    return dir
  }
  const open = async () => {
    const db = new DatabaseService(temp('db'))
    await db.initialize()
    return { db, lifecycle: new NoteLifecycleService(db) }
  }
  const dbs: DatabaseService[] = []
  let source: Awaited<ReturnType<typeof open>>
  const byAssignedId = (db: DatabaseService, id: string) => db.listNoteRecords().find((record) => record.assignedId === id)!

  beforeEach(async () => {
    source = await open()
    dbs.push(source.db)
    const { db, lifecycle } = source
    expect(db.importImage({ bytes: GIF, origin: '/cat.gif', requestedId: '&CAT' })).toEqual({ ok: true, id: '&CAT' })
    db.setImageTags('&CAT', ['pets'])
    const book = await lifecycle.createNote({ initialText: '# Book\n\n![a cat](&CAT) see [other]($OTHER)' })
    db.setNoteAssignedId(book.id, 'BOOK')
    db.addTagToNote(book.id, 'writing', 0)
    db.addTagToNote(book.id, 'novel', 1)
    const chapter = await lifecycle.createChapterNote(book.id)
    db.upsertNoteContent({ id: chapter.id, title: 'One', text: '## One\n\nchapter text', createdAtMs: 1, updatedAtMs: 2 })
    db.setChapterId(book.id, chapter.id, 'ONE')
    const other = await lifecycle.createNote({ initialText: '# Other\n\nback to [book]($BOOK§ONE)' })
    db.setNoteAssignedId(other.id, 'OTHER')
    db.addTagToNote(other.id, 'archived', 0)
  })
  afterEach(() => {
    for (const db of dbs.splice(0)) db.close()
    for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true })
  })

  it('writes readable files and reads them back into the same structure', async () => {
    const backup = temp('out')
    await writeBackup(backup, source.db)
    const bookFile = path.join(backup, 'notes', 'writing', 'novel', '$BOOK', '$BOOK.md')
    expect(readFileSync(bookFile, 'utf8')).toContain('![a cat](../../../../images/pets/General/%26CAT.gif)')
    expect(readFileSync(path.join(backup, 'notes', 'writing', 'novel', '$BOOK', '§ONE.md'), 'utf8')).toContain('chapter text')
    expect(readFileSync(path.join(backup, 'notes', 'Archive', 'Uncategorized', 'General', '$OTHER.md'), 'utf8')).toContain('$BOOK§ONE')
    expect(readFileSync(path.join(backup, 'images', 'pets', 'General', '&CAT.gif'))).toEqual(Buffer.from(GIF))

    const target = await open()
    dbs.push(target.db)
    const result = await readBackup(path.join(backup, 'thockdown.json'), { mode: 'rename-incoming', openNoteIds: [] }, target.db, target.lifecycle)
    expect(result.errors).toEqual([])
    expect(result.importedImages).toBe(1)
    const book = byAssignedId(target.db, 'BOOK')
    expect(target.db.readStoredNoteContent(book.id)).toBe('# Book\n\n![a cat](&CAT) see [other]($OTHER)')
    expect(target.db.getNoteTags(book.id)).toEqual(['writing', 'novel'])
    const chapters = target.db.listChaptersForNote(book.id).filter((entry) => entry.chapterId === 'ONE')
    expect(chapters).toHaveLength(1)
    expect(target.db.readStoredNoteContent(chapters[0].chapterNoteId)).toBe('## One\n\nchapter text')
    expect(target.db.getNoteTags(byAssignedId(target.db, 'OTHER').id)).toEqual(['archived'])
    expect(target.db.imageTagNames('&CAT')).toEqual(['pets'])
    expect(byAssignedId(target.db, 'BOOK').createdAtMs).toBe(byAssignedId(source.db, 'BOOK').createdAtMs)

    // The same backup again: everything is already there.
    const again = await readBackup(path.join(backup, 'thockdown.json'), { mode: 'rename-incoming', openNoteIds: [] }, target.db, target.lifecycle)
    const manifest = JSON.parse(readFileSync(path.join(backup, 'thockdown.json'), 'utf8')) as { notes: unknown[] }
    expect(again).toMatchObject({ imported: 0, importedImages: 0, skipped: manifest.notes.length, renamedNotes: [], renamedImages: [] })
  })

  it('renames the existing side of a conflict when asked, and every reference to it', async () => {
    const backup = temp('out')
    await writeBackup(backup, source.db)
    const { db, lifecycle } = await open()
    dbs.push(db)
    // This database already has its own OTHER and &CAT, and a note using both.
    expect(db.importImage({ bytes: OTHER_GIF, origin: null, requestedId: '&CAT' })).toEqual({ ok: true, id: '&CAT' })
    const mine = await lifecycle.createNote({ initialText: '# Mine' })
    db.setNoteAssignedId(mine.id, 'OTHER')
    const linker = await lifecycle.createNote({ initialText: '![x](&CAT) [o]($OTHER)' })
    db.setNoteAssignedId(linker.id, 'LINKER')

    const result = await readBackup(path.join(backup, 'thockdown.json'), { mode: 'rename-existing', openNoteIds: [] }, db, lifecycle)
    expect(result.errors).toEqual([])
    expect(result.renamedNotes).toEqual([['OTHER', 'OTHER-OLD']])
    expect(result.renamedImages).toEqual([['&CAT', '&CAT-OLD']])
    expect(db.readStoredNoteContent(byAssignedId(db, 'OTHER-OLD').id)).toBe('# Mine')
    expect(db.readStoredNoteContent(byAssignedId(db, 'OTHER').id)).toBe('# Other\n\nback to [book]($BOOK§ONE)')
    expect(db.readStoredNoteContent(linker.id)).toBe('![x](&CAT-OLD) [o]($OTHER-OLD)')
    expect(db.readStoredNoteContent(byAssignedId(db, 'BOOK').id)).toBe('# Book\n\n![a cat](&CAT) see [other]($OTHER)')
    expect(db.resolveImages(['&CAT'])['&CAT']!.hash).not.toBe(db.resolveImages(['&CAT-OLD'])['&CAT-OLD']!.hash)
  })

  it('renames incoming ids by default, rewriting the incoming references', async () => {
    const backup = temp('out')
    await writeBackup(backup, source.db)
    const { db, lifecycle } = source
    db.upsertNoteContent({ ...byAssignedId(db, 'OTHER'), text: '# Other, edited', externalPath: null })

    const result = await readBackup(path.join(backup, 'thockdown.json'), { mode: 'rename-incoming', openNoteIds: [] }, db, lifecycle)
    expect(result.renamedNotes).toEqual([])
    expect(db.readStoredNoteContent(byAssignedId(db, 'OTHER-NEW').id)).toBe('# Other\n\nback to [book]($BOOK§ONE)')
    expect(db.readStoredNoteContent(byAssignedId(db, 'OTHER').id)).toBe('# Other, edited')
  })

  const read = async (into: { db: DatabaseService; lifecycle: NoteLifecycleService }, backup: string, mode: 'rename-incoming' | 'rename-existing' = 'rename-incoming') => (
    readBackup(path.join(backup, 'thockdown.json'), { mode, openNoteIds: [] }, into.db, into.lifecycle)
  )
  const target = async () => {
    const opened = await open()
    dbs.push(opened.db)
    return opened
  }

  it('keeps an archived chapter with its note, in its place, however often it is read back', async () => {
    const { db, lifecycle } = source
    const book = byAssignedId(db, 'BOOK')
    const second = await lifecycle.createChapterNote(book.id)
    db.upsertNoteContent({ id: second.id, title: 'Two', text: '## Two', createdAtMs: 1, updatedAtMs: 2 })
    db.setChapterId(book.id, second.id, 'TWO')
    const one = db.listChaptersForNote(book.id).find((entry) => entry.chapterId === 'ONE')!
    db.addTagToNote(one.chapterNoteId, 'archived', 0)
    db.detachChapter(book.id, one.chapterNoteId)
    const backup = temp('out')
    await writeBackup(backup, db)

    const into = await target()
    expect((await read(into, backup)).errors).toEqual([])
    const restored = byAssignedId(into.db, 'BOOK').id
    const ids = (entries: Array<{ chapterId: string | null }>) => entries.map((entry) => entry.chapterId).filter((id) => id === 'ONE' || id === 'TWO')
    expect(ids(into.db.listChaptersForNote(restored))).toEqual(['TWO'])
    expect(ids(into.db.listChaptersIncludingArchived(restored))).toEqual(['ONE', 'TWO'])
    const count = into.db.listNoteRecords().length
    await read(into, backup)
    expect(into.db.listNoteRecords()).toHaveLength(count)
  })

  it('tells an archived chapter from the live one that took its id, in either order', async () => {
    const { db, lifecycle } = source
    const add = async (parentId: string, text: string) => {
      const chapter = await lifecycle.createChapterNote(parentId)
      db.upsertNoteContent({ id: chapter.id, title: text, text: `## ${text}`, createdAtMs: 1, updatedAtMs: 2 })
      return chapter.id
    }
    const archive = (parentId: string, id: string) => {
      db.addTagToNote(id, 'archived', 0)
      db.detachChapter(parentId, id)
    }
    // Archived first, then live, both §1; and a live one before the archived one it shares its id with.
    const book = byAssignedId(db, 'BOOK').id
    archive(book, await add(book, 'Old'))
    await add(book, 'New')
    const other = byAssignedId(db, 'OTHER').id
    await add(other, 'First')
    const second = await add(other, 'Second')
    db.setChapterId(other, second, 'KEEP')
    archive(other, second)
    db.setChapterId(other, db.listChaptersForNote(other).find((entry) => db.readStoredNoteContent(entry.chapterNoteId) === '## First')!.chapterNoteId, 'KEEP')
    const shown = (from: DatabaseService, assignedId: string) => {
      const parent = byAssignedId(from, assignedId).id
      const live = new Set(from.listChaptersForNote(parent).map((entry) => entry.chapterNoteId))
      return from.listChaptersIncludingArchived(parent)
        .map((entry) => [entry.chapterId, from.readStoredNoteContent(entry.chapterNoteId), live.has(entry.chapterNoteId)])
        .filter(([, text]) => /^## (Old|New|One|First|Second)/.test(String(text)))
    }
    const backup = temp('out')
    await writeBackup(backup, db)

    const into = await target()
    for (let time = 0; time < 2; time += 1) {
      expect((await read(into, backup)).errors).toEqual([])
      for (const id of ['BOOK', 'OTHER']) expect(shown(into.db, id)).toEqual(shown(db, id))
    }
    expect(shown(db, 'OTHER')).toEqual([['KEEP', '## First', true], ['KEEP', '## Second', false]])
  })

  it('reads a chapter back once beside the one that has its id now, however often', async () => {
    const { db } = source
    const backup = temp('out')
    await writeBackup(backup, db)
    const into = await target()
    await read(into, backup)
    const book = byAssignedId(into.db, 'BOOK').id
    const one = into.db.listChaptersForNote(book).find((entry) => entry.chapterId === 'ONE')!
    into.db.upsertNoteContent({ id: one.chapterNoteId, title: 'One', text: '## One, rewritten', createdAtMs: 1, updatedAtMs: 3 })
    await read(into, backup)
    const count = into.db.listNoteRecords().length
    await read(into, backup)
    expect(into.db.listNoteRecords()).toHaveLength(count)
    expect(into.db.listChaptersForNote(book).map((entry) => entry.chapterId)).toEqual(expect.arrayContaining(['ONE', 'ONE-2']))
  })

  it('knows a chapter whose id was changed after the backup by its text', async () => {
    const { db } = source
    const backup = temp('out')
    await writeBackup(backup, db)
    const into = await target()
    await read(into, backup)
    const book = byAssignedId(into.db, 'BOOK').id
    const one = into.db.listChaptersForNote(book).find((entry) => entry.chapterId === 'ONE')!
    into.db.setChapterId(book, one.chapterNoteId, 'INTRO')
    const count = into.db.listNoteRecords().length
    await read(into, backup)
    expect(into.db.listNoteRecords()).toHaveLength(count)
    expect(into.db.listChaptersForNote(book).map((entry) => entry.chapterId)).not.toContain('ONE')
  })

  it('writes a note the reader froze, reads it back frozen, and goes on past one that is frozen here', async () => {
    const { db } = source
    const book = byAssignedId(db, 'BOOK').id
    const backup = temp('out')
    await writeBackup(backup, db)
    db.freezeNoteFamily(book)
    const frozen = temp('frozen')
    await writeBackup(frozen, db)

    const into = await target()
    expect((await read(into, frozen)).errors).toEqual([])
    expect(byAssignedId(into.db, 'BOOK').isTimeless).toBe(true)

    // The chapter differs here, and the frozen note can neither take it nor be renamed.
    const one = db.listChaptersForNote(book).find((entry) => entry.chapterId === 'ONE')!.chapterNoteId
    db.unfreezeNoteFamily(book)
    db.upsertNoteContent({ id: one, title: 'One', text: '## One, edited', createdAtMs: 1, updatedAtMs: 2 })
    db.freezeNoteFamily(book)
    db.upsertNoteContent({ ...byAssignedId(db, 'OTHER'), text: '# Other, edited', externalPath: null })
    const result = await read(source, backup)
    expect(result.errors).toHaveLength(1)
    expect(result.errors?.[0]).toContain('§ONE.md')
    expect(db.readStoredNoteContent(byAssignedId(db, 'OTHER-NEW').id)).toContain('back to')
  })

  it('leaves the numbers its own notes need alone, and drops the file tag of an external note', async () => {
    const { db } = source
    db.setNoteAssignedId(byAssignedId(db, 'OTHER').id, '$1')
    const backup = temp('out')
    await writeBackup(backup, db)
    const file = path.join(backup, 'thockdown.json')
    const manifest = JSON.parse(readFileSync(file, 'utf8')) as { notes: Array<{ id: string | null; tags: string[] }> }
    manifest.notes.sort((a) => (a.id === 'BOOK' ? -1 : 1))
    manifest.notes[0].id = null
    manifest.notes[0].tags = ['EXTERNAL', 'writing']
    writeFileSync(file, JSON.stringify(manifest))

    const into = await target()
    expect((await read(into, backup)).errors).toEqual([])
    expect(into.db.readStoredNoteContent(byAssignedId(into.db, '$1').id)).toContain('back to')
    const book = into.db.listNoteRecords().find((record) => record.title === 'Book')!
    expect(into.db.getNoteTags(book.id)).toEqual(['writing'])
    expect((await read(into, backup)).imported).toBe(0)
  })

  it("does not take a former name of an image already here", async () => {
    const backup = temp('out')
    await writeBackup(backup, source.db)
    const into = await target()
    into.db.importImage({ bytes: OTHER_GIF, origin: null, requestedId: '&CAT' })
    into.db.renameImage({ id: '&CAT', newId: '&DOG', openNoteIds: [] })
    await read(into, backup, 'rename-existing')
    const hashOf = (id: string) => into.db.resolveImages([id])[id]?.hash
    expect(hashOf('&CAT')).toBe(hashOf('&DOG'))
    expect(into.db.readStoredNoteContent(byAssignedId(into.db, 'BOOK').id)).toContain('![a cat](&CAT-NEW)')
  })
})
