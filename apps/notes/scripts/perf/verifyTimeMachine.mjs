// Whether the slot always knows if it shows a note or one of its snapshots,
// when the snapshots and the saves are slow:
//   - after a switch of notes, a click on the timeline never leaves live text
//     on screen that takes typing without saving it;
//   - a snapshot's position is never taken for the note's, whether the note is
//     left from the snapshot or the view is switched while it is shown, and
//     the note keeps the position it had when the snapshot was opened;
//   - "go to present" wins over a snapshot still on its way.
// And whether each slot's stored width is its own after one is opened or closed.
//
//   node apps/notes/scripts/perf/verifyTimeMachine.mjs

import { chromium } from 'playwright'
import { startDevServer, waitForAppReady, ensureEditMode, EDITABLE_SELECTOR } from './perfHarness.mjs'

const PORT = 5192
const server = await startDevServer(PORT)
const browser = await chromium.launch()
let failed = false
const check = (name, ok, detail = '') => {
  failed ||= !ok
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail && `  (${detail})`}`)
}
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
  page.setDefaultTimeout(5000)
  page.on('pageerror', (error) => check('no page error', false, String(error)))
  await page.goto(`http://localhost:${PORT}/`)
  await waitForAppReady(page)

  const lines = (name) => `# ${name}\n\n${Array.from({ length: 120 }, (_, index) => `${name} line ${index}`).join('\n\n')}`
  const ids = await page.evaluate(async (texts) => {
    const parent = await window.thockdownNotes.createNote({ initialText: '# Parent' })
    const made = []
    for (const text of texts) {
      const { created } = await window.thockdownChapters.createChapter(parent.id)
      await window.thockdownNotes.saveNote({ id: created.id, text })
      made.push(created.id)
    }
    await window.thockdownSections.setActiveNote('default', parent.id)
    return made
  }, [lines('First'), lines('Second')])
  await page.reload()

  // The browser build keeps no history, so each note is given two snapshots.
  await page.evaluate(([firstId]) => {
    const notes = window.thockdownNotes
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
    window.delays = { snapshots: 0, save: 0 }
    window.positions = []
    notes.listNoteSnapshots = async ({ id }) => {
      await wait(window.delays.snapshots)
      const first = id === firstId ? 100 : 200
      return [5, 300].map((minutes, index) => ({
        id: first + index, noteId: id, isManual: true, isFromDisk: false,
        timestamp: new Date(Date.now() - minutes * 60_000).toISOString(),
        contentKey: '',
        wordCount: 402,
      }))
    }
    notes.readNoteSnapshot = async ({ snapshotId }) => `old version ${snapshotId}\n\n${'old line\n\n'.repeat(200)}`
    const save = notes.saveNote.bind(notes)
    notes.saveNote = async (input) => { await wait(window.delays.save); return save(input) }
    const saveUi = notes.saveNoteUiState.bind(notes)
    notes.saveNoteUiState = async (input) => {
      window.positions.push({ id: input.id, block: input.payload.anchorBlockIndex })
      return saveUi(input)
    }
  }, ids)
  await ensureEditMode(page)
  await page.waitForTimeout(600)

  const stored = (id) => page.evaluate(async (wanted) => (await window.thockdownNotes.loadNote({ id: wanted })).text, id)
  const set = (delays) => page.evaluate((next) => Object.assign(window.delays, next), delays)
  const marks = page.locator('.snapshot-timeline-mark')
  // Without waiting for the mark to be hittable: a mark that is gone is not clicked.
  const clickMark = (index) => marks.nth(index).click({ timeout: 150, force: true }).then(() => true, () => false)
  const shown = () => page.locator('.editor-text').first().innerText()
  const pills = page.locator('.chapter-pill:has(.tag-pill-label)')
  const openPill = async (index) => {
    const toChapters = page.locator('button[aria-label="Show chapters"]')
    if (await toChapters.count() > 0) await toChapters.first().click()
    await pills.nth(index).click()
  }
  const openFirst = () => openPill(0)
  const openSecond = () => openPill(1)

  // A snapshot's position is not the note's.
  await openFirst()
  await page.waitForTimeout(500)
  await openSecond()
  await page.waitForTimeout(700)
  check('the second chapter is open', (await shown()).includes('Second line'))
  await page.locator(EDITABLE_SELECTOR).click()
  await page.keyboard.press('Control+Home')
  await page.waitForTimeout(500)
  await page.mouse.move(700, 450)
  for (let turn = 0; turn < 3; turn += 1) await page.mouse.wheel(0, 300)
  const place = (id) => page.evaluate(async (wanted) => (await window.thockdownNotes.getNoteUiState({ id: wanted }))?.anchorBlockIndex ?? null, id)
  const topLine = () => page.evaluate(() => {
    const scroller = document.querySelector('.cm-scroller').getBoundingClientRect()
    return [...document.querySelectorAll('.cm-line')].find((line) => line.textContent && line.getBoundingClientRect().top > scroller.top + 60)?.textContent
  })
  await page.waitForTimeout(150)
  const lineBefore = await topLine()
  await clickMark(0)
  await page.waitForTimeout(500)
  const placeBefore = await place(ids[1])
  check('opening a snapshot saves where the note was', placeBefore > 0, JSON.stringify(placeBefore))
  check('a click shows the snapshot', (await shown()).includes('old version'), (await shown()).slice(0, 20))
  await page.mouse.move(700, 450)
  for (let turn = 0; turn < 10; turn += 1) await page.mouse.wheel(0, 600)
  await page.waitForTimeout(700)
  await page.evaluate(() => { window.positions.length = 0 })
  const switchView = async () => {
    await page.locator('.section-render-mode-toggle:has(.fa-pen-to-square)').first().click()
    await page.waitForTimeout(600)
  }
  await switchView()
  await page.mouse.move(700, 450)
  for (let turn = 0; turn < 5; turn += 1) await page.mouse.wheel(0, 600)
  await page.waitForTimeout(500)
  await switchView()
  await openFirst()
  await page.waitForTimeout(700)
  check('the first chapter is open', (await shown()).includes('First line'))
  const positions = (await page.evaluate(() => window.positions)).filter((entry) => entry.id === ids[1])
  check('leaving a snapshot leaves the note where it was', positions.every((entry) => entry.block === placeBefore) && await place(ids[1]) === placeBefore, JSON.stringify(positions))
  await openSecond()
  await page.waitForTimeout(700)
  // Stored as a block, so to the line above when the top was the blank line under it.
  const numberOf = (line) => Number(/\d+$/.exec(line ?? ''))
  const lineAfter = await topLine()
  check('and the note opens there again', Math.abs(numberOf(lineAfter) - numberOf(lineBefore)) <= 1, JSON.stringify([lineBefore, lineAfter]))
  await openFirst()
  await page.waitForTimeout(500)

  // Notes switched while the snapshots are slow to come.
  await set({ snapshots: 900 })
  await openSecond()
  await page.waitForFunction(() => document.querySelector('.editor-text')?.innerText.includes('Second line'))
  const clicked = await clickMark(0)
  await page.waitForTimeout(150)
  await page.locator('.editor-text').first().click({ position: { x: 60, y: 40 } })
  await page.keyboard.type('typed ')
  await page.waitForTimeout(1600)
  const isSaved = (await stored(ids[1])).includes('typed ')
  const isOnScreen = (await shown()).includes('typed ')
  check('what is typed after a switch is saved', isSaved && isOnScreen, JSON.stringify({ clicked, isSaved, isOnScreen }))

  // Back to the present while the snapshot waits for the save before it.
  await set({ snapshots: 0, save: 700 })
  await page.keyboard.press('Control+Home')
  await page.keyboard.type('more ')
  await clickMark(0)
  await page.locator('.manual-snapshot-panel button, .manual-snapshot-panel [role=button]').first().click({ force: true })
  await page.waitForTimeout(1500)
  check('the present stays once asked for', (await shown()).includes('Second line'), (await shown()).slice(0, 20))
  await set({ save: 0 })

  // Slots: opened next to a narrow one and closed on the left, so an own width shows.
  const slots = () => page.evaluate(async () => {
    const sections = (await window.thockdownSections.listSections()).filter((entry) => entry.position !== null)
    const widths = [...document.querySelectorAll('.editor-section-slot[data-section-id]')].map((element) => element.getBoundingClientRect().width)
    return { stored: sections.sort((a, b) => a.position - b.position).map((entry) => entry.widthFraction), widths }
  })
  const agree = ({ stored: fractions, widths }) => {
    const total = widths.reduce((sum, width) => sum + width, 0)
    return fractions.length === widths.length && fractions.every((fraction, index) => Math.abs(fraction - widths[index] / total) < 0.02)
  }
  const openSlot = async () => {
    await page.locator('button[aria-label="Add a slot"]').last().click()
    await page.waitForTimeout(700)
  }
  await openSlot()
  await openSlot()
  const three = await slots()
  check('opened slots keep their own widths', three.stored.length === 3 && agree(three), JSON.stringify(three))
  await page.locator('button[aria-label="Close this slot"]').first().click()
  await page.waitForTimeout(700)
  const two = await slots()
  check('and so do those left after one closes', two.stored.length === 2 && agree(two), JSON.stringify(two))
} finally {
  await browser.close()
  await server.stop()
}
process.exitCode = failed ? 1 : 0
