// The phone app's Notes and Library in a browser, with fingers: the Library
// over files of its own, the notes on a database here, which answers the page's
// worker as Android's side does (NoteDatabase.java). What the verifyPhone*
// checks are written on.
import { copyFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { chromium, devices } from 'playwright'
import { PHONE_APP_ROOT, startDevServer } from './perfHarness.mjs'

/** Runs in the page before the app: a folder of notes, one long enough for the windowed pane. */
function installFiles() {
  if (location.protocol === 'about:') return
  const words = 'lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor'
  const long = ['# The long note', '', '[To the middle]($#middle)', '', `| ${Array.from({ length: 14 }, (_, i) => `Column ${i}`).join(' | ')} |`, `|${' --- |'.repeat(14)}`, `| ${Array.from({ length: 14 }, (_, i) => `value ${i}`).join(' | ')} |`, '']
  for (let i = 1; i <= 400; i += 1) {
    if (i === 200) long.push('## Halfway [here](#middle)', '')
    long.push(`Paragraph ${i}: ${words}, ${words}.`, '')
  }
  const texts = {
    'long.md': long.join('\n'),
    'book.md': ['# The book', '', 'By nobody.', '', ...Array.from({ length: 6 }, (_, c) => [`## Chapter ${c + 1}`, '', ...Array.from({ length: 30 }, (_, i) => [`Chapter ${c + 1}, paragraph ${i + 1}: ${words}.`, '', ...(i === 14 ? [`### Section ${c + 1}`, ''] : [])]).flat()]).flat()].join('\n'),
    'short.md': '# Short\n\nA short note with **bold** text.\n\n- [ ] open\n- [x] done\n\n```js\nconst wide = "a line of code that is a good deal wider than the page of a phone is, so it pans";\n```\n\n![A plan](images/Plan.svg)\n\n![Gone](images/gone.png)\n\n[The middle of the long note](long.md#middle) and [a lost note](lost.md)\n',
    'sub/plan.txt': 'A plan in a subfolder.',
  }
  // What was written stays over a reload, as files and the app's storage do.
  const kept = JSON.parse(localStorage.getItem('__phone') ?? 'null') ?? { texts, drafts: {}, own: {}, folders: ['sub', '.trash', 'images'], pictures: {} }
  const save = () => localStorage.setItem('__phone', JSON.stringify(kept))
  const bytesOf = (text) => new TextEncoder().encode(text)
  const textOf = (bytes) => new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes)
  const holds = (source, document) => (document !== null ? kept.texts[document] : kept.own[source] ?? kept.texts['Single.md'] ?? 'A single file.')
  window.__texts = kept.texts
  window.__phone = kept
  window.__savePhone = save
  window.__files = {
    pickFolder: async () => ({ uri: 'content://tree/notes', name: 'My notes' }),
    pickFiles: async () => [{ uri: 'content://file/song', name: 'song.mp3' }, { uri: 'content://file/single', name: 'Single.md' }],
    keep: async (uris) => {
      (window.__asked ??= []).push(...uris)
      return { held: ['content://tree/notes', 'content://file/single', ...uris], leftOut: 0, limit: 512 }
    },
    release: async (uri) => { (window.__released ??= []).push(uri) },
    pictureSrc: (_source, document) => `data:image/svg+xml,${encodeURIComponent(kept.pictures[document] ?? `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80" id="${document}"><rect width="120" height="80" fill="teal"/></svg>`)}`,
    // A document is its path, but for the picture that is there from the start.
    list: async (_uri, folders) => (folders.length === 0 ? [null] : folders).map((folder) => {
      const start = folder === null ? '' : `${folder}/`
      const inside = (paths) => paths.filter((path) => path.startsWith(start) && !path.slice(start.length).includes('/')).map((id) => ({ id, name: id.slice(start.length) }))
      return {
        folders: inside(kept.folders),
        files: [...inside(Object.keys(kept.texts).filter((id) => id !== 'Single.md')), ...inside(Object.keys(kept.pictures)), ...(folder === null ? [{ id: 'pic', name: 'picture.png' }] : folder === 'images' ? [{ id: 'plan', name: 'plan.svg' }] : [])],
      }
    }),
    read: async (source, document) => {
      if (window.__gone === document || (source.startsWith('file:') && !(source in kept.own))) throw new Error('no such file')
      return { bytes: bytesOf(holds(source, document)), version: holds(source, document) }
    },
    createFolder: async (_source, parent, name) => {
      const path = parent === null ? name : `${parent}/${name}`
      kept.folders.push(path)
      save()
      return path
    },
    create: async (_source, folder, name, bytes) => {
      if (window.__refuseFiles) throw new Error('no space left')
      const path = folder === null ? name : `${folder}/${name}`
      ;(window.__created ??= {})[path] = textOf(bytes)
      if (/\.(md|json)$/.test(name)) kept.texts[path] = textOf(bytes)
      else kept.pictures[path] = textOf(bytes)
      save()
    },
    drafts: async () => Object.entries(kept.drafts).map(([key, { record, base }]) => ({ key, record, base: bytesOf(base) })),
    dropDraft: async (key) => {
      delete kept.drafts[key]
      save()
    },
  }
}

/** Answers a call as NoteDatabase.java does: statements in order until one fails, the last one's rows. */
function answerTo(database, message) {
  const end = message.indexOf('\n')
  const [number, statements] = JSON.parse(message.slice(0, end))
  const parts = []
  const int = (value) => { const bytes = Buffer.alloc(4); bytes.writeInt32BE(value); parts.push(bytes) }
  const bytes = (value) => { int(value.length); parts.push(value) }
  const kind = (value) => parts.push(Buffer.from([value]))
  try {
    let at = end + 1
    let columns = []
    let rows = []
    for (const [sql, given] of statements) {
      const values = given.map((value) => {
        if (value === null || typeof value === 'number') return value
        const text = message.slice(at, at += value.text ?? value.blob)
        return value.text === undefined ? Buffer.from(text, 'base64') : text
      })
      // Several statements in one text have no values.
      if (values.length === 0 && /;\s*\S/.test(sql)) { database.exec(sql); continue }
      const statement = database.prepare(sql)
      // A named one is numbered by its first use, and here given by its name.
      const names = [...new Set(sql.match(/@\w+/g) ?? [])]
      const bound = names.length ? [Object.fromEntries(names.map((name, index) => [name.slice(1), values[index]]))] : values
      if (statement.reader) {
        columns = statement.columns().map(({ name }) => name)
        rows = statement.raw().all(...bound)
      } else statement.run(...bound)
    }
    kind(1)
    int(columns.length)
    for (const name of columns) bytes(Buffer.from(name))
    for (const row of rows) {
      kind(1)
      for (const value of row) {
        if (value === null) kind(0)
        else if (typeof value === 'number') { kind(1); const double = Buffer.alloc(8); double.writeDoubleBE(value); parts.push(double) }
        else { kind(typeof value === 'string' ? 2 : 3); bytes(Buffer.from(value)) }
      }
    }
    kind(0)
  } catch (error) {
    parts.splice(0, parts.length, Buffer.from([0]), Buffer.from(String(error)))
  }
  return [number, Buffer.concat(parts)]
}

/**
 * The app's way to the notes in `folder`: the worker's port ends in the page,
 * which hands each call on here; its answer waits for the worker's request.
 * Opened anew for each worker, as on the phone. Returns what is open now.
 */
async function serveNotes(page, folder) {
  let database = null
  const answers = new Map()
  const asked = new Map()
  const meet = (number, answer, route) => {
    if (answer) answers.set(number, answer)
    if (route) asked.set(number, route)
    if (!answers.has(number) || !asked.has(number)) return undefined
    const fulfilled = asked.get(number).fulfill({ contentType: 'application/octet-stream', body: answers.get(number) })
    answers.delete(number)
    asked.delete(number)
    return fulfilled
  }
  await page.exposeFunction('__openNotes', () => {
    database?.close()
    answers.clear()
    database = new Database(join(folder, 'notes.db'))
    database.pragma('foreign_keys = ON')
  })
  // What NoteBackups.java does, as far as the page can tell.
  const backup = join(folder, 'backup.db')
  await page.exposeFunction('__backUpNotes', () => {
    rmSync(backup, { force: true })
    database.prepare('VACUUM INTO ?').run(backup)
  })
  await page.exposeFunction('__restoreNotes', () => {
    if (!existsSync(backup)) return null
    database.close()
    copyFileSync(backup, join(folder, 'notes.db'))
    return new Date(2026, 11, 30, 14, 5).getTime()
  })
  await page.exposeFunction('__askNotes', (message) => { void meet(...answerTo(database, message)) })
  await page.context().route('**/_note-database/*', (route) => meet(Number(route.request().url().split('/').pop()), null, route))
  page.on('framenavigated', () => { asked.clear() })
  return () => database
}

/**
 * Runs `verify` with the app open, prints what it checks and ends the process
 * with the outcome. `--shots=<directory>` keeps its pictures.
 */
export async function runPhoneNotesCheck(port, verify) {
  const shots = process.argv.find((arg) => arg.startsWith('--shots='))?.slice('--shots='.length)
  const failures = []
  const check = (label, ok, detail = '') => {
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || detail === '' ? '' : `  (${detail})`}`)
    if (!ok) failures.push(label)
  }
  const server = await startDevServer(port, PHONE_APP_ROOT)
  const folder = mkdtempSync(join(tmpdir(), 'phone-notes-'))
  let browser
  try {
    browser = await chromium.launch()
    const context = await browser.newContext({ ...devices['Pixel 7'] })
    const page = await context.newPage()
    page.on('pageerror', (error) => check(`no error on the page: ${error.message}`, false))
    page.setDefaultTimeout(10_000)
    await page.addInitScript(installFiles)
    // In place of Android's files, installed where the app installs those.
    await page.route('**/src/nativeNotes.ts*', (route) => route.fulfill({
      contentType: 'text/javascript',
      body: `import { installNoteFiles } from '/src/noteFiles.ts'
import { installNotesDatabase } from '/src/notesDatabase.ts'
export const installNativeNotes = () => {
  installNoteFiles(window.__files)
  installNotesDatabase({
    open: async () => {
      await window.__openNotes()
      const { port1, port2 } = new MessageChannel()
      port1.onmessage = ({ data }) => { void window.__askNotes(data) }
      window.__databasePort = port1
      return port2
    },
    backUp: async () => {
      if (window.__failBackups) throw new Error('refused')
      if (window.__stallBackups) await new Promise(() => {})
      await window.__backUpNotes()
      window.__backups = (window.__backups ?? 0) + 1
      return false
    },
    restore: () => window.__restoreNotes(),
  })
}`,
    }))
    const notes = await serveNotes(page, folder)
    const cdp = await context.newCDPSession(page)
    const settle = (ms = 500) => page.waitForTimeout(ms)
    const shot = async (name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }) }
    /** A button by the start of its name, the tabs and their sections aside. */
    const button = (label) => page.locator(`:is(button, [role=button]):not([role=tab], [role=radio], .mobile-note-mode)[aria-label^="${label}"]`).first()
    /** A primary tab, or a section of the one shown. */
    const tab = (name) => page.locator(name === 'Notes' ? '[role=tab]:is([aria-label="Notes"], [aria-label="New note"])' : `[role=tab][aria-label="${name}"], .sidebar-section-row [role=radio][aria-label="${name}"]`)
    /** The section bar's button for the note: a tap goes to it, a hold switches between the Editor and the Reader. */
    const noteButton = page.locator('.mobile-note-mode')
    /** The section bar's buttons, which stand behind an open text's title. */
    const showSections = async () => {
      const title = page.locator('.mobile-open-title')
      if (await title.count() > 0) await title.tap()
    }
    /** From the open text to the list it is in. */
    const backToList = async () => {
      const chosen = await page.evaluate(async () => {
        const { shelf, section, librarySection } = (await import('/src/noteStore.ts')).readNotes()
        return shelf === 'library' ? { pinned: 'Pinned books', folder: 'By folder', tag: 'By tag', vault: 'Vault' }[librarySection]
          : { pinned: 'Pinned notes', date: 'By date', category: 'By category', trash: 'Trash' }[section]
      })
      await showSections()
      await tab(chosen).tap()
      await settle()
    }
    /** A new note by the Notes tab's own button, whose keyboard is put away again unless it `types`. */
    const newNote = async ({ types = false } = {}) => {
      await page.locator('[role=tab][aria-label="New note"]').tap()
      await page.locator('.mobile-reader .editor-text').waitFor()
      await settle()
      if (!types && await page.locator('.thumb-keyboard').count() > 0) await keyboardSwitch.tap()
    }
    /** What puts the thumb keyboard in the place of the Editor's buttons, and there, what takes it away. */
    const keyboardSwitch = page.locator('button:not([role=tab])[aria-label="Keyboard"]')
    const isOn = async (name) => {
      if (name !== 'Editor' && name !== 'Reader') return await tab(name).getAttribute('aria-checked') === 'true'
      if (await page.locator('.mobile-open-title').count() > 0) return page.locator(`.mobile-note-page:not(.is-kept) ${name === 'Editor' ? '.cm-content' : '.markdown-preview'}`).isVisible()
      return await noteButton.count() === 1 && (await noteButton.getAttribute('aria-label')).includes(`in the ${name}.`)
    }
    /** Notes, in the Editor or the Reader. */
    const toMode = async (name) => {
      if (await tab('Notes').getAttribute('aria-selected') !== 'true') await tab('Notes').tap()
      if (!await isOn(name)) await holdAt(noteButton)
    }
    const start = async () => {
      await page.goto(`http://localhost:${port}/`)
      await tab('Notes').waitFor()
    }
    const drag = async (from, to, { steps = 8, stepMs = 12, restMs = 0 } = {}) => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] })
      for (let i = 1; i <= steps; i += 1) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps }] })
        await page.waitForTimeout(stepMs)
      }
      if (restMs) await page.waitForTimeout(restMs)
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    }
    const scroller = page.locator('.mobile-reader .markdown-preview')
    /** The paragraph at the top of the page, and where on the screen it is. */
    const topText = () => scroller.evaluate((pane) => {
      const top = pane.getBoundingClientRect().top + 40
      for (const element of pane.querySelectorAll('p, h1, h2')) {
        const rect = element.getBoundingClientRect()
        if (rect.bottom > top) return { text: element.textContent.slice(0, 18), y: Math.round(rect.top) }
      }
      return { text: '', y: 0 }
    })
    const same = (a, b) => a.text === b.text && Math.abs(a.y - b.y) <= 2
    const both = (a, b) => `${JSON.stringify(a)} then ${JSON.stringify(b)}`
    /** Opens a note in the Reader, which the Library has alone. */
    const openFromList = async (title) => {
      if (await tab('Notes').getAttribute('aria-selected') === 'true') await toMode('Reader')
      await page.locator('.windowed-row :is(.options-music-song-title, .mobile-note-title)', { hasText: title }).last().tap()
      await scroller.waitFor()
      await settle(900)
    }

    const holdAt = async (locator) => {
      if (await locator.count() === 0) await showSections()
      const box = await locator.boundingBox()
      const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
      await drag(at, at, { steps: 1, restMs: 600 })
      await settle(700)
    }
    const hold = (label) => holdAt(button(label))
    const setSize = (sizePx) => page.evaluate(async (size) => (await import('/src/noteStore.ts')).setReaderFont({ sizePx: size }), sizePx)
    /** The text of every note that is not in the Trash, last edited first. */
    const noteTexts = () => notes().prepare(`SELECT content FROM note_content JOIN notes ON notes.id = note_content.noteId
      WHERE NOT EXISTS (SELECT 1 FROM note_tags JOIN tags ON tags.id = note_tags.tagId WHERE note_tags.noteId = notes.id AND tags.name = 'deleted') ORDER BY COALESCE(lastEdited, updatedAt) DESC`).pluck().all()
    /** The app as it is after it was removed and installed again: what it kept is gone, the reader's folders are not. Android's cloud backup may bring its settings back, never the notes. */
    const reinstall = async ({ settingsBack = false } = {}) => {
      if (!settingsBack) await page.evaluate(() => { const files = localStorage.getItem('__phone'); localStorage.clear(); if (files) localStorage.setItem('__phone', files) })
      await page.goto('about:blank')
      notes().close()
      for (const file of ['notes.db', 'notes.db-wal', 'notes.db-shm']) rmSync(join(folder, file), { force: true })
      await start()
    }
    /** Gives the note whose text begins with `start` tags, and an age; the app has to be started again to see it. */
    const mark = (beginning, { tags = [], ageMs = 0 }) => {
      const id = notes().prepare('SELECT noteId FROM note_content WHERE substr(content, 1, ?) = ?').pluck().get(beginning.length, beginning)
      tags.forEach((tag, position) => {
        notes().prepare('INSERT OR IGNORE INTO tags (name) VALUES (?)').run(tag)
        notes().prepare('INSERT INTO note_tags (noteId, tagId, position) SELECT ?, id, ? FROM tags WHERE name = ?').run(id, position, tag)
      })
      if (ageMs > 0) notes().prepare('UPDATE notes SET updatedAt = ? WHERE id = ?').run(new Date(Date.now() - ageMs).toISOString(), id)
    }
    const refuseWrites = (refused) => { notes().pragma(`query_only = ${refused ? 'ON' : 'OFF'}`) }
    /** The texts of the Library's files as notes, the names in them the same but for their capitals. */
    const addNotes = async () => {
      await start()
      await page.evaluate(async () => {
        const { notesDatabase } = await import('/src/notesDatabase.ts')
        await notesDatabase.create(['sub/plan.txt', 'short.md', 'long.md', 'book.md'].map((name) => window.__texts[name]))
      })
      await tab('Notes').tap()
      await page.locator('.windowed-row .mobile-note-card').nth(1).waitFor()
      await settle()
    }
    /** Another text for the note `title`, which is not open. */
    const putNote = (title, text) => page.evaluate(async ([wanted, to]) => {
      const { notesDatabase } = await import('/src/notesDatabase.ts')
      const [{ id }] = await notesDatabase.list(wanted, false)
      await notesDatabase.save(id, to, null)
      const { readNotes, setNotesFilter } = await import('/src/noteStore.ts')
      setNotesFilter(readNotes().filter)
      return id
    }, [title, text])
    /** Opens the Library and adds the folder of files. */
    const addFolder = async () => {
      await start()
      await tab('Library').tap()
      await settle()
      await shot('1-empty')
      await button('Add a folder').tap()
      await settle(800)
    }
    await verify({ page, showSections, backToList, newNote, noteButton, holdAt, keyboardSwitch, check, settle, shot, button, tab, isOn, toMode, start, drag, hold, scroller, topText, same, both, openFromList, setSize, addFolder, addNotes, putNote, noteTexts, mark, refuseWrites, reinstall })
  } catch (error) {
    check(`the check ran to its end: ${error.message}`, false)
  } finally {
    await browser?.close()
    await server.stop()
    rmSync(folder, { recursive: true, force: true })
  }
  process.exit(failures.length === 0 ? 0 : 1)
}
