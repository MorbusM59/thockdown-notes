#!/usr/bin/env node
// Editing by finger in the phone app's Editor: a hold selects a word and more
// with every further one, a held finger takes the selection with it and
// scrolls at the edges, and the dock's buttons undo, copy, paste and format.
//
//   node apps/notes/scripts/perf/verifyPhoneEditing.mjs [--shots=<directory>]
import { runPhoneNotesCheck } from './phoneNotesHarness.mjs'

await runPhoneNotesCheck(5397, async ({ page, check, settle, shot, button, drag, start, addFolder }) => {
  const cdp = await page.context().newCDPSession(page)
  const text = page.locator('.mobile-reader .editor-text')
  const noteText = () => page.evaluate(async () => (await import('/src/noteStore.ts')).readNoteText())
  const selected = () => page.evaluate(async () => {
    const store = await import('/src/noteStore.ts')
    const caret = store.noteCaret(store.readNotes().open.id)
    return caret ? store.readNoteText().slice(caret.start, caret.end) : null
  })
  const top = () => page.evaluate(() => document.querySelector('.mobile-reader .cm-scroller').scrollTop)
  const tab = (name) => page.locator(`[role=tab][aria-label="${name}"]`)
  const open = async (title) => {
    await tab('Editor').tap()
    await page.locator('.options-music-song-title', { hasText: title }).first().tap()
    await text.waitFor()
    await settle(700)
  }
  /** Where on the screen the middle of the first `words` is, `at` letters into it. */
  const pointOf = (words, at = 1) => page.evaluate(([wanted, into]) => {
    const pane = document.querySelector('.mobile-reader .cm-scroller').getBoundingClientRect()
    const walker = document.createTreeWalker(document.querySelector('.mobile-reader .editor-text'), NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const from = node.data.indexOf(wanted)
      if (from < 0) continue
      const range = document.createRange()
      range.setStart(node, from + into)
      range.setEnd(node, from + into + 1)
      const box = range.getBoundingClientRect()
      if (box.top > pane.top && box.bottom < pane.bottom) return { x: box.left + box.width / 2, y: box.top + box.height / 2 }
    }
    return null
  }, [words, at])
  const touch = (type, at) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [at] : [] })
  const holdAt = async (at) => {
    await touch('touchStart', at)
    await settle(700)
    await touch('touchEnd')
    await settle(200)
  }
  /** Held on `from` until it has the text, then moved to `to` and left there for `restMs`. */
  const holdAndDrag = async (from, to, restMs = 100) => {
    await touch('touchStart', from)
    await settle(350)
    for (let i = 1; i <= 8; i += 1) {
      await touch('touchMove', { x: from.x + ((to.x - from.x) * i) / 8, y: from.y + ((to.y - from.y) * i) / 8 })
      await settle(20)
    }
    await settle(restMs)
    await touch('touchEnd')
    await settle(200)
  }
  const press = async (label) => { await button(label).tap(); await settle(250) }
  const dimmed = (label) => button(label).evaluate((element) => element.classList.contains('is-dimmed'))
  const pressedIn = (label) => button(label).evaluate((element) => element.classList.contains('is-active'))

  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await start()
  await addFolder()

  // ---- Selecting ----

  await open('short')
  const original = await noteText()
  await page.touchscreen.tap(...Object.values(await pointOf('short note')))
  await settle(300)
  check('a tap selects nothing, and cut and copy have nothing to do', await selected() === '' && await dimmed('Cut') && await dimmed('Copy') && await dimmed('Undo'))
  await holdAt(await pointOf('short note', 2))
  check('a hold selects the word under the finger, and its lift leaves it', await selected() === 'short', JSON.stringify(await selected()))
  check('cut and copy light up', !await dimmed('Cut') && !await dimmed('Copy'))
  await shot('1-word')
  await holdAt(await pointOf('short note', 2))
  const more = await selected()
  check('a second hold on it selects more', more.includes('short') && more.length > 'short'.length, JSON.stringify(more))
  await holdAt(await pointOf('open', 1))
  check('a hold on a line with a checkbox leaves the box alone', await selected() === 'open' && await noteText() === original)
  await page.touchscreen.tap(...Object.values(await pointOf('A short', 0)))
  await settle(300)
  check('a tap lets go of it', await selected() === '')

  await holdAndDrag(await pointOf('short note', 2), await pointOf('note with', 2))
  check('a held finger that moves on takes the selection to its box, from the start of the word', await selected() === 'short not', JSON.stringify(await selected()))
  await holdAndDrag(await pointOf('note with', 2), await pointOf('A short', 0))
  check('and backwards from the end of the word', await selected() === 'A short note', JSON.stringify(await selected()))
  await holdAndDrag(await pointOf('short note', 2), await pointOf('open', 1))
  check('and over lines', (await selected()).startsWith('short note') && (await selected()).endsWith('[ ] op'), JSON.stringify(await selected()))
  check('the text is as it was', await noteText() === original)

  // ---- The dock ----

  await holdAt(await pointOf('short note', 2))
  await press('Copy')
  check('copy puts it on the clipboard and leaves the text', await page.evaluate(() => navigator.clipboard.readText()) === 'short' && await noteText() === original)
  await press('Cut')
  check('cut takes it out', await noteText() === original.replace('short', ''), await noteText())
  check('undo lights up', !await dimmed('Undo') && await dimmed('Redo'))
  await press('Undo')
  check('undo brings it back, and redo lights up', await noteText() === original && await dimmed('Undo') && !await dimmed('Redo'))
  await press('Redo')
  check('redo takes it out again', await noteText() === original.replace('short', ''))
  await press('Paste')
  check('paste puts it where the caret is', await noteText() === original, await noteText())
  check('the text has the keyboard after a button', await page.evaluate(() => document.activeElement?.classList.contains('editor-text')))

  await press('Text formats')
  await shot('2-formats')
  await holdAt(await pointOf('note with', 1))
  check('no format is lit in plain text', !await pressedIn('Bold'))
  await press('Bold')
  check('bold marks the selection and lights up', (await noteText()).includes('**note** with') && await pressedIn('Bold'), await noteText())
  await press('Bold')
  check('and takes it off again', await noteText() === original && !await pressedIn('Bold'), await noteText())
  await press('Heading 2')
  check('a heading marks the line', (await noteText()).includes('## A short note') && await pressedIn('Heading 2'))
  await press('Heading 2')
  await press('Bulleted list')
  check('a list marks the line', (await noteText()).includes('- A short note') && await pressedIn('Bulleted list'))
  await press('Undo')
  check('each format is one step to undo', await noteText() === original, await noteText())
  const formats = page.locator('.mobile-editor-formats')
  await press('Editor font')
  check('the font folds out in place of the formats', await formats.count() === 0 && await page.locator('.mobile-reader-font').count() === 1)
  await press('Editor font')
  await press('Back to')

  // ---- A long note ----

  await open('long')
  for (let i = 0; i < 3; i += 1) await drag({ x: 200, y: 600 }, { x: 200, y: 250 }, { restMs: 200 })
  await settle(300)
  const pane = await page.locator('.mobile-reader .cm-scroller').boundingBox()
  const before = await top()
  check('a finger that moves at once scrolls, as ever', before > 300 && await selected() === null, `${before} ${JSON.stringify(await selected())}`)
  await holdAndDrag({ x: 120, y: pane.y + 200 }, { x: 200, y: pane.y + pane.height + 20 }, 1500)
  const after = await top()
  check('held at the bottom edge it scrolls on and selects along', after - before > 200 && (await selected()).length > 500, `${before} ${after} ${(await selected())?.length}`)
  const row = await page.evaluate(() => parseFloat(document.querySelector('.cm6-editor-layer').style.getPropertyValue('--editor-line-height')))
  check('by whole rows', Math.abs(after / row - Math.round(after / row)) < 0.01, `${after} ${row}`)
  await settle(600)
  check('and stands still once lifted', await top() === after)
  await shot('3-long')
  await holdAndDrag({ x: 120, y: pane.y + 300 }, { x: 200, y: pane.y - 20 }, 1000)
  check('and up at the top edge', await top() < after - 100, `${await top()}`)
  const still = await top()
  await touch('touchStart', { x: 120, y: pane.y + pane.height - 8 })
  await settle(1200)
  await touch('touchEnd')
  check('a hold that begins at the edge does not scroll', await top() === still)
  await holdAndDrag({ x: 120, y: pane.y + pane.height - 8 }, { x: 250, y: pane.y + pane.height - 5 }, 800)
  check('nor does selecting along the last row, with a finger that wavers', await top() === still && (await selected()).length < 100, `${await top()} ${still} ${(await selected()).length}`)

  await touch('touchStart', { x: 120, y: pane.y + 200 })
  await settle(400)
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Backspace')
  await touch('touchMove', { x: 200, y: pane.y + 260 })
  await settle(100)
  await touch('touchEnd')
  await page.keyboard.press('Control+z')
  await settle(200)
  check('typing under a held finger ends its hold', (await noteText()).startsWith('# The long note'))
})
