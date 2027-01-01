// verify: reads-temp
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import BetterSqlite3 from 'better-sqlite3'
import { afterEach, describe, expect, it } from 'vitest'
import { sqlOverCalls, type SqlRequest, type SqlValue } from '@thockdown/notes/store/sqlOverCalls'
import { openNotes } from './phoneNotes'

const opened: Array<() => void> = []
afterEach(() => { for (const close of opened.splice(0)) close() })

function folder(): string {
  const made = mkdtempSync(path.join(tmpdir(), 'phone-notes-'))
  opened.push(() => rmSync(made, { recursive: true, force: true }))
  return made
}

/** The app started on the database in `file`, asked as Android's is; `calls` counts what it was asked. */
function start(file: string, build = 'one') {
  const real = new BetterSqlite3(file)
  opened.unshift(() => real.close())
  real.pragma('journal_mode = WAL')
  real.pragma('foreign_keys = ON')
  const asked = { calls: 0, failOn: '' }
  const call = (...requests: SqlRequest[]) => {
    asked.calls += 1
    let answer: { columns: string[]; rows: SqlValue[][] } = { columns: [], rows: [] }
    for (const { sql, values = [] } of requests) {
      if (asked.failOn && sql.includes(asked.failOn)) throw new Error('cut off')
      const statement = real.prepare(sql)
      const names = [...new Set(sql.match(/@\w+/g) ?? [])].map((name) => name.slice(1))
      const given = names.length > 0 ? [Object.fromEntries(names.map((name, index) => [name, values[index]]))] : values
      if (statement.reader) answer = { columns: statement.columns().map(({ name }) => name), rows: statement.raw().all(...given) as SqlValue[][] }
      else statement.run(...given)
    }
    return answer
  }
  const notes = openNotes(sqlOverCalls(call), build)
  return { notes, asked, close: () => real.close() }
}

const step = (name: string) => ({ from: 0, keptTo: 0, steps: [name] })

describe('the phone\'s notes', () => {
  it('are there after a restart, with their undo steps', () => {
    const file = path.join(folder(), 'notes.db')
    const first = start(file)
    const [id] = first.notes.create(['# One\ntext'])
    first.notes.save(id, '# One\nmore', { done: step('a'), undone: null })
    first.notes.save(id, '# One\neven more', { done: { from: 0, keptTo: 1, steps: ['b', 'c'] }, undone: null })
    first.notes.save(id, '# One\nmore', { done: { from: 0, keptTo: 2, steps: [] }, undone: step('d') })
    first.close()
    const second = start(file, 'two')
    expect(second.notes.list('', false)).toMatchObject([{ id, title: 'One' }])
    expect(second.notes.read(id)).toEqual({ text: '# One\nmore', steps: { done: { from: 0, steps: ['a', 'b'] }, undone: { from: 0, steps: ['d'] } } })
    expect(second.notes.read('gone')).toBeNull()
  })

  it('are saved whole or not at all', () => {
    const { notes, asked } = start(':memory:')
    const [id] = notes.create(['before'])
    notes.save(id, 'then', { done: step('a'), undone: null })
    asked.failOn = 'UPDATE notes SET undoChecksum'
    expect(() => notes.save(id, 'after', { done: step('b'), undone: null })).toThrow('cut off')
    asked.failOn = ''
    expect(notes.read(id)).toEqual({ text: 'then', steps: { done: { from: 0, steps: ['a'] }, undone: { from: 0, steps: [] } } })
    expect(() => notes.save('gone', 'text', null)).toThrow('does not exist')
  })

  it('have no undo steps for a text stored without them', () => {
    const { notes } = start(':memory:')
    const [id] = notes.create(['a'])
    notes.save(id, 'b', { done: step('a'), undone: step('x') })
    notes.save(id, 'c', null)
    const none = { done: { from: 0, steps: [] }, undone: { from: 0, steps: [] } }
    expect(notes.read(id)).toEqual({ text: 'c', steps: none })
    expect(notes.save(id, 'd', { done: step('b'), undone: null })).toBe(true)
    expect(notes.read(id)?.steps).toEqual({ ...none, done: { from: 0, steps: ['b'] } })
    expect(notes.save(id, 'e 漢', { done: { from: 0, keptTo: 1, steps: ['c'] }, undone: null })).toBe(false)
    expect(notes.read(id)?.steps).toEqual(none)
  })

  it('add no steps to those of an equal text from before', () => {
    const { notes } = start(':memory:')
    const [id] = notes.create([''])
    notes.save(id, 'a', { done: { from: 0, keptTo: 0, steps: ['x', 'y'] }, undone: null })
    // Back to the same text by another way, whose steps are not told.
    notes.save(id, 'a', null)
    notes.save(id, 'ab', { done: { from: 0, keptTo: 2, steps: ['z'] }, undone: null })
    expect(notes.read(id)?.steps.done.steps).toEqual(['z'])
  })

  it('say what was last written in them, as long as their undo steps are of the text they have', () => {
    const file = path.join(folder(), 'notes.db')
    const { notes, close } = start(file)
    const [id] = notes.create(['# One\n\nFirst one. And then'])
    const lastChange = (of = notes) => of.list('', false)[0].lastChange
    expect(lastChange()).toBe('And then')
    notes.save(id, '# One\n\nFirst two. And then', { done: step(JSON.stringify({ changes: [13, [3], 10] })), undone: null })
    expect(lastChange()).toBe('First two')
    close()
    const again = start(file).notes
    expect(lastChange(again)).toBe('First two')
    again.save(id, '# One\n\nFirst two. And then', null)
    expect(lastChange(again)).toBe('And then')
    // A step nobody can read keeps no list away.
    again.save(id, 'Whole', { done: step('cut o'), undone: null })
    expect(lastChange(again)).toBe('Whole')
  })

  it('go to the trash and back, and for good', () => {
    const { notes } = start(':memory:')
    const [a, b] = notes.create(['a', 'b'])
    notes.setTrashed(a, true)
    expect(notes.list('', false).map(({ id }) => id)).toEqual([b])
    expect(notes.list('', true).map(({ id }) => id)).toEqual([a])
    notes.setTrashed(a, false)
    expect(notes.list('', false).map(({ id }) => id)).toEqual([b, a])
    notes.save(a, 'a', { done: step('x'), undone: null })
    notes.remove(a)
    expect(notes.list('', false).map(({ id }) => id)).toEqual([b])
    expect(notes.read(a)).toBeNull()
  })

  it('are listed as a fresh look at the database has them, whatever was done, refused or not', () => {
    for (let seed = 1; seed <= 20; seed += 1) {
      let random = seed * 7919
      const below = (limit: number) => { random = (random * 48271) % 2147483647; return random % limit }
      const file = path.join(folder(), 'notes.db')
      const { notes, asked, close } = start(file)
      let ids = notes.create(['# red one', 'blue\nred', 'three'])
      for (let act = 0; act < 40; act += 1) {
        const id = ids[below(ids.length)]
        const kind = below(6)
        asked.failOn = below(4) === 0 ? ['note_content', 'note_tags', 'COMMIT', 'SELECT'][below(4)] : ''
        try {
          if (kind === 0) ids = [...ids, ...notes.create([`# new ${act}`])]
          else if (kind === 1 && ids.length > 1) { notes.remove(id); ids = ids.filter((one) => one !== id) }
          else if (kind < 4) notes.setTrashed(id, kind === 2)
          else if (kind === 4) notes.save(id, `${['red', 'blue'][below(2)]} ${act}`, below(2) === 0 ? null : { done: step(JSON.stringify({ changes: [below(4), [1]] })), undone: null })
          else notes.list('red', false)
        } catch { /* refused */ }
        asked.failOn = ''
      }
      const listed = ['', 'red', 'blue 1'].flatMap((query) => [notes.list(query, false), notes.list(query, true)])
      close()
      const again = start(file).notes
      expect(['', 'red', 'blue 1'].flatMap((query) => [again.list(query, false), again.list(query, true)]), `seed ${seed}`).toEqual(listed)
      expect(new Set([...listed[0], ...listed[1]].map(({ id }) => id)), `seed ${seed}`).toEqual(new Set(ids))
    }
  })

  it('are written into files with the pictures they show, and tell whether they went on since', () => {
    const { notes } = start(':memory:')
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="3" height="2"/>')
    const [picture, none] = notes.storePictures([svg, new TextEncoder().encode('a text')])
    expect([picture, none]).toEqual(['&1', null])
    expect(notes.storePictures([svg])).toEqual(['&1'])
    const [id, other] = notes.create(['![p](&1) ![gone](&7)', 'x'])
    const sent = notes.readToWrite(id)!
    expect([...sent.pictures]).toMatchObject([['&1', { mime: 'image/svg+xml', width: 3, height: 2 }]])
    expect(notes.readPicture(sent.pictures.get('&1')!.hash)).toEqual(svg)
    expect(notes.statesOf([id, 'gone'])).toEqual(new Map([[id, { hash: sent.hash, inTrash: false }]]))
    notes.save(id, 'more', null)
    notes.setTrashed(id, true)
    expect(notes.statesOf([id]).get(id)).toMatchObject({ inTrash: true })
    expect(notes.statesOf([id]).get(id)?.hash).not.toBe(sent.hash)
    expect(notes.readToWrite('gone')).toBeNull()
    expect(notes.readToWrite(other)?.pictures.size).toBe(0)
  })

  it('get the text of a version back, over the one they have, out of the Trash, and after they were deleted for good', () => {
    const { notes } = start(':memory:')
    const [id] = notes.create(['old'])
    notes.save(id, 'new', null)
    notes.setTrashed(id, true)
    expect(notes.restore(id, 'old', 'another', null)).toBe(false)
    expect(notes.read(id)?.text).toBe('new')
    expect(notes.restore(id, 'old', 'new', { done: step('a'), undone: null })).toBe(true)
    expect(notes.read(id)).toMatchObject({ text: 'old', steps: { done: { steps: ['a'] } } })
    expect(notes.list('', false).map((note) => note.id)).toEqual([id])
    notes.remove(id)
    expect(notes.restore(id, 'old', 'old', null)).toBe(false)
    expect(notes.restore(id, 'old', null, null)).toBe(true)
    expect(notes.read(id)).toMatchObject({ text: 'old', steps: { done: { steps: [] } } })
    expect(notes.list('', false).map((note) => note.id)).toEqual([id])
  })

  it('ask the database little', () => {
    const { notes, asked } = start(':memory:')
    const cost = (work: () => unknown) => { const before = asked.calls; work(); return asked.calls - before }
    let ids: string[] = []
    expect(cost(() => { ids = notes.create(Array.from({ length: 200 }, (_, i) => `# Note ${i}\n![p](&${i})`)) })).toBe(1)
    notes.list('', false)
    expect(cost(() => notes.save(ids[0], '- [ ] text', { done: step('a'), undone: null }))).toBe(2)
    expect(cost(() => notes.read(ids[0]))).toBe(2)
    expect(cost(() => notes.list('note', false))).toBe(5)
    expect(cost(() => notes.list('note 1', false))).toBe(0)
  })
})
