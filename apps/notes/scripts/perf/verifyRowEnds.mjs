#!/usr/bin/env node
// The caret stays on the row it is sent to: a click or tap anywhere behind a
// row's text goes to that row's end, wrapped or not, and the arrows go one row
// at a time. In the desktop's editor with the mouse, in the phone's with a finger.
//
//   node apps/notes/scripts/perf/verifyRowEnds.mjs
import { chromium } from 'playwright'
import { ensureEditMode, startDevServer, waitForAppReady } from './perfHarness.mjs'
import { runPhoneNotesCheck } from './phoneNotesHarness.mjs'

// Words long enough to leave several boxes free at the end of the wrapped rows, at any width.
const wrapped = Array.from({ length: 24 }, (_, i) => ['extraordinarily', 'uncomplicated', 'a', 'miscellaneous'][i % 4]).join(' ')
const NOTE = `Hello\n\n${wrapped}\nshort`

/** Works the editor on the page; `press` clicks or taps a place on it. */
async function verifyRows(page, check, name, press) {
  const settle = () => page.waitForTimeout(250)
  /** The third line's rows: the first and last position of each, and where on the screen they are. */
  const rows = () => page.evaluate(() => {
    const view = document.querySelector('.cm-content').cmTile.view
    const line = view.state.doc.line(3)
    const found = []
    for (let pos = line.from; pos < line.to; pos += 1) {
      const { top, bottom, left } = view.coordsAtPos(pos, 1)
      const row = found.at(-1)
      if (!row || top > row.top + 4) found.push({ from: pos, last: pos, top, y: (top + bottom) / 2, right: left })
      else Object.assign(row, { last: pos, right: left })
    }
    const pane = view.contentDOM.getBoundingClientRect()
    return { rows: found, end: line.to, edge: pane.right - parseFloat(getComputedStyle(view.contentDOM).paddingRight) - 6, box: view.defaultCharacterWidth }
  })
  const head = () => page.evaluate(() => document.querySelector('.cm-content').cmTile.view.state.selection.main.head)
  /** The row, by its place on the screen, the caret's box is drawn on. */
  const caretTop = () => page.locator('.thockdown-block-caret').first().evaluate((caret) => caret.getBoundingClientRect().top)

  const { rows: [first, second, ...rest], end, edge, box } = await rows()
  const last = rest.at(-1) ?? second
  check(`${name}: the line is wrapped, with room behind its first row`, second !== undefined && first.right + (2.5 * box) < edge, `${first?.right} of ${edge}`)
  for (const [label, x] of [['just behind', first.right + (2.2 * box)], ['at the far edge', edge]]) {
    await press(x, first.y)
    await settle()
    check(`${name}: ${label} a wrapped row's text is that row's last box`, await head() === first.last && Math.abs(await caretTop() - first.top) < 8, `${await head()} for ${first.last}`)
  }
  await press(edge, last.y)
  await settle()
  check(`${name}: behind the line's last row is the line's end`, await head() === end, `${await head()} for ${end}`)
  await press(second.right + (box / 2), second.y)
  await settle()
  check(`${name}: a character's own box is still the one pressed`, await head() === second.last, `${await head()} for ${second.last}`)

  // From a column the row above does not reach.
  await press(edge, first.y)
  await settle()
  await page.keyboard.press('ArrowDown')
  await settle()
  const below = await head()
  check(`${name}: Down goes to the next row`, below >= second.from && below <= second.last, `${below} in ${second.from}-${second.last}`)
  await page.keyboard.press('ArrowUp')
  await settle()
  check(`${name}: and Up back to the row above`, await head() === first.last, `${await head()} for ${first.last}`)
  const passed = []
  const all = [first, second, ...rest]
  await press(edge, last.y)
  await settle()
  for (let row = all.length - 2; row >= 0; row -= 1) {
    await page.keyboard.press('ArrowUp')
    await settle()
    const at = await head()
    passed.push(at >= all[row].from && at <= all[row].last)
  }
  check(`${name}: Up from the line's end passes every row once`, passed.every(Boolean), passed.join())
  await press(second.right - ((second.last - second.from) * box), second.y)
  await settle()
  await page.keyboard.press('ArrowUp')
  await settle()
  check(`${name}: Up from a row's first box goes to the first box above`, await head() === first.from, `${await head()} for ${first.from}`)
}

const desktop = async (check) => {
  const server = await startDevServer(5388)
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 700 } })
    page.on('pageerror', (error) => check(`no error on the page: ${error.message}`, false))
    await page.goto('http://localhost:5388/')
    await waitForAppReady(page)
    await page.evaluate(async (text) => {
      const note = await window.thockdownNotes.createNote({ initialText: text })
      await window.thockdownSections.setActiveNote('default', note.id)
    }, NOTE)
    await page.reload()
    await ensureEditMode(page)
    await page.waitForTimeout(600)
    await verifyRows(page, check, 'desktop', (x, y) => page.mouse.click(x, y))
  } finally {
    await browser.close()
    await server.stop()
  }
}

await runPhoneNotesCheck(5389, async ({ page, check, settle, addFolder }) => {
  await desktop(check)
  await addFolder()
  await page.evaluate((text) => { window.__phone.texts['short.md'] = text; window.__savePhone() }, NOTE)
  await page.locator('[role=tab][aria-label="Editor"]').tap()
  await page.locator('.options-music-song-title', { hasText: 'short' }).first().tap()
  await settle(1200)
  await verifyRows(page, check, 'phone', (x, y) => page.touchscreen.tap(x, y))
})
