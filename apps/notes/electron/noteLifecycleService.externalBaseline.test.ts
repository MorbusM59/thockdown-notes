// verify: reads-temp (scripts/verify.mjs, "what a test reads from disk")
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseService } from './databaseService'
import { NoteLifecycleService } from '@thockdown/notes/store/noteLifecycleService'

// An external note is clean exactly when its text equals the newest record of
// its file. The note's text is stored sanitized, so the record must be too,
// or a file holding something the note cannot (a tab, a CRLF) would read
// as edited from the moment it was opened.
describe('NoteLifecycleService external baseline', () => {
  let dataRoot: string
  let db: DatabaseService
  let lifecycle: NoteLifecycleService

  beforeEach(async () => {
    dataRoot = mkdtempSync(path.join(tmpdir(), 'thockdown-baseline-test-'))
    db = new DatabaseService(dataRoot)
    await db.initialize()
    lifecycle = new NoteLifecycleService(db)
  })

  afterEach(() => {
    db.close()
    rmSync(dataRoot, { recursive: true, force: true })
  })

  it('stores a from-disk record in the form the note text is stored in, so the note is clean against it', async () => {
    const fileText = '# File\n\nline<br>\n\tindented\n'
    const note = await lifecycle.createNote({ initialText: fileText, externalPath: path.join(dataRoot, 'file.md') })
    await lifecycle.saveNoteSnapshot({ id: note.id, content: fileText, isManual: true, isFromDisk: true })
    const loaded = await lifecycle.loadNote({ id: note.id })
    expect((await lifecycle.getFromDiskBaseline({ id: note.id }))?.content).toBe(loaded.text)
    const saved = await lifecycle.saveNote({ id: note.id, text: loaded.text })
    expect(saved.hasUnsavedChanges).toBe(false)
  })
  it('gives back every character between < and > after a save and a load', async () => {
    const text = [
      '# Vec<T> and <b>',
      'if a < b and c > d then e',
      '<https://example.org>',
      '```', 'let v: Vec<String> = <Foo as Bar>::new();', '```',
      '<!-- a comment -->',
    ].join('\n')
    const note = await lifecycle.createNote({ initialText: text })
    await lifecycle.saveNote({ id: note.id, text: `${text}\n<edited>` })
    const loaded = await lifecycle.loadNote({ id: note.id })
    expect(loaded.text).toBe(`${text}\n<edited>`)
    expect(loaded.title).toBe('Vec<T> and <b>')

    const fromFile = await lifecycle.createNote({ initialText: text, externalPath: path.join(dataRoot, 'code.md') })
    expect((await lifecycle.loadNote({ id: fromFile.id })).text).toBe(text)
  })

  it('shows a note whose first line is an old metadata header as the note it is', async () => {
    const text = '<!-- thockdown-meta: {"tags":[]} -->\nbody'
    const note = await lifecycle.createNote({ initialText: text })
    expect((await lifecycle.loadNote({ id: note.id })).text).toBe(text)
  })

  it('knows the file of an external note and that a note of the app\'s own has none', async () => {
    const filePath = path.join(dataRoot, 'file.md')
    const external = await lifecycle.createNote({ initialText: 'text', externalPath: filePath })
    const own = await lifecycle.createNote({ initialText: 'text' })
    expect(db.getExternalPathOfNote(external.id)).toBe(filePath)
    expect(db.getExternalPathOfNote(own.id)).toBeNull()
    expect(db.getExternalPathOfNote('gone')).toBeNull()
  })
})
