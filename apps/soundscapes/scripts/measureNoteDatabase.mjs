#!/usr/bin/env node
// How fast the note database answers the page, measured on a connected phone
// in the installed dev build, which must be open:
//
//   node apps/soundscapes/scripts/measureNoteDatabase.mjs [adb path] [app id]
//
// It works in a database of its own ("measure.db"), never the notes', and
// removes it at the end. Times are what the PAGE waits, since it can do
// nothing else meanwhile: typing is felt from about 8 ms (a frame at 120 Hz).
import { spawnSync } from 'node:child_process'

const adb = process.argv[2] ?? 'adb'
const app = process.argv[3] ?? 'com.thockdown.soundscapes.dev'
const PORT = 9333

function onPhone(...args) {
  const { status, stdout, stderr, error } = spawnSync(adb, args, { encoding: 'utf8' })
  if (status !== 0) throw error ?? new Error(`adb ${args.join(' ')}: ${stderr || stdout}`)
  return stdout.trim()
}

// Runs in the page.
function measure() {
  const db = window.ThockdownNoteDatabase
  const run = (sql, ...values) => {
    const answer = JSON.parse(db.run(sql, JSON.stringify(values)))
    if (answer.error) throw new Error(`${sql}: ${answer.error}`)
    return answer
  }
  const times = (count, action) => {
    const taken = []
    for (let i = 0; i < count; i++) {
      const from = performance.now()
      action(i)
      taken.push(performance.now() - from)
    }
    taken.sort((a, b) => a - b)
    const at = (share) => +taken[Math.min(count - 1, Math.floor(count * share))].toFixed(2)
    return { median: at(0.5), p95: at(0.95), max: at(1) }
  }
  const textOf = (size, seed) => `Note ${seed}\n${'A line of an ordinary note, with some words in it.\n'.repeat(Math.ceil(size / 51))}`.slice(0, size)
  // What the desktop's save of a note does, statement by statement.
  const save = (id, text, stamp) => {
    run('BEGIN')
    run('SELECT timeless FROM notes WHERE id = ?', id)
    run('INSERT INTO notes VALUES (?, ?, ?, ?, 0) ON CONFLICT(id) DO UPDATE SET title = excluded.title, updatedAt = excluded.updatedAt, checksum = excluded.checksum', id, `Note ${id}`, stamp, String(stamp))
    run('INSERT INTO note_content VALUES (?, ?) ON CONFLICT(noteId) DO UPDATE SET content = excluded.content', id, text)
    run('DELETE FROM image_refs WHERE noteId = ?', id)
    run('INSERT INTO undo_steps (noteId, step) VALUES (?, ?)', id, '{"changes":[[120,[0,"a word"]],300],"startSelection":{"anchor":120}}')
    run('COMMIT')
  }

  const opened = db.open('measure.db')
  if (opened) throw new Error(opened)
  for (const table of ['notes', 'note_content', 'image_refs', 'undo_steps']) run(`DROP TABLE IF EXISTS ${table}`)
  run('CREATE TABLE notes (id TEXT PRIMARY KEY, title TEXT, updatedAt INTEGER, checksum TEXT, timeless INTEGER)')
  run('CREATE TABLE note_content (noteId TEXT PRIMARY KEY, content TEXT)')
  run('CREATE TABLE image_refs (noteId TEXT, imageId TEXT, PRIMARY KEY (noteId, imageId))')
  run('CREATE TABLE undo_steps (id INTEGER PRIMARY KEY, noteId TEXT, step TEXT)')

  const result = { sqlite: run('SELECT sqlite_version()').rows[0][0], userAgent: navigator.userAgent }
  result.emptyCall = times(1000, () => run('SELECT 1'))
  run('BEGIN')
  for (let i = 0; i < 1000; i++) {
    run('INSERT INTO notes VALUES (?, ?, ?, ?, 0)', `n${i}`, `Note ${i}`, i, 'x')
    run('INSERT INTO note_content VALUES (?, ?)', `n${i}`, textOf(3000, i))
  }
  run('COMMIT')
  result.listOf1000Notes = times(20, () => run('SELECT id, title, updatedAt FROM notes ORDER BY updatedAt DESC'))
  result.searchIn1000NotesInSql = times(20, () => run('SELECT noteId FROM note_content WHERE instr(lower(content), ?) > 0', 'not there'))
  result.allTextsOf1000Notes = times(5, () => run('SELECT noteId, content FROM note_content'))
  for (const [name, size, count] of [['5KB', 5e3, 100], ['100KB', 1e5, 50], ['2MB', 2e6, 10]]) {
    for (const [mode, sync] of [['NORMAL', 'flushedAfter'], ['FULL', 'waitingForTheDisk']]) {
      run(`PRAGMA synchronous = ${mode}`)
      result[`save${name}_${sync}`] = times(count, (i) => {
        save('saved', textOf(size, i), i)
        if (mode === 'NORMAL') db.flush()
      })
    }
    result[`open${name}`] = times(20, () => run('SELECT content FROM note_content WHERE noteId = ?', 'saved'))
  }
  for (const table of ['notes', 'note_content', 'image_refs', 'undo_steps']) run(`DROP TABLE ${table}`)
  return result
}

const pid = onPhone('shell', 'pidof', app).split(/\s+/)[0]
onPhone('forward', `tcp:${PORT}`, `localabstract:webview_devtools_remote_${pid}`)
try {
  const pages = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()
  const page = pages.find((candidate) => candidate.type === 'page')
  if (!page) throw new Error('The app shows no page: open it on the phone first')
  const socket = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    socket.onopen = resolve
    socket.onerror = () => reject(new Error('The page did not answer'))
  })
  const answered = new Promise((resolve, reject) => {
    socket.onmessage = ({ data }) => resolve(JSON.parse(data))
    socket.onclose = () => reject(new Error('The page went away'))
  })
  socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: `JSON.stringify((${measure})())`, returnByValue: true } }))
  const { result, error } = await answered
  socket.close()
  if (error || result.exceptionDetails) throw new Error(JSON.stringify(error ?? result.exceptionDetails, null, 2))
  console.log(JSON.stringify(JSON.parse(result.result.value), null, 2))
} finally {
  onPhone('forward', '--remove', `tcp:${PORT}`)
  onPhone('shell', `run-as ${app} sh -c 'rm -f files/notes/measure.db*'`)
}
