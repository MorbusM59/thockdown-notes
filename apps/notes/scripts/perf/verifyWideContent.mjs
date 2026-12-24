#!/usr/bin/env node
// Nothing in a note is out of reach in the render view, and the page never
// moves sideways: a word longer than a line breaks, and a code block or a
// table wider than the page scrolls in its own box, by a sideways wheel, by
// Shift + wheel, and to show a find hit in its hidden part.
//
//   node apps/notes/scripts/perf/verifyWideContent.mjs
import { chromium } from 'playwright'
import { startDevServer, seedLargeNoteAndReload, placeCaretAt } from './perfHarness.mjs'

const port = 5348
const failures = []
const check = (label, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || !detail ? '' : ` -- ${detail}`}`)
  if (!ok) failures.push(label)
}

const longWord = 'x'.repeat(400)
const row = (cell) => `| ${Array.from({ length: 30 }, (_, i) => `${cell}${i}`).join(' | ')} |`
const note = [
  `# Heading ${longWord}`,
  `An address: https://example.com/${longWord} and \`${longWord}\`.`,
  `> ${longWord}`,
  `- ${longWord}`,
  ['```', `const wide = [${Array.from({ length: 120 }, (_, i) => `value${i}`).join(', ')}, needle]`, 'short()', '```'].join('\n'),
  [row('column'), `|${' --- |'.repeat(30)}`, row('cell')].join('\n'),
  ...Array.from({ length: 80 }, (_, i) => `Paragraph ${i} with some plain text in it.`),
].join('\n\n')

const server = await startDevServer(port)
let browser
try {
  browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } })
  const passive = []
  page.on('console', (message) => { if (/passive event listener/.test(message.text())) passive.push(message.text()) })
  await page.goto(`http://localhost:${port}/`)
  await seedLargeNoteAndReload(page, note)
  await placeCaretAt(page, 'start')
  await page.keyboard.press('Escape')
  await page.waitForSelector('.markdown-preview table', { timeout: 15000 })
  await page.waitForTimeout(800)

  const read = () => page.evaluate(() => {
    const pane = document.querySelector('.markdown-preview')
    const code = pane.querySelector('pre')
    const table = pane.querySelector('.markdown-table-box')
    return { paneOver: pane.scrollWidth - pane.clientWidth, paneLeft: pane.scrollLeft, top: pane.scrollTop, code: code.scrollLeft, table: table?.scrollLeft ?? 0, tableOver: table ? table.scrollWidth - table.clientWidth : 0 }
  })
  const over = async (selector) => {
    const box = await page.locator(`.markdown-preview ${selector}`).first().boundingBox()
    await page.mouse.move(box.x + 80, box.y + 20)
  }
  const wheel = async (dx, dy) => { await page.mouse.wheel(dx, dy); await page.waitForTimeout(500) }

  let now = await read()
  check('nothing makes the page wider than its pane', now.paneOver <= 0, JSON.stringify(now))
  check('the wide table has more to show in its own box', now.tableOver > 500, JSON.stringify(now))

  await over('pre')
  await wheel(300, 0)
  now = await read()
  check('a sideways wheel scrolls the code block', now.code === 300 && now.top === 0, JSON.stringify(now))
  await page.keyboard.down('Shift')
  await wheel(0, 200)
  await page.keyboard.up('Shift')
  now = await read()
  check('Shift + wheel scrolls it too', now.code === 500 && now.top === 0, JSON.stringify(now))
  await wheel(0, 100)
  now = await read()
  check('a plain wheel over it scrolls the page', now.code === 500 && now.top > 0, JSON.stringify(now))
  await over('table')
  await wheel(250, 0)
  now = await read()
  check('a sideways wheel scrolls the table, not the page', now.table === 250 && now.paneLeft === 0, JSON.stringify(now))

  const box = await page.locator('.markdown-preview p').first().boundingBox()
  await page.mouse.move(box.x + 20, box.y + 10)
  await page.mouse.down()
  for (let i = 0; i < 12; i += 1) { await page.mouse.move(box.x + box.width + 60 + (i % 2), box.y + 10); await page.waitForTimeout(50) }
  await page.mouse.up()
  now = await read()
  check('a selection dragged past the edge leaves the page where it was', now.paneLeft === 0, JSON.stringify(now))

  await page.evaluate(() => { document.querySelector('.markdown-preview pre').scrollLeft = 0 })
  await page.keyboard.press('Control+f')
  await page.keyboard.type('needle')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(1500)
  const hit = await page.evaluate(() => {
    const code = document.querySelector('.markdown-preview pre').getBoundingClientRect()
    const at = document.querySelector('.markdown-preview pre .search-hit')?.getBoundingClientRect()
    return at ? { shown: at.left >= code.left && at.right <= code.right, left: Math.round(at.left), right: Math.round(at.right), codeRight: Math.round(code.right) } : null
  })
  check('finding a word in the hidden part of the code shows it', hit?.shown === true, JSON.stringify(hit))

  // The tab strip, made too narrow for its one tab.
  const strip = await page.evaluate(() => {
    const el = document.querySelector('.tabbar-tabs-display')
    el.style.maxWidth = '40px'
    const box = el.getBoundingClientRect()
    return { x: box.x, y: box.y + box.height / 2, over: el.scrollWidth - el.clientWidth }
  })
  const stripLeft = () => page.evaluate(() => Math.round(document.querySelector('.tabbar-tabs-display').scrollLeft))
  await page.mouse.move(strip.x + 20, strip.y)
  await wheel(0, 20)
  const down = await stripLeft()
  check('a wheel over the tab strip scrolls it sideways', strip.over > 50 && down === 20 && passive.length === 0, JSON.stringify({ strip, down, passive: passive[0] }))
  await wheel(25, 1)
  const across = await stripLeft()
  check('a sideways stroke moves it by the stroke', across === 45, `${across}`)

  // A note long enough to be windowed, whose hidden character ruler is wider than a narrow pane.
  await page.setViewportSize({ width: 900, height: 1000 })
  await seedLargeNoteAndReload(page, `${note}\n\n${Array.from({ length: 200 }, (_, i) => `Later paragraph ${i}.`).join('\n\n')}`)
  await placeCaretAt(page, 'start')
  await page.keyboard.press('Escape')
  await page.waitForSelector('.markdown-preview [data-preview-char-ruler]', { timeout: 15000, state: 'attached' })
  await page.waitForTimeout(800)
  now = await read()
  check('nor in a long note', now.paneOver <= 0, JSON.stringify(now))
} finally {
  await browser?.close()
  await server.stop()
}

console.log(failures.length === 0 ? '\nAll checks passed.' : `\n${failures.length} check(s) FAILED`)
process.exit(failures.length === 0 ? 0 : 1)
