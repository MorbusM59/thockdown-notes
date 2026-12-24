// Whether an edit of a layout stays in the layout it was made in, however
// closely it is followed or preceded by a switch to another (F4) or to the
// other mode (F3). Turns the hue slider at irregular moments between
// switches; afterwards every layout may differ from what it was in its hue
// alone, and the slider shows the active one's. The same for a texture, whose
// change waits before it is written. Then a layout is renamed and
// left by a click on another one, and by the switch key: a name goes to the
// layout it was typed for, or nowhere.
//
//   node apps/notes/scripts/perf/verifyLayoutEdits.mjs

import { chromium } from 'playwright'
import { startDevServer, waitForAppReady } from './perfHarness.mjs'

const PORT = 5191
const ROUNDS = 24

const server = await startDevServer(PORT)
const browser = await chromium.launch()
let failed = false
const check = (name, ok, detail = '') => {
  failed ||= !ok
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail && `  (${detail})`}`)
}
try {
  const page = await browser.newPage({ viewport: { width: 1500, height: 900 } })
  page.setDefaultTimeout(4000)
  page.on('pageerror', (error) => check('no page error', false, String(error)))
  await page.goto(`http://localhost:${PORT}/`)
  await waitForAppReady(page)
  await page.waitForTimeout(800)

  const layouts = () => page.evaluate(async () => (await window.thockdownLoadouts.list()).entries
    .map(({ id, isActive, payload: { filterHueRotate, ...look } }) => ({ id, isActive, hue: filterHueRotate, look })))
  await page.locator('button[data-tooltip^="Layout"]').first().click()
  await page.waitForTimeout(400)
  const slider = page.locator('#filter-hue-rotate')
  if (!(await slider.isVisible())) {
    await page.locator('.sidebar-options-accordion', { hasText: 'hue-rotate' }).locator('button, summary, [role=button]').first().click()
    await page.waitForTimeout(400)
  }
  const before = await layouts()
  const box = await slider.boundingBox()

  let turn = 1
  for (let round = 0; round < ROUNDS; round += 1) {
    await page.keyboard.press(round % 5 === 4 ? 'F3' : 'F4')
    await page.waitForTimeout((round * 7) % 45)
    turn = (turn * 37) % 101
    await page.mouse.click(box.x + box.width * (0.1 + (0.8 * turn) / 101), box.y + box.height / 2)
    await page.waitForTimeout((round * 13) % 60)
  }
  // The two switches pressed on top of each other, from either mode.
  for (const keys of ['F3 F4', 'F4 F3', 'F3 F4 F3', 'F3 F3 F4', 'F4 F4 F3 F4']) {
    for (const key of keys.split(' ')) await page.keyboard.press(key)
    await page.waitForTimeout(500)
  }
  await page.waitForTimeout(1000)
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height / 2)
  await page.waitForTimeout(800)

  const after = await layouts()
  const mixed = after.flatMap(({ id, look }) => {
    const was = before.find((entry) => entry.id === id).look
    const changed = Object.keys(look).filter((key) => {
      if (key !== 'highlightColors') return JSON.stringify(look[key]) !== JSON.stringify(was[key])
      return Object.keys(was[key]).some((color) => look[key][color] !== was[key][color])
    })
    return changed.length > 0 ? [`layout ${id}: ${changed.length} settings of another`] : []
  })
  check('the switches and edits happened', after.filter((entry) => entry.hue !== 0).length >= 3)
  check('no layout took the look of another', mixed.length === 0, mixed.join('; '))
  const shown = Number(await slider.getAttribute('aria-valuenow'))
  check('the slider shows the active layout', after.some((entry) => entry.isActive && Math.round(entry.hue) === shown), `${shown}`)

  // A texture's change waits a moment before it is written: a switch inside
  // that moment must not put it, or the rest of the texture it was made to,
  // on the layout switched to.
  await page.locator('.sidebar-options-section-colors summary').first().click()
  await page.waitForTimeout(600)
  await page.locator('[data-tooltip="Chrome Texture"]').click()
  const granularity = page.locator('#texture-granularity')
  await granularity.scrollIntoViewIfNeeded()
  await granularity.focus()
  const texturesBefore = await layouts()
  // To whichever end of the slider it is not at, then back to the other.
  const [there, back] = await granularity.evaluate((el) => el.getAttribute('aria-valuenow') === el.getAttribute('aria-valuemin')) ? ['End', 'Home'] : ['Home', 'End']
  await page.keyboard.press(there)
  await page.waitForTimeout(1500)
  const written = (await layouts()).filter(({ id, look }) => JSON.stringify(look.textureMaterials) !== JSON.stringify(texturesBefore.find((entry) => entry.id === id).look.textureMaterials))
  check('a texture change is written to the active layout', written.length === 1 && written[0].isActive, `${written.length} changed`)
  const texturesWritten = await layouts()
  await page.keyboard.press(back)
  await page.waitForTimeout(40)
  await page.keyboard.press('F4')
  await page.waitForTimeout(900)
  const moved = (await layouts()).filter(({ id, look }) => JSON.stringify(look.textureMaterials) !== JSON.stringify(texturesWritten.find((entry) => entry.id === id).look.textureMaterials))
  check('no layout took the texture of another', moved.every(({ isActive }) => !isActive), moved.map(({ id }) => id).join(', '))

  const names = () => page.evaluate(async () => (await window.thockdownLoadouts.list()).entries.map(({ name }) => name))
  const type = async (name) => {
    await page.locator('.options-dock-entry-name').click({ button: 'right' })
    await page.locator('input.options-dock-entry-name').fill(name)
  }
  const namesBefore = await names()
  const listed = []
  for (const name of namesBefore) if (await page.locator(`button[aria-label="${name}"]`).count() > 0) listed.push(name)
  const [first, second] = listed
  await page.locator(`button[aria-label="${first}"]`).first().click()
  await page.waitForTimeout(300)
  await type('Typed name')
  await page.locator(`button[aria-label="${second}"]`).first().click()
  await page.waitForTimeout(400)
  check('a name typed for a layout stays with it when another is clicked', JSON.stringify(await names()) === JSON.stringify(namesBefore.map((name) => (name === first ? 'Typed name' : name))), (await names()).join(', '))
  const third = listed[2]
  await type('Dropped name')
  await page.keyboard.press('F4')
  await page.waitForTimeout(400)
  await page.keyboard.press('Enter')
  await page.waitForTimeout(400)
  check('a switch by key gives it to no other layout', (await names()).includes(third), (await names()).join(', '))
} finally {
  await browser.close()
  await server.stop()
}
process.exitCode = failed ? 1 : 0
