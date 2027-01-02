#!/usr/bin/env node
// Speed reading in the phone app's Reader, with fingers: the pace it glides
// at, a finger that stops it and moves the text, the pace buttons, full screen,
// the words in the Editor's boxes with fingers and keys, the way between the
// two, and what is left when it ends. The files are the check's own
// (phoneNotesHarness.mjs).
//
//   node apps/notes/scripts/perf/verifyPhoneSpeedReading.mjs [--shots=<directory>]
import { runPhoneNotesCheck } from './phoneNotesHarness.mjs'

await runPhoneNotesCheck(5393, async ({ page, check, settle, shot, button, start, drag, scroller, topText, openFromList, addNotes, tab, isOn, toMode }) => {
  await addNotes()
  await openFromList('book')
  const name = page.locator(':is(.mobile-reader-name, .mobile-reader-line)')
  const offset = () => scroller.evaluate((pane) => pane.scrollTop)
  /** How far the page moves by itself in a second. */
  const drift = async () => {
    const from = await offset()
    await settle(1000)
    return await offset() - from
  }
  const pace = async () => Number((await name.textContent()).split(' | ')[0])
  const secondsLeft = async () => (await name.textContent()).split(' | ')[1].split(':').reduce((sum, part) => sum * 60 + Number(part), 0)

  // Past the title page, whose few words are no measure.
  await drag({ x: 200, y: 600 }, { x: 200, y: 150 }, { steps: 12, stepMs: 20, restMs: 200 })
  await settle(600)
  await button('Auto scroll').tap()
  await settle(1800)
  await shot('21-speed')
  check('the dock shows the pace and the time left', /^250 \| \d\d:\d\d:\d\d$/.test(await name.textContent()), await name.textContent())
  // Words of the paragraphs that leave the top, against the clock.
  const wordsAbove = () => scroller.evaluate((pane) => {
    const top = pane.getBoundingClientRect().top
    let words = 0
    for (const block of pane.querySelectorAll('p, h1, h2, h3')) {
      const rect = block.getBoundingClientRect()
      const count = block.textContent.split(/\s+/).filter(Boolean).length
      words += count * Math.min(1, Math.max(0, (top - rect.top) / rect.height))
    }
    return { words, at: performance.now() }
  })
  const before = await wordsAbove()
  const leftBefore = await secondsLeft()
  await settle(20_000)
  const after = await wordsAbove()
  const measured = ((after.words - before.words) * 60_000) / (after.at - before.at)
  check('the text glides at that pace', measured > 212 && measured < 288, `${measured.toFixed(0)} words per minute`)
  const spent = leftBefore - await secondsLeft()
  check('and the time left runs down with the clock', spent >= 18 && spent <= 22, `${spent} s in 20 s`)

  // A finger on the text.
  await drag({ x: 200, y: 400 }, { x: 200, y: 400 }, { steps: 1, restMs: 1200 })
  const lifted = await drift()
  check('it glides on when the finger lifts', lifted > 3, `${lifted}`)
  const resting = drag({ x: 200, y: 400 }, { x: 200, y: 400 }, { steps: 1, restMs: 3200 })
  await settle(1500)
  const underFinger = await drift()
  await resting
  check('a finger on the text stops it', underFinger === 0, `${underFinger}`)
  await settle(500)
  const from = await offset()
  const dragging = drag({ x: 200, y: 300 }, { x: 200, y: 500 }, { steps: 8, stepMs: 60, restMs: 2500 })
  await settle(1600)
  const pulled = from - await offset()
  const stands = await drift()
  await dragging
  check('and moves it, back by as far as it is pulled', pulled > 150 && pulled < 205 && stands === 0, `${pulled} px, then ${stands}`)
  const top = await topText()
  await page.touchscreen.tap(300, 400)
  await settle(400)
  check('a tap on the text does nothing', await button('Auto scroll').getAttribute('aria-pressed') === 'true' && Math.abs((await topText()).y - top.y) < 60)

  // The pace.
  await button('Faster').tap()
  await settle(200)
  check('a tap on faster is five words more', await pace() === 255, await name.textContent())
  const box = await button('Faster').boundingBox()
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  await drag(at, at, { steps: 1, restMs: 1800 })
  const fast = await pace()
  await settle(400)
  check('a hold goes on until the finger lifts', fast > 300 && await pace() === fast, await name.textContent())

  await button('Auto scroll').tap()
  await settle(400)
  const still = await drift()
  check('it ends where it got to, and the dock is as before', still === 0 && await offset() > 600 && await name.textContent() === 'Chapter 1', `${still} ${await offset()} ${await name.textContent()}`)

  // From page by page and back to it, with the pace kept.
  await button('Page by page').tap()
  await settle(600)
  const clip = () => scroller.evaluate((pane) => pane.style.clipPath)
  check('page by page cuts the page', await clip() !== '')
  await button('Auto scroll').tap()
  await settle(1500)
  check('speed reading shows it whole and glides', await clip() === '' && await drift() > 3)
  await button('Auto scroll').tap()
  await settle(700)
  check('and its end returns to page by page', await clip() !== '' && await drift() === 0)
  await start()
  await scroller.waitFor()
  await settle(1200)
  await button('Auto scroll').tap()
  await settle(700)
  check('the pace is kept after the app was closed', await pace() === fast, await name.textContent())

  // Words in the Editor's boxes.
  await button('Auto scroll').tap()
  await settle(400)
  await button('Page by page').tap()
  await settle(600)
  const row = page.locator('.speed-reading-text')
  const book = await page.evaluate(() => window.__texts['book.md'].replace(/[#*]/g, '').replace(/\s+/g, ' '))
  const placeOf = (words, near) => book.indexOf(words, Math.max(0, book.indexOf(near) - 200))
  const pageAt = await topText()
  await button('Words in boxes').tap()
  await row.waitFor()
  await settle(700)
  await shot('23-boxes')
  const first = await row.textContent()
  check('the boxes go on with the words the page had got to', Math.abs(placeOf(first, pageAt.text) - book.indexOf(pageAt.text)) < 220, `"${first}" for "${pageAt.text}"`)
  check('in the Editor tab, with the dock of speed reading', await isOn('Editor') && await button('Slower').isVisible() && !(await button('Undo').isVisible()))
  check('at a pace of its own', await pace() === 300, await name.textContent())
  const reach = await page.evaluate(() => ({ right: document.querySelector('.mobile-reader').getBoundingClientRect().right, across: innerWidth, slots: document.querySelectorAll('.sidebar-scrollbar-slot').length }))
  check('over the whole width, without a scrollbar', reach.slots === 0 && Math.abs(reach.right - reach.across) < 1, JSON.stringify(reach))
  const rowsFor = async (ms) => {
    const rows = [await row.textContent()]
    for (const end = Date.now() + ms; Date.now() < end; await settle(50)) {
      const now = await row.textContent()
      if (now !== rows.at(-1)) rows.push(now)
    }
    return rows
  }
  check('they stand until they are played', (await rowsFor(1500)).length === 1 && await button('Play').getAttribute('aria-pressed') === 'false')
  const ends = await page.evaluate(() => ['.mobile-reader-bar-button[aria-label="Words before"]', '.mobile-reader-line', '.mobile-reader-bar-button[aria-label="Play"]'].map((at) => { const { left, width, height } = document.querySelector(at).getBoundingClientRect(); return { left, width, height } }))
  check('back and play are a sixth of the context bar at its ends', ends[0].left < ends[1].left && ends[1].left < ends[2].left && ends[0].width === ends[2].width && Math.abs(ends[0].width - 60) < 8 && ends[0].height === ends[1].height, JSON.stringify(ends))
  await button('Play').tap()
  check('played they go on by themselves', (await rowsFor(5000)).length > 4 && await button('Play').getAttribute('aria-pressed') === 'true')
  const held = drag({ x: 250, y: 300 }, { x: 250, y: 300 }, { steps: 1, restMs: 4500 })
  await settle(1800)
  const heldRows = await rowsFor(2000)
  await held
  check('a finger held stops them', heldRows.length === 1, heldRows.join(' | '))
  check('and lifted lets them go on', (await rowsFor(4000)).length > 2)
  const placeOfRow = (words) => placeOf(words, pageAt.text)
  await button('Words before').tap()
  const wentBack = await rowsFor(1500)
  check('back stops them', wentBack.length === 1 && await button('Play').getAttribute('aria-pressed') === 'false', wentBack.join(' | '))
  const backBox = await button('Words before').boundingBox()
  const onBack = { x: backBox.x + backBox.width / 2, y: backBox.y + backBox.height / 2 }
  const goingBack = drag(onBack, onBack, { steps: 1, restMs: 5000 })
  const backwards = (await rowsFor(4500)).filter(Boolean)
  await goingBack
  check('and held goes on backwards, past where they began', backwards.length > 3 && placeOfRow(backwards.at(-1)) < placeOfRow(backwards[0]) && (await rowsFor(1500)).length === 1, backwards.join(' | '))
  await page.touchscreen.tap(250, 300)
  await settle(200)
  const ahead = await row.textContent()
  await page.touchscreen.tap(40, 300)
  await settle(100)
  const back = await row.textContent()
  check('a tap on the left shows the words before', placeOf(back, pageAt.text) < placeOf(ahead, pageAt.text), `${ahead} | ${back}`)
  const stopped = await row.textContent()

  /** The row, in boxes of the grid. */
  const boxes = () => page.evaluate(() => {
    const layer = document.querySelector('.cm6-editor-layer')
    const cell = parseFloat(layer.style.getPropertyValue('--editor-cell-width'))
    const at = (selector) => { const box = layer.querySelector(selector).getBoundingClientRect(); return { left: (box.left - layer.getBoundingClientRect().left - Math.round(cell / 2)) / cell, width: box.width / cell } }
    const text = layer.querySelector('.speed-reading-text')
    return { row: at('.speed-reading-row'), text: { ...at('.speed-reading-text'), letters: text.textContent.length }, across: layer.clientWidth / cell }
  })
  const whole = (value) => Math.abs(value - Math.round(value)) < 0.05
  let grid = await boxes()
  check('the row is 24 boxes on the grid, a letter to a box', Math.abs(grid.row.width - 24) < 0.01 && whole(grid.row.left) && Math.abs(grid.text.left - Math.round(grid.text.left)) < 0.15 && Math.abs(grid.text.width - grid.text.letters) < 0.2, JSON.stringify(grid))
  const setFont = (change) => page.evaluate(async (font) => (await import('/src/noteStore.ts')).setEditorFont(font), change)
  await setFont({ sizePx: 24, boxPaddingPx: 4 })
  await settle(900)
  grid = await boxes()
  check('larger letters leave it as wide as the screen has room for, and the words fit it', grid.row.width < 24 && grid.row.width > grid.across - 2 && grid.text.letters <= Math.round(grid.row.width) && stopped.startsWith((await row.textContent()).split(' ')[0]), JSON.stringify(grid))
  await setFont({ sizePx: 16, boxPaddingPx: 1 })
  await settle(500)
  const slider = page.locator('[role=slider][aria-label="Width of the speed reading row in boxes"]')
  const track = await slider.boundingBox()
  // Held at its end: a tap only steps it.
  const trackEnd = { x: track.x + track.width - 3, y: track.y + (track.height / 2) }
  await drag(trackEnd, trackEnd, { steps: 1, restMs: 400 })
  await settle(600)
  grid = await boxes()
  check('its slider goes as far as the screen has room', grid.row.width > 24 && grid.row.width > grid.across - 2, JSON.stringify(grid))
  await shot('24-row-width')
  await page.evaluate(async () => (await import('/src/noteStore.ts')).setSpeedRowWidth(12))
  await settle(400)
  grid = await boxes()
  check('its width is the reader\'s', Math.abs(grid.row.width - 12) < 0.01 && grid.text.letters <= 12, JSON.stringify(grid))
  await page.evaluate(async () => (await import('/src/noteStore.ts')).setSpeedRowWidth(24))
  await settle(400)

  // A connected keyboard, which must not reach the note behind the words.
  const before2 = await page.evaluate(async () => (await import('/src/noteStore.ts')).readNoteText())
  const shown = await row.textContent()
  await page.keyboard.press('Space')
  await settle(200)
  const spaced = await row.textContent()
  await page.keyboard.press('ArrowUp')
  await settle(200)
  const upped = await row.textContent()
  await page.keyboard.press('x')
  await page.keyboard.press('Control+v')
  await page.keyboard.press('Backspace')
  check('a keyboard reads on and back, and types nothing', spaced !== shown && upped === shown && await page.evaluate(async () => (await import('/src/noteStore.ts')).readNoteText()) === before2, `${shown} | ${spaced} | ${upped}`)

  // To the gliding page and back, by the tabs.
  const words = await row.textContent()
  await toMode('Reader')
  await scroller.waitFor()
  await settle(900)
  const landed = await scroller.evaluate((pane) => {
    const top = pane.getBoundingClientRect().top
    return [...pane.querySelectorAll('p, h1, h2, h3')].filter((block) => { const rect = block.getBoundingClientRect(); return rect.bottom > top - 20 && rect.top < top + 130 }).map((block) => block.textContent).join(' ')
  })
  check('the page glides on where the words got to', landed.replace(/\s+/g, ' ').includes(words) && await drift() > 3, `"${words}" in "${landed}"`)
  const glided = await scroller.evaluate((pane) => {
    const top = pane.getBoundingClientRect().top + 40
    return [...pane.querySelectorAll('p, h1, h2, h3')].find((block) => block.getBoundingClientRect().bottom > top).textContent.slice(0, 30)
  })
  await toMode('Editor')
  await row.waitFor()
  await settle(700)
  const again = await row.textContent()
  check('and the boxes where the page did', Math.abs(placeOf(again, glided) - book.indexOf(glided)) < 220, `"${again}" for "${glided}"`)

  // Its end is in the mode it began in, here the Reader.
  await button('Words in boxes').tap()
  await settle(900)
  check('begun in the Reader it ends there', await isOn('Reader') && !(await row.isVisible()) && await button('Slower').count() === 0)
  await toMode('Editor')
  await button('Speed reading').tap()
  await row.waitFor()
  await settle(700)
  await page.touchscreen.tap(250, 300)
  await settle(200)
  // And in the Editor there, the caret after the last words.
  const last = await row.textContent()
  await button('Words in boxes').tap()
  await settle(700)
  await shot('25-boxes-end')
  const end = await page.evaluate(async () => {
    const store = await import('/src/noteStore.ts')
    const box = document.querySelector('.mobile-reader .thockdown-block-caret').getBoundingClientRect()
    const pane = document.querySelector('.mobile-reader .cm-scroller').getBoundingClientRect()
    return { before: store.readNoteText().slice(0, store.noteCaret(store.readNotes().open.id).start).replace(/[#*]/g, '').replace(/\s+/g, ' ').trimEnd(), after: store.readNoteText().slice(store.noteCaret(store.readNotes().open.id).start).replace(/[#*]/g, '').replace(/\s+/g, ' ').trimStart(), onScreen: box.top >= pane.top && box.bottom <= pane.bottom }
  })
  check('it ends in the Editor with the caret in sight after the last words', end.before.endsWith(last.trim()) && end.onScreen && await button('Undo').isVisible() && !(await row.isVisible()), `"${last}" / "${end.before.slice(-40)}" ${end.onScreen}`)
  await button('Speed reading').tap()
  await settle(700)
  const resumed = await row.textContent()
  check('and starts from the caret when switched on there', end.after.slice(0, 80).includes(resumed), `"${resumed}" after "${last}"`)

  // Full screen in the boxes.
  await button('Full screen').tap()
  await settle(900)
  check('full screen shows the boxes alone', !(await page.locator('.mobile-reader-dock').isVisible()) && await row.isVisible() && !(await tab('Notes').isVisible()))
  await page.touchscreen.tap(250, 300)
  await settle(200)
  check('and a tap still reads on', await row.textContent() !== resumed)
  await shot('26-boxes-full')
  await start()
  await toMode('Reader')
  await scroller.waitFor()
  await settle(1200)
  await button('Auto scroll').tap()
  await settle(600)

  // Full screen: the text belongs to speed reading. (The dock's way back is the back gesture, which only Android has.)
  await button('Full screen').tap()
  await settle(900)
  await page.touchscreen.tap(190, 400)
  await settle()
  check('full screen, a tap does not bring the dock', !(await page.locator('.mobile-reader-dock').isVisible()))
  const glides = await drift()
  check('and the text glides on', glides > 3, `${glides}`)
  await shot('22-speed-full')
})
