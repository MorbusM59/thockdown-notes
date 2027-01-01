#!/usr/bin/env node
// Typing in the phone app's Editor with a connected keyboard, and what is kept
// of it: plain keys, the desktop's rules for lists and tables, the shortcuts,
// the clipboard, undo over a look at the Reader and over a restart, and saving,
// also when the database refuses a while.
//
//   node apps/notes/scripts/perf/verifyPhoneTyping.mjs [--shots=<directory>]
import { runPhoneNotesCheck } from './phoneNotesHarness.mjs'

await runPhoneNotesCheck(5395, async ({ page, check, settle, shot, button, start, addNotes, noteTexts, refuseWrites, toMode }) => {
  const keys = page.keyboard
  const text = page.locator('.mobile-reader .editor-text')
  const noteText = () => page.evaluate(async () => (await import('/src/noteStore.ts')).readNoteText())
  const open = async (title) => {
    await toMode('Editor')
    await page.locator(':is(.options-music-song-title, .mobile-note-title)', { hasText: title }).first().tap()
    await text.waitFor()
    await settle(700)
  }
  const toList = async () => { await button('Back to').tap(); await settle(400) }
  /** One key of a keyboard Playwright does not have, or a character Android's side put together (keyInput.ts, pressKey). */
  const press = (character) => page.evaluate((key) => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })), character)
  /** The note emptied and filled with `lines` by the keyboard, `Enter` between them. */
  const write = async (...lines) => {
    await keys.press('Control+a')
    await keys.press('Backspace')
    for (const [index, line] of lines.entries()) {
      if (index > 0) await keys.press('Enter')
      if (line) await keys.type(line)
    }
    await settle(50)
  }
  const is = async (label, wanted) => { const now = await noteText(); check(label, now === wanted, `${JSON.stringify(now)} for ${JSON.stringify(wanted)}`) }

  await addNotes()
  await open('short')
  await write('Hello World, ')
  await press('ß')
  await keys.type(' ')
  await press('é')
  await keys.type(' @ 7')
  await is('characters are typed as they come', 'Hello World, ß é @ 7')
  check('and the page shows them', (await text.textContent()).includes('Hello World, ß é @ 7'))
  await keys.press('Backspace')
  await keys.press('Backspace')
  await keys.press('Home')
  await keys.press('Delete')
  await is('Backspace and Delete take one away', 'ello World, ß é @')
  await keys.press('End')
  await keys.press('Shift+ArrowLeft')
  await keys.press('Shift+ArrowLeft')
  await keys.type('!')
  await is('typing replaces what Shift and the arrows selected', 'ello World, ß é!')
  await keys.press('Control+Backspace')
  await keys.press('Control+Backspace')
  check('Ctrl+Backspace takes a word away', !(await noteText()).includes('é'))

  await write('- one', 'two', '', 'after')
  await is('Enter goes on with a list, and ends it on an empty item', '- one\n- two\nafter')
  await write('- one', 'two')
  await keys.press('Tab')
  await is('Tab indents a list item', '- one\n   - two')
  await keys.press('Shift+Tab')
  await is('Shift+Tab takes it back', '- one\n- two')
  await write('some words')
  await keys.press('Control+Shift+ArrowLeft')
  await keys.press('Control+b')
  await is('Ctrl+B makes the selection bold', 'some **words**')
  await keys.press('Control+z')
  await is('Ctrl+Z takes that back', 'some words')
  await keys.press('Control+y')
  await is('Ctrl+Y does it again', 'some **words**')
  await write('a title')
  await keys.press('Control+t')
  await is('Ctrl+T makes a heading', '# a title')

  await write('copy me')
  await keys.press('Control+a')
  await keys.press('Control+c')
  await keys.press('End')
  await keys.press('Control+v')
  await is('Ctrl+C and Ctrl+V copy and paste', 'copy mecopy me')
  await keys.press('Control+a')
  await keys.press('Control+x')
  await is('Ctrl+X cuts', '')
  await keys.press('Control+v')
  await is('and what it cut can be pasted', 'copy mecopy me')

  await press('ô')
  await is('typing goes on after it', 'copy mecopy meô')

  await button('Editor font').tap()
  await settle(300)
  await button('Editor font').tap()
  await settle(300)
  await keys.type('.')
  await is('a button of the dock leaves the keyboard with the text', 'copy mecopy meô.')
  await shot('1-typed')

  await keys.press('Escape')
  await page.locator('.mobile-reader .markdown-preview').waitFor()
  await settle(700)
  check('the Reader shows what was typed at once', (await page.locator('.mobile-reader .markdown-preview').textContent()).includes('copy mecopy meô.'))
  await keys.press('Escape')
  await text.waitFor()
  await settle(700)
  await keys.type('X')
  await is('and back in the Editor the caret is where it was', 'copy mecopy meô.X')
  await keys.press('Control+z')
  await keys.press('Control+z')
  check('undo goes on past the look at the Reader', !(await noteText()).includes('.'), await noteText())

  // ---- Saving ----

  const kept = (text) => noteTexts().includes(text)
  await write('one')
  await settle(900)
  check('a note is saved by itself a moment after typing', kept('one'), JSON.stringify(noteTexts()[0]))
  await keys.type(' two')
  await toList()
  await settle(300)
  check('and at once when it is left', kept('one two') && await page.locator(':is(.options-music-song-title, .mobile-note-title)', { hasText: 'one two' }).count() === 1)
  await open('one two')
  await keys.press('Control+End')
  await keys.type(' three')
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))
    delete document.visibilityState
  })
  await settle(150)
  check('and when the app is left', kept('one two three'), JSON.stringify(noteTexts()[0]))

  await start()
  await text.waitFor()
  await settle(900)
  await is('after a restart it is still open', 'one two three')
  await keys.press('Control+z')
  await is('and undo takes back what was typed before it', 'one two')
  for (let i = 0; i < 60; i += 1) await keys.press('Control+z')
  check('to the text the note began with', (await noteText()).startsWith('# Short\n\nA short note'), await noteText())
  await keys.press('Control+Shift+z')
  await keys.press('Control+y')
  await settle(900)
  await start()
  await text.waitFor()
  await settle(900)
  for (let i = 0; i < 70; i += 1) await keys.press('Control+y')
  await is('what was undone can be done again after a restart', 'one two three')
  await settle(700)
  await start()
  await text.waitFor()
  await settle(900)
  for (let i = 0; i < 3; i += 1) await keys.press('Control+z')
  await keys.press('Control+End')
  const back = await noteText()
  await keys.type('!')
  await is('typing after undoing goes on from there', `${back}!`)
  await keys.press('Control+z')
  await keys.press('Control+z')
  await is('and undo has the text from before it still', 'one two three')

  refuseWrites(true)
  await keys.press('Control+End')
  await keys.type(' four')
  await settle(900)
  check('a note that cannot be saved says so', (await page.locator('.mobile-reader-dock [role=alert]').textContent()).includes('could not be saved') && !kept('one two three four'))
  await page.locator('.mobile-reader-dock [role=alert]').tap()
  await toList()
  await settle(300)
  await open('one two three')
  await is('its text is kept meanwhile', 'one two three four')
  refuseWrites(false)
  await keys.press('Control+End')
  await keys.type('!')
  await settle(900)
  check('and saved once it can be', kept('one two three four!'), JSON.stringify(noteTexts()[0]))
  await toList()
  await settle(300)

  // ---- A long note ----

  await open('long')
  for (let i = 0; i < 6; i += 1) { await keys.press('PageDown'); await settle(400) }
  const box = await text.boundingBox()
  await page.touchscreen.tap(200, Math.max(300, box.y))
  await settle(300)
  const top = () => page.evaluate(() => document.querySelector('.mobile-reader .cm-scroller').scrollTop)
  const before = await top()
  await keys.type('typed far down', { delay: 15 })
  await settle(2600)
  check('typing far down a long note leaves the page where it is, saving included', before > 500 && await top() === before, `${before} ${await top()}`)
  check('and is kept', noteTexts().some((held) => held.includes('typed far down')))
  await shot('2-long')

  // Selection, caret and flags are placed against the editor's own frame, so
  // the frame may never scroll. How far something sticks out of it depends on
  // the pane's height, so the check brings its own.
  const moved = await page.evaluate(() => [...document.querySelectorAll('.cm6-editor-layer, .cm6-editor-root')].map((frame) => {
    const probe = document.createElement('div')
    probe.style.cssText = 'position: absolute; top: 100%; width: 1px; height: 50px'
    frame.append(probe)
    frame.scrollTop = 50
    const { scrollTop } = frame
    frame.scrollTop = 0
    probe.remove()
    return scrollTop
  }))
  check("nothing can scroll the editor's own frame", moved.length === 2 && moved.every((px) => px === 0), JSON.stringify(moved))
  await keys.press('Control+End')
  await settle(700)
  for (let i = 0; i < 3; i += 1) await keys.press('Shift+ArrowUp')
  await settle(500)
  const offsets = await page.evaluate(() => {
    const row = parseFloat(document.querySelector('.cm6-editor-layer').style.getPropertyValue('--editor-line-height'))
    const line = document.querySelector('.mobile-reader .cm-line').getBoundingClientRect().top
    return [...document.querySelectorAll('.mobile-reader .thockdown-block-selection')].map((element) => {
      const off = (element.getBoundingClientRect().top - line) / row
      return Math.abs(off - Math.round(off)) * row
    })
  })
  check('a selection at the end of a long note lies on its rows', offsets.length > 0 && offsets.every((off) => off < 0.5), JSON.stringify(offsets))

  await toList()
  await open('one two three')
  await write('Typed on ')
  for (const end = Date.now() + 1800; Date.now() < end;) await keys.type('and on ', { delay: 30 })
  check('a note typed without a rest is saved meanwhile', noteTexts().some((saved) => saved.startsWith('Typed on and on and on')))
})
