import BetterSqlite3 from 'better-sqlite3'
import { describe, expect, it } from 'vitest'
import { NoteLifecycleService } from '@thockdown/notes/store/noteLifecycleService'
import { NoteStore } from '@thockdown/notes/store/noteStore'
import type { SqlDatabase } from '@thockdown/notes/store/sqlDatabase'
import { sqlOverCalls, statementsIn, type SqlValue } from '@thockdown/notes/store/sqlOverCalls'
import { notePlatform } from './notePlatform'

/** A store with the notes' tables alone, as an app without the desktop's has it. */
class Notes extends NoteStore {
  constructor(db: SqlDatabase) {
    super(notePlatform)
    this.db = db
    this.ensureNoteSchema()
    this.trackNoteChanges()
  }
}

/** The real SQLite, asked the way the phone's is. */
function called() {
  const real = new BetterSqlite3(':memory:')
  real.pragma('foreign_keys = ON')
  const calls: string[][] = []
  const db = sqlOverCalls((...requests) => {
    calls.push(requests.map(({ sql }) => sql))
    let answer: { columns: string[]; rows: SqlValue[][] } = { columns: [], rows: [] }
    for (const { sql, values = [] } of requests) {
      const statement = real.prepare(sql)
      // By place: SQLite numbers named values in the order they first appear.
      const names = [...new Set(sql.match(/@\w+/g) ?? [])].map((name) => name.slice(1))
      const given = names.length > 0 ? [Object.fromEntries(names.map((name, index) => [name, values[index]]))] : values
      if (!statement.reader) {
        statement.run(...given)
        answer = { columns: [], rows: [] }
      } else {
        answer = { columns: statement.columns().map(({ name }) => name), rows: statement.raw().all(...given) as SqlValue[][] }
      }
    }
    return answer
  })
  return { db, real, calls }
}

async function live(db: SqlDatabase) {
  const store = new Notes(db)
  const lifecycle = new NoteLifecycleService(store)
  const seen: unknown[] = []
  const names = new Map<string, string>()
  const note = async (name: string, text: string) => {
    const { id } = await lifecycle.createNote({ initialText: text, initialTags: ['b', 'a'] })
    names.set(id, name)
    return id
  }
  const one = await note('one', '# One\n\n- [ ] open\n\n![p](&1)')
  const two = await note('two', '# Two 漢🎉')
  await lifecycle.saveNote({ id: one, text: '# One\n\n- [x] open\n- [ ] more', cursorPos: 4 })
  await lifecycle.saveNoteSnapshot({ id: one, content: 'kept', isManual: true })
  await lifecycle.renameTag({ fromName: 'a', toName: 'c' })
  await lifecycle.addTagToNote({ id: two, tagName: 'deleted', position: 0 })
  await lifecycle.cloneNoteAsChapter(one, two)
  await expect(lifecycle.renameTag({ fromName: 'c', toName: 'deleted' })).rejects.toThrow()
  const png = new Uint8Array(24)
  png.set([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 5, 0, 0, 0, 7])
  seen.push(store.importImage({ bytes: png, origin: null }), store.renameImage({ id: '&1', newId: '&pic', openNoteIds: [] }), store.listImageReferences(one))
  seen.push(await lifecycle.getNoteUiState({ id: one }))
  const listing = await lifecycle.listNotes()
  await lifecycle.deleteNote({ id: two })
  const later = await lifecycle.listNotes({ since: listing.revision })
  seen.push(later.isWhole, later.deletedIds.map((id) => names.get(id)))
  for (const entry of listing.notes) seen.push([entry.title, entry.tags, entry.contentText.replaceAll(one, 'ONE').replaceAll(two, 'TWO'), entry.assignedId, entry.chapterId])
  seen.push((await lifecycle.listNoteSnapshots({ id: one })).map(({ isManual, wordCount }) => [isManual, wordCount]))
  // Notes of one millisecond have no order of their own.
  return seen.map((entry) => JSON.stringify(entry)).sort()
}

describe('the note store over a database asked by calls', () => {
  it('keeps notes as it does on the desktop\'s own', async () => {
    const real = new BetterSqlite3(':memory:')
    real.pragma('foreign_keys = ON')
    expect(await live(called().db)).toEqual(await live(real))
  })

  it('sends a transaction\'s writes together with the next question', () => {
    const { db, calls } = called()
    db.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)')
    calls.length = 0
    const insert = db.prepare('INSERT INTO t (v) VALUES (?)')
    const id = db.transaction(() => {
      insert.run('a')
      insert.run('b')
      return Number(insert.run('c').lastInsertRowid)
    })()
    expect(id).toBe(3)
    expect(calls.map((requests) => requests.length)).toEqual([5, 1])
  })

  it('asks little for a save', async () => {
    const { db, calls } = called()
    const lifecycle = new NoteLifecycleService(new Notes(db))
    const { id } = await lifecycle.createNote({ initialText: '# A' })
    calls.length = 0
    await lifecycle.saveNote({ id, text: '# A\n\nmore' })
    expect(calls.length).toBeLessThanOrEqual(8)
  })

  it('takes back a part that fails, and only that part', () => {
    const { db } = called()
    db.exec('CREATE TABLE t (v TEXT UNIQUE)')
    const insert = db.prepare('INSERT INTO t VALUES (@v)')
    db.transaction(() => {
      insert.run({ v: 'kept' })
      expect(() => db.transaction(() => { insert.run({ v: 'gone' }); insert.run({ v: 'kept' }) })()).toThrow(/UNIQUE/)
    })()
    expect(() => db.transaction(() => { insert.run({ v: 'gone' }); throw new Error('no') })()).toThrow('no')
    expect(db.prepare('SELECT v FROM t').all()).toEqual([{ v: 'kept' }])
  })

  it('says what a write did only until the next one', () => {
    const { db } = called()
    db.exec('CREATE TABLE t (v)')
    const insert = db.prepare('INSERT INTO t VALUES (?)')
    const first = insert.run(1)
    expect(first.changes).toBe(1)
    insert.run(2)
    expect(() => first.changes).toThrow('before the next')
  })

  it('takes a script apart, a trigger\'s body kept whole', () => {
    expect(statementsIn(`
      -- one; two
      CREATE TABLE a (b TEXT DEFAULT ';'); /* c; */
      CREATE TEMP TRIGGER t AFTER INSERT ON a BEGIN DELETE FROM a; SELECT 1; END;
      DROP TABLE a - 1`)).toEqual([
      "CREATE TABLE a (b TEXT DEFAULT ';')",
      'CREATE TEMP TRIGGER t AFTER INSERT ON a BEGIN DELETE FROM a; SELECT 1; END',
      'DROP TABLE a - 1',
    ])
  })
})
