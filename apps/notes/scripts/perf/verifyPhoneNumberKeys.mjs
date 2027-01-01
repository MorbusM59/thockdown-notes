/**
 * The phone's number keys: the equalization's Hz, dB and shape fields are
 * explained by the first tap and typed into after the second, with keys in the
 * context bar's place and never the system's keyboard.
 *
 *   node apps/notes/scripts/perf/verifyPhoneNumberKeys.mjs [--shots=<folder>]
 */
import { runPhoneNotesCheck } from './phoneNotesHarness.mjs'

await runPhoneNotesCheck(5427, async ({ page, check, settle, shot, tab, start }) => {
  // A narrow phone, where the keys have the least room.
  await page.setViewportSize({ width: 360, height: 780 })
  await start()
  await tab('Soundstages').tap()
  await settle(400)
  if (await page.locator('.options-curve-graph').count() === 0 || !await page.locator('.options-curve-graph').isVisible()) {
    await page.locator('.mobile-tab-content summary', { hasText: /equaliz/i }).tap()
    await settle(400)
  }
  const bar = page.locator('.soundkeeper-dock-bar')
  const info = page.locator('.soundkeeper-info-text')
  const keys = page.locator('.number-keys')
  const key = (label) => keys.locator(`button[aria-label="${label}"]`)
  const type = async (...labels) => { for (const label of labels) await key(label).tap() }
  const field = (point, noun) => page.locator(`input[aria-label^="Point ${point} ${noun}"]`)
  const height = async () => (await bar.boundingBox()).height
  const elsewhere = async () => { await page.locator('.options-curve-header').tap(); await settle(100) }

  // A point between the two ends.
  await page.locator('button[aria-label="Add a point after point 0"]').tap()
  await elsewhere()
  const barHeight = await height()
  const cells = await page.locator('.options-curve-editor .options-curve-row').nth(1).evaluate((row) => ({
    height: row.getBoundingClientRect().height,
    cut: [...row.children].filter((cell) => cell.scrollHeight > cell.clientHeight || cell.scrollWidth > cell.clientWidth).map((cell) => cell.getAttribute('aria-label') ?? cell.textContent),
  }))
  check('a point is a row of half height, and nothing in it is cut', cells.height === 22 && cells.cut.length === 0, JSON.stringify(cells))

  for (const [noun, count, typed, shown] of [
    ['frequency', 13, ['1', '5', '0', '0'], '1.5k'],
    ['gain', 14, ['Plus or minus', '4', '.', '5'], '-4.5'],
    // It is at 1: the first key types that over itself, and the next goes behind it.
    ['handle', 13, ['1', '.', '2', '5'], '1.25'],
  ]) {
    const input = field(1, noun)
    await input.tap()
    await settle(100)
    check(`${noun}: the first tap explains`, (await info.textContent()).includes('Tap again to type') && await keys.count() === 0, await info.textContent().catch(() => ''))
    check(`${noun}: in full`, await info.locator('span').evaluate((text) => text.scrollHeight <= text.clientHeight + 1))
    check(`${noun}: with no text cursor in it`, await input.evaluate((element) => document.activeElement !== element))
    await shot(`number-keys-${noun}-info`)
    await input.tap()
    await settle(100)
    check(`${noun}: the second brings up the keys`, await keys.locator('button').count() === count && await info.count() === 0)
    check(`${noun}: the system's keyboard stays away`, await input.getAttribute('inputmode') === 'none')
    check(`${noun}: the bar stays as tall`, await height() === barHeight, `${barHeight} then ${await height()}`)
    const row = await keys.evaluate((grid) => [...grid.children].every((button) => button.scrollWidth <= button.clientWidth + 1) && grid.scrollWidth <= grid.clientWidth)
    check(`${noun}: every key fits`, row)
    const rows = await keys.evaluate((grid) => {
      const lines = new Map()
      for (const button of grid.children) {
        const { left, top, height } = button.getBoundingClientRect()
        lines.set(Math.round(top), [...lines.get(Math.round(top)) ?? [], { left, name: button.getAttribute('aria-label') + (height > 40 ? ' (tall)' : '') }])
      }
      return [...lines.values()].map((line) => line.sort((a, b) => a.left - b.left).map(({ name }) => name).join(' ')).join(' / ')
    })
    check(`${noun}: in two rows of seven`, rows === (noun === 'gain' ? '1 2 3 4 5 Plus or minus Backspace / 6 7 8 9 0 . Enter' : '1 2 3 4 5 . (tall) Backspace / 6 7 8 9 0 Enter'), rows)
    const margin = await keys.evaluate((grid) => Math.min(...[...grid.querySelectorAll('.fa-solid')].map((icon) => {
      const [glyph, button] = [icon.getBoundingClientRect(), icon.parentElement.getBoundingClientRect()]
      return Math.min(glyph.left - button.left, button.right - glyph.right)
    })))
    check(`${noun}: an icon keeps clear of its key's edges`, margin >= 3, `${margin}px`)
    await type(...typed)
    await shot(`number-keys-${noun}`)
    check(`${noun}: the point stays selected`, await page.locator('.options-curve-row.is-active').count() === 1)
    await elsewhere()
    check(`${noun}: is kept as typed`, await input.inputValue() === shown, await input.inputValue())
    check(`${noun}: the explanation is back`, await info.count() === 1 && await keys.count() === 0)
  }

  const hz = field(1, 'frequency')
  await hz.tap()
  await hz.tap()
  await settle(100)
  await type('Backspace', '2', '0', '0', '0', '0', 'Backspace')
  check('Backspace deletes the value, then a digit', await hz.inputValue() === '2000', await hz.inputValue())
  await page.keyboard.type('x5')
  check('a connected keyboard types numbers alone', await hz.inputValue() === '20005', await hz.inputValue())
  await field(1, 'gain').tap()
  await settle(100)
  check('a tap on another field keeps the number and explains that one', await hz.inputValue() === '18.9k' && await keys.count() === 0 && (await info.textContent()).includes('dB'), await hz.inputValue())

  await field(1, 'gain').tap()
  await settle(100)
  await elsewhere()
  check('left untouched, a value stays', await field(1, 'gain').inputValue() === '-4.5')

  for (const point of [0, 2]) {
    await field(point, 'frequency').tap()
    await settle(100)
    check(`point ${point}: its fixed frequency says so`, (await info.textContent()).includes('stay at 20 Hz and 20k'), await info.textContent())
    await field(point, 'frequency').tap()
    await settle(100)
    check(`point ${point}: and has no keys`, await keys.count() === 0)
  }

  await field(1, 'gain').tap()
  await field(1, 'gain').tap()
  await settle(100)
  await type('3', 'Enter')
  await settle(100)
  check('Enter keeps the number and takes the keys away', await field(1, 'gain').inputValue() === '+3.0' && await keys.count() === 0, await field(1, 'gain').inputValue())
  await field(1, 'gain').tap()
  await settle(100)
  await key('Backspace').tap()
  await type('1', '2', '.', '5')
  const box = await key('Backspace').boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await settle(900)
  await page.mouse.up()
  check('Backspace held empties it', await field(1, 'gain').inputValue() === '')
  await tab('Songs').tap()
  await settle(300)
  check('another section takes the keys away', await keys.count() === 0)
  await tab('Dashboard').tap()
  await settle(400)
  await shot('bar-dashboard')
  const [dashboardBar, sections] = await page.locator('.sidebar-section-row').evaluateAll((rows) => {
    const heightOf = (inBar) => rows.find((row) => Boolean(row.closest('.soundkeeper-dock-bar')) === inBar).getBoundingClientRect().height
    return [heightOf(true), heightOf(false)]
  })
  check('the Dashboard, where no keys appear, has a bar one button row tall', Math.abs(dashboardBar - sections) < 1, `${dashboardBar} and ${sections}`)
})
