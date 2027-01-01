#!/usr/bin/env node
// A wheel over a scrollbar scrolls what the bar belongs to, by the same amount
// as a wheel over the content: the edit view, the render view, the immersive
// mode's bar in the grid, and the sidebar. A bar is not inside the box it
// scrolls, so each one has to hand the wheel over.
//
//   node apps/notes/scripts/perf/verifyScrollbarWheel.mjs
import { chromium } from 'playwright'
import { startDevServer, seedLargeNoteAndReload, placeCaretAt } from './perfHarness.mjs'

const port = 5349
const failures = []

const server = await startDevServer(port)
let browser
try {
  browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1280, height: 620 } })
  await page.goto(`http://localhost:${port}/`)
  await seedLargeNoteAndReload(page, Array.from({ length: 200 }, (_, i) => `Paragraph ${i} with some plain text in it.`).join('\n\n'))
  await placeCaretAt(page, 'start')

  const wheelOver = async (selector, scroller) => {
    const at = await page.locator(selector).first().boundingBox()
    const top = () => page.evaluate((query) => document.querySelector(query).scrollTop, scroller)
    const before = await top()
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2)
    await page.mouse.wheel(0, 100)
    await page.waitForTimeout(700)
    return await top() - before
  }
  const check = async (label, bar, scroller) => {
    const overContent = await wheelOver(scroller, scroller)
    const overBar = await wheelOver(bar, scroller)
    // The render view rounds a step of its line height to whole pixels.
    const ok = overContent > 0 && Math.abs(overBar - overContent) <= 1
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : ` -- over the content ${overContent}px, over its scrollbar ${overBar}px`}`)
    if (!ok) failures.push(label)
  }

  await check('edit view', '.editor-scrollbar-slot .thockdown-scroll-track', '.cm-scroller')
  await page.keyboard.press('F11')
  await page.locator('.immersive-scroll-column').first().waitFor({ state: 'attached' })
  await page.waitForTimeout(600)
  await check('edit view, immersive', '.immersive-scroll-column', '.cm-scroller')
  await page.keyboard.press('F11')
  await page.waitForTimeout(600)
  await page.keyboard.press('Escape')
  await page.locator('.markdown-preview p').first().waitFor()
  await page.waitForTimeout(1000)
  await check('render view', '.editor-scrollbar-slot .thockdown-scroll-track', '.markdown-preview')
  await page.locator('[data-tooltip*="ptions"]').first().click()
  await page.locator('.sidebar-options-accordion').first().waitFor()
  for (const section of await page.locator('.sidebar-options-accordion').all()) await section.locator('summary').first().click({ button: 'right' })
  // Low enough that the panel has something to scroll.
  await page.setViewportSize({ width: 1280, height: 360 })
  await page.waitForTimeout(800)
  await check('sidebar', '.sidebar-scrollbar-slot .thockdown-scroll-track', '.sidebar-content')
} finally {
  await browser?.close()
  await server.stop()
}

console.log(failures.length === 0 ? '\nAll checks passed.' : `\n${failures.length} check(s) FAILED`)
process.exit(failures.length === 0 ? 0 : 1)
