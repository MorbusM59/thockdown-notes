#!/usr/bin/env node
// Tries to lose notes on a connected phone: closes the app while it is typed
// into, closes it in the middle of backups, and removes it and installs it
// anew. All of it in a third app of its own (com.thockdown.soundscapes.trial),
// never the one that is used, and that is gone again at the end:
//
//   gradlew -PsoundkeeperDev=true -PsoundkeeperTrial=true :app:assembleDev
//   node apps/soundscapes/scripts/tryLosingNotes.mjs <app-dev.apk> [adb path]
//
// Twice it waits for a hand: the phone then shows Android's folder picker, and
// Documents/ThockdownTrial is to be chosen in it. The phone must be unlocked.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'

const [apk, adb = 'adb'] = process.argv.slice(2)
if (!apk) throw new Error('Name the APK built with -PsoundkeeperTrial=true')
const APP = 'com.thockdown.soundscapes.trial'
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
  const { status, stdout, stderr, error } = spawnSync(adb, args, { encoding: 'utf8' })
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
    const page = await connect(target.webSocketDebuggerUrl)
    await page.until(`document.querySelector('[role=tab][aria-label="Notes"]')`, 20000)
    await wait(500)
    return page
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
    /** A finger's tap on the middle of the first element `selector` names. */
    async tap(selector) {
      await page.until(`document.querySelector(${JSON.stringify(selector)})`)
      const point = await page.run(`(() => {
        const element = document.querySelector(${JSON.stringify(selector)})
        element.scrollIntoView({ block: 'nearest' })
        const box = element.getBoundingClientRect()
        return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
      })()`)
      await page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] })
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

const NOTES = '[role=tab][aria-label="Notes"]'
const NEW = '.mobile-notes-new'
const FIRST = '.windowed-rows .mobile-note-row .options-music-set-name'
const TEXT = '.mobile-reader .editor-text'
const BACK_UP = 'button[aria-label="Back up now"]'
const textOf = (page) => page.run(`[...document.querySelectorAll('${TEXT} .cm-line')].map((line) => line.textContent).join('\\n')`)
const press = (page, key, ctrlKey = false) => page.run(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: '${key}', code: 'Key${key.toUpperCase()}', ctrlKey: ${ctrlKey}, bubbles: true, cancelable: true }))`)

async function toList(page) {
  await page.tap(NOTES)
  if (await page.run(`!!document.querySelector('.mobile-reader')`)) await page.tap('button[aria-label^="Back to"]')
  await page.until(`document.querySelector('${NEW}')`)
}

async function closeWhileTyping(rounds) {
  let most = 0
  let page = await open()
  for (let round = 1; round <= rounds; round += 1) {
    await toList(page)
    await page.tap(NEW)
    await page.until(`document.querySelector('${TEXT}')`)
    await wait(600)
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
  if (!await page.run(`!!document.querySelector('.mobile-library-folder')`)) {
    await page.run(`[...document.querySelectorAll('.sidebar-options-section-heading, summary')].find((heading) => heading.textContent.includes('Library Folder')).setAttribute('data-trial', '')`)
    await page.tap('[data-trial]')
  }
  await page.until(`document.querySelector('${BACK_UP}')`)
}
const folderText = (page) => page.run(`document.querySelector('.mobile-library-folder').textContent`)

async function chooseFolder(page) {
  await options(page)
  await page.tap('button[aria-label="Choose the library folder"]')
  console.log('WAIT  Choose Documents/ThockdownTrial in the picker on the phone, and allow it')
  await page.until(`document.querySelector('.mobile-library-folder')?.textContent.includes('Last backup')`, 10 * 60 * 1000)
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

async function closeWhileBackingUp(page, rounds) {
  let cutOff = 0
  for (let round = 1; round <= rounds; round += 1) {
    await toList(page)
    await page.tap(NEW)
    await page.until(`document.querySelector('${TEXT}')`)
    await wait(600)
    await page.run(`for (const key of 'Backup ${round}') document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))`)
    await wait(900)
    await options(page)
    const before = backups()
    await page.run(`document.querySelector('${BACK_UP}').click()`)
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
  await page.tap(BACK_UP)
  await page.until(`document.querySelector('.mobile-library-folder').textContent.includes('Nothing has changed')`, 20000)
  const { names, notes } = lookThrough('the next backup')
  check('the next one is made, clears away what was cut off, and three are kept', names.length <= 3 && names.every((name) => name.endsWith('.db')) && notes > 0, names.join(' '))
  return page
}

const listed = async (page) => {
  await toList(page)
  await wait(700)
  return page.run(`JSON.stringify([document.querySelector('.mobile-notes-dock .options-dock-entry-suffix').textContent, ...[...document.querySelectorAll('.windowed-rows .options-music-song-title')].map((title) => title.textContent)])`)
}

try {
  onPhone(['uninstall', APP], { mayFail: true })
  onPhone(['shell', `rm -rf ${FOLDER}; mkdir -p ${FOLDER}`])
  onPhone(['install', '-g', apk])
  onPhone(['shell', 'pm', 'path', APP])
  let page = await closeWhileTyping(10)
  await chooseFolder(page)
  lookThrough('the first backup')
  page = await closeWhileBackingUp(page, 10)

  const before = await listed(page)
  page.close()
  onPhone(['uninstall', APP])
  onPhone(['install', '-g', apk])
  page = await open()
  check('installed anew it has no notes', JSON.parse(await listed(page))[0].includes('(0)'))
  await chooseFolder(page)
  const after = await listed(page)
  check('and the folder brings all of them back', after === before, `${JSON.parse(before)[0]} before, ${JSON.parse(after)[0]} after`)
  page.close()
} catch (error) {
  failed += 1
  console.error(error)
} finally {
  onPhone(['forward', '--remove', `tcp:${PORT}`], { mayFail: true })
  onPhone(['uninstall', APP], { mayFail: true })
  onPhone(['shell', `rm -rf ${FOLDER}`], { mayFail: true })
  rmSync(work, { recursive: true, force: true })
}
console.log(failed ? `${failed} failed` : 'All passed')
process.exit(failed ? 1 : 0)
