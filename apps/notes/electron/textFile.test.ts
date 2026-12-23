// verify: reads-temp (scripts/verify.mjs, "what a test reads from disk")
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseService } from './databaseService'
import { NoteLifecycleService } from './noteLifecycleService'
import { decodeTextFile, encodeTextFile, readTextFile, saveTextFile } from './textFile'

const utf16be = (text: string) => Buffer.from(text, 'utf16le').swap16()

/** Each file as another program might have written it, all holding the same two lines. */
const FILES: Array<[string, Buffer]> = [
  ['UTF-8', Buffer.from('caf\u00E9\n\u201Cquoted\u201D \u20AC5\n', 'utf8')],
  ['UTF-8 with a byte order mark and CRLF', Buffer.from('\uFEFFcaf\u00E9\r\n\u201Cquoted\u201D \u20AC5\r\n', 'utf8')],
  ['UTF-16 LE with CRLF', Buffer.from('\uFEFFcaf\u00E9\r\n\u201Cquoted\u201D \u20AC5\r\n', 'utf16le')],
  ['UTF-16 BE', utf16be('\uFEFFcaf\u00E9\n\u201Cquoted\u201D \u20AC5\n')],
  ['Windows-1252 with CRLF', Buffer.from('caf\xE9\r\n\x93quoted\x94 \x805\r\n', 'latin1')],
  ['Windows-1252 with CR', Buffer.from('caf\xE9\r\x93quoted\x94 \x805\r', 'latin1')],
]
const TEXT = 'caf\u00E9\n\u201Cquoted\u201D \u20AC5\n'

describe('a text file keeps its form', () => {
  let directory: string
  beforeEach(() => { directory = mkdtempSync(path.join(tmpdir(), 'thockdown-text-file-')) })
  afterEach(() => { rmSync(directory, { recursive: true, force: true }) })

  it.each(FILES)('%s: read right, and unchanged to the byte by a save of what was read', async (_name, bytes) => {
    const file = path.join(directory, 'a.txt')
    writeFileSync(file, bytes)
    const text = (await readTextFile(file)).replace(/\r\n?/g, '\n')
    expect(text).toBe(TEXT)
    expect(await saveTextFile(file, text)).toBe(true)
    expect(readFileSync(file).equals(bytes)).toBe(true)
  })

  it('reads every byte of Windows-1252 as a character of its own, and back', () => {
    const every = Buffer.from(Array.from({ length: 256 }, (_, byte) => byte))
    const { text, form } = decodeTextFile(every)
    expect(form.encoding).toBe('windows-1252')
    expect(new Set(text).size).toBe(256)
    expect(encodeTextFile(text, { ...form, lineEnding: '\n' }).equals(every)).toBe(true)
  })

  it('goes to UTF-8 when the note gained a character the file\'s encoding has no byte for', async () => {
    const file = path.join(directory, 'a.txt')
    writeFileSync(file, Buffer.from('caf\xE9', 'latin1'))
    expect(await saveTextFile(file, 'caf\u00E9 \u2192 bar')).toBe(true)
    expect(readFileSync(file, 'utf8')).toBe('caf\u00E9 \u2192 bar')
  })

  it('goes to UTF-8 when the Windows-1252 bytes would be read back as other text', async () => {
    const file = path.join(directory, 'a.txt')
    writeFileSync(file, Buffer.from('\xE9 \xC3\xA9', 'latin1'))
    expect(await saveTextFile(file, '\u00C3\u00A9')).toBe(true)
    expect(await readTextFile(file)).toBe('\u00C3\u00A9')
  })

  it('writes a file that is empty or not there as UTF-8 with \\n', async () => {
    const file = path.join(directory, 'new.md')
    expect(await saveTextFile(file, 'one\ntwo')).toBe(true)
    expect(readFileSync(file, 'utf8')).toBe('one\ntwo')
  })

  it('takes the ending most lines have where a file mixes them', () => {
    expect(decodeTextFile(Buffer.from('a\r\nb\r\nc\nd')).form.lineEnding).toBe('\r\n')
    expect(decodeTextFile(Buffer.from('a\nb\nc\r\nd')).form.lineEnding).toBe('\n')
  })

  it('an external note saved without an edit leaves its file as it was', async () => {
    const db = new DatabaseService(path.join(directory, 'data'))
    await db.initialize()
    try {
      const lifecycle = new NoteLifecycleService(db)
      const file = path.join(directory, 'letter.txt')
      const bytes = FILES[4][1]
      writeFileSync(file, bytes)
      const note = await lifecycle.createNote({ initialText: await readTextFile(file), externalPath: file })
      const { text } = await lifecycle.loadNote({ id: note.id })
      expect(await lifecycle.syncExternalNoteToFile({ id: note.id, content: text })).toBe(true)
      expect(readFileSync(file).equals(bytes)).toBe(true)
    } finally {
      db.close()
    }
  })
})
