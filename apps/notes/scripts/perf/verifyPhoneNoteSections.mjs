#!/usr/bin/env node
// The sections of the phone's Notes: the pinned notes as a grid, by date, by
// category and the Trash, what their cards say, and the way from and to an
// open note.
//
//   node apps/notes/scripts/perf/verifyPhoneNoteSections.mjs [--shots=<directory>]
import { runPhoneNotesCheck } from './phoneNotesHarness.mjs'

const HOUR = 3_600_000
const NOTES = [
  ['# The harbor, a plan for the whole book\n\nOpen at night. The lighthouse keeper counts the ships twice, because the first count never agrees with the second, and writes both down in the old ledger that nobody else has opened in thirty years.', ['pinned', 'writing', 'novel'], 0],
  ['# Bergen\n\nTrain at nine. Pack the red tent', ['travel'], 3 * HOUR],
  ['# Packing list\n\n- [ ] stove\n- [ ] matches', ['pinned', 'travel', 'lists'], 30 * HOUR],
  ['# Bread\n\nFlour, water, salt. Fold it every half hour until it holds its shape', ['pinned'], 40 * 24 * HOUR],
  ['# Soup\n\nLeeks first', ['kitchen'], 80 * 24 * HOUR],
  ['Loose thought', [], 400 * 24 * HOUR],
  ['# Letter to Ada\n\nDear Ada, thank you for the book.', ['pinned', 'writing'], 5 * 24 * HOUR],
]

await runPhoneNotesCheck(5396, async ({ page, keyboardSwitch, check, settle, shot, button, tab, start, hold, isOn, mark }) => {
  const card = (title) => page.locator('.windowed-row .mobile-note-card', { hasText: title })
  const texts = (selector) => page.locator(selector).allTextContents()
  const titles = async () => (await texts('.windowed-row :is(.mobile-note-title, .options-music-song-title)')).join('|')
  const isShown = (section) => tab(section).getAttribute('aria-checked').then((checked) => checked === 'true')
  const to = async (section) => { await tab(section).tap(); await settle(400) }

  await start()
  await page.evaluate(async (written) => (await import('/src/notesDatabase.ts')).notesDatabase.create(written), NOTES.map(([text]) => text))
  for (const [text, tags, ageMs] of NOTES) mark(text, { tags, ageMs })
  await start()
  await tab('Notes').tap()
  await settle(700)
  check('the section bar has the lists, the Editor and the guide', (await page.locator('.mobile-soundscape-shell > .sidebar-section-row button').evaluateAll((all) => all.map((one) => one.getAttribute('aria-label')))).join() === 'Pinned notes,By date,By category,Trash,Editor,User guide')
  check('by date is the first', await isShown('By date') && (await titles()).startsWith('The harbor, a plan for the whole book|Bergen|Packing list|Letter to Ada|Bread|Soup|Loose'), await titles())
  const said = await texts('.windowed-row .note-list-modified')
  check('each card says when it was edited', /^\d\d:\d\d$/.test(said[0]) && said.slice(2, 5).join() === '30hago,5dago,40dago', said.join())
  const heights = (selector) => page.locator(selector).evaluateAll((all) => [...new Set(all.map((one) => Math.round(one.getBoundingClientRect().height)))])
  check('and all are one height', (await heights('.windowed-row .mobile-note-card')).length === 1)
  await shot('1-date')

  await to('Pinned notes')
  check('the pinned notes', await titles() === 'The harbor, a plan for the whole book|Packing list|Letter to Ada|Bread', await titles())
  const boxes = await page.locator('.windowed-row .mobile-note-card').evaluateAll((all) => all.map((one) => { const { x, y, width } = one.getBoundingClientRect(); return [x, y, width].map(Math.round) }))
  check('stand three beside each other', boxes[0][1] === boxes[2][1] && boxes[3][1] > boxes[0][1] && boxes[3][0] === boxes[0][0] && new Set(boxes.map(([, , width]) => width)).size === 1, JSON.stringify(boxes))
  check('as high as each other, whatever they say', (await heights('.windowed-row .mobile-note-card')).length === 1)
  const [lines] = await page.locator('.windowed-row .mobile-note-text').evaluateAll((all) => all.map((one) => one.clientHeight / parseFloat(getComputedStyle(one).lineHeight)))
  check('with three rows of text', Math.abs(lines - 3) < 0.05, `${lines}`)
  await shot('2-pinned')

  await to('By category')
  check('by category', (await texts('.mobile-note-categories .options-music-song-heading')).join() === 'kitchen,travel,Uncategorized,writing' && (await texts('.mobile-note-categories .pool-list-album-name')).join() === 'lists,novel', await titles())
  check('a tag\'s own notes come before those of its second tags', await titles() === 'Soup|Bergen|Packing list|Bread|Loose thought|Letter to Ada|The harbor, a plan for the whole book', await titles())
  await shot('3-category')
  await page.locator('.windowed-row', { hasText: 'Packing list' }).tap()
  await page.locator('.mobile-reader .cm-content').waitFor()
  await settle(700)
  check('a note opens from it in the Editor, its section still lit', await isOn('Editor') && await isShown('By category'))
  check('beside the ones it is listed with', await button('Next note').getAttribute('aria-label').then((label) => label.includes('Bread')))
  await to('By date')
  check('a section closes the note and lists its own', await isShown('By date') && await card('Soup').count() === 1)

  await hold('Move Soup')
  await to('Trash')
  check('the Trash has what was moved there', await titles() === 'Soup')
  await shot('4-trash')
  await card('Soup').tap()
  await settle(400)
  check('where no note opens', await titles() === 'Soup')
  await button('New note').tap()
  await page.locator('.mobile-reader .cm-content').waitFor()
  await settle(700)
  check('a note made there is listed by date', await isShown('By date'))
  await shot('5-editor')
  await keyboardSwitch.tap()
  await settle(500)
  await shot('6-keyboard')
  await to('By category')
  await start()
  await settle(700)
  check('the section is the same after a restart', await isShown('By category'))
})
