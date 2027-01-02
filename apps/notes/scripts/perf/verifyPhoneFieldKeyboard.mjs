#!/usr/bin/env node
// The phone app's own keyboard for every text field: it comes up in the dock's
// place below the field, which stays in sight, types, slides and leaves as in the Editor, a
// press outside still lands on what it was aimed at, and a connected keyboard
// takes it away and gives it back in the middle of a name.
//
//   node apps/notes/scripts/perf/verifyPhoneFieldKeyboard.mjs [--shots=<directory>]
import { runPhoneNotesCheck } from './phoneNotesHarness.mjs'

await runPhoneNotesCheck(5431, async ({ page, check, settle, shot, tab, start, addNotes, toMode, drag }) => {
  const cdp = await page.context().newCDPSession(page)
  const board = page.locator('.thumb-keyboard-board:visible')
  const field = page.locator('input:focus')
  const at = async (label) => {
    const box = await board.locator(`[aria-label=${JSON.stringify(label)}]`).boundingBox()
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  }
  const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
  const key = async (label) => {
    await touch('touchStart', [await at(label)])
    await touch('touchEnd', [])
  }
  const type = async (text) => { for (const character of text) await key(character === ' ' ? 'Space' : character) }
  const connect = (on) => page.evaluate(async (now) => (await import('/src/connectedKeyboard.ts')).setConnected(now), on)
  const hold = async (locator) => {
    const box = await locator.boundingBox()
    const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    await drag(point, point, { steps: 1, restMs: 500 })
    await settle(300)
  }
  /** Up, whole, and the field above it and not covered. */
  const isUp = async (label, hasPageKey = true) => {
    await settle(200)
    const seen = await page.evaluate(() => {
      const input = document.activeElement
      const keys = [...document.querySelectorAll('.thumb-keyboard-board')].filter((one) => one.checkVisibility({ visibilityProperty: true }))
      if (keys.length !== 1 || !(input instanceof HTMLInputElement)) return { keys: keys.length, input: input?.tagName }
      const [a, b] = [input.getBoundingClientRect(), keys[0].getBoundingClientRect()]
      const hit = document.elementFromPoint(a.left + a.width / 2, a.top + a.height / 2)
      const lowest = Math.max(...[...keys[0].querySelectorAll('.thumb-key')].map((key) => key.getBoundingClientRect().bottom))
      return { keys: 1, lowest, mode: input.inputMode, field: [a.top, a.bottom], board: [b.top, b.bottom], screen: innerHeight, hit: hit === input || hit?.className }
    })
    check(`${label}: the keyboard is up, the field in sight above it`, seen.keys === 1 && seen.mode === 'none' && seen.hit === true && seen.field?.[1] <= seen.board?.[0] && seen.lowest < seen.screen, JSON.stringify(seen))
    await shot(`field-${label.replaceAll(' ', '-')}`)
    if (!hasPageKey) return
    const turnPage = async (to) => { await key(to); await settle(60); return page.evaluate(() => document.activeElement instanceof HTMLInputElement) }
    const stays = await turnPage('Numbers and symbols')
    const numbers = await board.locator('[aria-label="1"]').count()
    check(`${label}: its key bar leads to the numbers and back, the field kept`, stays && numbers === 1 && await turnPage('Letters') && await board.locator('[aria-label="a"]').count() === 1, `${stays} ${numbers}`)
  }
  const isGone = async (label) => { await settle(250); check(`${label}: the keyboard is gone`, await board.count() === 0) }

  await page.setViewportSize({ width: 360, height: 740 })
  await start()
  // Upright, the visualizer's filter has room only among smaller boxes.
  await page.evaluate(async () => { const { loadVisualizerFont, saveVisualizerFont } = await import('/src/visualizerStore.ts'); saveVisualizerFont({ ...loadVisualizerFont(), sizePx: 10 }) })
  await addNotes()

  // ---- A filter in the page ----
  await page.locator('[aria-label="Filter notes"]').tap()
  await isUp('notes filter')
  await type('shoo')
  await key('Backspace')
  check('letters and Backspace', await field.inputValue() === 'sho', await field.inputValue())
  check('the list follows', await page.locator('.mobile-note-row:visible').count() <= 3)
  // In the middle of the text, over a selection, and a slide up.
  await field.evaluate((input) => input.setSelectionRange(1, 2))
  const p = await at('p')
  // The way up is the key's own, turned as it is.
  const turn = await board.locator('[aria-label="p"]').evaluate((element) => parseFloat(getComputedStyle(element).rotate) || 0) * Math.PI / 180
  await touch('touchStart', [p])
  await touch('touchMove', [{ x: p.x + Math.sin(turn) * 30, y: p.y - Math.cos(turn) * 30 }])
  await touch('touchEnd', [])
  await type('l ')
  check('over a selection, with a capital, the caret staying', await field.inputValue() === 'sPl o' && await field.evaluate((input) => input.selectionStart) === 4, await field.inputValue())
  await field.evaluate((input) => input.select())
  await key('Backspace')
  await type('book')
  const thumbs = await Promise.all([at('a'), at('k')])
  await touch('touchStart', [thumbs[0]])
  await touch('touchStart', thumbs)
  await touch('touchEnd', [])
  check('two thumbs at once', await field.inputValue() === 'bookak', await field.inputValue())
  await key('Backspace')
  await key('Backspace')
  await key('Enter')
  await isGone('Enter')
  check('Enter keeps the filter', await page.locator('[aria-label="Filter notes"]').inputValue() === 'book')

  // ---- A press outside ends on what it was aimed at ----
  await page.locator('[aria-label="Filter notes"]').tap()
  await isUp('again')
  await tab('Library').tap()
  await isGone('a press on the tab bar')
  check('and the button it was on has acted', await page.locator('[aria-label="Filter notes"]:visible').count() === 0)
  await tab('Notes').tap()
  await settle(300)
  check('the dock the keys stood in is whole again', await page.locator('.mobile-notes-dock [aria-label="Trash"]').evaluate((button) => {
    const { left, top, width, height } = button.getBoundingClientRect()
    return button.contains(document.elementFromPoint(left + width / 2, top + height / 2))
  }))

  // ---- Any field, here a new one at the foot of a page that fills it ----
  await page.evaluate(() => {
    const page = document.querySelector('.sidebar-content:not(.is-tree-mode)')
    const field = Object.assign(document.createElement('input'), { id: 'new-field', maxLength: 3 })
    field.className = 'options-curve-cell'
    Object.assign(document.createElement('div'), {}).append(field)
    field.parentElement.style.paddingTop = '330px'
    page.append(field.parentElement)
  })
  await page.locator('#new-field').tap()
  await isUp('a new field low on the page')
  await type('abcd')
  check('no longer than it may be', await field.inputValue() === 'abc', await field.inputValue())
  await page.evaluate(() => document.querySelector('#new-field').parentElement.remove())
  await isGone('a field taken off the page')

  // ---- The song filter, in the dock's context bar ----
  const songFilter = async () => {
    if (await page.locator('.soundkeeper-pool-fields').count() === 0) await page.locator('.soundkeeper-dock-bar .soundkeeper-dock-line').tap()
    await page.locator('.soundkeeper-pool-fields [aria-label^="Filter"]').tap()
  }
  await tab('Soundkeeper').tap()
  await settle(400)
  await songFilter()
  await isUp('song filter')
  await type('abc')
  check('song filter types', await field.inputValue() === 'abc')
  await key('Enter')
  await isGone('song filter')

  // ---- Names ----
  for (const section of ['Soundscapes', 'Soundstages']) {
    await tab(section).tap()
    await settle(400)
    const name = page.locator('.sidebar-plain-dock button.options-dock-entry-name').first()
    await name.tap()
    await isUp(`name in ${section}`)
    await type('x')
    check(`${section}: typed over the name`, await field.inputValue() === 'x', await field.inputValue())
    await connect(true)
    await isGone(`${section}, a keyboard connected`)
    await page.keyboard.type('yz')
    check('which types on in the same field', await field.inputValue() === 'xyz', await field.inputValue())
    await connect(false)
    await isUp(`${section} keyboard taken off`)
    await type('w')
    await key('Enter')
    await isGone(`${section} name`)
    check(`${section}: the name is kept`, (await name.textContent()).startsWith('xyzw'), await name.textContent())
  }

  // ---- A name already taken: kept open once, given up by the second step back ----
  const stageName = page.locator('.sidebar-plain-dock button.options-dock-entry-name').first()
  const back = () => page.evaluate(async () => (await import('/src/typedField.ts')).leaveTypedField())
  await stageName.tap()
  await type('muted')
  await back()
  await isUp('name already taken')
  await back()
  await isGone('name given up')
  check('the old name stands', (await stageName.textContent()).startsWith('xyzw'), await stageName.textContent())

  // ---- The icon filter ----
  await tab('Soundscapes').tap()
  await settle(300)
  await page.locator('.sidebar-plain-dock .options-dock-entry-icon').first().tap()
  await settle(500)
  await page.locator('[aria-label="Filter the icons"]').tap()
  await isUp('icon filter')
  await type('cat')
  await key('Enter')
  await isGone('icon filter')
  check('the icons stay filtered', await page.locator('[aria-label="Filter the icons"]').inputValue() === 'cat')

  // ---- A small phone, where the dashboard's dock is the tallest ----
  await page.setViewportSize({ width: 360, height: 640 })
  await tab('Dashboard').tap()
  await settle(400)
  await songFilter()
  await isUp('small phone')
  await key('Enter')
  await page.setViewportSize({ width: 360, height: 740 })

  // ---- The Keyboard tab: the keyboard that is there types the name ----
  await tab('Keyboard').tap()
  await settle(700)
  const preset = page.locator('.mobile-keyboard-dock button.options-dock-entry-name')
  await hold(preset)
  // The reader's own key bar, which as it ships has no key to the numbers.
  await isUp('keyboard preset', false)
  await type('mine')
  check('the preset\'s name', await field.inputValue() === 'mine', await field.inputValue())
  await key('Enter')
  await settle(300)
  check('is kept, and the keyboard stays', await preset.textContent() === 'mine' && await board.count() === 1)

  // ---- The Editor with a connected keyboard ----
  await toMode('Editor')
  await settle(300)
  await page.locator('.mobile-note-row .options-curve-display').nth(1).tap()
  await page.locator('.mobile-reader .editor-text').waitFor()
  await settle(500)
  await page.locator('[aria-label="Note"] > [aria-label="Keyboard"]').tap()
  await settle(300)
  check('the Editor has its keyboard', await board.count() === 1)
  await connect(true)
  await isGone('Editor, a keyboard connected')
  check('its buttons are there', await page.locator('[aria-label="Note"] > [aria-label="Keyboard"].is-dimmed').count() === 1)
  await connect(false)
  await settle(300)
  check('and it comes back', await board.count() === 1)

  // ---- The visualizer, upright and turned ----
  // A key hit as the filter is left must not reach the note that stands open underneath.
  await page.evaluate(async () => { (await import('/src/noteStore.ts')).setKeyboardShown(false) })
  const noteText = () => page.evaluate(async () => (await import('/src/editorActions.ts')).readTextOnScreen())
  const before = await noteText()
  await page.locator('[aria-label="Visualizer"]').first().tap()
  await page.locator('.visualizer-filter-input').waitFor()
  await settle(500)
  await page.locator('.visualizer-filter-input').tap()
  await settle(300)
  const [enter, late] = [await at('Enter'), await at('x')]
  await touch('touchStart', [{ ...enter, id: 0 }])
  const left = await field.count() === 0 && await board.count() === 1
  await touch('touchStart', [{ ...enter, id: 0 }, { ...late, id: 1 }])
  await touch('touchEnd', [])
  check('a key hit as a field is left types into no note', left && before.length > 0 && await noteText() === before)
  for (const turn of [0, 90, 180, 270]) {
    await page.evaluate((to) => { for (const name of Object.keys(localStorage)) if (/orientation/i.test(name)) localStorage.setItem(name, String(to)) }, turn)
    await page.reload()
    await tab('Visualizer').first().waitFor()
    await page.locator('[aria-label="Visualizer"]').first().tap()
    await page.locator('.visualizer-page').waitFor()
    const filter = page.locator('.visualizer-filter-input')
    await filter.waitFor()
    await settle(500)
    await filter.tap()
    await settle(300)
    await shot(`visualizer-${turn}`)
    const seen = await page.evaluate(() => {
      const keys = document.querySelector('.is-over-visualizer .thumb-keyboard-board')?.getBoundingClientRect()
      const input = document.activeElement.getBoundingClientRect()
      const hit = document.elementFromPoint(input.left + input.width / 2, input.top + input.height / 2)
      return { turned: document.querySelector('.app-saturate-wrapper').className, on: hit === document.activeElement, keys: keys && [keys.left, keys.top, keys.right, keys.bottom].map(Math.round), screen: [innerWidth, innerHeight] }
    })
    check(`visualizer at ${turn}: the field is in sight, the keys on screen`, seen.on && seen.keys && seen.keys[0] >= -1 && seen.keys[1] >= -1 && seen.keys[2] <= seen.screen[0] + 1 && seen.keys[3] <= seen.screen[1] + 1, JSON.stringify(seen))
    if (!seen.keys) continue
    await type('pl')
    check(`visualizer at ${turn}: types`, await filter.inputValue() === 'pl', await filter.inputValue())
    await key('Enter')
    await isGone(`visualizer at ${turn}`)
    check(`visualizer at ${turn}: the scene is back in place`, await page.locator('.visualizer-page').evaluate((scene) => scene.style.transform) === '')
  }
})
