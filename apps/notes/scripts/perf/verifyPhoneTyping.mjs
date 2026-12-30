#!/usr/bin/env node
// Typing in the phone app's Editor with a connected keyboard, and what comes
// of it in the file: plain keys, the desktop's rules for lists and tables, the
// shortcuts, the clipboard, undo over a look at the Reader, and saving -- a
// file's emoji and tabs kept, another program's version kept beside the note,
// a draft finished after the app was cut off.
//
//   node apps/notes/scripts/perf/verifyPhoneTyping.mjs [--shots=<directory>]
import { runPhoneNotesCheck } from './phoneNotesHarness.mjs'

await runPhoneNotesCheck(5395, async ({ page, check, settle, shot, button, start, addFolder }) => {
  const keys = page.keyboard
  const tab = (name) => page.locator(`[role=tab][aria-label="${name}"]`)
  const text = page.locator('.mobile-reader .editor-text')
  const noteText = () => page.evaluate(async () => (await import('/src/noteStore.ts')).readNoteText())
  const file = (name) => page.evaluate((id) => window.__phone.texts[id], name)
  const drafts = () => page.evaluate(() => Object.keys(window.__phone.drafts).length)
  const put = (name, content) => page.evaluate(([id, to]) => { window.__phone.texts[id] = to; window.__savePhone() }, [name, content])
  const open = async (title) => {
    await tab('Editor').tap()
    await page.locator('.options-music-song-title', { hasText: title }).first().tap()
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

  await addFolder()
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

  await toList()
  await settle(300)
  check('a note that was left is in its file, and needs no draft', await file('short.md') === await page.evaluate(() => window.__phone.texts['short.md']) && (await file('short.md')).startsWith('copy me') && await drafts() === 0, `${await file('short.md')} ${await drafts()}`)

  await put('short.md', 'one 🎉\ttwo')
  await open('short')
  await keys.press('Control+Home')
  await keys.press('Delete')
  await keys.type('O')
  await settle(2500)
  await keys.press('Control+End')
  await keys.press('Backspace')
  await keys.type('0')
  await settle(2500)
  check('what stands between two edits of a line stays in the file', await file('short.md') === 'One 🎉\ttw0', JSON.stringify(await file('short.md')))
  await toList()
  await settle(300)

  const held = '# Heading 🎉\r\n\r\n\ttabbed 日本\r\nlast'
  await put('short.md', held)
  await open('short')
  await keys.press('Control+End')
  await keys.type(' words')
  await settle(700)
  check('half a second after an edit it is in the app\'s storage', await drafts() === 1 && await file('short.md') === held)
  await settle(1700)
  check('after two seconds only the edit is in the file', await file('short.md') === `${held} words`, JSON.stringify(await file('short.md')))
  check('and writing it moved nothing', (await noteText()).endsWith('last words') && await page.evaluate(() => window.__writes) >= 1)

  await keys.type(' more')
  await put('short.md', `${held} by another`)
  await settle(2500)
  check('another program\'s version is kept beside the note', await file('short (other version).md') === `${held} by another` && await file('short.md') === `${held} words more`, JSON.stringify(await page.evaluate(() => window.__phone.texts['short (other version).md'])))

  await put('short.md', 'changed while away')
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await settle(600)
  await is('a file changed while nothing was typed shows its new text', 'changed while away')

  await keys.press('Control+End')
  await keys.type(', then cut off')
  await page.evaluate(() => { window.__failWrites = true })
  await settle(2300)
  check('what cannot be written stays in the app\'s storage', await file('short.md') === 'changed while away' && await drafts() === 1)
  await start()
  await text.waitFor()
  await settle(1500)
  await is('the next start has it', 'changed while away, then cut off')
  check('and puts it into the file', await file('short.md') === 'changed while away, then cut off')
  await toList()
  await settle(300)
  check('and lets go of the draft', await drafts() === 0)
  check('the other version is a note in the list', await page.locator('.options-music-song-title', { hasText: 'short (other version)' }).count() === 1)

  await open('book')
  await keys.press('Control+End')
  await keys.type(' Edited as the file went.')
  await page.evaluate(() => { window.__gone = 'book.md' })
  await toList()
  await settle(300)
  await page.locator('.options-music-song-title', { hasText: 'book' }).first().tap()
  await settle(700)
  check('the edits of a note whose file is gone are a note of the app\'s own', await page.evaluate(() => Object.values(window.__phone.own).some((own) => own.startsWith('# The book') && own.endsWith('Edited as the file went.'))) && await drafts() === 0)
  await toList()
  await shot('3-gone')
  await page.evaluate(() => { window.__gone = undefined })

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
  check('and is in the file', (await file('long.md')).includes('typed far down'))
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
})
