// One step of the glare's sliders on a dark layout must fade the rays, never
// make one jump: no small patch of the editor may change by more than the
// limit below, on any factory dark layout, and the rays must move at all.
// The CSS stacks the dark layouts used before failed this, with patches
// jumping by up to 2.9 levels of 255 (src/components/GlareLight.tsx says why).
//
//   node apps/notes/scripts/perf/verifyGlareSteps.mjs

import { chromium } from 'playwright'
import { startDevServer, waitForAppReady } from './perfHarness.mjs'

const PORT = 5194
const STEPS = 8
/** Levels of 255 a patch's mean may change by in one step. */
const LIMITS = { 'glaze-linear-spread': 0.4, 'glaze-linear-opacity': 0.9 }
const AREA = { x: 300, y: 260, width: 1080, height: 520 }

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

  /** The mean brightness of each 9 x 8 px patch of the editor. */
  const patches = async () => {
    const shot = (await page.screenshot({ clip: AREA })).toString('base64')
    return page.evaluate(async (base64) => {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob())
      const context = new OffscreenCanvas(image.width, image.height).getContext('2d')
      context.drawImage(image, 0, 0)
      const { data, width, height } = context.getImageData(0, 0, image.width, image.height)
      const means = []
      for (let y = 0; y + 8 <= height; y += 8) for (let x = 0; x + 9 <= width; x += 9) {
        let sum = 0
        for (let j = 0; j < 8; j += 1) for (let i = 0; i < 9; i += 1) {
          const at = ((y + j) * width + x + i) * 4
          sum += 0.3 * data[at] + 0.59 * data[at + 1] + 0.11 * data[at + 2]
        }
        means.push(sum / 72)
      }
      return means
    }, shot)
  }
  const activeDark = () => page.evaluate(async () => (await window.thockdownLoadouts.list()).entries.find((entry) => entry.isActive && entry.id < 0)?.name)

  await page.keyboard.press('F3')
  await page.waitForTimeout(500)
  await page.locator('button[data-tooltip^="Layout"]').first().click()
  await page.waitForTimeout(400)
  if (!(await page.locator('#glaze-linear-spread').isVisible())) {
    for (const button of await page.locator('.sidebar-options-accordion button, .sidebar-options-accordion summary').all()) {
      const words = await button.evaluate((el) => [el.textContent, el.getAttribute('aria-label'), el.getAttribute('data-tooltip')].join(' '))
      if (!/glaze/i.test(words)) continue
      await button.click()
      break
    }
    await page.waitForTimeout(400)
  }
  for (let layout = 0; layout < 5; layout += 1) {
    const name = await activeDark()
    for (const [id, limit] of Object.entries(LIMITS)) {
      await page.locator(`#${id}`).focus()
      let last = await patches()
      let largest = 0
      const first = last
      for (let step = 0; step < STEPS; step += 1) {
        await page.keyboard.press('ArrowLeft')
        await page.waitForTimeout(120)
        const now = await patches()
        largest = Math.max(largest, ...now.map((value, i) => Math.abs(value - last[i])))
        last = now
      }
      const moved = Math.max(...last.map((value, i) => Math.abs(value - first[i])))
      check(`${name}, ${id}: no ray jumps in a step`, largest <= limit && moved > 0.05, `largest step ${largest.toFixed(2)}, limit ${limit}, moved ${moved.toFixed(2)}`)
    }
    await page.keyboard.press('F4')
    await page.waitForTimeout(500)
  }
} finally {
  await browser.close()
  await server.stop()
}
process.exitCode = failed ? 1 : 0
