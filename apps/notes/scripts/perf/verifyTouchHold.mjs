#!/usr/bin/env node
// A finger that holds a hold-to-turn-on control turns it on, and lifting it
// leaves it on. A lift fires pointerleave ahead of the click, so a control
// that forgets on pointerleave that the hold is what turned it on takes the
// click as a second press and turns itself off again.
//
//   node apps/notes/scripts/perf/verifyTouchHold.mjs
import { chromium } from 'playwright'
import { startDevServer, waitForAppReady } from './perfHarness.mjs'

const port = 5347
const failures = []
const check = (label, ok) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`)
  if (!ok) failures.push(label)
}

const server = await startDevServer(port)
let browser
try {
  browser = await chromium.launch()
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 }, hasTouch: true })
  const page = await context.newPage()
  await page.goto(`http://localhost:${port}/`)
  await waitForAppReady(page)
  await page.locator('[data-tooltip*="ptions"]').first().click()
  await page.locator('[aria-label^="Data"], [data-tooltip^="Data"]').first().click()
  const button = page.locator('button[aria-label="Load remote images"]')
  await button.waitFor({ state: 'attached' })
  await page.locator('.sidebar-options-accordion', { has: button }).locator('summary, button, [role=button]').first().click()
  await page.waitForTimeout(800)
  await button.scrollIntoViewIfNeeded()
  const box = await button.boundingBox()
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  const cdp = await context.newCDPSession(page)
  const hold = async (ms) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] })
    await page.waitForTimeout(ms)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await page.waitForTimeout(400)
  }
  const isOn = async () => (await button.getAttribute('aria-pressed')) === 'true'

  check('it starts off', !(await isOn()))
  await hold(200)
  check('a short press does not turn it on', !(await isOn()))
  await hold(900)
  check('a hold turns it on, and lifting the finger leaves it on', await isOn())
  await page.touchscreen.tap(at.x, at.y)
  await page.waitForTimeout(400)
  check('a tap turns it off', !(await isOn()))
} catch (error) {
  console.error(error)
  failures.push('the check itself')
} finally {
  await browser?.close()
  server.stop()
}
if (failures.length > 0) {
  console.log(`\n${failures.length} check(s) failed`)
  process.exit(1)
}
console.log('\nall checks passed')
process.exit(0)
