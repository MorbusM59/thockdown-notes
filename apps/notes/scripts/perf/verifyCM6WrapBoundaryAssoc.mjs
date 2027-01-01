#!/usr/bin/env node
// A caret typed exactly to a wrap point belongs to the new row, where it is
// drawn: typing sets that side in the edit itself (packages/notes/editor/caretSideAfterEdit.ts)
// and Home and End act on that row. Before, CodeMirror's own side for typing
// (-1, the old row) stood, so End went past the row the caret was drawn on.
import { chromium } from 'playwright'
import { existsSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { startDevServer, waitForAppReady, ensureEditMode, reloadInMode } from './perfHarness.mjs'

function resolveChromiumExecutablePath() {
  const browsersRoot = process.env.PLAYWRIGHT_BROWSERS_PATH
  if (!browsersRoot || !existsSync(browsersRoot)) return undefined
  const chromiumDir = readdirSync(browsersRoot).find((name) => name.startsWith('chromium-'))
  if (!chromiumDir) return undefined
  const candidate = path.join(browsersRoot, chromiumDir, 'chrome-linux', 'chrome')
  return existsSync(candidate) ? candidate : undefined
}

function assertTrue(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`)
  console.log(`  ok: ${msg}`)
}

async function main() {
  const port = 5193
  console.error(`[verify] starting dev server on port ${port}...`)
  const server = await startDevServer(port)
  const consoleErrors = []

  let browser
  try {
    browser = await chromium.launch({ headless: true, executablePath: resolveChromiumExecutablePath() })
    const page = await browser.newPage()
    await page.setViewportSize({ width: 900, height: 700 })
    page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text()) })
    page.on('pageerror', (err) => consoleErrors.push(String(err)))

    await page.goto(`http://localhost:${port}/`)
    await waitForAppReady(page)
    await page.waitForTimeout(300)

    await page.evaluate(() => window.localStorage.setItem('thockdown:debug-cage-state', '1'))
    await page.evaluate(async () => {
      const note = await window.thockdownNotes.createNote({ initialText: '' })
      await window.thockdownSections.setActiveNote('default', note.id)
    })
    await page.reload()
    await ensureEditMode(page)
    await page.waitForTimeout(300)
    await page.click('.editor-text[contenteditable="true"]')
    await page.waitForTimeout(100)

    async function settle() {
      // Let this fix's own queued microtask (and any rAF-scheduled caret/
      // highlight updates) flush before the next read.
      await page.evaluate(() => new Promise((resolve) => {
        queueMicrotask(() => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      }))
    }

    async function caretY() {
      return page.evaluate(() => {
        const caret = document.querySelector('.thockdown-block-caret')
        // translate(), not translate3d() -- the caret is deliberately
        // kept off the compositor (see .thockdown-block-caret in index.css).
        const m = caret && caret.style.transform.match(/translate\(([\d.]+)px,\s*([\d.]+)px/)
        return m ? { x: parseFloat(m[1]), y: parseFloat(m[2]) } : null
      })
    }

    const rowHeight = () => page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.cm-content')).lineHeight))

    async function debugState() {
      return page.evaluate(() => window.__thockdownDebugCageState?.())
    }

    // Fill row 0 fully, then step into row 1 so we have real headroom
    // before the boundary we actually care about.
    for (let i = 0; i < 30; i += 1) await page.keyboard.type('ab ')
    await settle()
    let pos = await caretY()
    let guard = 0
    while (pos && pos.y < 20) { await page.keyboard.type('ab '); await settle(); pos = await caretY(); guard += 1; if (guard > 200) throw new Error('never reached row1') }

    // Type single chars until the next one wraps to row2, then back off by
    // one so we're sitting exactly at the last box of row1 (the position
    // right before the wrap-triggering keystroke). Each of these typed
    // chars is itself a qualifying (collapsed, assoc-0-producing) keystroke,
    // so the dispatch counter is already nonzero going in -- the real
    // assertion below is about the *delta* across the keystroke under test,
    // not the raw count.
    let lastY = pos.y
    let steps = 0
    while (true) {
      await page.keyboard.press('a')
      steps += 1
      await settle()
      const p2 = await caretY()
      if (p2.y > lastY + 1) { await page.keyboard.press('Backspace'); await settle(); break }
      lastY = p2.y
      if (steps > 300) throw new Error('never wrapped')
    }

    const beforeSpace = await debugState()
    console.log('debug state right before the wrap-triggering keystroke:', JSON.stringify(beforeSpace))

    // The actual keystroke under test: type the character that causes the
    // wrap (mirrors the user's own repro -- typing at the exact last box).
    await page.keyboard.press('Space')
    await settle()

    const afterTypingWrap = await debugState()
    console.log('debug state right after the wrap-triggering keystroke:', JSON.stringify(afterTypingWrap))

    assertTrue(afterTypingWrap.selectionAssoc === 1, `the typed caret belongs to the new row (side ${afterTypingWrap.selectionAssoc})`)

    assertTrue(
      afterTypingWrap.docLength === beforeSpace.docLength + 1 && afterTypingWrap.selectionHead === beforeSpace.selectionHead + 1,
      `document text is intact after the edit -- doc grew by exactly 1 char and the cursor advanced with it (docLength ${beforeSpace.docLength} -> ${afterTypingWrap.docLength}, head ${beforeSpace.selectionHead} -> ${afterTypingWrap.selectionHead})`,
    )
    assertTrue(afterTypingWrap.selectionEmpty, 'selection is still collapsed after the edit')

    // One long word wraps at every full row: End from a caret typed to the end
    // of row two, drawn at the start of row three, goes to row three's end.
    await page.evaluate(async () => {
      const note = await window.thockdownNotes.createNote({ initialText: 'x'.repeat(400) })
      await window.thockdownSections.setActiveNote('default', note.id)
    })
    await reloadInMode(page, 'edit')
    await page.waitForSelector('.editor-text[contenteditable="true"]')
    await page.waitForTimeout(400)
    await page.click('.editor-text[contenteditable="true"]')
    await page.keyboard.press('Control+Home')
    await page.keyboard.press('End')
    await settle()
    // On the row's last box: the position behind it is drawn on the next row.
    const rowLength = (await debugState()).selectionHead + 1
    const rowOne = (await caretY()).y
    // Down from the end of a row keeps to the end of the next.
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('Backspace')
    await page.keyboard.type('y')
    await settle()
    const atWrap = await debugState()
    assertTrue(atWrap.selectionHead === rowLength * 2, `the caret is typed to the end of row two (${atWrap.selectionHead}, rows of ${rowLength})`)
    await page.keyboard.press('End')
    await settle()
    const afterEnd = await debugState()
    assertTrue(afterEnd.selectionHead === rowLength * 3 - 1, `End goes to the end of the row the caret is drawn on (${afterEnd.selectionHead}, expected ${rowLength * 3 - 1})`)
    assertTrue(Math.abs((await caretY()).y - rowOne - 2 * (await rowHeight())) < 1, 'and is drawn on that row')

    // Selected instead, the row's last letter is in it, and pressed again nothing more is.
    await page.keyboard.press('Home')
    for (const press of ['once', 'twice']) {
      await page.keyboard.press('Shift+End')
      await settle()
      const { length } = await page.evaluate(() => window.getSelection().toString())
      assertTrue(length === rowLength, `Shift+End ${press} selects the whole row (${length} of ${rowLength})`)
    }

    // Words, which wrap behind a space: End stays on the row however often it is pressed.
    await page.evaluate(async () => {
      const note = await window.thockdownNotes.createNote({ initialText: 'the quick brown fox jumps over the lazy dog and runs away from it all '.repeat(12) })
      await window.thockdownSections.setActiveNote('default', note.id)
    })
    await reloadInMode(page, 'edit')
    await page.waitForSelector('.editor-text[contenteditable="true"]')
    await page.waitForTimeout(400)
    await page.click('.editor-text[contenteditable="true"]')
    await page.keyboard.press('Control+Home')
    for (let index = 0; index < 5; index += 1) await page.keyboard.press('ArrowRight')
    await settle()
    const wordRow = (await caretY()).y
    await page.keyboard.press('End')
    await settle()
    const wordEnd = { ...(await caretY()), head: (await debugState()).selectionHead }
    assertTrue(wordEnd.y === wordRow && wordEnd.head > 20, `End in wrapped prose stays on its row (${JSON.stringify(wordEnd)})`)
    await page.keyboard.press('End')
    await settle()
    assertTrue((await debugState()).selectionHead === wordEnd.head, 'pressed again it stays there')
    await page.keyboard.press('Home')
    await settle()
    assertTrue((await debugState()).selectionHead === 0, 'Home goes back to the start of the first row')
    // On the second row: from its end and its middle, pressed once and again.
    await page.keyboard.press('End')
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('ArrowRight')
    await settle()
    const secondRow = wordEnd.head + 1
    for (const press of ['End', 'Home', 'Home', 'End', 'Home']) {
      await page.keyboard.press(press)
      await settle()
      const { selectionHead } = await debugState()
      if (press === 'Home') assertTrue(selectionHead === secondRow && (await caretY()).y > wordRow, `Home goes to the start of the second row (${selectionHead} of ${secondRow})`)
      else assertTrue(selectionHead > secondRow + 20, `End to its end (${selectionHead})`)
    }
    await page.keyboard.press('End')
    await settle()
    const secondEnd = (await debugState()).selectionHead
    await page.keyboard.press('Shift+Home')
    await settle()
    const back = await page.evaluate(() => window.getSelection().toString())
    assertTrue(back.length === secondEnd - secondRow, `Shift+Home selects back to it (${back.length} of ${secondEnd - secondRow})`)
    await page.keyboard.press('Control+Home')
    await page.keyboard.press('Shift+End')
    await settle()
    const selected = await page.evaluate(() => window.getSelection().toString())
    assertTrue(selected.length === wordEnd.head, `Shift+End selects the row (${selected.length} of ${wordEnd.head})`)

    assertTrue(consoleErrors.length === 0, `no console errors (saw: ${JSON.stringify(consoleErrors)})`)

    console.log('\n[verify] ALL CHECKS PASSED')
  } finally {
    await browser?.close()
    server.stop()
  }
  process.exit(process.exitCode ?? 0)
}

main().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
