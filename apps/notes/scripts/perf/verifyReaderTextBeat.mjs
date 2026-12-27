#!/usr/bin/env node
// A hit of the grid beat moves the opacity of EVERY kind of text the reader
// writes: each is photographed at the layout's own opacity and at a full hit,
// and its darkest pixels must get lighter where a hit takes opacity (light
// mode) and darker where it adds some (dark mode). A block whose color does not take part, or that is
// painted over something the lift cannot get past, stays as it is and fails
// (--reader-text-lift, markdown.css). The embossing must not move.
//
//   node apps/notes/scripts/perf/verifyReaderTextBeat.mjs
import { chromium } from 'playwright'
import { startDevServer, seedLargeNoteAndReload, ensurePreviewMode } from './perfHarness.mjs'

const port = 5349
/** The text's resting opacity here, low enough for a hit to be unmistakable. */
const ALPHA = 0.4
/** Levels of 255 the darkest pixels of a text must move by. */
const MIN_CHANGE = 20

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

  const darkest = async (selector, lift) => {
    await page.evaluate((value) => document.querySelector('.is-active .reader-text-layer').style.setProperty('--beat-reader-text', value), String(lift))
    const shot = (await page.locator(`.is-active .markdown-preview ${selector}`).first().screenshot()).toString('base64')
    return page.evaluate(async (base64) => {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob())
      const context = new OffscreenCanvas(image.width, image.height).getContext('2d')
      context.drawImage(image, 0, 0)
      const { data } = context.getImageData(0, 0, image.width, image.height)
      const levels = []
      for (let at = 0; at < data.length; at += 4) levels.push(0.3 * data[at] + 0.59 * data[at + 1] + 0.11 * data[at + 2])
      levels.sort((a, b) => a - b)
      const count = Math.min(40, levels.length)
      return levels.slice(0, count).reduce((sum, level) => sum + level, 0) / count
    }, shot)
  }
  const appPoints = await page.evaluate(() => document.documentElement.style.getPropertyValue('--beat-reader-text-points'))
  failed ||= appPoints !== '-100'
  console.log(`${appPoints === '-100' ? 'PASS' : 'FAIL'}  the app takes opacity in light mode (${appPoints})`)
  for (const points of [-100, 100]) {
    await page.evaluate((value) => document.documentElement.style.setProperty('--beat-reader-text-points', value), String(points))
    for (const [kind, selector] of Object.entries(KINDS)) {
      const [rest, hit] = [await darkest(selector, 0), await darkest(selector, 1)]
      // A link's own color rests near full, so it has less to gain.
      const ok = (hit - rest) * -Math.sign(points) >= (kind === 'link' ? 4 : MIN_CHANGE)
      failed ||= !ok
      console.log(`${ok ? 'PASS' : 'FAIL'}  ${points} ${kind} (darkest ${rest.toFixed(0)}, on a hit ${hit.toFixed(0)})`)
    }
  }
  const embossing = await page.evaluate(() => {
    const layer = document.querySelector('.is-active .reader-text-layer')
    return [0, 1].map((lift) => {
      layer.style.setProperty('--beat-reader-text', String(lift))
      return getComputedStyle(layer.querySelector('p')).textShadow
    })
  })
  const isStill = embossing[0] === embossing[1] && embossing[0] !== 'none'
  failed ||= !isStill
  console.log(`${isStill ? 'PASS' : 'FAIL'}  embossing does not move (${embossing[0]})`)
} finally {
  await browser?.close()
  await server.stop()
}
process.exit(failed ? 1 : 0)
