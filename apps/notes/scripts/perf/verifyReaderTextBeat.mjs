#!/usr/bin/env node
// A hit of the grid beat lifts EVERY kind of text the reader writes: each is
// photographed at the layout's own opacity and at a full hit, and its darkest
// pixels must get darker. A block whose color does not take part, or that is
// painted over something the lift cannot get past, stays as it is and fails
// (packages/visualizer/beat/readerTextLift.ts). The embossing is checked on
// its own: at zero, under a text at full opacity that has nothing to gain.
//
//   node apps/notes/scripts/perf/verifyReaderTextBeat.mjs
import { chromium } from 'playwright'
import { startDevServer, seedLargeNoteAndReload, ensurePreviewMode } from './perfHarness.mjs'

const port = 5349
/** The text's resting opacity here, low enough for a hit to be unmistakable. */
const ALPHA = 0.4
/** The alpha a full hit adds (readerTextLift.ts's READER_TEXT_LIFT_LEVELS). */
const HIT = 50 / 255
/**
 * Levels of 255 a text must change by: a hit moves black by about 40 here, and
 * a quote, whose own color is lighter, by about 20. A color left out moves by 0.
 */
const MIN_CHANGE = 15

const words = 'mmmm wwww MMMM WWWW'
const note = [
  `# ${words}`, `### ${words}`, words, `**${words}**`, `[${words}](https://example.com)`, `> ${words}`,
  `- ${words}`, `- [ ] ${words}`, `\`${words}\``, ['```', words, '```'].join('\n'),
  [`| ${words} | b |`, '| --- | --- |', `| ${words} | d |`].join('\n'),
].join('\n\n')
const KINDS = {
  title: 'h1', heading: 'h3', paragraph: 'p', bold: 'strong', link: 'a', quote: 'blockquote p', 'list item': 'li:not(.task-list-item)',
  'open item': 'li.task-list-item', 'inline code': 'p code', 'code block': 'pre code', 'table heading': 'th', 'table cell': 'td',
}

const server = await startDevServer(port)
let browser
let failed = false
try {
  browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1280, height: 1200 } })
  await page.goto(`http://localhost:${port}/`)
  await seedLargeNoteAndReload(page, note)
  await ensurePreviewMode(page)
  await page.waitForSelector('.is-active .markdown-preview td')
  await page.evaluate((alpha) => {
    document.querySelector('.is-active .reader-text-layer').style.setProperty('--color-editor-render-text', `rgb(0 0 0 / ${alpha})`)
    document.documentElement.toggleAttribute('data-beat-reader-text', true)
  }, ALPHA)
  await page.waitForTimeout(800)

  /** The mean of the 40 strongest pixels by a measure: the darkest, or the reddest. */
  const strongest = async (selector, lift, measure) => {
    await page.evaluate((value) => document.querySelector('.is-active .reader-text-layer').style.setProperty('--beat-reader-text', value), String(lift))
    const shot = (await page.locator(`.is-active .markdown-preview ${selector}`).first().screenshot()).toString('base64')
    return page.evaluate(async ([base64, measure]) => {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob())
      const context = new OffscreenCanvas(image.width, image.height).getContext('2d')
      context.drawImage(image, 0, 0)
      const { data } = context.getImageData(0, 0, image.width, image.height)
      const levels = []
      for (let at = 0; at < data.length; at += 4) levels.push(measure === 'dark' ? 0.3 * data[at] + 0.59 * data[at + 1] + 0.11 * data[at + 2] : data[at + 1] - data[at])
      levels.sort((a, b) => a - b)
      const count = Math.min(40, levels.length)
      return levels.slice(0, count).reduce((sum, level) => sum + level, 0) / count
    }, [shot, measure])
  }
  const darkest = (selector, lift) => strongest(selector, lift, 'dark')
  const redness = async (selector, lift) => -await strongest(selector, lift, 'red')
  for (const [kind, selector] of Object.entries(KINDS)) {
    const [rest, hit] = [await darkest(selector, 0), await darkest(selector, HIT)]
    // A link's own color rests near full, so it has less to gain.
    const ok = rest - hit >= (kind === 'link' ? 4 : MIN_CHANGE)
    failed ||= !ok
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${kind} (darkest ${rest.toFixed(0)}, on a hit ${hit.toFixed(0)})`)
  }
  await page.evaluate(() => {
    const { style } = document.querySelector('.is-active .reader-text-layer')
    style.setProperty('--color-editor-render-text', 'rgb(0 0 0)')
    style.setProperty('--text-shadow-emboss-render-main', 'rgb(255 0 0 / 0)')
    style.setProperty('--text-shadow-emboss-render-secondary', 'rgb(255 0 0 / 0)')
  })
  const [rest, hit] = [await redness(KINDS.paragraph, 0), await redness(KINDS.paragraph, HIT)]
  const ok = hit - rest >= MIN_CHANGE
  failed ||= !ok
  console.log(`${ok ? 'PASS' : 'FAIL'}  embossing at zero (redness ${rest.toFixed(0)}, on a hit ${hit.toFixed(0)})`)
} finally {
  await browser?.close()
  await server.stop()
}
process.exit(failed ? 1 : 0)
