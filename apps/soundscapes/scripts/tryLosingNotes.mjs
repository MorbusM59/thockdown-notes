#!/usr/bin/env node
// Tries to lose notes on a connected phone: closes the app while it is typed
// into, closes it in the middle of sending notes to the library and of backups, restores versions from
// there, and removes it and installs it
// anew. All of it in a third app of its own (com.thockdown.soundscapes.trial),
// never the one that is used, and that is gone again at the end:
//
//   gradlew -PsoundkeeperDev=true -PsoundkeeperTrial=true :app:assembleDev
//   node apps/soundscapes/scripts/tryLosingNotes.mjs <app-dev.apk> [adb path]
//
// The phone must be unlocked. Three times Android's folder picker comes up, and the
// script finds Documents/ThockdownTrial, and the last time the folder Backup in that, by itself where the phone speaks
// English; elsewhere a hand has to choose them.
//
// An emulator holds nobody's notes, so there it takes the ordinary debug build
// too, its id as the third argument. CI's needs WebGL kept off, or it ends:
//   adb shell "echo '_ --disable-3d-apis' > /data/local/tmp/webview-command-line"
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'

const TRIAL = 'com.thockdown.soundscapes.trial'
const [apk, adb = 'adb', APP = TRIAL] = process.argv.slice(2)
if (!apk) throw new Error('Name the APK built with -PsoundkeeperTrial=true')
/** How often each thing is tried; the emulator is slow, and tries it with every change of the app. */
const ROUNDS = process.env.CI ? 4 : 10
const PORT = 9334
const FOLDER = '/sdcard/Documents/ThockdownTrial'
const work = mkdtempSync(path.join(tmpdir(), 'notes-trial-'))
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms) })

let failed = 0
function check(label, passed, detail = '') {
  if (!passed) failed += 1
  console.log(`${passed ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`)
}

function onPhone(args, { mayFail = false } = {}) {
  const { status, stdout, stderr, error } = spawnSync(adb, args, { encoding: 'utf8', timeout: 90_000 })
  if (status !== 0 && !mayFail) throw error ?? new Error(`adb ${args.join(' ')}: ${stderr || stdout}`)
  return (stdout ?? '').trim()
}

/** The running app's page, over its debugging port. */
async function open() {
  onPhone(['shell', 'am', 'start', '-n', `${APP}/com.thockdown.soundscapes.MainActivity`])
  for (let attempt = 0; attempt < 60; attempt += 1) {
    await wait(500)
    const pid = onPhone(['shell', 'pidof', APP], { mayFail: true }).split(/\s+/)[0]
    if (!pid) continue
    onPhone(['forward', `tcp:${PORT}`, `localabstract:webview_devtools_remote_${pid}`])
    const pages = await fetch(`http://127.0.0.1:${PORT}/json`).then((answer) => answer.json()).catch(() => [])
    const target = pages.find((candidate) => candidate.type === 'page')
    if (!target) continue
    // A page just made may give way to another while the app starts.
    const page = await connect(target.webSocketDebuggerUrl).then(async (candidate) => {
      await candidate.until(`document.querySelector('[role=tab][aria-label="Notes"]')`, 20000)
      await wait(500)
      await candidate.run('0')
      return candidate
    }).catch((error) => { console.log(`      ${error.message}, tried again`) })
    if (page) return page
  }
  throw new Error('The app did not come up')
}

async function connect(url) {
  const socket = new WebSocket(url)
  await new Promise((resolve, reject) => {
    socket.onopen = resolve
    socket.onerror = () => reject(new Error('The page did not answer'))
  })
  const waiting = new Map()
  let last = 0
  const page = {
    /** The latest thing the page said by `said(...)`. */
    said: null,
    send: (method, params = {}) => new Promise((resolve, reject) => {
      // A socket that is closed takes a message without a word, and no answer would ever come.
      if (socket.readyState !== WebSocket.OPEN) throw new Error('The page is gone')
      last += 1
      waiting.set(last, { resolve, reject })
      socket.send(JSON.stringify({ id: last, method, params }))
    }),
    async run(expression) {
      const { result, exceptionDetails } = await page.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
      return result.value
    },
    async until(expression, ms = 8000) {
      for (const end = Date.now() + ms; Date.now() < end; await wait(100)) if (await page.run(`!!(${expression})`)) return
      throw new Error(`Waited in vain for ${expression}`)
    },
    /** A finger's tap on the middle of the first element `selector` names, or a hold of `ms`. */
    async tap(selector, ms = 0) {
      await page.until(`document.querySelector(${JSON.stringify(selector)})`)
      const point = await page.run(`(() => {
        const element = document.querySelector(${JSON.stringify(selector)})
        element.scrollIntoView({ block: 'nearest' })
        const box = element.getBoundingClientRect()
        return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
      })()`)
      await page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] })
      if (ms > 0) await wait(ms)
      await page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      await wait(500)
    },
    close: () => socket.close(),
  }
  socket.onmessage = ({ data }) => {
    const { id, result, error, method, params } = JSON.parse(data)
    if (method === 'Runtime.bindingCalled') page.said = params.payload
    if (!waiting.has(id)) return
    const { resolve, reject } = waiting.get(id)
    waiting.delete(id)
    if (error) reject(new Error(error.message))
    else resolve(result)
  }
  socket.onclose = () => {
    for (const { reject } of waiting.values()) reject(new Error('The page went away'))
    waiting.clear()
  }
  await page.send('Runtime.enable')
  await page.send('Runtime.addBinding', { name: 'said' })
  return page
}

/** Ends the app at once, as Android does: nothing of it runs any more. */
const kill = () => onPhone(['shell', 'am', 'force-stop', APP])

/** The Notes tab, which makes a new note while it is the one shown. */
const NEW = '[role=tab][aria-label="New note"]'
const FIRST = '.windowed-rows .mobile-note-title'
const TEXT = '.mobile-reader .editor-text'
const BACK_UP = 'button[aria-label="Back up now"]'
const textOf = (page) => page.run(`[...document.querySelectorAll('${TEXT} .cm-line')].map((line) => line.textContent).join('\\n')`)
const press = (page, key, ctrlKey = false) => page.run(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: '${key}', code: 'Key${key.toUpperCase()}', ctrlKey: ${ctrlKey}, bubbles: true, cancelable: true }))`)

/** A section of Notes or the Library, whose buttons stand behind an open text's title. */
async function showSection(page, name) {
  if (await page.run(`!!document.querySelector('.mobile-open-title')`)) await page.tap('.mobile-open-title')
  await page.tap(`.sidebar-section-row [aria-label="${name}"]`)
}

async function toList(page) {
  if (!await page.run(`!!document.querySelector('${NEW}')`)) await page.tap('[role=tab][aria-label="Notes"]')
  await page.until(`document.querySelector('${NEW}')`)
  await showSection(page, 'By date')
  await page.until(`document.querySelector('.mobile-notes-months')`)
}

/** A new note, its text holding the keyboard. */
async function newNote(page) {
  await toList(page)
  await page.tap(NEW)
  await page.until(`document.querySelector('${TEXT}')`)
  await wait(600)
  await page.run(`document.querySelector('${TEXT}').focus()`)
  await page.until(`document.activeElement === document.querySelector('${TEXT}')`)
  // The keyboard came out with it, in the place of the dock's buttons.
  if (await page.run(`!!document.querySelector('.thumb-keyboard')`)) await page.tap('button:not([role=tab])[aria-label="Keyboard"]')
}

async function closeWhileTyping(rounds) {
  let most = 0
  let page = await open()
  for (let round = 1; round <= rounds; round += 1) {
    await newNote(page)
    const wanted = `Round ${round}: `
    // 25 characters a second, each said as it is typed.
    await page.run(`(() => {
      const typed = ${JSON.stringify(wanted)} + Array.from({ length: 400 }, (_, i) => String(i).padStart(3, '0')).join(' ')
      let at = 0
      const timer = setInterval(() => {
        if (at >= typed.length) return clearInterval(timer)
        document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: typed[at], bubbles: true, cancelable: true }))
        at += 1
        said(typed.slice(0, at))
      }, 40)
    })()`)
    await wait(1500 + Math.random() * 2000)
    // What never reached the text says nothing about saving it.
    if (await textOf(page) === '') throw new Error('The note took no typing')
    kill()
    await wait(300)
    const typed = page.said ?? ''
    page = await open()
    await toList(page)
    await page.tap(FIRST)
    await page.until(`document.querySelector('${TEXT}')`)
    await wait(500)
    const kept = await textOf(page)
    const lost = typed.length - kept.length
    most = Math.max(most, lost)
    check(`closed while typing, ${round}`, kept !== '' && typed.startsWith(kept.slice(0, typed.length)) && lost <= 40, `${typed.length} typed, ${lost} lost`)
    if (round === rounds) {
      await page.run(`document.querySelector('${TEXT}').focus()`)
      await press(page, 'z', true)
      await wait(300)
      const undone = await textOf(page)
      check('and undo goes on where it was', undone.length < kept.length && kept.startsWith(undone), `${kept.length} to ${undone.length}`)
      await wait(800)
    }
  }
  console.log(`      At most ${most} characters lost, ${most * 40} ms of typing`)
  return page
}

async function options(page) {
  await page.tap('[role=tab][aria-label="Options"]')
  await page.until(`document.querySelector('${BACK_UP}')`)
}
/** By a click: the button is there while its section is folded, but out of a finger's reach. */
const backUp = (page) => page.run(`document.querySelector('${BACK_UP}').click()`)
const folderText = (page) => page.run(`document.querySelector('.mobile-library-folder').textContent`)

/** What the phone shows, each text with its place, for Android's own screens. */
function onScreen() {
  onPhone(['shell', 'uiautomator', 'dump', '/sdcard/trial.xml'], { mayFail: true })
  const dump = onPhone(['shell', 'cat', '/sdcard/trial.xml'], { mayFail: true })
  return [...dump.matchAll(/<node [^>]*>/g)].map(([node]) => {
    const value = (name) => new RegExp(` ${name}="([^"]*)"`).exec(node)?.[1] ?? ''
    const [left, top, right, bottom] = (value('bounds').match(/\d+/g) ?? []).map(Number)
    return { text: value('text') || value('content-desc'), id: value('resource-id'), enabled: value('enabled') === 'true', x: (left + right) / 2, y: (top + bottom) / 2 }
  })
}

/** One step through Android's picker towards the folder `wanted`; what it pressed, or null when it knows no way on. */
function stepThroughPicker(wanted) {
  const nodes = onScreen()
  const isRow = ({ id }) => id === 'android:id/title'
  const inFolder = nodes.some((node) => !isRow(node) && [wanted, `Files in ${wanted}`].includes(node.text))
  const next = nodes.find(({ text }) => /^(Allow|Wait)$/i.test(text))
    ?? (inFolder ? nodes.find(({ text, enabled }) => enabled && /^use this folder$/i.test(text)) : undefined)
    ?? nodes.find((node) => isRow(node) && node.text === wanted)
    ?? nodes.find((node) => isRow(node) && node.text === 'ThockdownTrial')
    ?? nodes.find((node) => isRow(node) && node.text === 'Documents')
  const [, width, height] = (/(\d+)x(\d+)\s*$/.exec(onPhone(['shell', 'wm', 'size'])) ?? []).map(Number)
  // A row half under the screen's edge lies under Android's own buttons too: the list is scrolled first.
  if (next ? isRow(next) && next.y > height * 0.88 : nodes.some(isRow)) {
    onPhone(['shell', 'input', 'swipe', ...[width / 2, height * 0.7, width / 2, height * 0.4, 400].map((value) => String(Math.round(value)))])
    return { pressed: 'the list', nodes }
  }
  if (!next) return { pressed: null, nodes }
  onPhone(['shell', 'input', 'tap', String(Math.round(next.x)), String(Math.round(next.y))])
  return { pressed: next.text, nodes }
}

async function chooseFolder(page, wanted = 'ThockdownTrial') {
  await options(page)
  await page.run(`document.querySelector('button[aria-label="Choose the library folder"]').click()`)
  await wait(1500)
  const isChosen = () => page.run(`document.querySelector('.mobile-library-folder')?.textContent.includes('Last backup') ?? false`)
  let isLost = false
  const patience = Date.now() + 60_000
  for (const end = Date.now() + 10 * 60 * 1000; Date.now() < end; await wait(1500)) {
    // The page may stand still under the picker.
    if (await Promise.race([isChosen(), wait(2000).then(() => false)])) return
    const { pressed, nodes } = stepThroughPicker(wanted)
    // The picker takes its time to come up.
    if (pressed || isLost || Date.now() < patience || (await Promise.race([isChosen(), wait(2000).then(() => false)]))) continue
    isLost = true
    console.log(`WAIT  Choose the folder ${wanted} in the picker on the phone, and allow it`)
    console.log(`      It shows: ${nodes.filter(({ text }) => text).map(({ text, id }) => `${text} [${id}]`).join(', ')}`)
    if (process.env.CI) throw new Error('Nobody is here to choose the folder')
  }
  throw new Error('No folder was chosen')
}

const backups = () => onPhone(['shell', `ls ${FOLDER}/Backup`], { mayFail: true }).split(/\s+/).filter(Boolean)

/** What stands under a finished name must be whole; the number of notes in the newest. */
function lookThrough(label) {
  let notes = 0
  const names = backups()
  for (const name of names.filter((candidate) => candidate.endsWith('.db')).sort()) {
    const copy = path.join(work, name)
    onPhone(['pull', `${FOLDER}/Backup/${name}`, copy])
    let sound = false
    try {
      const database = new Database(copy, { readonly: true })
      sound = database.pragma('quick_check', { simple: true }) === 'ok'
      notes = database.prepare('SELECT count(*) FROM notes').pluck().get()
      database.close()
    } catch (error) {
      console.log(`      ${name}: ${error.message}`)
    }
    if (!sound) check(`${label}: ${name} is whole`, false)
    rmSync(copy, { force: true })
  }
  return { names, notes }
}

/** The files the library folder holds beside the backups, by path. */
function sentFiles() {
  const copy = path.join(work, 'library')
  rmSync(copy, { recursive: true, force: true })
  onPhone(['pull', FOLDER, copy])
  return new Map(readdirSync(copy, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name))
    .map((file) => [path.relative(copy, file).replaceAll('\\', '/'), readFileSync(file, 'utf8')])
    .filter(([name]) => !name.startsWith('Backup/')))
}

const SEND = '.mobile-send-note'
const NOTICE = '.options-music-add-notice'
const type = (page, words) => page.run(`for (const key of ${JSON.stringify(words)}) document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))`)
async function send(page) {
  await page.tap(SEND, 500)
  await page.until(`document.querySelector('${NOTICE}')?.textContent.includes('Library')`, 20000)
  return page.run(`document.querySelector('${NOTICE}').textContent`)
}

async function closeWhileSending(page, rounds) {
  let cutOff = 0
  for (let round = 1; round <= rounds; round += 1) {
    const text = `Sending ${round} ${'and a few words more '.repeat(20)}end`
    await newNote(page)
    await type(page, text)
    await wait(900)
    const before = sentFiles()
    // The app goes at some moment between the press and a good while after the note was sent.
    const press = page.tap(SEND, 500).catch(() => {})
    await wait(250 + Math.random() * 1200)
    kill()
    await press
    await wait(300)
    const during = sentFiles()
    const isMine = ([name]) => name.startsWith(`Sending ${round} `)
    const texts = (files) => [...files].filter(isMine).filter(([name]) => name.endsWith('.md'))
    const kept = [...before].every(([name, content]) => during.get(name) === content)
    const whole = texts(during).every(([, content]) => content === text) && [...during].filter(([name]) => name.endsWith('.json')).every(([, content]) => { try { return JSON.parse(content) } catch { return false } })
    if (texts(during).length === 0) cutOff += 1
    page = await open()
    await toList(page)
    await page.tap(FIRST)
    await page.until(`document.querySelector('${TEXT}')`)
    await wait(600)
    const said = await send(page)
    const after = sentFiles()
    check(`closed while sending, ${round}`, kept && whole && texts(after).length === 1 && texts(after)[0][1] === text, `${texts(during).length === 0 ? 'cut off' : 'it was there in time'}, then: ${said}`)
    if (round === rounds) {
      await page.run(`document.querySelector('${TEXT}').focus()`)
      await type(page, 'More ')
      await wait(900)
      const next = await send(page)
      const both = sentFiles()
      check('edited and sent again it is version 2 beside the first', next.includes('version 2') && texts(both).length === 2 && [...after].every(([name, content]) => both.get(name) === content), next)
    }
  }
  console.log(`      ${cutOff} of ${rounds} were cut off`)
  return page
}

/** Holds the button that makes the note the version `number` again, in the document of the Library whose title starts with `title`. */
async function restore(page, title, number) {
  await page.tap('[role=tab][aria-label="Library"]')
  await wait(1500)
  await showSection(page, 'Vault')
  const found = `[...document.querySelectorAll('.windowed-rows .mobile-book-card')].find((card) => card.querySelector('.options-music-song-title').textContent.startsWith(${JSON.stringify(title)}))?.querySelector('.mobile-book-versions')`
  await page.until(found)
  await page.run(`(${found}).id = 'trial-document', 0`)
  await page.tap('#trial-document')
  await page.tap(`button[aria-label^="Make Version ${number} the note again"]`, 1300)
  await page.until(`document.querySelector('${TEXT}')`)
  await wait(600)
}

/** The note sent last, in its two versions: made the first again, taken back after the app was closed, and brought back once it was deleted for good. */
async function restoreVersions(page, title) {
  const openFirst = async () => {
    await toList(page)
    await page.tap(FIRST)
    await page.until(`document.querySelector('${TEXT}')`)
    await wait(600)
  }
  await openFirst()
  const second = await textOf(page)
  await restore(page, title, 1)
  const first = await textOf(page)
  check('a version restored is the note, as it was sent', second === `More ${first}`, `${second.length} characters, now ${first.length}`)
  kill()
  await wait(300)
  page = await open()
  await openFirst()
  const kept = await textOf(page)
  await page.run(`document.querySelector('${TEXT}').focus()`)
  await press(page, 'z', true)
  await wait(900)
  check('closed at once it stays so, and undo takes it back', kept === first && await textOf(page) === second)

  const { count } = await listed(page)
  await page.tap('.windowed-rows button[aria-label^="Move "]', 1300)
  await showSection(page, 'Trash')
  await page.tap('.windowed-rows button[aria-label^="Delete "]', 1300)
  const fewer = await listed(page)
  await restore(page, title, 2)
  const back = await textOf(page)
  const all = await listed(page)
  check('a note deleted for good comes back from the Library', fewer.count !== count && back === second && all.count === count, `${count}, ${fewer.count}, ${all.count}`)
  return page
}

/** Whether the first document of the Library has its note to go to. */
async function isLinked(page) {
  await page.tap('[role=tab][aria-label="Library"]')
  await wait(1500)
  await showSection(page, 'Vault')
  // Not the hidden row the list measures its rows by.
  await page.until(`document.querySelector('.windowed-rows .mobile-book-write')`)
  await wait(1000)
  return page.run(`document.querySelector('.windowed-rows .mobile-book-write').getAttribute('aria-label').startsWith('Open the note of')`)
}

async function closeWhileBackingUp(page, rounds) {
  let cutOff = 0
  for (let round = 1; round <= rounds; round += 1) {
    await newNote(page)
    await page.run(`for (const key of 'Backup ${round}') document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))`)
    await wait(900)
    await options(page)
    const before = backups()
    await backUp(page)
    await wait(Math.random() * 400)
    kill()
    await wait(300)
    const { names } = lookThrough(`closed in backup ${round}`)
    const isMade = names.some((name) => name.endsWith('.db') && !before.includes(name))
    if (!isMade) cutOff += 1
    page = await open()
    await options(page)
    check(`closed in backup ${round}`, names.some((name) => name.endsWith('.db')) && (isMade || !(await folderText(page)).includes('Nothing has changed')), isMade ? 'it was made in time' : 'cut off, and said to be still to make')
  }
  console.log(`      ${cutOff} of ${rounds} were cut off`)
  await backUp(page)
  await page.until(`document.querySelector('.mobile-library-folder').textContent.includes('Nothing has changed')`, 20000)
  const { names, notes } = lookThrough('the next backup')
  check('the next one is made, and clears away what was cut off and the others of its day', new Set(names.map((name) => name.slice(0, 'notes-12345678-2026-12-31'.length))).size === names.length && names.every((name) => name.endsWith('.db')) && notes > 0, names.join(' '))
  return page
}

/** The dock's bar, which says the list and how many notes are in it. */
const COUNT = '.mobile-notes-dock .soundkeeper-dock-line'
/**
 * How many notes the list says it has, and the title of every one in its order.
 * Only the rows near the screen exist, on elements used in turn, so the list is
 * scrolled through and each row is taken by its number.
 */
const listed = async (page) => {
  await toList(page)
  await page.until(`/\\(\\d+\\)$/.test(document.querySelector('${COUNT}')?.textContent ?? '')`)
  await wait(700)
  return page.run(`(async () => {
    const titles = []
    const list = document.querySelector('.windowed-rows')
    let scroller = list?.parentElement
    while (scroller && !(scroller.scrollHeight > scroller.clientHeight && /auto|scroll/.test(getComputedStyle(scroller).overflowY))) scroller = scroller.parentElement
    for (let top = 0; list; top += scroller.clientHeight / 2) {
      scroller?.scrollTo({ top, behavior: 'instant' })
      await new Promise((resolve) => setTimeout(resolve, 200))
      for (const row of list.querySelectorAll('[data-row-index]')) titles[row.dataset.rowIndex] = row.querySelector('.mobile-note-title').textContent
      if (!scroller || top + scroller.clientHeight >= scroller.scrollHeight) break
    }
    scroller?.scrollTo({ top: 0, behavior: 'instant' })
    return { count: document.querySelector('${COUNT}').textContent, titles: Array.from(titles, (title) => title ?? null) }
  })()`)
}

/** Where two lists differ; nothing when they are the same. */
function differences(before, after) {
  const said = before.count === after.count ? [] : [`${before.count} before, ${after.count} after`]
  for (let index = 0; index < Math.max(before.titles.length, after.titles.length); index += 1) {
    const [was, is] = [before.titles[index], after.titles[index]]
    if (was !== is) said.push(`${index + 1}: ${JSON.stringify(was)?.slice(0, 40)} is ${JSON.stringify(is)?.slice(0, 40)}`)
  }
  return said.join('; ')
}

/** Every note of the newest backup, by id, text and time. */
function notesInBackup() {
  const name = backups().filter((candidate) => candidate.endsWith('.db')).sort((a, b) => a.slice(-20).localeCompare(b.slice(-20))).at(-1)
  const copy = path.join(work, name)
  onPhone(['pull', `${FOLDER}/Backup/${name}`, copy])
  const database = new Database(copy, { readonly: true })
  const notes = database.prepare('SELECT id, content, lastEdited FROM notes LEFT JOIN note_content ON noteId = id ORDER BY id').all()
  database.close()
  rmSync(copy, { force: true })
  return notes
}

if (APP !== TRIAL && onPhone(['shell', 'getprop', 'ro.boot.qemu']) !== '1') throw new Error('Only an emulator may lose the app itself')
try {
  onPhone(['uninstall', APP], { mayFail: true })
  onPhone(['shell', `rm -rf ${FOLDER}; mkdir -p ${FOLDER}`])
  onPhone(['install', '-g', apk])
  let page = await closeWhileTyping(ROUNDS)
  await chooseFolder(page)
  lookThrough('the first backup')
  page = await closeWhileSending(page, ROUNDS)
  page = await restoreVersions(page, `More Sending ${ROUNDS} `)
  page = await closeWhileBackingUp(page, ROUNDS)

  const before = await listed(page)
  const written = notesInBackup()
  check('the list and the backup have all notes', before.titles.length === written.length && before.titles.every((title) => title !== null), `${before.titles.length} on the list, ${written.length} in the backup`)
  page.close()
  onPhone(['uninstall', APP])
  onPhone(['install', '-g', apk])
  page = await open()
  const none = await listed(page)
  check('installed anew it has no notes', none.titles.length === 0, none.count)
  await chooseFolder(page)
  const after = await listed(page)
  check('and the folder brings all of them back', differences(before, after) === '', differences(before, after) || after.count)
  check('which the documents of the Library know again', await isLinked(page))
  page.close()

  onPhone(['uninstall', APP])
  onPhone(['install', '-g', apk])
  page = await open()
  await chooseFolder(page, 'Backup')
  const again = await listed(page)
  check('and so does the folder of the backups itself', differences(before, again) === '', differences(before, again) || again.count)
  const old = backups()
  await options(page)
  await backUp(page)
  await wait(3000)
  const now = backups()
  check('which then takes the next ones too', now.some((name) => name.endsWith('.db') && !old.includes(name)) && !now.includes('Backup'), now.join(' '))
  const kept = notesInBackup()
  check('and has every note as it was, letter by letter', JSON.stringify(kept) === JSON.stringify(written), `${kept.length} of ${written.length}`)
  page.close()
} catch (error) {
  failed += 1
  console.error(error)
  console.log(`      The phone shows: ${onScreen().filter(({ text }) => text).map(({ text }) => text).join(', ')}`)
  console.log(onPhone(['logcat', '-d', '-t', '400', 'ActivityManager:I', 'AndroidRuntime:E', 'chromium:W', 'DEBUG:I', 'WindowManager:I', '*:S'], { mayFail: true }))
} finally {
  onPhone(['forward', '--remove', `tcp:${PORT}`], { mayFail: true })
  onPhone(['uninstall', APP], { mayFail: true })
  onPhone(['shell', `rm -rf ${FOLDER} /sdcard/trial.xml`], { mayFail: true })
  rmSync(work, { recursive: true, force: true })
}
console.log(failed ? `${failed} failed` : 'All passed')
process.exit(failed ? 1 : 0)
