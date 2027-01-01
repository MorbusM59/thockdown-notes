#!/usr/bin/env node
// The phone's library folder: the notes backed up to it once a day and when
// asked, brought back by an app installed anew, and all written out as files.
// The copies themselves are NoteBackups.java's (NoteBackupsTest.java).
//
//   node apps/notes/scripts/perf/verifyPhoneBackup.mjs [--shots=<directory>]
import { runPhoneNotesCheck } from './phoneNotesHarness.mjs'

await runPhoneNotesCheck(5390, async ({ page, check, settle, shot, button, tab, start, addNotes, noteTexts, reinstall }) => {
  const text = () => page.locator('.mobile-library-folder').textContent()
  const backups = () => page.evaluate(() => window.__backups ?? 0)
  const options = async () => {
    await tab('Options').tap()
    await page.locator('.sidebar-options-section-heading, summary', { hasText: 'Library Folder' }).first().tap()
    await settle(500)
  }
  const write = async (line) => {
    await tab('Notes').tap()
    await button('New note').tap()
    await page.locator('.mobile-reader .editor-text').waitFor()
    await settle(600)
    await page.keyboard.type(line)
    await button('Back to').tap()
    await settle(500)
  }
  await addNotes()
  await options()
  check('without a folder it says that the notes are only here', (await text()).includes('exist only inside this app'))
  await shot('1-none')
  await button('Choose the library folder').tap()
  await settle(900)
  check('a chosen folder has a backup at once', (await text()).includes('"My notes"') && (await text()).includes('Nothing has changed since') && await backups() === 1, await text())
  await shot('2-chosen')
  await tab('Library').tap()
  await settle(700)
  check('and is in the Library', await page.locator('.options-music-song-title', { hasText: 'book' }).count() > 0)
  await write('Written the same day')
  check('there is one backup a day', await backups() === 1)
  await options()
  check('and the options say there is something new', !(await text()).includes('Nothing has changed'))
  await button('Back up now').tap()
  await settle(500)
  check('which can be backed up at any time', await backups() === 2 && (await text()).includes('Nothing has changed'))
  await write('Written before the app is closed in a backup')
  await options()
  await page.evaluate(() => { window.__stallBackups = true })
  await button('Back up now').tap()
  await settle(300)
  await start()
  await options()
  check('one the app was closed in is still to be made', !(await text()).includes('Nothing has changed'), await text())
  await page.evaluate(() => {
    const now = Date.now
    Date.now = () => now() + 25 * 60 * 60 * 1000
    window.__failBackups = true
  })
  await write('Written the day after')
  await options()
  check('a backup that failed is said', (await text()).includes('did not work'))
  await tab('Notes').tap()
  await settle(600)
  check('and in Notes too', (await page.locator('.mobile-notes-dock [role=alert]').textContent()).includes('could not be backed up to "My notes"'))
  await shot('2-failed')
  await options()
  await page.evaluate(() => { window.__failBackups = false })
  await tab('Notes').tap()
  await settle(600)
  check('and made again when the notes are next seen', await backups() === 1 && await page.locator('.mobile-notes-dock [role=alert]').count() === 0)
  await options()
  await button('Export all notes').tap()
  await settle(700)
  const files = Object.entries(await page.evaluate(() => window.__created))
  check('all notes are written out as files', files.length === 7 && files.some(([name, content]) => /^Notes \d{4}-\d\d-\d\d \d{4}\/The book\.md$/.test(name) && content.startsWith('# The book')), files.map(([name]) => name).join())
  check('and it says where', (await page.locator('.options-music-add-notice').textContent()).startsWith('7 notes are in the folder'))
  await shot('3-exported')

  const before = noteTexts().join('|')
  await reinstall()
  await tab('Notes').tap()
  await settle(700)
  check('an app installed anew says where notes come back from', (await page.locator('.mobile-notes-empty').textContent()).includes('they come back from its backup'))
  await options()
  await button('Choose the library folder').tap()
  await settle(1000)
  check('the folder brings the notes back by itself', noteTexts().join('|') === before && (await page.locator('.options-music-add-notice').textContent()).match(/Your notes are back, as they were on .*30/) !== null, `${noteTexts().length}`)
  await tab('Notes').tap()
  await settle(700)
  check('into the list', await page.locator('.windowed-rows .mobile-note-card').count() >= 6)
  await shot('4-back')

  await reinstall({ settingsBack: true })
  await options()
  await button('Choose the library folder').tap()
  await settle(1000)
  check('also when Android brought the settings back', noteTexts().join('|') === before, `${noteTexts().length}`)
  check('and the folder, which the settings name but Android gave no access to, is kept', await page.evaluate(() => (window.__asked ?? []).includes('content://tree/notes')))
})
