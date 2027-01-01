// Whether taking a spelling suggestion again and again (Shift+Space) changes
// that word and nothing else, also in a heading a table of contents above it
// lists; and whether Hunspell answers what is typed while it still looks for
// the typos of a page of unknown words.
//
//   node apps/notes/scripts/perf/verifySpellSuggestions.mjs

import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { chromium } from 'playwright'
import { APP_ROOT, startDevServer, waitForAppReady, ensureEditMode, EDITABLE_SELECTOR } from './perfHarness.mjs'

const PORT = 5193
const server = await startDevServer(PORT)
const browser = await chromium.launch()
let failed = false
const check = (name, ok, detail = '') => {
  failed ||= !ok
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail && `  (${detail})`}`)
}
try {
  const page = await browser.newPage({ viewport: { width: 1500, height: 900 } })
  page.setDefaultTimeout(5000)
  page.on('pageerror', (error) => check('no page error', false, String(error)))
  const files = await Promise.all(['aff', 'dic'].map((kind) => readFile(path.join(APP_ROOT, `../../node_modules/dictionary-en/index.${kind}`), 'utf8')))
  await page.addInitScript(([aff, dic]) => {
    const bytes = (text) => new TextEncoder().encode(text)
    window.thockdownSpellCheck = {
      listDictionaries: async () => [],
      readDictionary: async (id) => ({ aff: id === 'en' ? bytes(aff) : null, dic: id === 'en' ? bytes(dic) : null, added: [], removed: [] }),
      listWords: async () => [],
      addWords: async () => true,
      removeWords: async () => true,
    }
  }, files)
  await page.goto(`http://localhost:${PORT}/`)
  await waitForAppReady(page)
  const text = '# Trip\n\n## Table of Contents\n\n- Day walkk\n\n## Day walkk\n\nfar'
  let noteId = null
  const open = async (initialText) => {
    noteId = await page.evaluate(async (wanted) => {
      const note = await window.thockdownNotes.createNote({ initialText: wanted })
      await window.thockdownSections.setActiveNote('default', note.id)
      return note.id
    }, initialText)
    await page.reload()
    await ensureEditMode(page)
  }
  await page.locator('button.spell-check').click()
  // Vite may find Hunspell only now, and reloads the page once it has bundled it.
  await page.waitForTimeout(3000)
  await waitForAppReady(page)
  await open(text)
  await page.waitForTimeout(1500)
  const stored = async () => {
    await page.waitForTimeout(700)
    return page.evaluate(async (id) => (await window.thockdownNotes.loadNote({ id })).text, noteId)
  }
  const outlines = page.locator('.thockdown-spell-outline')
  check('the misspelled words are outlined', await outlines.count() > 0, `${await outlines.count()}`)
  // The number column pushes the text aside with no edit and nothing scrolled.
  const outlineOffset = () => page.evaluate(() => {
    const walker = document.createTreeWalker(document.querySelector('.editor-text'), NodeFilter.SHOW_TEXT)
    while (walker.nextNode() && !walker.currentNode.data.includes('walkk'));
    const range = document.createRange()
    range.selectNode(walker.currentNode)
    return document.querySelector('.thockdown-spell-outline').getBoundingClientRect().left - range.getBoundingClientRect().left
  })
  const offsetBefore = await outlineOffset()
  const numbers = page.getByLabel('Toggle line numbers and review flags').first()
  await numbers.click()
  await page.waitForTimeout(400)
  const offsetWith = await outlineOffset()
  check('the outlines move with the text when line numbers are shown', Math.abs(offsetWith - offsetBefore) <= 1, `${offsetBefore} then ${offsetWith}`)
  await numbers.click()
  await page.waitForTimeout(400)
  await page.locator(`${EDITABLE_SELECTOR} .cm-line`).filter({ hasText: '## Day walkk' }).click()
  await page.keyboard.press('End')
  const seen = []
  for (let turn = 0; turn < 4; turn += 1) {
    await page.keyboard.press('Shift+Space')
    await page.waitForTimeout(turn === 0 ? 600 : 100)
    seen.push(await stored())
  }
  const word = (note) => /^## Day (.*)$/m.exec(note)?.[1]
  const whole = seen.every((note) => note === text.replaceAll('walkk', word(note)))
  check('each turn changes the word, and its entry with it', whole && new Set(seen).size > 1, whole ? seen.map(word).join(', ') : JSON.stringify(seen))

  // A page of words nobody knows, each of which takes Hunspell a while to look for.
  const letters = 'bcdfghklmnprstvwz'
  const nonsense = Array.from({ length: 240 }, (_, index) => [3, 5, 7, 11, 13, 2, 9, 4].map((step, at) => (at % 2 === 0 ? letters[(index * step + at) % 17] : 'aeiou'[(index + step) % 5])).join(''))
  await open(`${nonsense.join(' ')}\n\nend`)
  await page.waitForFunction(() => document.querySelectorAll('.thockdown-spell-outline').length > 50)
  await page.locator(`${EDITABLE_SELECTOR} .cm-line`).last().click()
  await page.keyboard.press('End')
  await page.keyboard.type(' qwzrtpl ')
  const start = Date.now()
  await page.waitForFunction(() => {
    const line = [...document.querySelectorAll('.editor-text .cm-line')].at(-1).getBoundingClientRect()
    return [...document.querySelectorAll('.thockdown-spell-outline')].some((outline) => {
      const { top, bottom } = outline.getBoundingClientRect()
      return (top + bottom) / 2 > line.top && (top + bottom) / 2 < line.bottom
    })
  }, null, { timeout: 20_000 }).catch(() => {})
  const waited = Date.now() - start
  check('a word is checked while others are being looked for', waited < 700, `${waited} ms`)
} finally {
  await browser.close()
  await server.stop()
}
process.exitCode = failed ? 1 : 0
