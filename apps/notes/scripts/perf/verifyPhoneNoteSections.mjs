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

await runPhoneNotesCheck(5396, async ({ page, keyboardSwitch, noteButton, holdAt, check, settle, shot, button, tab, start, hold, isOn, mark }) => {
  const card = (title) => page.locator('.windowed-row .mobile-note-card', { hasText: title })
  const texts = (selector) => page.locator(selector).allTextContents()
  const titles = async () => (await texts('.windowed-row :is(.mobile-note-title, .options-music-song-title)')).join('|')
  const isShown = (section) => tab(section).getAttribute('aria-checked').then((checked) => checked === 'true')
  /** What is lit in the section bar: always one button. */
  const lit = () => page.locator('.mobile-soundscape-shell > .sidebar-section-row button.is-active').evaluateAll((all) => all.map((one) => one.getAttribute('aria-label').split(',')[0]).join())
  const isNoteUp = (mode) => page.locator(mode === 'Editor' ? '.mobile-reader .cm-content' : '.mobile-reader .markdown-preview').isVisible()
  const to = async (section) => { await tab(section).tap(); await settle(400) }

  await start()
  await page.evaluate(async (written) => (await import('/src/notesDatabase.ts')).notesDatabase.create(written), NOTES.map(([text]) => text))
  for (const [text, tags, ageMs] of NOTES) mark(text, { tags, ageMs })
  await start()
  await tab('Notes').tap()
  await settle(700)
  check('the section bar has the lists, the note and the guide', (await page.locator('.mobile-soundscape-shell > .sidebar-section-row button').evaluateAll((all) => all.map((one) => one.getAttribute('aria-label')))).join() === 'Pinned notes,By date,By category,Trash,Open note, in the Editor. Hold for the Reader,User guide')
  check('a list is lit, the note button is not', await lit() === 'By date', await lit())
  await noteButton.tap()
  await settle()
  check('which leads nowhere before a note was open', await lit() === 'By date')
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
  check('a note opens from it in the Editor, its button the only one lit', await isNoteUp('Editor') && await lit() === 'Open note', await lit())
  await noteButton.tap()
  await settle()
  check('a tap there stays at the note', await isNoteUp('Editor'))
  await holdAt(noteButton)
  check('a hold goes to the Reader, as its icon says', await isNoteUp('Reader') && await lit() === 'Open note' && await noteButton.locator('.fa-tablet-screen-button').count() === 1)
  await holdAt(noteButton)
  check('and back', await isNoteUp('Editor') && await noteButton.locator('.fa-pen-to-square').count() === 1)
  await page.locator('[aria-label="User guide"]').first().tap()
  await settle()
  check('the guide is lit alone while it is up', await lit() === 'Close the user guide', await lit())
  await noteButton.tap()
  await settle()
  check('and the note button returns from it', await lit() === 'Open note' && await isNoteUp('Editor'))
  check('beside the ones it is listed with', await button('Next note').getAttribute('aria-label').then((label) => label.includes('Bread')))
  await to('By date')
  check('a section closes the note and lists its own', await isShown('By date') && await card('Soup').count() === 1)

  await holdAt(noteButton)
  check('a hold in a list switches the mode and stays there', await isOn('Reader') && await lit() === 'By date')
  await shot('1-date-reader')
  await noteButton.tap()
  await settle(700)
  check('a tap returns to the last note, in that mode', await lit() === 'Open note' && await isNoteUp('Reader') && (await page.locator('.mobile-reader .markdown-preview').textContent()).includes('Packing list'))
  await to('By date')
  await card('Bread').tap()
  await settle(700)
  check('a note opens in that mode too', await isNoteUp('Reader'))
  await to('By date')
  await start()
  await settle(700)
  await noteButton.tap()
  await settle(700)
  check('the last note is known after a restart', (await page.locator('.mobile-reader .markdown-preview').textContent()).includes('Bread'))
  await to('By date')
  await card('Soup').tap()
  await settle(700)
  await to('By date')

  await hold('Move Soup')
  await noteButton.tap()
  await settle()
  check('a note in the Trash is not returned to', await lit() === 'By date')
  await to('Trash')
  check('the Trash has what was moved there', await titles() === 'Soup')
  await shot('4-trash')
  await card('Soup').tap()
  await settle(400)
  check('where no note opens', await titles() === 'Soup')
  await button('New note').tap()
  await page.locator('.mobile-reader .cm-content').waitFor()
  await settle(700)
  check('a new note is in the Editor, whatever the mode was', await isNoteUp('Editor') && await isOn('Editor'))
  await shot('5-editor')
  await button('Back to the list').tap()
  await settle()
  check('and listed by date', await isShown('By date') && await isOn('Editor'))
  await noteButton.tap()
  await settle(700)
  await keyboardSwitch.tap()
  await settle(500)
  await shot('6-keyboard')
  await to('By category')
  await start()
  await settle(700)
  check('the section is the same after a restart', await isShown('By category'))
})
