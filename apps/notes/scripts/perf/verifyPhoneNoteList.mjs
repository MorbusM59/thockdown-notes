#!/usr/bin/env node
// The phone's list of notes, with fingers: a new note, the filter, the Trash,
// notes copied from the Library, and what an app from before the note database
// left behind.
//
//   node apps/notes/scripts/perf/verifyPhoneNoteList.mjs [--shots=<directory>]
import { runPhoneNotesCheck } from './phoneNotesHarness.mjs'

await runPhoneNotesCheck(5398, async ({ page, check, settle, shot, button, tab, start, hold, addFolder, isOn, noteTexts }) => {
  const keys = page.keyboard
  const text = page.locator('.mobile-reader .editor-text')
  const filter = page.locator('input[aria-label="Filter notes"]')
  const titles = () => page.locator('.windowed-rows .mobile-note-title').allTextContents()
  const are = async (label, ...wanted) => { const now = await titles(); check(label, now.join('|') === wanted.join('|'), now.join('|')) }
  const said = () => page.locator('.windowed-rows .mobile-note-text').allTextContents()
  const notice = async () => (await page.locator('.options-music-add-notice').count() ? page.locator('.options-music-add-notice').textContent() : '')
  const toList = async () => { await button('Back to').tap(); await settle(400) }
  const write = async (...lines) => {
    await button('New note').tap()
    await text.waitFor()
    await settle(700)
    for (const [index, line] of lines.entries()) {
      if (index > 0) await keys.press('Enter')
      await keys.type(line)
    }
    await toList()
  }

  await start()
  await tab('Notes').tap()
  await settle(700)
  check('without notes it says how to begin', (await page.locator('.mobile-notes-empty').textContent()).includes('No notes yet'))
  await shot('1-empty')
  await button('New note').tap()
  await text.waitFor()
  await settle(700)
  check('a new note opens in the Editor', await isOn('Editor') && noteTexts().join() === '')
  await keys.type('# Shopping')
  await keys.press('Enter')
  await keys.type('Milk and bread')
  await settle(900)
  check('typing starts without a tap, and the note is called by its first line', await page.locator('.mobile-reader-name').textContent() === 'Shopping', await page.locator('.mobile-reader-name').textContent())
  await toList()
  await write('Travel', 'To Bergen by train', 'with bread')
  await write('Ideas')
  await are('the last edited note is first', 'Ideas', 'Travel', 'Shopping')
  check('each says what was last written in it', (await said()).join('|') === 'Ideas|with bread|Milk and bread', (await said()).join('|'))
  await shot('2-list')

  await filter.tap()
  await filter.fill('bread')
  await settle(500)
  await are('the filter finds words in the text', 'Travel', 'Shopping')
  check('and shows the line they are in', (await page.locator('.windowed-rows .mobile-note-text').allTextContents()).join('|') === 'with bread|Milk and bread', (await page.locator('.windowed-rows .mobile-note-text').allTextContents()).join('|'))
  await shot('3-filter')
  await filter.fill('BREAD tra')
  await settle(400)
  await are('all the words have to be there', 'Travel')
  await page.locator('.windowed-rows .mobile-note-title').first().tap()
  await text.waitFor()
  await settle(500)
  await toList()
  check('the filter is there still after a note was read', await filter.inputValue() === 'BREAD tra' && (await titles()).length === 1)
  await filter.fill('zebra')
  await settle(400)
  check('nothing found is said', (await page.locator('.mobile-notes-empty').textContent()).includes('No note has'))
  await button('Clear the filter').tap()
  await settle(400)
  await are('cleared, the list is whole again', 'Ideas', 'Travel', 'Shopping')

  await button('Move Travel').tap()
  await settle(300)
  check('a tap on the trash button does nothing', (await titles()).length === 3)
  await hold('Move Travel')
  await are('a hold moves the note to the Trash', 'Ideas', 'Shopping')
  await tab('Trash').tap()
  await settle(400)
  await are('which has it', 'Travel')
  await shot('4-trash')
  await button('Restore Travel').tap()
  await settle(400)
  check('it can be restored', (await titles()).length === 0)
  await tab('By date').tap()
  await settle(400)
  check('to where it was', (await titles()).includes('Travel') && (await titles()).length === 3, (await titles()).join())
  await hold('Move Ideas')
  await tab('Trash').tap()
  await settle(400)
  await hold('Delete Ideas')
  await settle(700)
  check('and deleted for good', (await titles()).length === 0 && !noteTexts().includes('Ideas'))
  await tab('By date').tap()

  await addFolder()
  await hold('Copy the texts of My notes')
  await settle(500)
  check('a folder of the Library is copied to Notes', (await notice()).includes('4 texts are in Notes now'), await notice())
  await page.locator('.options-music-song-title', { hasText: 'short' }).last().tap()
  await settle(900)
  await hold('Copy to Notes')
  check('and the open file', (await notice()).includes('short is in Notes now'), await notice())
  await shot('5-copied')
  await tab('Notes').tap()
  await settle(700)
  check('as notes to write in', (await titles()).filter((title) => title === 'Short').length === 2 && noteTexts().length === 7, (await titles()).join())

  // An app from before the database: a draft its file never got, and a file of its own beside one that is gone.
  await page.evaluate(() => {
    window.__phone.drafts.n1 = { base: 'As it was', record: JSON.stringify({ address: {}, edit: { from: 0, to: 0, insert: 'Unsaved. ' }, written: null, writing: null, aside: null }) }
    window.__phone.drafts.n2 = { base: 'Saved', record: JSON.stringify({ address: {}, edit: { from: 0, to: 0, insert: 'x' }, written: { from: 0, to: 0, insert: 'x' }, writing: null, aside: null }) }
    window.__phone.own['file:///own/Lost.md'] = 'A lost note'
    window.__savePhone()
    const library = JSON.parse(localStorage.getItem('thockdown:notes'))
    library.files.push({ uri: 'file:///own/Gone.md', name: 'Gone.md' }, { uri: 'file:///own/Lost.md', name: 'Lost.md', shelves: ['notes'] })
    localStorage.setItem('thockdown:notes', JSON.stringify(library))
  })
  await start()
  await settle(1500)
  const now = noteTexts()
  check('unsaved edits and the app\'s own files become notes, once', now.includes('Unsaved. As it was') && now.includes('A lost note') && now.length === 9 && await page.evaluate(() => Object.keys(window.__phone.drafts).length) === 0, `${now.length}`)
  await tab('Library').tap()
  await settle(500)
  check('and leave the Library', await page.locator('.options-music-song-title', { hasText: 'Lost' }).count() === 0)
})
