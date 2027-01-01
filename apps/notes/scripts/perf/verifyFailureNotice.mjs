#!/usr/bin/env node
// A failed export raises the escape menu, which says what failed in its
// middle until the reader turns the dial, points at a cell or closes it.
//
//   node apps/notes/scripts/perf/verifyFailureNotice.mjs [screenshot.png]
import { chromium } from 'playwright'
import { startDevServer, waitForAppReady, ensureEditMode } from './perfHarness.mjs'

const failures = []
const check = (label, ok) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`)
  if (!ok) failures.push(label)
}

const server = await startDevServer(5357)
let browser
try {
  browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } })
  await page.goto('http://localhost:5357/')
  await waitForAppReady(page)
  await ensureEditMode(page)
  await page.evaluate(() => {
    // The browser build has no exports of its own.
    window.thockdownExport = {
      selectExportFolder: async () => '/exports',
      exportMarkdown: async () => ({ ok: false, error: 'ENOSPC: no space left on device, write' }),
    }
  })
  await page.click('.editor-text[contenteditable="true"]')
  const label = page.locator('.editor-escape-hold-label')
  const message = 'Markdown not exported: the disk is full'
  const exportNote = async () => {
    await page.keyboard.down('Escape')
    await page.locator('.empty-state-escape-hold button[aria-label="Export"], .editor-stage button[aria-label="Export"]').first().waitFor({ state: 'visible' })
    await page.keyboard.up('Escape')
    await page.locator('.editor-stage button[aria-label="Export"]').first().click()
    await page.waitForTimeout(400)
  }
  await exportNote()
  check('the menu is up and says what failed', (await label.isVisible()) && (await label.innerText()) === message)
  check('in the circle itself, not in the box that names a cell', await page.locator('.editor-escape-hold-label-box').count() === 0)
  if (process.argv[2]) await page.screenshot({ path: process.argv[2] })
  const noteCount = () => page.evaluate(async () => (await window.thockdownNotes.listNotes()).notes.length)
  const notes = await noteCount()
  await page.keyboard.type('was a sad day and ')
  for (const key of ['Enter', 'Tab', 'Space', 'Enter']) await page.keyboard.press(key)
  await page.waitForTimeout(300)
  check('a sentence typed on into it makes no note', await noteCount() === notes && (await label.innerText()) === message)
  const box = await label.boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.move(box.x + box.width / 2 + 3, box.y + box.height / 2)
  check('a pointer moved over the middle leaves it up', (await label.innerText()) === message)
  await page.keyboard.press('ArrowRight')
  check('turning the dial brings the cell names back', await page.locator('.editor-escape-hold-label-box').count() === 1)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)
  check('Escape closes the menu', !(await label.isVisible()))
  await exportNote()
  check('it says so again the next time', (await label.innerText()) === message)
  // The pointer still rests on Export, where it was pressed.
  const other = page.locator('.editor-escape-hold-panel-btn:not([aria-label="Export"])').first()
  await other.hover()
  check('pointing at a cell names it', await page.locator('.editor-escape-hold-label-box').innerText({ timeout: 2000 }).catch(() => '') === await other.getAttribute('aria-label'))
} finally {
  await browser?.close()
  server.stop()
}
if (failures.length > 0) {
  console.error(`\n${failures.length} failed`)
  process.exit(1)
}
process.exit(0)
