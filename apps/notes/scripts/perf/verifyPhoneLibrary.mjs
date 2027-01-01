/**
 * What the phone's Library does when its files are not as it last saw them:
 * new, gone, gone while they are read, or holding what cannot be rendered. And
 * that none of it writes to one.
 *
 *   node apps/notes/scripts/perf/verifyPhoneLibrary.mjs [--shots=<folder>]
 */
import { runPhoneNotesCheck } from './phoneNotesHarness.mjs'

await runPhoneNotesCheck(5418, async ({ page, check, settle, shot, button, tab, toMode, start, scroller, topText, same, both, openFromList, addNotes }) => {
  const NESTED = `# Nested\n\nBefore it.\n\n${'>'.repeat(3000)} deep\n\nAfter it.\n`
  await page.addInitScript(() => {
    if (!window.__files) return
    const { list, read } = window.__files
    window.__files.list = async (...asked) => {
      if (window.__noFolder) throw new Error('no answer')
      return list(...asked)
    }
    window.__files.read = async (...asked) => {
      if (localStorage.getItem('__gone') === asked[1]) throw new Error('no such file')
      // Withdrawn while it is on its way.
      if (window.__slow) await new Promise((resolve) => setTimeout(resolve, window.__slow))
      return read(...asked)
    }
  })
  const texts = () => page.evaluate(() => JSON.stringify(window.__texts))
  const put = (name, text) => page.evaluate(([file, content]) => {
    if (content === null) delete window.__texts[file]
    else window.__texts[file] = content
    window.__savePhone()
  }, [name, text])
  const row = (title) => page.locator('.windowed-row :is(.options-music-song-title, .mobile-note-title)', { hasText: title }).last()
  const failed = page.locator('.mobile-reader-failed')
  const comeBack = () => page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')) })

  await addNotes()
  await tab('Library').tap()
  await page.evaluate(() => { window.__noFolder = true })
  await button('Add a folder').tap()
  await settle(600)
  check('a folder that cannot be read is not added, as the notice says', await page.locator('.mobile-notes-empty', { hasText: 'The Library is for reading' }).isVisible())
  await page.evaluate(() => { window.__noFolder = false })
  await button('Add a folder').tap()
  await settle(600)

  // From Notes, with the folder changed meanwhile.
  await tab('Notes').tap()
  await put('later.md', '# Later\n\nCame after the folder was added.')
  await tab('Library').tap()
  await settle(600)
  check('a new file is there on coming from Notes', await row('later').isVisible())

  // A link that leads to a file which is gone does not move the note shown next.
  await tab('Notes').tap()
  await row('The long note').tap()
  await toMode('Reader')
  await settle(700)
  await scroller.evaluate((pane) => { pane.scrollTop = 900 })
  await settle(700)
  const stood = await topText()
  await tab('Library').tap()
  await openFromList('short')
  await page.evaluate(() => localStorage.setItem('__gone', 'long.md'))
  await page.locator('.mobile-reader a', { hasText: 'The middle' }).tap()
  await settle(700)
  check('a file that is gone says so', await failed.isVisible())
  await tab('Notes').tap()
  await settle(900)
  const stands = await topText()
  check('and the open note stays where it was read', same(stood, stands), both(stood, stands))
  await page.evaluate(() => localStorage.removeItem('__gone'))
  await tab('Library').tap()
  await settle(900)
  check('back in time, it is read after all', !await failed.isVisible() && (await scroller.textContent()).includes('Paragraph'))

  // Gone between two readings of it, the first not yet done.
  await button('Back to the list').tap()
  await page.evaluate(() => { window.__slow = 1200 })
  await row('later').tap()
  const kept = await page.evaluate(() => window.__texts['later.md'])
  await put('later.md', null)
  await comeBack()
  await settle(400)
  await comeBack()
  await settle(1500)
  check('a file that goes while it is read leaves no blank page', await failed.isVisible())
  await page.evaluate(() => { window.__slow = 0 })
  await put('later.md', kept)

  // What cannot be rendered.
  await put('nested.md', NESTED)
  await button('Back to the list').tap()
  await comeBack()
  await settle(600)
  // React reports the error it hands to the block, which is not one of the page's.
  page.removeAllListeners('pageerror')
  const readable = async () => await tab('Library').count() === 1 && await scroller.count() === 1 && /Before it\..*> deep.*After it\./s.test(await scroller.textContent())
  await row('nested').tap()
  await page.waitForFunction(() => /After it/.test(document.querySelector('.mobile-reader .markdown-preview')?.textContent ?? ''), null, { timeout: 15_000 }).catch(() => {})
  check('a block nested too deep to render shows its source', await readable())
  await shot('nested')
  await start().catch(() => {})
  await page.waitForFunction(() => /After it/.test(document.querySelector('.mobile-reader .markdown-preview')?.textContent ?? ''), null, { timeout: 15_000 }).catch(() => {})
  check('also when the app starts with it', await readable())

  const { 'later.md': later, 'nested.md': nested, ...rest } = JSON.parse(await texts())
  check('no file was written', later === kept && nested === NESTED && Object.keys(rest).length === 4 && await page.evaluate(() => window.__created === undefined))
})
