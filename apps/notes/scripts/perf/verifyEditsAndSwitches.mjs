#!/usr/bin/env node
// Live-browser check of two things no unit test reaches, because both are
// wiring between the slot, the editor and the database:
//   - an edit a control makes (toolbar, replace all, table of contents) is one
//     undo step, keeps the caret where it was in the text, and never takes
//     text the reader wrote;
//   - a note that loads slowly does not take the slot from the note opened
//     after it, nor the typing in it;
//   - an edit of a note in one slot leaves the caret and the undo of the same
//     note in another slot where they were in the text.
import { chromium } from 'playwright'
import { startDevServer, waitForAppReady, ensureEditMode, ensurePreviewMode, EDITABLE_SELECTOR } from './perfHarness.mjs'

const port = 5189
let failures = 0
function check(name, actual, expected) {
  const ok = actual === expected
  if (!ok) failures += 1
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `\n  got      ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`}`)
}

const server = await startDevServer(port)
let browser
try {
  browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1500, height: 900 } })
  page.setDefaultTimeout(6000)
  const errors = []
  page.on('pageerror', (error) => errors.push(String(error)))
  await page.goto(`http://localhost:${port}/`)
  await waitForAppReady(page)

  let noteId = null
  const open = async (text) => {
    noteId = await page.evaluate(async (initialText) => {
      const note = await window.thockdownNotes.createNote({ initialText })
      await window.thockdownSections.setActiveNote('default', note.id)
      return note.id
    }, text)
    await page.reload()
    await ensureEditMode(page)
    await page.waitForTimeout(400)
  }
  const stored = async (id = noteId) => {
    await page.waitForTimeout(700)
    return page.evaluate(async (wanted) => (await window.thockdownNotes.loadNote({ id: wanted })).text, id)
  }
  const clickEndOfLine = async (line) => {
    await page.locator(`${EDITABLE_SELECTOR} .cm-line`).filter({ hasText: line }).last().click()
    await page.keyboard.press('End')
  }
  const press = (label) => page.locator(`button.btn-icon[data-tooltip*="${label}"]`).first().click()
  const undo = () => page.keyboard.press('Control+z')

  await open('# Title\n\nsome words')
  await clickEndOfLine('some words')
  await page.keyboard.type(' typed')
  await page.waitForTimeout(700)
  await page.keyboard.press('Shift+Home')
  await press('Bold')
  check('bold wraps the selection', await stored(), '# Title\n\n**some words typed**')
  await undo()
  check('undo takes back the bold and nothing else', await stored(), '# Title\n\nsome words typed')
  await page.keyboard.press('End')
  await press('ulleted list')
  check('the list button makes an item', await stored(), '# Title\n\n- some words typed')
  await undo()
  check('undo takes back the item', await stored(), '# Title\n\nsome words typed')

  // Replace in both views, over text whose lower case is longer than it is.
  const places = '# İzmir\n\nİstanbul Foo one\n\nfoo two\n\nfoo three\n\nfoo four'
  const pressFind = (label) => page.locator(`button[aria-label="${label}"]`).first().click()
  const searchFor = async (find, replaceWith) => {
    await page.keyboard.press('Control+h')
    const keepCase = page.locator('button[aria-label="Keep case"]')
    if (await keepCase.getAttribute('aria-pressed') === 'false') await keepCase.click()
    await page.locator('.search-input-field').first().fill(find)
    await page.locator('input[placeholder="Replace..."]').fill(replaceWith)
    await page.waitForTimeout(700)
  }
  await open(places)
  await searchFor('foo', 'bar')
  await pressFind('Replace all')
  check('replace all replaces each match and nothing beside it', await stored(), places.replaceAll('foo', 'bar').replace('Foo', 'Bar'))
  await open(places)
  await ensurePreviewMode(page)
  await searchFor('foo', 'bar')
  await page.locator('.find-hit-item').nth(1).click()
  await pressFind('Replace')
  // The match replaced is gone from the list: the press after it marks the next one, the one after that replaces it.
  await page.waitForTimeout(500)
  await pressFind('Replace')
  await page.waitForTimeout(200)
  await pressFind('Replace')
  check('replace in the reader goes on from the match replaced', await stored(), places.replace('foo two', 'bar two').replace('foo three', 'bar three'))

  const trip = '# Trip\n\n- passport\n- tickets\n\n## Day\n\nWalk.'
  await open(trip)
  await clickEndOfLine('Walk.')
  await press('table of contents')
  const withToc = '# Trip\n\n## Table of Contents\n\n- Day\n\n- passport\n- tickets\n\n## Day\n\nWalk.'
  check('the table of contents goes above the reader\'s list', await stored(), withToc)
  await page.keyboard.type(' Far.')
  check('the caret stayed at the end of its line', await stored(), `${withToc} Far.`)
  await clickEndOfLine('## Day')
  await page.keyboard.type(' one two')
  check('a heading typed in reads as typed, and its entry follows', await stored(), `${withToc.replaceAll('Day', 'Day one two')} Far.`)
  await press('table of contents')
  check('removing it leaves the list', await stored(), `${trip.replace('Day', 'Day one two')} Far.`)
  await undo()
  check('undo brings it back', await stored(), `${withToc.replaceAll('Day', 'Day one two')} Far.`)

  // A chapter opened slowly, then another at once, and typing in that one.
  const ids = await page.evaluate(async () => {
    const parent = await window.thockdownNotes.createNote({ initialText: '# Parent' })
    const chapter = async (text) => {
      const { created } = await window.thockdownChapters.createChapter(parent.id)
      await window.thockdownNotes.saveNote({ id: created.id, text })
      return created.id
    }
    const slow = await chapter('## Slowone')
    const fast = await chapter('## Fastone')
    await window.thockdownSections.setActiveNote('default', parent.id)
    return { parent: parent.id, slow, fast }
  })
  await page.reload()
  await ensureEditMode(page)
  await page.waitForTimeout(600)
  await page.evaluate((slow) => {
    const load = window.thockdownNotes.loadNote.bind(window.thockdownNotes)
    window.thockdownNotes.loadNote = async (input) => {
      const loaded = await load(input)
      if (input.id === slow && window.isSlow) await new Promise((resolve) => setTimeout(resolve, 1500))
      return loaded
    }
    window.isSlow = true
  }, ids.slow)
  await page.locator('button[aria-label="Show chapters"]').click()
  // The chapters' pills, in the order they were made; a pill's label is a shortened heading.
  const pills = page.locator('.chapter-pill:has(.tag-pill-label)')
  const slowPill = pills.nth(0)
  const fastPill = pills.nth(1)
  await slowPill.click()
  await page.waitForTimeout(100)
  await fastPill.click()
  await page.waitForTimeout(400)
  await clickEndOfLine('Fastone')
  await page.keyboard.type(' typed while the first one loads', { delay: 60 })
  await page.evaluate(() => { window.isSlow = false })
  check('typing stays in the note opened last', await stored(ids.fast), '## Fastone typed while the first one loads')
  check('and out of the slow one', await stored(ids.slow), '## Slowone')

  // Back to the note on screen while another loads: its caret must come back.
  await page.evaluate(() => { window.isSlow = true })
  await page.locator('button[aria-label="Show chapters"]').click()
  await slowPill.click()
  await page.waitForTimeout(100)
  await fastPill.click()
  await page.waitForTimeout(2000)
  check('the note on screen kept the slot', await page.locator(EDITABLE_SELECTOR).innerText(), '## Fastone typed while the first one loads')

  check('and its caret', await page.locator('.thockdown-block-caret').count() > 0, true)
  // One note in two slots: a heading typed in one, whose entry in the table of
  // contents makes the edit two ranges, around the caret in the other.
  await page.evaluate(() => { window.isSlow = false })
  const twoSlots = '# Trip\n\n## Table of Contents\n\n- Day\n- Night\n\n## Day\n\nWalk\n\n## Night'
  await open(twoSlots)
  await page.evaluate(async (id) => {
    const second = (await window.thockdownSections.createSection()).find((section) => section.id !== 'default')
    await window.thockdownSections.setActiveNote(second.id, id)
  }, noteId)
  await page.reload()
  await page.waitForFunction((selector) => document.querySelectorAll(selector).length === 2, EDITABLE_SELECTOR)
  await page.waitForTimeout(600)
  const lineIn = (slot, text) => page.locator('.editor-section-slot[data-section-id]').nth(slot).locator(`${EDITABLE_SELECTOR} .cm-line`).filter({ hasText: text }).last()
  await lineIn(0, 'Walk').click()
  await page.keyboard.press('End')
  await page.keyboard.type(' far')
  await page.waitForTimeout(100)
  await lineIn(1, '## Night').click()
  await page.keyboard.press('End')
  await page.keyboard.type('s')
  await page.waitForTimeout(100)
  await page.locator('.editor-section-slot[data-section-id]').nth(0).locator(EDITABLE_SELECTOR).focus()
  await page.keyboard.type('!')
  const typedInBoth = twoSlots.replaceAll('Night', 'Nights').replace('Walk', 'Walk far!')
  check('the caret in the other slot stayed in its line', await stored(), typedInBoth)
  await undo()
  await undo()
  check('and undo there takes back only what was typed there', await stored(), typedInBoth.replace(' far!', ''))

  check('no page errors', errors.join('\n'), '')
} finally {
  await browser?.close()
  await server.stop()
}
process.exitCode = failures > 0 ? 1 : 0
