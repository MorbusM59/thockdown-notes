#!/usr/bin/env node
// How fast the note database answers, measured on a connected phone in the
// installed dev build, which must be open and in front:
//
//   node apps/soundscapes/scripts/measureNoteDatabase.mjs [adb path] [app id]
//
// It works in a database of its own ("measure.db"), never the notes', and
// removes it at the end. The times are what a worker waits; `pageFrames` is how
// long the page's own thread was kept from drawing meanwhile, which is what a
// reader feels. Restart the app afterwards: the page's connection is this one's.
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const adb = process.argv[2] ?? 'adb'
const app = process.argv[3] ?? 'com.thockdown.soundscapes.dev'
const PORT = 9333

function onPhone(...args) {
  const { status, stdout, stderr, error } = spawnSync(adb, args, { encoding: 'utf8' })
  if (status !== 0) throw error ?? new Error(`adb ${args.join(' ')}: ${stderr || stdout}`)
  return stdout.trim()
}

// Runs in the worker.
const WORKER = `
import { nativeSql } from './nativeSql'
self.onmessage = ({ ports: [port] }) => {
  try { self.postMessage({ result: measure(nativeSql(port)) }) } catch (error) { self.postMessage({ error: String(error) }) }
}
function measure(sql) {
  const run = (text, ...values) => sql({ sql: text, values })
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
  const textOf = (size, seed) => ('Note ' + seed + '\\n' + 'A line of an ordinary note, with some words in it.\\n'.repeat(Math.ceil(size / 51))).slice(0, size)
  // What the desktop's save of a note does, statement by statement; together once nobody needs an answer.
  const saveOf = (id, text, stamp) => [
    { sql: 'BEGIN' },
    { sql: 'SELECT timeless FROM notes WHERE id = ?', values: [id] },
    { sql: 'INSERT INTO notes VALUES (?, ?, ?, ?, 0) ON CONFLICT(id) DO UPDATE SET title = excluded.title, updatedAt = excluded.updatedAt, checksum = excluded.checksum', values: [id, 'Note ' + id, stamp, String(stamp)] },
    { sql: 'INSERT INTO note_content VALUES (?, ?) ON CONFLICT(noteId) DO UPDATE SET content = excluded.content', values: [id, text] },
    { sql: 'DELETE FROM image_refs WHERE noteId = ?', values: [id] },
    { sql: 'INSERT INTO undo_steps (noteId, step) VALUES (?, ?)', values: [id, '{"changes":[[120,[0,"a word"]],300],"startSelection":{"anchor":120}}'] },
    { sql: 'COMMIT' },
  ]
  const tables = ['notes', 'note_content', 'image_refs', 'undo_steps']
  for (const table of tables) run('DROP TABLE IF EXISTS ' + table)
  run('CREATE TABLE notes (id TEXT PRIMARY KEY, title TEXT, updatedAt INTEGER, checksum TEXT, timeless INTEGER)')
  run('CREATE TABLE note_content (noteId TEXT PRIMARY KEY, content TEXT)')
  run('CREATE TABLE image_refs (noteId TEXT, imageId TEXT, PRIMARY KEY (noteId, imageId))')
  run('CREATE TABLE undo_steps (id INTEGER PRIMARY KEY, noteId TEXT, step TEXT)')

  const result = { sqlite: run('SELECT sqlite_version()').rows[0][0] }
  result.emptyCall = times(1000, () => run('SELECT 1'))
  run('BEGIN')
  for (let i = 0; i < 1000; i++) sql(
    { sql: 'INSERT INTO notes VALUES (?, ?, ?, ?, 0)', values: ['n' + i, 'Note ' + i, i, 'x'] },
    { sql: 'INSERT INTO note_content VALUES (?, ?)', values: ['n' + i, textOf(3000, i)] },
  )
  run('COMMIT')
  result.listOf1000Notes = times(20, () => run('SELECT id, title, updatedAt FROM notes ORDER BY updatedAt DESC'))
  result.allTextsOf1000Notes = times(5, () => run('SELECT noteId, content FROM note_content'))
  for (const [name, size, count] of [['5KB', 5e3, 100], ['100KB', 1e5, 50], ['2MB', 2e6, 10]]) {
    result['save' + name + 'CallByCall'] = times(count, (i) => { for (const { sql: text, values = [] } of saveOf('saved', textOf(size, i), i)) run(text, ...values) })
    result['save' + name + 'Together'] = times(count, (i) => sql(...saveOf('saved', textOf(size, i), i)))
    result['open' + name] = times(20, () => run('SELECT content FROM note_content WHERE noteId = ?', 'saved'))
  }
  for (const table of tables) run('DROP TABLE ' + table)
  return result
}`

// Runs in the page.
async function inPage(source) {
  const worker = new Worker(URL.createObjectURL(new Blob([source], { type: 'text/javascript' })))
  const answered = new Promise((resolve) => { worker.onmessage = ({ data }) => resolve(data) })
  worker.onerror = (event) => console.error(event.message)
  const port = new Promise((resolve) => {
    window.addEventListener('message', function take({ data, ports }) {
      if (data !== 'note-database') return
      window.removeEventListener('message', take)
      resolve(ports[0])
    })
  })
  await window.Capacitor.Plugins.NoteDatabase.connect({ name: 'measure.db' })
  const gaps = []
  let last = performance.now()
  let drawing = true
  const frame = () => {
    const now = performance.now()
    gaps.push(now - last)
    last = now
    if (drawing) requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
  worker.postMessage('', [await port])
  const { result, error } = await answered
  drawing = false
  worker.terminate()
  if (error) throw new Error(error)
  gaps.sort((a, b) => a - b)
  const at = (share) => +gaps[Math.min(gaps.length - 1, Math.floor(gaps.length * share))].toFixed(1)
  return JSON.stringify({ userAgent: navigator.userAgent, ...result, pageFrames: { count: gaps.length, median: at(0.5), p95: at(0.95), p99: at(0.99), max: at(1) } })
}

const src = path.join(path.dirname(fileURLToPath(import.meta.url)), '../src')
const ENTRY = path.join(src, 'measureNoteDatabase.worker.js')
const { output: [{ code }] } = [await build({
  configFile: false,
  logLevel: 'error',
  plugins: [{ name: 'worker-source', enforce: 'pre', resolveId: (id) => (id === ENTRY ? id : null), load: (id) => (id === ENTRY ? WORKER : null) }],
  build: { write: false, minify: false, lib: { entry: ENTRY, formats: ['iife'], name: 'worker' } },
})].flat()[0]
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
  const expression = `(${inPage})(${JSON.stringify(code)})`
  socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }))
  const { result, error } = await answered
  socket.close()
  if (error || result.exceptionDetails) throw new Error(JSON.stringify(error ?? result.exceptionDetails, null, 2))
  console.log(JSON.stringify(JSON.parse(result.result.value), null, 2))
} finally {
  onPhone('forward', '--remove', `tcp:${PORT}`)
  onPhone('shell', `run-as ${app} sh -c 'rm -f files/notes/measure.db*'`)
}
