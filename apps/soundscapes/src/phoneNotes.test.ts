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
