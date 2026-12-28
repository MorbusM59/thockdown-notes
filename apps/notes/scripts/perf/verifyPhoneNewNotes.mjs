#!/usr/bin/env node
// Making and renaming notes on the phone: a new one in the open folder, open
// in the Editor and saved into its file; the open note renamed by a hold on
// its name, with its edits, its place and its id kept, and what is refused.
//
//   node apps/notes/scripts/perf/verifyPhoneNewNotes.mjs [--shots=<directory>]
import { runPhoneNotesCheck } from './phoneNotesHarness.mjs'

await runPhoneNotesCheck(5398, async ({ page, check, settle, shot, button, start, hold, addFolder }) => {
  const keys = page.keyboard
  const tab = (name) => page.locator(`[role=tab][aria-label="${name}"]`)
  const text = page.locator('.mobile-reader .editor-text')
  const field = page.locator('input.mobile-reader-name')
  const store = (what) => page.evaluate(async (name) => (await import('/src/noteStore.ts'))[name](), what)
  const files = () => page.evaluate(() => Object.keys(window.__phone.texts))
  const file = (name) => page.evaluate((id) => window.__phone.texts[id], name)
  const drafts = () => page.evaluate(() => Object.keys(window.__phone.drafts).length)
  const notice = async () => (await page.locator('.options-music-add-notice').count() ? page.locator('.options-music-add-notice').textContent() : '')
  const name = () => page.locator('.mobile-reader-name').textContent()
  const openId = async () => (await store('readNotes')).open?.id
  const toList = async () => { await button('Back to').tap(); await settle(400) }
  const titles = () => page.locator('.options-music-song-title').allTextContents()
  const rename = async (from, to) => {
    await hold(from)
    await field.fill(to)
    await keys.press('Enter')
    await settle(400)
  }

  await start()
  await tab('Notes').tap()
  await settle()
  // Dimmed, which Playwright takes for no button at all.
  await button('New note').tap({ force: true })
  await settle()
  check('without a folder it says to open one', (await notice()).includes('Open one of your folders'), await notice())
  await addFolder()
  await shot('1-list')
  await button('New note').tap()
  await text.waitFor()
  await settle(700)
  check('a new note opens in the Editor', await tab('Editor').getAttribute('aria-selected') === 'true')
  check('it is an empty file in the folder', await file('New note.md') === '')
  await keys.type('Hello')
  await settle(2500)
  check('typing starts without a tap, and goes into its file', await file('New note.md') === 'Hello', await file('New note.md'))
  await shot('2-new-note')

  const id = await openId()
  await hold('New note')
  check('a hold on its name opens a field with the name in it', await field.inputValue() === 'New note')
  await shot('3-renaming')
  await field.fill('Shopping')
  await keys.press('Escape')
  await settle(300)
  check('Escape gives up the new name, and stays in the Editor', (await files()).includes('New note.md') && await name() === 'New note' && await tab('Editor').getAttribute('aria-selected') === 'true')
  await keys.type(' World')
  await rename('New note', '  Shopping ')
  check('Enter renames the file, its ending kept, with what was just typed', await file('Shopping.md') === 'Hello World' && await file('New note.md') === undefined, JSON.stringify(await files()))
  check('it is the same note, by its new name', await openId() === id && await name() === 'Shopping')
  await keys.type('!')
  await settle(2500)
  check('the text has the keyboard again, and is saved into the renamed file', await file('Shopping.md') === 'Hello World!' && await drafts() === 1, await file('Shopping.md'))
  await rename('Shopping', 'shopping')
  check('a change of capitals alone is a new name too', await file('shopping.md') === 'Hello World!' && await name() === 'shopping', JSON.stringify(await files()))
  await rename('shopping', 'SHORT')
  check('a name another note has is refused, in words', (await notice()).includes('already') && (await files()).includes('shopping.md'), await notice())
  await rename('shopping', '   ')
  check('no name is no change', (await files()).includes('shopping.md') && await name() === 'shopping')
  await page.evaluate(() => { window.__failRenames = true })
  await rename('shopping', 'Other')
  check('a folder that refuses is said, and the name stays', (await notice()).includes('could not be renamed') && await name() === 'shopping', await notice())
  await page.evaluate(() => { window.__failRenames = false })
  await keys.type('?')
  await settle(2500)
  check('and the note goes on being saved', await file('shopping.md') === 'Hello World!?', await file('shopping.md'))
  await toList()
  check('the list has it by its new name', (await titles()).includes('shopping') && !(await titles()).includes('New note'), JSON.stringify(await titles()))
  check('nothing is left to finish', await drafts() === 0)

  await button('New note').tap()
  await settle(900)
  await toList()
  await button('New note').tap()
  await settle(900)
  check('a second new note gets a name of its own', (await files()).includes('New note (1).md') && await name() === 'New note (1)', JSON.stringify(await files()))
  await toList()

  // In a subfolder, from the Notes tab.
  await tab('Notes').tap()
  await page.locator('.options-music-song-title', { hasText: 'plan' }).first().tap()
  await settle(900)
  await rename('plan', 'journey')
  check('a note in a subfolder stays there, a .txt stays one', await file('sub/journey.txt') === 'A plan in a subfolder.', JSON.stringify(await files()))
  await toList()

  // The chapters stay on the tap.
  await page.locator('.options-music-song-title', { hasText: 'book' }).first().tap()
  await settle(900)
  await button('Contents of').tap()
  await settle(300)
  check('a tap on the name still opens the contents', await page.locator('.mobile-note-contents').count() === 1)
  await button('Contents of').tap()
  await settle(300)
  await rename('Contents of', 'novel')
  check('a hold renames a note with chapters', (await files()).includes('novel.md') && !(await files()).includes('book.md'))
  await start()
  await settle(900)
  check('after a restart it is still open', await button('Contents of novel').count() === 1)

  // Cut off right after a rename: the draft still has the old address.
  await page.evaluate(() => {
    const id = 'novel.md'
    const open = JSON.parse(localStorage.getItem('thockdown:open-note'))
    window.__phone.drafts[open] = { base: window.__phone.texts[id], record: JSON.stringify({ address: { id: open, source: 'content://tree/notes', document: 'book.md', name: 'book.md', folder: '' }, edit: { from: 0, to: 0, insert: 'Unsaved. ' }, written: null, writing: null, aside: null }) }
    window.__gone = 'book.md'
    window.__savePhone()
  })
  await page.addInitScript(() => { window.__gone = 'book.md' })
  await start()
  await settle(1200)
  const own = await page.evaluate(() => Object.values(window.__phone.own))
  check('edits left under the old name are kept as a note', own.some((held) => held.startsWith('Unsaved. # The book')) && await drafts() === 0, `${own.length} own, ${await drafts()} drafts, ${await notice()}`)
  await toList()

  await button('Add files').tap()
  await settle(700)
  await page.locator('.options-music-song-title', { hasText: 'Single' }).first().tap()
  await settle(900)
  await hold('Single')
  check('a file added by itself says why it cannot be renamed', await field.count() === 0 && (await notice()).includes('added by itself'), await notice())
})
