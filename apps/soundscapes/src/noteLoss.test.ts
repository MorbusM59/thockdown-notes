// verify: reads-temp
// @vitest-environment jsdom
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import BetterSqlite3 from 'better-sqlite3'
import { redo, undo } from '@codemirror/commands'
import { EditorState, Transaction } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { attachUndoHistory, detachUndoHistory, undoHistoryExtension } from '@thockdown/notes/editor/UndoHistoryScope'
import { sqlOverCalls, type SqlRequest, type SqlValue } from '@thockdown/notes/store/sqlOverCalls'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FromWorker, NotesDatabase, ToWorker } from './notesDatabase'
import { noteGroups, versionsOf } from './noteLibrary'
import { openNotes } from './phoneNotes'
import { folderStandIn } from './testing/folderStandIn'

/**
 * WHAT MAY NEVER HAPPEN TO A NOTE: the app as it is (noteStore.ts, noteUndo.ts,
 * notesDatabase.ts, phoneNotes.ts) over a real database file, closed at any
 * moment and refused any write, of the database or the library folder.
 */

// CodeMirror measures its text a frame after it was put up, which jsdom cannot.
Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList

/** The disk has no room, or the write is done and its answer lost. */
type Refusal = 'full' | 'silent' | null

/** The worker, which does what it was asked only when told to. */
class HeldWorker {
  static current: HeldWorker
  static file = ''
  onmessage: ((event: { data: FromWorker }) => void) | null = null
  onerror: ((event: { message: string }) => void) | null = null
  private readonly asked: Array<Extract<ToWorker, { call: number }>> = []
  private readonly real = new BetterSqlite3(HeldWorker.file)
  private notes: NotesDatabase | null = null
  private refusal: Refusal = null

  constructor() {
    HeldWorker.current = this
    this.real.pragma('journal_mode = WAL')
    this.real.pragma('foreign_keys = ON')
  }

  postMessage(message: ToWorker): void {
    if ('port' in message) this.notes = openNotes(sqlOverCalls((...requests) => this.run(requests)), message.build)
    else this.asked.push(structuredClone(message))
  }

  terminate(): void { this.real.close() }

  /** It could not start: as the browser tells it. */
  fail(): void { this.onerror?.({ message: 'no worker' }) }

  /** Does the next `count` things it was asked; a write meanwhile meets `refusal`. The page hears of it when it next waits. */
  work(count = Infinity, refusal: Refusal = null): void {
    this.refusal = refusal
    for (const { call, method, values } of this.asked.splice(0, count)) {
      let answer: FromWorker
      try {
        answer = { call, result: (this.notes?.[method] as (...given: unknown[]) => unknown)(...values) }
      } catch (error) {
        answer = { call, error: String(error) }
      }
      this.answers.push(answer)
    }
    this.refusal = null
  }

  private readonly answers: FromWorker[] = []
  tell(): void { for (const data of this.answers.splice(0)) this.onmessage?.({ data }) }

  private run(requests: SqlRequest[]) {
    let answer: { columns: string[]; rows: SqlValue[][] } = { columns: [], rows: [] }
    for (const { sql, values = [] } of requests) {
      if (sql === 'COMMIT' && this.refusal === 'full') throw new Error('disk full')
      const statement = this.real.prepare(sql)
      const names = [...new Set(sql.match(/@\w+/g) ?? [])].map((name) => name.slice(1))
      const given = names.length > 0 ? [Object.fromEntries(names.map((name, index) => [name, values[index]]))] : values
      if (statement.reader) answer = { columns: statement.columns().map(({ name }) => name), rows: statement.raw().all(...given) as SqlValue[][] }
      else statement.run(...given)
      if (sql === 'COMMIT' && this.refusal === 'silent') throw new Error('The note database did not answer')
    }
    return answer
  }
}

let folder = ''
beforeEach(() => {
  folder = mkdtempSync(path.join(tmpdir(), 'note-loss-'))
  HeldWorker.file = path.join(folder, 'notes.db')
  localStorage.clear()
  vi.useFakeTimers()
  vi.stubGlobal('Worker', HeldWorker)
  vi.stubGlobal('__BUILD_MARK__', 'test')
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  try { HeldWorker.current.terminate() } catch { /* closed by the test */ }
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  rmSync(folder, { recursive: true, force: true })
})

/** What was promised is heard of, without any time passing. */
const settle = async () => { for (let i = 0; i < 20; i += 1) await Promise.resolve() }

/** A turn of the real clock, which loading a module takes. */
const turn = setImmediate
const SEEDS = 40

let clock = 0

async function startApp(folder = folderStandIn()) {
  vi.resetModules()
  localStorage.setItem('thockdown:library-folder', JSON.stringify({ folder: { uri: folder.source, name: 'Library' }, backedUpAt: Date.now(), changed: false }))
  const { installNoteFiles } = await import('./noteFiles')
  installNoteFiles(folder.files)
  const { installNotesDatabase, notesDatabase } = await import('./notesDatabase')
  installNotesDatabase({ open: async () => ({}) as MessagePort, backUp: async () => false, restore: async () => null })
  const store = await import('./noteStore')
  const { UNDO_HISTORY } = await import('./noteUndo')
  const worker = async (count?: number, refusal?: Refusal) => {
    await settle()
    HeldWorker.current.work(count, refusal)
    HeldWorker.current.tell()
    await settle()
  }
  let view: EditorView | null = null
  const close = () => {
    store.closeNote()
    view?.destroy()
    view = null
  }
  return {
    store,
    worker,
    notesDatabase,
    close,
    make: async (text: string) => {
      const made = notesDatabase.create([text])
      await worker()
      return (await made)[0]
    },
    /** The note `id` in the Editor, as CM6Editor.tsx puts it there. */
    open: async (id: string) => {
      close()
      store.openNote(id)
      await worker()
      const shown = new EditorView({ state: EditorState.create({ doc: store.readNoteText(), extensions: [
        undoHistoryExtension(UNDO_HISTORY),
        EditorView.updateListener.of((update) => { if (update.docChanged) store.editNote(update.state.doc.toString()) }),
      ] }) })
      shown.dispatch({ effects: detachUndoHistory(UNDO_HISTORY, shown.state, null) })
      shown.dispatch({ effects: attachUndoHistory(UNDO_HISTORY, shown.state, id) })
      view = shown
      return shown
    },
    stored: async (id: string) => {
      const read = notesDatabase.read(id)
      await worker()
      return (await read)?.text
    },
  }
}

const type = (view: EditorView, insert: string, at = view.state.doc.length, to = at) => {
  view.dispatch({ changes: { from: at, to, insert }, userEvent: 'input.type', annotations: Transaction.time.of((clock += 1000)) })
}

describe('a note', () => {
  it('is never put back to an older text by a save that failed late', async () => {
    const app = await startApp()
    const id = await app.make('')
    const view = await app.open(id)
    type(view, 'old')
    vi.advanceTimersByTime(400)
    type(view, ' new')
    app.store.saveUnsaved()
    await settle()
    // The first is refused and the second taken, before the page hears of either.
    HeldWorker.current.work(1, 'full')
    await app.worker()
    app.close()
    await app.worker()
    expect(await app.stored(id)).toBe('old new')
  })

  it('that was not taken is offered again when the app is left', async () => {
    const app = await startApp()
    const id = await app.make('')
    type(await app.open(id), 'text')
    vi.advanceTimersByTime(400)
    await app.worker(1, 'full')
    app.store.saveUnsaved()
    await app.worker()
    expect(await app.stored(id)).toBe('text')
  })

  it('that was not taken and is closed is offered again when the app is left', async () => {
    const app = await startApp()
    const id = await app.make('')
    type(await app.open(id), 'text')
    app.close()
    await app.worker(undefined, 'full')
    app.store.saveUnsaved()
    await app.worker()
    expect(await app.stored(id)).toBe('text')
  })

  it('deleted for good is not saved any more', async () => {
    const app = await startApp()
    const id = await app.make('')
    type(await app.open(id), 'text')
    app.store.saveUnsaved()
    await app.worker(1, 'full')
    app.close()
    await app.worker(undefined, 'full')
    void app.store.deleteNote(id)
    await app.worker()
    app.store.dismissNotesNotice()
    app.store.refreshNotes()
    await app.worker()
    expect(app.store.readNotes().notice).toBeNull()
  })

  it('that could not be read is read again when the app is come back to', async () => {
    const app = await startApp()
    const id = await app.make('text')
    app.store.openNote(id)
    await settle()
    HeldWorker.current.fail()
    await settle()
    expect(app.store.readNotes().open?.status).toBe('failed')
    app.store.reloadOpenNote()
    await app.worker()
    expect(app.store.readNotes().open?.status).toBe('ready')
    expect(app.store.readNoteText()).toBe('text')
  })

  it('left for the list is saved at once, and is there again without being read', async () => {
    const app = await startApp()
    const id = await app.make('one')
    const view = await app.open(id)
    type(view, ' two')
    app.store.closeNote()
    await app.worker()
    expect(app.store.readNotes().open).toBeNull()
    expect(await app.stored(id)).toBe('one two')
    app.store.openLast()
    // Nothing was asked of the worker, which has not been let work.
    expect(app.store.readNotes().open).toMatchObject({ id, status: 'ready' })
    expect(app.store.readNotes().kept).toBeNull()
    expect(app.store.readNoteText()).toBe('one two')
    type(view, ' three')
    undo(view)
    undo(view)
    type(view, ' four')
    vi.advanceTimersByTime(400)
    await app.worker()
    expect(await app.stored(id)).toBe('one four')
    // Its steps were stored on from where they were: a fresh start takes them back.
    HeldWorker.current.terminate()
    const again = await startApp()
    const reopened = await again.open(id)
    undo(reopened)
    expect(reopened.state.doc.toString()).toBe('one')
  })

  it('kept behind the list whose save was refused is offered again when it is returned to', async () => {
    const app = await startApp()
    const id = await app.make('')
    type(await app.open(id), 'text')
    app.store.closeNote()
    await app.worker(undefined, 'full')
    app.store.openLast()
    await app.worker()
    expect(await app.stored(id)).toBe('text')
  })

  it('kept behind the list takes an edit that lands late, a paste, with its title', async () => {
    const app = await startApp()
    const id = await app.make('one')
    const view = await app.open(id)
    app.store.closeNote()
    await app.worker()
    type(view, '# Pasted\n', 0)
    vi.advanceTimersByTime(600)
    await app.worker()
    expect(app.store.readNotes().kept).toMatchObject({ id, title: 'Pasted', chapters: [{ label: 'Pasted' }] })
    expect(await app.stored(id)).toBe('# Pasted\none')
  })

  it('on its way to the Trash is not returned to, unless it could not be put there', async () => {
    const app = await startApp()
    const id = await app.make('text')
    await app.open(id)
    app.store.closeNote()
    await app.worker()
    void app.store.setNoteTrashed(id, true)
    app.store.openLast()
    expect(app.store.readNotes().open).toBeNull()
    await app.worker(undefined, 'full')
    app.store.openLast()
    await app.worker()
    expect(app.store.readNotes().open).toMatchObject({ id, status: 'ready' })
  })

  it('is kept behind the list only until another text is open, or it is in the Trash', async () => {
    const app = await startApp()
    const ids = [await app.make('first'), await app.make('second')]
    await app.open(ids[0])
    app.store.closeNote()
    app.store.showSection('category')
    expect(app.store.readNotes().kept?.id).toBe(ids[0])
    app.store.openNote(ids[1])
    expect(app.store.readNotes().kept).toBeNull()
    await app.worker()
    expect(app.store.readNoteText()).toBe('second')
    app.store.closeNote()
    app.store.showShelf('library')
    expect(app.store.readNotes().kept).toBeNull()
    app.store.showShelf('notes')
    app.store.openLast()
    await app.worker()
    expect(app.store.readNoteText()).toBe('second')
    app.store.closeNote()
    void app.store.setNoteTrashed(ids[1], true)
    expect(app.store.readNotes().kept).toBeNull()
    await app.worker()
    app.store.openLast()
    expect(app.store.readNotes().open).toBeNull()
  })

  /** Two versions of one note in the Library, the later its text now. */
  const sentTwice = async () => {
    const app = await startApp()
    const id = await app.make('one')
    const send = async () => {
      let isDone = false
      void app.store.sendToLibrary(id).then(() => { isDone = true })
      while (!isDone) {
        await app.worker()
        await new Promise((resolve) => { turn(resolve) })
      }
    }
    const view = await app.open(id)
    await send()
    type(view, ' two')
    await send()
    app.store.showShelf('library')
    await app.worker()
    const document = noteGroups(app.store.readNotes().library).flatMap(({ notes }) => notes).find(({ sent }) => sent)!
    return { app, id, document }
  }

  it('opened while a version of it is restored is shown as it was restored', async () => {
    const { app, id, document } = await sentTwice()
    app.store.openNote(document.id)
    const first = versionsOf(app.store.readNotes().library, document).find(({ number }) => number === 1)!
    let isDone = false
    void app.store.restoreVersion(first).then(() => { isDone = true })
    await settle()
    app.store.showShelf('notes')
    app.store.openNote(id)
    while (!isDone) {
      await app.worker(1)
      await new Promise((resolve) => { turn(resolve) })
    }
    await app.worker()
    expect(await app.stored(id)).toBe('one')
    expect(app.store.readNotes().open?.id).toBe(id)
    expect(app.store.readNoteText()).toBe('one')
  })

  it('is the one written in from its document, known to be there or not', async () => {
    const { id, document } = await sentTwice()
    HeldWorker.current.terminate()
    const again = await startApp()
    again.store.showShelf('library')
    // Not read yet.
    expect(again.store.readNotes().sentNotes.size).toBe(0)
    const shown = again.store.writeIn(document, () => true)
    await again.worker()
    await again.worker()
    expect(await shown).toBe(true)
    expect(again.store.readNotes().open?.id).toBe(id)
  })

  it('new and empty is not made twice by a second tap', async () => {
    const app = await startApp()
    const first = app.store.createNote()
    await app.worker(1)
    expect(await first).toBe(true)
    expect(app.store.readNotes().open?.status).toBe('loading')
    const id = app.store.readNotes().open?.id
    const second = app.store.createNote()
    await app.worker()
    expect(await second).toBe(true)
    expect(app.store.readNotes().open?.id).toBe(id)
    app.store.refreshNotes()
    await app.worker()
    expect(app.store.readNotes().list?.notes.length ?? 1).toBe(1)
  })

  for (const refusals of [false, true]) {
    it(`undoes only to texts it had, however it was edited, saved, sent, restored and closed${refusals ? ', and with writes refused' : ''}`, async () => {
      for (let seed = 1; seed <= SEEDS; seed += 1) {
        let random = seed * 7919
        const below = (limit: number) => { random = (random * 48271) % 2147483647; return random % limit }
        const refused = (oneIn: number): Refusal => (refusals && below(oneIn) === 0 ? (below(2) === 0 ? 'full' : 'silent') : null)
        localStorage.clear()
        const folder = folderStandIn()
        let app = await startApp(folder)
        const ids = [await app.make(''), await app.make('second')]
        const seen = ids.map((_, index) => new Set([['', 'second'][index]]))
        let at = 0
        let view = await app.open(ids[0])
        const trace: string[] = []
        /** Every file that was ever in the library folder. */
        const written = new Map<string, Uint8Array | null>()
        const note = (what: string) => { trace.push(what); seen[at].add(view.state.doc.toString()) }
        for (let act = 0; act < 80; act += 1) {
          const length = view.state.doc.length
          const kind = below(25)
          if (kind < 7) { type(view, String.fromCharCode(97 + below(26)).repeat(1 + below(3)), below(length + 1)); note('type') }
          else if (kind < 9 && length > 0) { const from = below(length); type(view, '', from, Math.min(length, from + 1 + below(4))); note('delete') }
          else if (kind < 12) { undo(view); note('undo') }
          else if (kind < 13) { redo(view); note('redo') }
          else if (kind < 15) { vi.advanceTimersByTime(400); await settle(); trace.push('rest') }
          else if (kind < 17) { await app.worker(1 + below(2), refused(3)); trace.push('work') }
          else if (kind < 18) { app.store.saveUnsaved(); await settle(); HeldWorker.current.work(1, refused(2)); trace.push('leave app') }
          else if (kind < 19) { at = below(2); view = await app.open(ids[at]); note(`open ${at}`) }
          else if (kind < 20) { app.store.closeNote(); await app.worker(below(3), refused(3)); app.store.openLast(); note('list and back') }
          else if (kind < 22) {
            folder.allow = refusals && below(2) === 0 ? below(4) : Infinity
            void app.store.sendToLibrary(ids[at])
            for (let turn = below(4); turn > 0; turn -= 1) await app.worker()
            trace.push('send')
          } else if (kind < 24) {
            const { library } = app.store.readNotes()
            const documents = noteGroups(library).flatMap(({ notes }) => notes.filter(({ sent }) => sent))
            if (documents.length === 0) continue
            const document = documents[below(documents.length)]
            const versions = versionsOf(library, document)
            const version = versions[below(versions.length)]
            app.close()
            app.store.showShelf('library')
            app.store.openNote(document.id)
            let isDone = false
            void app.store.restoreVersion(version).then(() => { isDone = true })
            while (!isDone) {
              await app.worker(1, refused(6))
              await new Promise((resolve) => { turn(resolve) })
            }
            app.store.showShelf('notes')
            at = ids.indexOf(version.note)
            view = await app.open(ids[at])
            note(`restore ${at}, ${version.number}`)
          } else {
            if (below(2) === 0) app.store.saveUnsaved()
            await settle()
            HeldWorker.current.work(below(3), refused(3))
            HeldWorker.current.terminate()
            view.destroy()
            app = await startApp(folder)
            view = await app.open(ids[at])
            trace.push('killed')
          }
          expect(seen[at], `seed ${seed}: ${trace.join(', ')}`).toContain(view.state.doc.toString())
          for (const [path, content] of written) expect(folder.entries.get(path), path).toBe(content)
          for (const [path, content] of folder.entries) written.set(path, content)
        }
        const last = view.state.doc.toString()
        app.close()
        await app.worker()
        app.store.refreshNotes()
        await app.worker()
        expect(await app.stored(ids[at]), `seed ${seed}`).toBe(last)
        HeldWorker.current.terminate()
        app = await startApp(folder)
        // What is in the library are texts the notes had, and each note is one document there.
        for (const path of folder.paths().filter((name) => name.endsWith('.md'))) expect([...seen[0], ...seen[1]], path).toContain(folder.textOf(path))
        const homes = folder.paths().filter((path) => path.endsWith('.json')).map((path) => `${(JSON.parse(folder.textOf(path)) as { note: string }).note} ${path.split('/')[0]}`)
        expect(new Set(homes).size, `seed ${seed}`).toBeLessThanOrEqual(ids.length)
        for (const [index, id] of ids.entries()) {
          view = await app.open(id)
          const texts = [view.state.doc.toString()]
          while (undo(view)) texts.push(view.state.doc.toString())
          while (redo(view)) texts.push(view.state.doc.toString())
          for (const text of texts) expect(seen[index], `seed ${seed}, note ${index}: ${trace.join(', ')}`).toContain(text)
        }
        app.close()
        HeldWorker.current.terminate()
      }
    }, 60_000)
  }
})
