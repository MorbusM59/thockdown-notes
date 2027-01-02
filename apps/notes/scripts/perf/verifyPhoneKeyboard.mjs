#!/usr/bin/env node
// The phone app's own keyboard in the Editor's dock, with fingers: what its
// keys type, two thumbs at once, slides on a key, a held Backspace, the two states of
// the dock, the caret's row staying in sight as the keyboard comes up, its page
// of settings with the strip to type in, and the shape its sliders give it.
//
//   node apps/notes/scripts/perf/verifyPhoneKeyboard.mjs [--shots=<directory>]
import { runPhoneNotesCheck } from './phoneNotesHarness.mjs'

await runPhoneNotesCheck(5397, async ({ page, keyboardSwitch, check, settle, shot, button, tab, start, addNotes, toMode }) => {
  const cdp = await page.context().newCDPSession(page)
  const text = page.locator('.mobile-reader .editor-text')
  const board = page.locator('.thumb-keyboard-board')
  const setBoard = (change) => page.evaluate(async (to) => (await import('/src/noteStore.ts')).editKeyboard((now) => Object.fromEntries(Object.entries(to).map(([part, values]) => [part, { ...now[part], ...values }]))), change)
  const noteText = () => page.evaluate(async () => (await import('/src/noteStore.ts')).readNoteText())
  const is = async (label, wanted) => { await settle(60); const now = await noteText(); check(label, now === wanted, `${JSON.stringify(now)} for ${JSON.stringify(wanted)}`) }
  const middle = async (label) => {
    const box = await page.locator(`.mobile-keyboard-dock [aria-label=${JSON.stringify(label)}]`).first().boundingBox()
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  }
  const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
  const tap = async (label) => {
    await touch('touchStart', [await middle(label)])
    await touch('touchEnd', [])
  }
  /** One of several thumbs lands or lifts. Sent as events, since DevTools' touches can only be lifted all at once. */
  const thumb = (event, pointerId, { x, y }) => board.evaluate((element, [name, init]) => {
    element.dispatchEvent(new PointerEvent(name, { ...init, button: 0, pointerType: 'touch', bubbles: true, cancelable: true }))
  }, [event, { pointerId, clientX: x, clientY: y }])
  /** Where a slide on a key is after `px` one of its four ways: by the key's own turn, the right half mirrored. */
  const slid = async (label, way, px) => {
    const from = await middle(label)
    const turn = await board.locator(`[aria-label=${JSON.stringify(label)}]`).evaluate((key) => parseFloat(getComputedStyle(key).rotate) || 0)
    const mirror = from.x > page.viewportSize().width / 2 ? -1 : 1
    const angle = mirror * turn * Math.PI / 180
    const [x, y] = { center: [Math.cos(angle), Math.sin(angle)], side: [-Math.cos(angle), -Math.sin(angle)], up: [Math.sin(angle), -Math.cos(angle)], down: [-Math.sin(angle), Math.cos(angle)] }[way]
    return { x: from.x + mirror * x * px, y: from.y + y * px }
  }
  const slide = async (label, way, px = 30) => {
    await touch('touchStart', [await middle(label)])
    await touch('touchMove', [await slid(label, way, px)])
    await touch('touchEnd', [])
  }
  const type = async (characters) => { for (const character of characters) await tap(character === ' ' ? 'Space' : character) }
  const clear = async () => {
    await page.keyboard.press('Control+a')
    await page.keyboard.press('Backspace')
  }

  await addNotes()
  await toMode('Editor')
  await page.locator(':is(.options-music-song-title, .mobile-note-title)', { hasText: 'long' }).first().tap()
  await text.waitFor()
  await settle(700)

  // ---- The dock's two states, with the caret low on the screen ----

  const pane = async () => page.locator('.mobile-reader').boundingBox()
  const before = await pane()
  await page.touchscreen.tap(150, before.y + before.height - 30)
  await settle(400)
  // Every frame painted from the tap on: where the caret's row of text is, against the pane's lower edge.
  await page.evaluate(() => {
    const caretRow = () => {
      const { anchorNode, anchorOffset } = getSelection()
      const range = document.createRange()
      range.setStart(anchorNode, Math.max(0, anchorOffset - 1))
      range.setEnd(anchorNode, Math.max(1, anchorOffset))
      return range.getBoundingClientRect()
    }
    window.__frames = []
    const watch = () => {
      const seen = document.querySelector('.mobile-reader').getBoundingClientRect()
      const caret = document.querySelector('.thockdown-block-caret')?.getBoundingClientRect()
      window.__frames.push({ keyboard: document.querySelector('.thumb-keyboard') !== null, dock: document.querySelector('.mobile-reader-dock-row') !== null, room: Math.round(seen.bottom - caretRow().bottom), caret: caret ? Math.round(seen.bottom - caret.bottom) : null })
      if (window.__frames.length < 60) after()
    }
    // Read once the frame is painted, not as it is made.
    const after = () => requestAnimationFrame(() => { const { port1, port2 } = new MessageChannel(); port1.onmessage = watch; port2.postMessage(0) })
    after()
  })
  await keyboardSwitch.tap()
  await settle(1200)
  const frames = await page.evaluate(() => window.__frames)
  check('the keyboard takes the place of the buttons', await board.isVisible() && await page.locator('.mobile-reader-dock-row').count() === 0)
  check('in one frame, the caret\'s row in sight in every one', frames.some((frame) => frame.keyboard) && frames.every((frame) => frame.keyboard !== frame.dock && frame.room >= 0), frames.map(({ room, caret }) => `${room}/${caret}`).join(' '))
  check('and the caret on it', frames.at(-1).caret !== null && frames.at(-1).caret >= 0 && frames.at(-1).caret < 60, JSON.stringify(frames.filter((frame) => frame.keyboard).slice(0, 4)))
  const wide = await board.boundingBox()
  const screen = page.viewportSize()
  check('it is as wide as the screen and ends at its foot', Math.abs(wide.width - screen.width) < 1 && Math.abs(wide.y + wide.height - screen.height) < 1, JSON.stringify(wide))
  await shot('1-keyboard')

  // ---- Typing ----

  await clear()
  await type('hallo, welt')
  await tap('Enter')
  await slide('w', 'up')
  await type('as.')
  await is('letters, Space, Enter and a slide up for a capital', 'hallo, welt\nWas.')
  await tap('Backspace')
  await is('Backspace takes one away', 'hallo, welt\nWas')
  await tap('Undo')
  check('Undo takes something back', await noteText() !== 'hallo, welt\nWas')
  const row = page.locator('.mobile-keyboard-dock .sidebar-section-row button')
  const cells = await Promise.all((await row.all()).map((cell) => cell.boundingBox()))
  const boardBox = await board.boundingBox()
  check('eight buttons stand in a row above the keys, one of them blank', cells.length === 8 && await row.and(page.locator(':disabled')).count() === 1 && cells.every(({ y, height, x }, i) => y === cells[0].y && y + height < boardBox.y && (i === 0 || x > cells[i - 1].x + cells[i - 1].width)), JSON.stringify(cells))
  // A thumb still on a key takes no button from the other.
  await clear()
  await type('a')
  const onKey = await middle('Space')
  await touch('touchStart', [onKey])
  const beforeUndo = await noteText()
  await touch('touchStart', [onKey, await middle('Undo')])
  await touch('touchEnd', [])
  await settle(60)
  check('a button works while the other thumb is on a key', await noteText() !== beforeUndo, JSON.stringify([beforeUndo, await noteText()]))

  await clear()
  await slide('p', 'up')
  await slide('a', 'down')
  await slide('s', 'down')
  await slide('k', 'down')
  await slide('.', 'up')
  await slide('.', 'down')
  await slide(',', 'up')
  await slide(',', 'down')
  await is('a slide up is a capital or the second character, one down the umlaut or the third, and nothing on a key without', 'Päßk?!;:')

  await clear()
  await touch('touchStart', [await middle('o')])
  await touch('touchMove', [await slid('o', 'center', 24)])
  await settle(100)
  const offered = await page.locator('.thumb-key-offer').textContent()
  await is('to the middle, the first accent stands in the text at once', 'ö')
  await touch('touchMove', [await slid('o', 'center', 50)])
  await is('and the next one further on', 'ó')
  check('they are shown above the key', offered === 'öóôœø' && await page.locator('.thumb-key-offer .is-picked').textContent() === 'ó', offered)
  await shot('1-accents')
  await touch('touchMove', [await middle('o')])
  await is('back on the key it is the plain letter', 'o')
  check('and nothing is offered', await page.locator('.thumb-key-offer').count() === 0)
  await touch('touchMove', [await slid('o', 'center', 50)])
  await touch('touchEnd', [])
  await slide('o', 'down')
  await is('the accent last picked is the one down', 'óó')

  await clear()
  await type('hallo du')
  await touch('touchStart', [await middle('h')])
  for (const px of [30, 50, 70]) await touch('touchMove', [await slid('h', 'side', px)])
  await touch('touchEnd', [])
  await is('to the side, the last such letter becomes a capital', 'Hallo du')
  await type(' da')
  await slide('l', 'side')
  await is('but none further back than the word before', 'Hallo du dal')

  // One undo step with its letter, however slow the thumb.
  await clear()
  await type('x')
  await settle(700)
  await touch('touchStart', [await middle('e')])
  await settle(800)
  await touch('touchMove', [await slid('e', 'up', 30)])
  await settle(50)
  await touch('touchEnd', [])
  await is('a slow slide', 'xE')
  await tap('Undo')
  await is('is undone with its letter', 'x')

  await clear()
  await tap('Numbers and symbols')
  await type('- ')
  await tap('Numbers and symbols')
  await type('one')
  await tap('Enter')
  await type('two')
  await is("Enter goes on with a list, as a connected keyboard's does", '- one\n- two')

  await clear()
  const [a, l] = [await middle('a'), await middle('l')]
  await thumb('pointerdown', 1, a)
  await thumb('pointerdown', 2, l)
  const both = await board.locator('[data-pressed]').allTextContents()
  await thumb('pointerup', 1, a)
  await thumb('pointerdown', 1, a)
  await thumb('pointerup', 2, l)
  await thumb('pointerup', 1, a)
  await is('a thumb may land before the other lifts', 'ala')
  check('both keys look pressed meanwhile, and none after', both.join('') === 'AL' && await board.locator('[data-pressed]').count() === 0, both.join(''))

  await clear()
    await thumb('pointerdown', 1, a)
  await thumb('pointerdown', 2, await middle('l'))
  await thumb('pointermove', 1, await slid('a', 'up', 30))
  await thumb('pointerup', 2, await middle('l'))
  await thumb('pointerdown', 2, await middle('m'))
  await thumb('pointerup', 1, await slid('a', 'up', 30))
  await thumb('pointerup', 2, await middle('m'))
  await is('a thumb may slide while the other types', 'Alm')
  await clear()
  await thumb('pointerdown', 1, a)
  await thumb('pointerup', 1, await slid('a', 'up', 30))
  await thumb('pointerdown', 1, a)
  await thumb('pointermove', 1, await slid('a', 'up', 30))
  await thumb('pointercancel', 1, a)
  await is('a slide lifted at once counts, one that was taken away does not', 'Aa')

  await clear()
  await type('gone soon')
  await touch('touchStart', [await middle('Backspace')])
  await settle(1100)
  await touch('touchEnd', [])
  await is('a held Backspace goes on', '')
  await type('ab')
  await settle(500)
  await is('and stops with the lift', 'ab')
  // A mouse, unlike a finger, may be let go beside the element it pressed.
  await clear()
  await type('one two three four five six')
  const backspace = await middle('Backspace')
  await page.mouse.move(backspace.x, backspace.y)
  await page.mouse.down()
  await page.mouse.move(150, before.y + 30)
  await page.mouse.up()
  await settle(900)
  await is('and with a mouse let go beside the keyboard', 'one two three four five si')

  await clear()
  const [e, o] = [await middle('e'), await middle('o')]
  await thumb('pointerdown', 1, e)
  await thumb('pointermove', 1, await slid('e', 'center', 50))
  await thumb('pointerdown', 2, o)
  await thumb('pointermove', 2, await slid('o', 'center', 24))
  await thumb('pointerup', 1, await slid('e', 'center', 50))
  await thumb('pointerup', 2, await slid('o', 'center', 24))
  await slide('e', 'down')
  await slide('o', 'down')
  await is('two thumbs may each pick an accent at once', 'èöèö')

  await clear()
  await tap('Numbers and symbols')
  await type('1#ä')
  await slide('ü', 'up')
  await type('ß')
  await slide('1', 'up')
  await shot('1-symbols')
  await is('the other page has numbers, symbols and umlauts', '1#äÜß+')
  await tap('Numbers and symbols')

  // ---- Marks where a thumb landed ----

  const marks = () => page.locator('.thumb-tap-mark').evaluateAll((all) => all.map((mark) => {
    const { x, y, width } = mark.getBoundingClientRect()
    return { x: x + width / 2, y: y + width / 2, opacity: Number(getComputedStyle(mark).opacity), miss: mark.classList.contains('is-miss') }
  }))
  await clear()
  await settle(1700)
  check('marks go away', (await marks()).length === 0)
  const near = { x: a.x + 6, y: a.y - 4 }
  await touch('touchStart', [near])
  await settle(100)
  const whileDown = (await marks()).length
  await touch('touchEnd', [])
  await settle(50)
  const [down] = await marks()
  await settle(700)
  const [fading] = await marks()
  check('a tap is marked where it landed, from the lift on, and fades', Math.hypot(down.x - near.x, down.y - near.y) < 1 && whileDown === 0 && down.opacity > 0.6 && !down.miss && fading.opacity > 0.1 && fading.opacity < 0.6, JSON.stringify([near, down, fading]))
  await setBoard({ shape: { touch: 0.4 } })
  await settle(100)
  const beside = { x: a.x + 14, y: a.y }
  await touch('touchStart', [beside])
  await touch('touchEnd', [])
  await settle(50)
  const [ring, [missed]] = [await page.locator('.thumb-key-touch.is-missed').boundingBox(), (await marks()).slice(-1)]
  check('a miss is marked too, with the circle of the key it was for', missed.miss && Math.hypot(ring.x + ring.width / 2 - a.x, ring.y + ring.height / 2 - a.y) < 1, JSON.stringify([missed, ring, a]))
  await is('and types nothing', 'a')
  await type('hal')
  await shot('1-marks')
  await setBoard({ shape: { touch: 1 }, tapMarks: { strength: 0 } })
  await settle(1700)
  await tap('a')
  check('at a strength of 0 there are none', (await marks()).length === 0)
  await setBoard({ tapMarks: { strength: 0.8 } })

  // ---- Sounds ----

  // The page's sound engine, listened to where a sample starts.
  await page.evaluate(async () => {
    window.__clicks = []
    const { start } = AudioBufferSourceNode.prototype
    AudioBufferSourceNode.prototype.start = function (...at) { window.__clicks.push(this.context.state); return start.apply(this, at) }
  })
  const clicks = async (press) => {
    await page.evaluate(() => { window.__clicks.length = 0 })
    await press()
    await settle(80)
    return page.evaluate(() => [...window.__clicks])
  }
  const chosen = await clicks(() => tap('a'))
  check('a key is heard, on every channel of its sound', chosen.length === 2 && chosen.every((state) => state === 'running'), chosen.join(' '))
  check('Backspace, Enter and Space are, and a slide only as it lands; the page key is not', (await clicks(async () => { await tap('Backspace'); await tap('Enter'); await tap('Space') })).length === 6 && (await clicks(() => slide('a', 'up'))).length === 2 && (await clicks(async () => { await tap('Numbers and symbols'); await tap('Numbers and symbols') })).length === 0)

  // ---- Its settings: the Keyboard tab, with a strip to type in ----

  const settings = page.locator('.sidebar-content:has(> .mobile-tab-content)')
  const presets = page.locator('.mobile-soundscape-shell > .sidebar-section-row')
  const bar = page.locator('.mobile-keyboard-dock > .sidebar-section-row')
  const strip = page.locator('.mobile-typing-strip')
  const stripText = () => strip.locator('.cm-content').evaluate((element) => [...element.querySelectorAll('.cm-line')].map((line) => line.textContent.replace(/\u200b/g, '')).join('\n'))
  /** Which row stands at the pane's top and how far in, and where the caret is. */
  const view = () => page.evaluate(() => {
    const pane = document.querySelector('.mobile-reader').getBoundingClientRect()
    const line = [...document.querySelectorAll('.mobile-reader .cm-line')].find((element) => element.getBoundingClientRect().bottom > pane.top + 2)
    const caret = document.querySelector('.mobile-reader .thockdown-block-caret')?.getBoundingClientRect()
    return JSON.stringify([line.textContent.slice(0, 30), Math.round(line.getBoundingClientRect().top - pane.top), caret && [Math.round(caret.left), Math.round(caret.top - pane.top)]])
  })
  await clear()
  for (let line = 0; line < 60; line += 1) { await page.keyboard.type(`row ${line} of a note`); await page.keyboard.press('Enter') }
  // The caret low on the pane without the keyboard: it is lifted as the keyboard comes, and is to stand there again after the settings.
  await keyboardSwitch.tap()
  await settle(400)
  await page.touchscreen.tap(150, before.y + before.height - 60)
  await settle(400)
  await keyboardSwitch.tap()
  await settle(500)
  const [keysAt, toggleAt] = [await board.boundingBox(), await button('Text formats').boundingBox()]
  const lineAtCaret = () => page.evaluate(() => {
    const caret = document.querySelector('.mobile-reader .thockdown-block-caret').getBoundingClientRect()
    return [...document.querySelectorAll('.mobile-reader .cm-line')].find((element) => element.getBoundingClientRect().bottom > caret.top + 2).textContent
  })
  const plain = await lineAtCaret()
  await tap('Text formats')
  await settle(200)
  await shot('formats')
  check('the text formats take the place of the bar\'s buttons', await button('Keyboard buttons').count() === 0 && await page.locator('[aria-label="Keyboard buttons"] button').count() === 16 && await button('Paste').count() === 0)
  check('the keys and the toggle staying where they are', (await board.boundingBox()).y === keysAt.y && (await button('Text formats').boundingBox()).y === toggleAt.y, JSON.stringify([keysAt, await board.boundingBox(), toggleAt, await button('Text formats').boundingBox()]))
  await tap('Checklist')
  await settle(200)
  check('a format works on the line with the caret, and is pressed in', (await lineAtCaret()) === `- [ ] ${plain}` && await button('Checklist').getAttribute('aria-pressed') === 'true', `${plain} | ${await lineAtCaret()}`)
  await tap('Checklist')
  await tap('Text formats')
  await settle(300)
  check('and the usual buttons come back', await lineAtCaret() === plain && await button('Paste').isVisible())
  const [noteBefore, viewBefore] = [await noteText(), await view()]
  await tap('Keyboard settings')
  await strip.locator('.thockdown-block-caret').waitFor()
  await settle(300)
  const [stripBox, pageBox, keysBox] = [await strip.boundingBox(), await settings.boundingBox(), await board.boundingBox()]
  check('the settings have the note\'s place, the strip is between them and the keys', await page.locator('.mobile-reader').count() === 0 && pageBox.y + pageBox.height <= stripBox.y && stripBox.y + stripBox.height <= keysBox.y + 1 && Math.abs(keysBox.y - wide.y) < 1, JSON.stringify([pageBox, stripBox, keysBox]))
  await type('ab')
  await tap('Enter')
  await type('c')
  await settle(100)
  check('the keys type into the strip', await stripText() === 'ab\nc', JSON.stringify(await stripText()))
  await page.keyboard.type('d')
  check('so does a connected keyboard', await stripText() === 'ab\ncd', JSON.stringify(await stripText()))
  await shot('settings')
  check('the preset\'s bar has the buttons\' place', await button('Keyboard buttons').count() === 0 && await bar.isVisible() && await button('Paste').count() === 0)
  await type('long words that go on and on for more rows than the strip has to show them in, and then some more')
  await settle(200)
  const caretBox = await strip.locator('.thockdown-block-caret').boundingBox()
  check('a full strip keeps the caret in sight', caretBox.y >= stripBox.y - 1 && caretBox.y + caretBox.height <= stripBox.y + stripBox.height + 1, JSON.stringify([caretBox, stripBox]))
  await shot('settings-full')
  await tab('Notes').tap()
  await settle(600)
  check('closed, the note is there untouched', await noteText() === noteBefore)
  check('and stands where it was', await view() === viewBefore, `${await view()} for ${viewBefore}`)
  await type('x')
  check('and has the keys again', (await noteText()).length === noteBefore.length + 1)
  // Where one types: at the very end, at pane heights that leave a different rest under the last row.
  await page.keyboard.press('Control+End')
  const ends = []
  for (let step = 0; step < 6; step += 1) {
    await page.setViewportSize({ width: screen.width, height: screen.height - 5 * step })
    await type('e')
    await settle(250)
    const stood = await view()
    await tap('Keyboard settings')
    await strip.locator('.thockdown-block-caret').waitFor()
    await tab('Notes').tap()
    await settle(400)
    ends.push(await view() === stood ? 'same' : `${await view()} for ${stood}`)
  }
  await page.setViewportSize(screen)
  await settle(250)
  check('at the end of the note too', ends.every((end) => end === 'same'), ends.join(' '))
  await tap('Keyboard settings')
  await strip.locator('.thockdown-block-caret').waitFor()
  check('the strip starts empty each time', await stripText() === '')
  // A slider that changes the keyboard's height moves the strip and leaves its size.
  const caretRow = async () => { await settle(150); return Math.round((await strip.locator('.thockdown-block-caret').boundingBox()).y - (await strip.boundingBox()).y) }
  await type('a')
  const [stoodAt, rowBefore] = [(await strip.boundingBox()).y, await caretRow()]
  const reshape = (shape) => setBoard({ shape })
  await reshape({ angle: 52 })
  await type('b')
  const rowAfter = await caretRow()
  check('the caret stays with the text when a slider moves the strip', Math.abs((await strip.boundingBox()).y - stoodAt) > 20 && rowAfter === rowBefore, `${rowBefore} ${rowAfter}, from ${stoodAt}`)
  await reshape({ angle: 0 })
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Backspace')
  const section = async (name) => {
    await settings.locator('summary', { hasText: name }).tap()
    await settle(500)
    const keys = await board.boundingBox()
    check(`${name} does not scroll sideways`, await settings.evaluate((element) => element.scrollWidth <= element.clientWidth))
    check(`${name} leaves the keys where they were`, Math.abs(keys.y - wide.y) < 1)
    await shot(`sound-${name.replace(' ', '-').toLowerCase()}`)
  }
  await presets.locator('[aria-label="Mute keystroke sounds"]').tap()
  await settle(100)
  check('muted, nothing sounds', (await clicks(() => tap('a'))).length === 0)
  await presets.locator('[aria-label="Needles"]').tap()
  await settle(200)
  check('choosing a preset brings it back, with its sound', (await clicks(() => tap('a'))).length === 3)
  await bar.locator('[aria-label*="icon"]').tap()
  await settle(300)
  const fold = await settings.boundingBox()
  const at = (y) => [{ x: 200, y }]
  await touch('touchStart', at(fold.y + fold.height - 20))
  for (let y = 20; y <= 200; y += 20) await touch('touchMove', at(fold.y + fold.height - 20 - y))
  await touch('touchEnd', [])
  await settle(300)
  check('a finger scrolls the icons to pick from', await settings.evaluate((element) => element.scrollTop) > 100)
  await tab('Notes').tap()
  await tap('Keyboard settings')
  await settle(300)
  check('closing the settings ends the picking', await settings.locator('summary', { hasText: 'Mix' }).isVisible())
  await section('Channels')
  await section('Mix')
  await section('Haptic Feedback')
  await settings.locator('[aria-label="Tick"]').tap()
  await tab('Notes').tap()
  await settle(200)
  await clear()
  await type('ab')
  const deleted = await clicks(async () => {
    await touch('touchStart', [await middle('Backspace')])
    await settle(900)
    await touch('touchEnd', [])
  })
  check('a held Backspace is silent once nothing is left', deleted.length === 6, `${deleted.length} samples for 2 letters`)

  // ---- The shape ----

  const sizeOf = async (label) => (await board.locator(`[aria-label="${label}"]`).boundingBox()).width
  const size = await sizeOf('a')
  await tap('Keyboard settings')
  await settle(300)
  const colorOf = (label) => board.locator(`[aria-label="${label}"]`).evaluate((key) => getComputedStyle(key).color)
  check('letters have the color of the other keys', await colorOf('a') === await colorOf('Enter'), `${await colorOf('a')} ${await colorOf('Enter')}`)
  const turnOf = (label) => board.locator(`[aria-label="${label}"]`).evaluate((key) => [key, key.firstElementChild].map((element) => element ? parseFloat(getComputedStyle(element).rotate) || 0 : 0))
  check('the keys stand straight at first', (await turnOf('a')).join() === '0,0')
  await reshape({ angle: 52 })
  await settle(100)
  const [slanted] = await turnOf('a')
  check('the keys of a line are turned along it, their letters with them', slanted > 30 && (await turnOf('a'))[1] === 0 && (await turnOf('l'))[0] === -slanted && (await turnOf('Enter'))[0] === 0, String(slanted))
  await settings.locator('[aria-label="Upright letters"]').tap()
  await settle(100)
  check('letters can stand upright on them', (await turnOf('a')).join(' ') === `${slanted} ${-slanted}`, (await turnOf('a')).join(' '))
  await shot('2-upright')
  await settings.locator('[aria-label="Slanted letters"]').tap()
  await reshape({ angle: 0 })
  await settle(100)
  // Held still, the touch slider draws the circles; a finger is sent by itself, since a tap lifts at once.
  const slider = await settings.locator('.typography-slider', { hasText: 'touch' }).boundingBox()
  const finger = await page.context().newCDPSession(page)
  const circles = () => page.locator('.thumb-key-touch').count()
  await finger.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: slider.x + slider.width - 8, y: slider.y + slider.height / 2 }] })
  await settle(100)
  const held = await circles()
  await shot('2-touch')
  await finger.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await settle(100)
  check('the touch circles are drawn while their slider is held, and only then', held === await board.locator('.thumb-key:not(.is-bar)').count() && await circles() === 0, `${held} ${await circles()}`)
  check('the sliders are above the keyboard', await settings.locator('.typography-slider').first().isVisible())
  const rows = await settings.locator('.typography-sliders').evaluateAll((all) => all.map((row) => row.childElementCount))
  check('never more than two of them side by side', rows.length >= 6 && rows.every((count) => count <= 2), rows.join(' '))
  await shot('2-shape')
  const lookOf = (label) => board.locator(`[aria-label="${label}"]`).evaluate((key) => { const { fontSize, borderRadius } = getComputedStyle(key); return [parseFloat(fontSize), parseFloat(borderRadius)] })
  const [letterAsShipped, layoutRadius] = await lookOf('a')
  const sliderOf = (name) => settings.locator(`#keyboard-${name}`)
  // Straight to the slider: the strip takes the focus back, and a key pressed for real may go there.
  const press = async (name, key) => { await sliderOf(name).evaluate((slider, key) => slider.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })), key); await settle(50) }
  check('the keys are as round as the layout at first, their letters two thirds as large as they are', Number(await sliderOf('radius').getAttribute('aria-valuenow')) === layoutRadius && Math.abs(letterAsShipped / (await board.boundingBox()).width - 0.05525) < 0.001, `${letterAsShipped} ${layoutRadius}`)
  for (const name of ['letterSize', 'radius']) await press(name, 'End')
  await settle(100)
  const [largest, roundest] = await lookOf('a')
  check('both are the reader\'s to set', Math.abs(largest / letterAsShipped - 0.8 / 0.65) < 0.01 && roundest === 24, `${largest} ${roundest}`)
  await shot('2-letters-and-radius')
  for (let px = 24; px > layoutRadius; px -= 1) await press('radius', 'ArrowLeft')
  const keptRadius = await page.evaluate(async () => (await import('/src/noteStore.ts')).readKeyboard().shape.radius)
  check('back at the layout\'s radius they follow it again', keptRadius === null, `${keptRadius} ${await sliderOf('radius').getAttribute('aria-valuenow')}`)
  await reshape({ letterSize: 0.65 })
  await reshape({ keySize: 6, pitch: 8, lineGap: 6, bend: 0.6 })
  await settle(200)
  check('and change it', await sizeOf('a') < size)
  await shot('3-bent')
  await start()
  await board.waitFor()
  check('the keyboard and its shape are there at the next start', await sizeOf('a') < size)
  const kept = await page.evaluate(async () => { const store = await import('/src/noteStore.ts'); return `${store.readNotes().keyboards.activeId} ${store.readKeyboard().haptics.feel}` })
  check('and so are its sound and its tap', kept === 'needles tick', kept)

  // ---- Presets: the factory ones in the row, the active one managed in the bar ----

  const chosenIs = async (name) => await page.locator(`[aria-label="${name}"][aria-pressed="true"]`).count() === 1 && (await bar.locator('.options-dock-entry-name').textContent()) === name
  const holdOn = async (locator) => { const { x, y, width, height } = await locator.boundingBox(); await touch('touchStart', [{ x: x + width / 2, y: y + height / 2 }]); await settle(500); await touch('touchEnd', []); await settle(300) }
  check('the row has the five factory presets and the mute', (await presets.locator('button').evaluateAll((all) => all.map((one) => one.getAttribute('aria-label')))).join() === 'Vanilla,Footsteps,Vestiges,Bubblegum,Needles,Mute keystroke sounds' && await chosenIs('Needles'))
  const bent = await sizeOf('a')
  await shot('presets')
  await presets.locator('[aria-label="Vanilla"]').tap()
  await settle(200)
  check('another preset has its own shape and tap', await sizeOf('a') > bent && await chosenIs('Vanilla') && await page.evaluate(async () => (await import('/src/noteStore.ts')).readKeyboard().haptics.feel) === 'click')
  await presets.locator('[aria-label="Needles"]').tap()
  await settings.locator('[aria-label="Create a keyboard"]').tap()
  await settle(200)
  check('the plus copies it into one of the reader\'s own', await chosenIs('Keyboard A') && await sizeOf('a') === bent && await settings.locator('[aria-label="Keyboard A"]').isVisible())
  await holdOn(bar.locator('.options-dock-entry-name'))
  const name = bar.locator('input')
  await name.fill('A keyboard with quite a long name')
  await shot('preset-named')
  await name.press('Enter')
  await settle(200)
  check('a hold on the name renames it', await chosenIs('A keyboard with quite a long name'))
  await shot('preset-own')
  await bar.locator('[aria-label*="icon"]').tap()
  await settle(300)
  await shot('preset-icons')
  await settings.locator('[aria-label*="cat"]').first().tap()
  await settle(200)
  check('its mark picks an icon', await bar.locator('.options-dock-entry-icon .fa-solid').count() === 1 && await settings.locator('summary', { hasText: 'Mix' }).isVisible())
  await bar.locator('[aria-label^="Reset"]').tap()
  await settle(200)
  check('reset gives it the shape as it ships', await sizeOf('a') > bent)
  await holdOn(bar.locator('[aria-label^="Trash"]'))
  check('a hold trashes it', await chosenIs('Vanilla') && await settings.locator('[aria-label="A keyboard with quite a long name"]').count() === 0)
  await presets.locator('[aria-label="Vestiges"]').tap()
  await settle(100)
  check('one left as it ships has nothing to restore', await bar.locator('[aria-label^="Restore"]').isDisabled())
  await presets.locator('[aria-label="Needles"]').tap()
  await settle(100)
  check('Needles kept its shape all the while', await sizeOf('a') === bent)
  await holdOn(bar.locator('[aria-label^="Restore"]'))
  check('and is as shipped once restored', await sizeOf('a') > bent)

  // ---- The key bar ----

  const sections = () => board.locator('.thumb-key.is-bar').evaluateAll((all) => all.map((key) => `${key.getAttribute('aria-label')} ${Math.round(key.getBoundingClientRect().width)}`))
  const shipped = await sections()
  check('the key bar has five keys at first, the wide ones of two sections', shipped.map((one) => one.split(' ')[0]).join() === '-,#,Space,Backspace,Enter' && parseInt(shipped[2].split(' ')[1]) > 2 * parseInt(shipped[1].split(' ')[1]), shipped.join(', '))
  await shot('4-key-bar')
  await type('a')
  await tap('#'); await tap('-')
  check('its characters are typed', await stripText() === 'a#-', await stripText())
  await settings.locator('summary', { hasText: 'Key Bar' }).tap()
  await settle(400)
  await settings.locator('[aria-label="Assign keys"]').tap()
  await settle(150)
  check('while keys are assigned it shows its eight sections', (await sections()).length === 8)
  check('and there is nothing to choose before one is tapped', await settings.locator('[aria-label="Key: Bold"]').isDisabled())
  const partOfBar = async (index) => { const box = await board.locator('.thumb-key.is-bar').nth(index).boundingBox(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 } }
  await touch('touchStart', [await partOfBar(5)])
  await touch('touchMove', [await partOfBar(6)])
  await touch('touchEnd', [])
  await settle(100)
  check('a slide chooses several', await board.locator('.thumb-key.is-bar.is-active').count() === 2)
  check('Backspace cannot be given away', await settings.locator('[aria-label="Key: Bold"]').isDisabled() && (await settings.locator('.mobile-bar-hint').textContent()).startsWith('Backspace needs a place'))
  await shot('4-assigning')
  await touch('touchStart', [await partOfBar(1)]); await touch('touchEnd', [])
  await settle(100)
  await settings.locator('[aria-label="Key: Numbers and symbols"]').tap()
  await settle(150)
  check('the key bar can have the page key as well', await board.locator('[aria-label="Numbers and symbols"]').count() === 1)
  await touch('touchStart', [await partOfBar(0)]); await touch('touchEnd', [])
  await settle(100)
  await settings.locator('[aria-label="Key: Heading 2"]').tap()
  await settle(150)
  check('a section types nothing while keys are assigned', await stripText() === 'a#-', await stripText())
  await holdOn(page.locator('.options-dock-entry-name').first())
  await settle(200)
  check('a field typed into while keys are assigned has the keys themselves', await page.evaluate(() => document.activeElement.tagName) === 'INPUT' && (await sections()).length === 5, (await sections()).join())
  check('those for the Editor alone being dimmed', await board.locator('.thumb-key.is-idle').count() === 1)
  // The name is selected whole as its field opens.
  await tap('Backspace')
  check('and its Backspace deletes', await page.evaluate(() => document.activeElement.value) === '', await page.evaluate(() => document.activeElement.value))
  await page.keyboard.press('Escape')
  await settle(300)
  check('then they are assigned on', (await sections()).length === 8)
  const keyBarPart = settings.locator('summary', { hasText: 'Key Bar' })
  await keyBarPart.tap()
  await settle(500)
  check('folding the part away ends it', (await sections()).length === 5)
  await keyBarPart.tap()
  await settle(500)
  await settle(150)
  await shot('4-own-bar')
  await tap('Heading 2')
  await settle(100)
  check('a key can format the text', await stripText() === '## a#-', await stripText())
  await touch('touchStart', [await partOfBar(1)]); await touch('touchEnd', [])
  await settle(100)
  await tap('7')
  check('and turn the page', (await stripText()).includes('7'), await stripText())
  await tap('Letters')
  await start()
  await board.waitFor()
  check('the bar is kept', (await sections()).map((one) => one.replace(/ \d+$/, '')).join() === 'Heading 2,Numbers and symbols,Space,Backspace,Enter', (await sections()).join())
  await tap('Keyboard settings').catch(() => {})
  await settle(300)

  // A keyboard set before there were presets of it.
  await page.evaluate(() => {
    localStorage.removeItem('thockdown:keyboards')
    localStorage.setItem('thockdown:keyboard-shape', JSON.stringify({ keySize: 5 }))
    localStorage.setItem('thockdown:haptics', JSON.stringify({ feel: 'soft', strength: 0.3 }))
    localStorage.setItem('thockdown:keystroke-sounds', JSON.stringify({ activeId: 'footsteps', custom: [], factoryEdits: [] }))
  })
  await start()
  await board.waitFor()
  const old = await sizeOf('a')
  check('settings from before the presets are all there', await chosenIs('Footsteps') && old < bent && await page.evaluate(async () => JSON.stringify((await import('/src/noteStore.ts')).readKeyboard().haptics)) === '{"feel":"soft","strength":0.3}')
  await presets.locator('[aria-label="Needles"]').tap()
  await settle(200)
  check('under every sound', await sizeOf('a') === old)
  // The app opens on the Keyboard tab it was left on.
  await tab('Notes').tap()
  await settle(900)
  // Its button is over the note once the keyboard is gone: the text must be long enough to be there.
  await clear()
  for (let line = 0; line < 80; line += 1) { await page.keyboard.type('some words to stand in a row'); await page.keyboard.press('Enter') }
  const caretPlace = () => page.evaluate(() => {
    const { anchorNode, anchorOffset } = getSelection()
    const line = (anchorNode.nodeType === 1 ? anchorNode : anchorNode.parentElement).closest('.cm-line')
    return `${[...line.parentElement.children].indexOf(line)}:${line.textContent}:${anchorOffset}`
  })
  await page.keyboard.press('Control+Home')
  await settle(300)
  const placed = await caretPlace()
  await keyboardSwitch.tap()
  await settle(300)
  check('its button brings the editing buttons back', await page.locator('.mobile-reader-dock-row').isVisible() && await board.count() === 0)
  const left = await caretPlace()
  check('and the note under it is not tapped', left === placed, `${left} for ${placed}`)
  await shot('4-buttons')

  // ---- Rows as low as the font, at pane heights that are no whole number of them ----

  await page.evaluate(async () => (await import('/src/noteStore.ts')).setEditorFont({ lineHeight: 1 }))
  const rooms = []
  for (let step = 0; step < 8; step += 1) {
    await page.setViewportSize({ width: screen.width, height: screen.height - 2 * step })
    await settle(250)
    const { y, height } = await pane()
    await page.touchscreen.tap(150, y + height - 30)
    await settle(150)
    await keyboardSwitch.tap()
    await settle(450)
    rooms.push(await page.evaluate(() => {
      const caret = document.querySelector('.thockdown-block-caret')?.getBoundingClientRect()
      return caret ? Math.round(10 * (document.querySelector('.mobile-reader').getBoundingClientRect().bottom - caret.bottom)) / 10 : null
    }))
    await keyboardSwitch.tap()
  }
  check('with low rows too the caret stands whole on the last one, at any height', rooms.every((room) => room !== null && room >= -0.5 && room < 40), rooms.join(' '))
})
