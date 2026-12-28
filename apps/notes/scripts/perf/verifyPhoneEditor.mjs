#!/usr/bin/env node
// The phone app's Editor tab, with fingers: the open note in its boxes, every
// row on the grid, moved a row at a time by a finger, the caret put on the box
// tapped, no field an on-screen keyboard would open for, the place kept
// between the Editor and the Reader both ways and over a reload, the
// contents, the scrollbar and the Editor's own font.
//
//   node apps/notes/scripts/perf/verifyPhoneEditor.mjs [--shots=<directory>]
import { runPhoneNotesCheck } from './phoneNotesHarness.mjs'

await runPhoneNotesCheck(5394, async ({ page, check, settle, shot, button, start, drag, hold, scroller, topText, addFolder }) => {
  const tab = (name) => page.locator(`[role=tab][aria-label="${name}"]`)
  const text = page.locator('.mobile-reader .editor-text')
  const toEditor = async () => { await tab('Editor').tap(); await text.waitFor(); await settle(700) }
  const toReader = async () => { await tab('Notes').tap(); await scroller.waitFor(); await settle(900) }

  /** The rows on screen: the text one row below the top, and how far any row is off the grid. */
  const look = () => page.evaluate(() => {
    const pane = document.querySelector('.mobile-reader .cm-scroller')
    const content = pane.querySelector('.cm-content')
    const layer = document.querySelector('.cm6-editor-layer').style
    const row = parseFloat(layer.getPropertyValue('--editor-line-height'))
    const cell = parseFloat(layer.getPropertyValue('--editor-cell-width'))
    const box = pane.getBoundingClientRect()
    const range = document.caretRangeFromPoint(box.left + cell, box.top + parseFloat(content.style.paddingTop) + 1.5 * row)
    const line = range && (range.startContainer.nodeType === 3 ? range.startContainer.parentElement : range.startContainer).closest('.cm-line')
    return {
      top: pane.scrollTop,
      offGrid: Math.abs(pane.scrollTop / row - Math.round(pane.scrollTop / row)) * row,
      line: line?.textContent.slice(0, 14) ?? '',
      row,
      cell,
      family: getComputedStyle(content).fontFamily,
      width: pane.scrollWidth - pane.clientWidth,
      visible: getComputedStyle(content).visibility,
    }
  })
  const caret = () => page.evaluate(() => {
    const box = document.querySelector('.mobile-reader .thockdown-block-caret')?.getBoundingClientRect()
    return box ? { x: box.x, y: box.y, width: box.width, height: box.height } : null
  })
  const paragraph = (line) => Number(/^Paragraph (\d+)/.exec(line)?.[1] ?? NaN)

  /** A flick, at a finger's own rate: the harness's `drag` takes too long between its moves to be one. */
  const swipe = async () => {
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Input.synthesizeScrollGesture', { x: 200, y: 600, yDistance: -350, speed: 3000, gestureSourceType: 'touch', preventFling: false })
    await cdp.detach()
  }

  await addFolder()
  check('both tabs show the one list', await (async () => { await tab('Editor').tap(); await settle(); return page.locator('.options-music-song-title', { hasText: 'long' }).last().isVisible() })())
  await page.locator('.options-music-song-title', { hasText: 'long' }).last().tap()
  await text.waitFor()
  await settle(900)
  await shot('1-editor')
  let at = await look()
  check('a note tapped in the Editor tab opens in the Editor, from its start', at.top === 0 && at.visible === 'visible', JSON.stringify(at))
  check('its rows fit the page', at.width <= 0, `${at.width}`)
  check('nothing on it opens a keyboard', await text.evaluate((el) => !el.isContentEditable && !el.closest('input, textarea') && el === document.activeElement))
  check('the caret stands at the start', (await caret()) !== null)

  await drag({ x: 200, y: 600 }, { x: 200, y: 300 }, { steps: 12, restMs: 200 })
  await settle(400)
  at = await look()
  check('a finger moves the text, by whole rows', at.top > 100 && at.offGrid < 0.5, JSON.stringify(at))
  const slow = at.top
  await swipe()
  await settle(60)
  const lifted = (await look()).top
  await settle(3000)
  at = await look()
  check('a swipe goes on after the lift, and ends on the grid', lifted > slow && at.top > lifted && at.offGrid < 0.5, `${slow}, ${lifted}, ${JSON.stringify(at)}`)

  const pane = await page.locator('.mobile-reader .cm-scroller').boundingBox()
  // On a row of text: an empty one has the caret at its start wherever it is tapped.
  const tapRow = await page.evaluate(({ x, y, row }) => [6, 7, 8].find((n) => document.elementFromPoint(x, y + n * row)?.closest('.cm-line')?.textContent.length > 20), { x: pane.x + 40, y: pane.y, row: at.row })
  const tapAt = { x: pane.x + at.cell * 8.9, y: pane.y + at.row * tapRow }
  await page.touchscreen.tap(tapAt.x, tapAt.y)
  await settle(400)
  await shot('2-caret')
  const placed = await caret()
  check('a tap puts the caret on the box under the finger', placed !== null && tapAt.x >= placed.x - 1 && tapAt.x <= placed.x + placed.width + 1 && Math.abs(placed.y + placed.height / 2 - tapAt.y) <= at.row / 2 + 1, `${JSON.stringify(tapAt)} ${JSON.stringify(placed)}`)
  check('and moves nothing', (await look()).top === at.top)
  await page.keyboard.press('ArrowRight')
  await settle(200)
  check('the arrow keys move it on by a box', Math.abs((await caret()).x - placed.x - at.cell) < 1.5, `${JSON.stringify(placed)} ${JSON.stringify(await caret())}`)
  await page.keyboard.type('x')
  await settle(200)
  check('nothing changes the text yet', await page.evaluate(async () => (await import('/src/noteStore.ts')).readNoteText() === window.__texts['long.md']) && !(await text.textContent()).includes('xx'))

  // The place, over and back without moving in between: it must not creep.
  const left = await look()
  const readerSaw = []
  for (let i = 0; i < 3; i += 1) {
    await page.keyboard.press('Escape')
    await scroller.waitFor()
    await settle(900)
    readerSaw.push((await topText()).text)
    await page.keyboard.press('Escape')
    await text.waitFor()
    await settle(700)
  }
  await shot('3-back')
  check('Escape goes to the Reader and back, at the same text', readerSaw.every((seen) => Math.abs(paragraph(seen) - paragraph(left.line || readerSaw[0])) <= 1 || !left.line.startsWith('Paragraph')), `${left.line}: ${readerSaw.join(', ')}`)
  check('and the Editor stands where it was', Math.abs((await look()).top - left.top) <= left.row, `${left.top} then ${(await look()).top}`)
  check('with its caret', (await caret()) !== null)

  await toReader()
  for (let i = 0; i < 5; i += 1) { await drag({ x: 200, y: 650 }, { x: 200, y: 150 }, { steps: 5, stepMs: 8 }); await settle(300) }
  await settle(2500)
  const read = (await topText()).text
  await toEditor()
  await shot('4-from-reader')
  at = await look()
  const near = await page.evaluate(() => {
    const top = document.querySelector('.mobile-reader .cm-scroller').getBoundingClientRect().top
    return [...document.querySelectorAll('.mobile-reader .cm-line')].filter((line) => line.getBoundingClientRect().bottom > top).slice(0, 3).map((line) => line.textContent.slice(0, 14))
  })
  check('the Editor opens where the Reader was', near.some((line) => paragraph(line) === paragraph(read)), `${read}: ${near.join(' | ')}`)
  check('on the grid', at.offGrid < 0.5)

  await start()
  await text.waitFor()
  await settle(1500)
  check('and there again after the app was closed', (await look()).line === at.line, `${at.line} then ${(await look()).line}`)

  await button('Contents of').tap()
  await settle(500)
  await page.locator('.mobile-note-contents button', { hasText: 'Halfway' }).tap()
  await text.waitFor()
  await settle(800)
  await shot('5-contents')
  const heading = await page.locator('.mobile-reader .cm-line', { hasText: '## Halfway' }).boundingBox()
  check('the contents go to a chapter', heading !== null && Math.abs(heading.y - pane.y - 1.5 * at.row) <= at.row, JSON.stringify(heading))
  const there = await caret()
  check('and take the caret along', there !== null && Math.abs(there.y - heading.y) < at.row, JSON.stringify(there))

  const rail = await page.locator('.mobile-editor-scrollbar').boundingBox()
  await page.touchscreen.tap(rail.x + 2, rail.y + rail.height - 3)
  await settle(3000)
  const ended = await page.locator('.mobile-reader .cm-scroller').evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop)
  await shot('6-end')
  check('a tap anywhere on the scrollbar\'s column travels there', Math.abs(ended) < 1, `${ended} left`)
  const thumb = await page.locator('.mobile-editor-scrollbar .thockdown-scroll-thumb').boundingBox()
  const grab = { x: rail.x + 2, y: thumb.y + thumb.height / 2 }
  await drag(grab, { x: grab.x, y: rail.y + rail.height * 0.4 }, { steps: 12 })
  await settle(500)
  at = await look()
  check('and the thumb is dragged from beside it', at.top > 500 && at.offGrid < 0.5 && await page.locator('.mobile-reader .cm-scroller').evaluate((el) => el.scrollTop / (el.scrollHeight - el.clientHeight)) < 0.6, JSON.stringify(at))

  const before = await look()
  await button('Editor font').tap()
  await settle(700)
  await shot('7-font')
  await page.locator('.mobile-reader-font button').nth(1).tap()
  await page.evaluate(async () => (await import('/src/noteStore.ts')).setEditorFont({ sizePx: 20 }))
  await settle(1000)
  at = await look()
  await shot('8-larger')
  check('another font and size stay at the paragraph', at.family !== before.family && at.row > before.row && Math.abs(paragraph(at.line) - paragraph(before.line)) <= 1, `${JSON.stringify(before)} ${JSON.stringify(at)}`)
  check('on a grid of its own', at.offGrid < 0.5 && at.width <= 0, JSON.stringify(at))
  await toReader()
  check('and the Reader keeps its own', await scroller.evaluate((el) => getComputedStyle(el).fontSize) === '16px')
  await toEditor()
  await button('Editor font').tap()

  await tab('Notes').tap()
  await tab('Editor').tap()
  await text.waitFor()
  await settle(700)
  await hold('Next')
  check('a hold on next goes to the next chapter or the end', (await look()).top !== at.top)
  await button('Next note').tap()
  await settle(900)
  await shot('9-next')
  check('a tap opens the next note, in the Editor', (await text.textContent()).startsWith('# Short'), (await text.textContent()).slice(0, 20))
  await button('Back to the list').tap()
  await settle(500)
  check('and the list is there again', await button('Add a folder').isVisible())
  await tab('Notes').tap()
  await settle(300)
  await page.locator('.options-music-song-title', { hasText: 'book' }).last().tap()
  await scroller.waitFor()
  check('a note tapped in the Notes tab opens in the Reader', await scroller.isVisible())

  // A list without an empty line in it, one item inside another now and then: item N is on line N.
  await page.evaluate(() => { window.__texts['short.md'] = ['# A list', ...Array.from({ length: 150 }, (_, i) => `${i % 5 === 4 ? '  ' : ''}- Item ${i + 1} of the list`)].join('\n') })
  await button('Back to the list').tap()
  await page.locator('.options-music-song-title', { hasText: 'short' }).last().tap()
  await scroller.waitFor()
  await settle(900)
  const item = (line) => Number(/Item (\d+)/.exec(line)?.[1] ?? NaN)
  const itemRead = () => scroller.evaluate((el) => {
    const top = el.getBoundingClientRect().top + 30
    return [...el.querySelectorAll('li')].filter((li) => li.getBoundingClientRect().bottom > top && !li.querySelector('li')).at(0)?.textContent ?? ''
  })
  for (let i = 0; i < 4; i += 1) { await drag({ x: 200, y: 650 }, { x: 200, y: 150 }, { steps: 5, stepMs: 8 }); await settle(200) }
  await settle(2500)
  const inReader = item(await itemRead())
  await toEditor()
  const inEditor = item((await look()).line)
  check('in a list, the Editor opens at the item that was read', inReader > 20 && Math.abs(inEditor - inReader) <= 1, `${inReader} then ${inEditor}`)
  const atCaret = await caret()
  check('and the caret goes there', atCaret !== null && Math.abs(atCaret.y - pane.y - 1.5 * at.row) <= 1.5 * at.row, JSON.stringify(atCaret))
  await drag({ x: 200, y: 300 }, { x: 200, y: 600 }, { steps: 12, restMs: 200 })
  await settle(500)
  const moved = item((await look()).line)
  await toReader()
  const back = item(await itemRead())
  check('and the Reader at the item the Editor was at', moved < inEditor && Math.abs(back - moved) <= 1, `${moved} then ${back}`)

  await toEditor()
  await swipe()
  await button('Back to the list').tap()
  await settle(500)
  await tab('Editor').tap()
  await page.locator('.options-music-song-title', { hasText: 'short' }).last().tap()
  await text.waitFor()
  await settle(900)
  const kept = item((await look()).line)
  check('a note closed while it still moves is remembered where it was', kept > moved, `${moved} then ${kept}`)
})
