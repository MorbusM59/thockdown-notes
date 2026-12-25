// Whether every slot shows the chapters there are, and a change of them is
// made once:
//   - a chapter made, reordered, split off or merged in one slot shows in
//     another slot on the same note, in the order stored;
//   - a second press while a change is still at work does nothing;
//   - merging keeps the chapter when the note it goes into cannot be saved;
//   - an id typed among the tags while a chapter is open is the note's.
//
//   node apps/notes/scripts/perf/verifyChapters.mjs

import { chromium } from 'playwright'
import { startDevServer, waitForAppReady, ensureEditMode, EDITABLE_SELECTOR } from './perfHarness.mjs'

const PORT = 5193
const server = await startDevServer(PORT)
const browser = await chromium.launch()
let failed = false
const check = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  failed ||= !ok
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `\n  got      ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`}`)
}
try {
  const page = await browser.newPage({ viewport: { width: 1800, height: 900 } })
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', (error) => errors.push(String(error)))
  await page.goto(`http://localhost:${PORT}/`)
  await waitForAppReady(page)

  const ids = await page.evaluate(async () => {
    const parent = await window.thockdownNotes.createNote({ initialText: '# Parent' })
    const chapter = async (text) => {
      const { created } = await window.thockdownChapters.createChapter(parent.id)
      await window.thockdownNotes.saveNote({ id: created.id, text })
      return created.id
    }
    const one = await chapter('## One')
    const two = await chapter('## Two')
    await window.thockdownSections.setActiveNote('default', parent.id)
    const second = (await window.thockdownSections.createSection()).find((section) => section.id !== 'default')
    await window.thockdownSections.setActiveNote(second.id, parent.id)
    return { parent: parent.id, one, two }
  })
  await page.reload()
  await ensureEditMode(page)
  await page.waitForFunction((selector) => document.querySelectorAll(selector).length === 2, EDITABLE_SELECTOR)
  await page.waitForTimeout(700)

  const slot = (index) => page.locator('.editor-section-slot[data-section-id]').nth(index)
  const showBar = async (index, label) => {
    const button = slot(index).locator(`button[aria-label="${label}"]`)
    if (await button.count() > 0) await button.click()
  }
  const shown = (index) => slot(index).locator('.chapter-pill[data-chapter-note-id]').evaluateAll((pills) => pills.map((pill) => pill.dataset.chapterNoteId))
  /** The parent's chapters of the reader's own, in the order stored. */
  const storedChapters = () => page.evaluate(async (parent) => {
    const { notes } = await window.thockdownNotes.listNotes()
    const own = new Set(notes.filter((note) => !note.isAutoToc && !note.isAutoOpenItems).map((note) => note.id))
    return (await window.thockdownChapters.listChapters(parent)).map((chapter) => chapter.chapterNoteId).filter((id) => own.has(id))
  }, ids.parent)
  const text = (id) => page.evaluate(async (wanted) => (await window.thockdownNotes.loadNote({ id: wanted }))?.text ?? null, id)
  const press = (index, label) => slot(index).locator(`button[aria-label="${label}"]`)
  const bothShowStored = async (name, count) => {
    const stored = await storedChapters()
    check(`${name}: ${count} chapters`, stored.length, count)
    check(`${name}: the slot it was made in`, await shown(0), stored)
    check(`${name}: the other slot`, await shown(1), stored)
  }

  await showBar(0, 'Show chapters')
  await showBar(1, 'Show chapters')
  await page.waitForTimeout(300)
  await bothShowStored('at first', 2)
  check('the note got its contents chapter once', await page.evaluate(async (parent) => (
    (await window.thockdownNotes.listNotes()).notes.filter((note) => note.isAutoToc && note.chapterParentId === parent).length
  ), ids.parent), 1)

  // Every store call takes a moment, so that a second press comes while the first is at work.
  await page.evaluate(() => {
    const chapters = window.thockdownChapters
    for (const name of ['createChapter', 'removeChapter']) {
      const call = chapters[name].bind(chapters)
      chapters[name] = async (...input) => { await new Promise((resolve) => setTimeout(resolve, 250)); return call(...input) }
    }
    const notes = window.thockdownNotes
    const save = notes.saveNote.bind(notes)
    notes.saveNote = async (input) => { if (window.failSaves) throw new Error('disk full'); return save(input) }
  })

  await slot(0).locator('.chapter-pill.create-pill').dblclick()
  await page.waitForTimeout(1500)
  await bothShowStored('two presses on "new chapter"', 3)

  await page.evaluate(({ parent, one, two }) => (async () => {
    const rest = (await window.thockdownChapters.listChapters(parent)).map((chapter) => chapter.chapterNoteId).filter((id) => id !== one && id !== two)
    await window.thockdownChapters.reorderChapters(parent, [...rest, two, one])
  })(), ids)
  await page.waitForTimeout(300)
  await bothShowStored('reordered', 3)

  // Merging One into Two, which is before it now.
  await slot(0).locator(`.chapter-pill[data-chapter-note-id="${ids.one}"]`).click()
  await page.waitForTimeout(500)
  await page.evaluate(() => { window.failSaves = true })
  await press(0, 'Merge into previous chapter').click()
  await page.waitForTimeout(1200)
  check('a merge that cannot be saved keeps the chapter', [await storedChapters().then((list) => list.includes(ids.one)), await text(ids.one)], [true, '## One'])
  await page.evaluate(() => { window.failSaves = false })
  await slot(0).locator(`.chapter-pill[data-chapter-note-id="${ids.one}"]`).click()
  await page.waitForTimeout(700)
  await press(0, 'Merge into previous chapter').dblclick()
  await page.waitForTimeout(1800)
  check('two presses on "merge" append the chapter once', (await text(ids.two)).split('## One').length - 1, 1)
  await bothShowStored('merged', 2)

  // An id typed while a chapter is open.
  await slot(0).locator(`.chapter-pill[data-chapter-note-id="${ids.two}"]`).click()
  await page.waitForTimeout(500)
  await showBar(0, 'Show tags')
  await slot(0).locator('[aria-label="Tag input"]').click()
  await page.keyboard.type('$HOLIDAY')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(500)
  check('an id typed in a chapter is the note\'s', await page.evaluate(async ({ parent, two }) => {
    const { notes } = await window.thockdownNotes.listNotes()
    const idOf = (id) => notes.find((note) => note.id === id)?.assignedId ?? null
    return [idOf(parent), idOf(two)]
  }, ids), ['HOLIDAY', null])

  check('no page errors', errors, [])
} finally {
  await browser.close()
  await server.stop()
}
process.exitCode = failed ? 1 : 0
