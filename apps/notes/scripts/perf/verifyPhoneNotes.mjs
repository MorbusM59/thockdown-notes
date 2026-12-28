#!/usr/bin/env node
// The phone app's Notes tab, with fingers: a folder is added, its notes are
// listed, one opens in the Reader, scrolls and coasts, keeps its place over
// going back and over a reload, a wide table pans sideways without the page,
// links go to places in the note, the font changes in place, and a file that
// changed shows its new text. The files are this check's own (noteFiles.ts).
//
//   node apps/notes/scripts/perf/verifyPhoneNotes.mjs [--shots=<directory>]
import { chromium, devices } from 'playwright'
import { PHONE_APP_ROOT, startDevServer } from './perfHarness.mjs'

const port = 5391
const shots = process.argv.find((arg) => arg.startsWith('--shots='))?.slice('--shots='.length)
const failures = []
const check = (label, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || detail === '' ? '' : `  (${detail})`}`)
  if (!ok) failures.push(label)
}

/** Runs in the page before the app: a folder of notes, one long enough for the windowed pane. */
function installFiles() {
  const words = 'lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor'
  const long = ['# The long note', '', '[To the middle]($#middle)', '', `| ${Array.from({ length: 14 }, (_, i) => `Column ${i}`).join(' | ')} |`, `|${' --- |'.repeat(14)}`, `| ${Array.from({ length: 14 }, (_, i) => `value ${i}`).join(' | ')} |`, '']
  for (let i = 1; i <= 400; i += 1) {
    if (i === 200) long.push('## Halfway [here](#middle)', '')
    long.push(`Paragraph ${i}: ${words}, ${words}.`, '')
  }
  const texts = {
    'long.md': long.join('\n'),
    'book.md': ['# The book', '', 'By nobody.', '', ...Array.from({ length: 6 }, (_, c) => [`## Chapter ${c + 1}`, '', ...Array.from({ length: 30 }, (_, i) => [`Chapter ${c + 1}, paragraph ${i + 1}: ${words}.`, '', ...(i === 14 ? [`### Section ${c + 1}`, ''] : [])]).flat()]).flat()].join('\n'),
    'short.md': '# Short\n\nA short note with **bold** text.\n\n- [ ] open\n- [x] done\n\n```js\nconst wide = "a line of code that is a good deal wider than the page of a phone is, so it pans";\n```\n\n![A plan](images/Plan.svg)\n\n![Gone](images/gone.png)\n\n[The middle of the long note](long.md#middle) and [a lost note](lost.md)\n',
    'sub/plan.txt': 'A plan in a subfolder.',
  }
  window.__texts = texts
  window.__files = {
    pickFolder: async () => ({ uri: 'content://tree/notes', name: 'My notes' }),
    pickFiles: async () => [{ uri: 'content://file/song', name: 'song.mp3' }, { uri: 'content://file/single', name: 'Single.md' }],
    keep: async (uris) => ({ held: ['content://tree/notes', 'content://file/single', ...uris], leftOut: 0, limit: 512 }),
    release: async (uri) => { (window.__released ??= []).push(uri) },
    pictureSrc: (_source, document) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80" id="${document}"><rect width="120" height="80" fill="teal"/></svg>`)}`,
    list: async (_uri, folders) => (folders.length === 0 ? [null] : folders).map((folder) => folder === null
      ? { folders: [{ id: 'sub', name: 'sub' }, { id: 'hidden', name: '.trash' }, { id: 'images', name: 'images' }], files: [{ id: 'book.md', name: 'book.md' }, { id: 'long.md', name: 'long.md' }, { id: 'short.md', name: 'short.md' }, { id: 'pic', name: 'picture.png' }] }
      : folder === 'images' ? { folders: [], files: [{ id: 'plan', name: 'plan.svg' }] } : { folders: [], files: [{ id: 'sub/plan.txt', name: 'plan.txt' }] }),
    read: async (_source, document) => new TextEncoder().encode(document === null ? 'A single file.' : window.__texts[document]),
  }
}

const server = await startDevServer(port, PHONE_APP_ROOT)
let browser
try {
  browser = await chromium.launch()
  const context = await browser.newContext({ ...devices['Pixel 7'] })
  const page = await context.newPage()
  page.on('pageerror', (error) => check(`no error on the page: ${error.message}`, false))
  page.setDefaultTimeout(10_000)
  await page.addInitScript(installFiles)
  // In place of Android's files, installed where the app installs those.
  await page.route('**/src/nativeNotes.ts*', (route) => route.fulfill({
    contentType: 'text/javascript',
    body: "import { installNoteFiles } from '/src/noteFiles.ts'\nexport const installNativeNotes = () => installNoteFiles(window.__files)",
  }))
  const cdp = await context.newCDPSession(page)
  const settle = (ms = 500) => page.waitForTimeout(ms)
  const shot = async (name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }) }
  const button = (label) => page.locator(`button[aria-label^="${label}"]`).first()
  const start = async () => {
    await page.goto(`http://localhost:${port}/`)
    await page.locator('[role=tab][aria-label="Notes"]').waitFor()
  }
  const drag = async (from, to, { steps = 8, stepMs = 12, restMs = 0 } = {}) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] })
    for (let i = 1; i <= steps; i += 1) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps }] })
      await page.waitForTimeout(stepMs)
    }
    if (restMs) await page.waitForTimeout(restMs)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }
  const scroller = page.locator('.mobile-reader .markdown-preview')
  /** The paragraph at the top of the page, and where on the screen it is. */
  const topText = () => scroller.evaluate((pane) => {
    const top = pane.getBoundingClientRect().top + 40
    for (const element of pane.querySelectorAll('p, h1, h2')) {
      const rect = element.getBoundingClientRect()
      if (rect.bottom > top) return { text: element.textContent.slice(0, 18), y: Math.round(rect.top) }
    }
    return { text: '', y: 0 }
  })
  const same = (a, b) => a.text === b.text && Math.abs(a.y - b.y) <= 2
  const both = (a, b) => `${JSON.stringify(a)} then ${JSON.stringify(b)}`
  const openFromList = async (title) => {
    await page.locator('.options-music-song-title', { hasText: title }).last().tap()
    await scroller.waitFor()
    await settle(900)
  }

  await start()
  await page.locator('[role=tab][aria-label="Notes"]').tap()
  await settle()
  await shot('1-empty')
  await button('Add a folder').tap()
  await settle(800)
  await shot('2-list')
  const titles = (await page.locator('.mobile-tab-content .options-curve-rows:not(.windowed-rows-probe *) .options-music-song-title').allTextContents()).filter((text) => text !== 'Probe')
  check('the folder lists its notes, and nothing hidden or of another kind', titles.sort().join() === 'book,long,plan,short', titles.join())

  await button('Add files').tap()
  await settle(600)
  check('a picked file that is no note is named as not added', (await page.locator('.mobile-notes-dock [role=alert]').textContent())?.includes('1 file not added'))
  await shot('3-files')
  await page.locator('.mobile-notes-dock [role=alert]').tap()
  await settle(300)
  await page.locator('summary, .sidebar-options-section-heading', { hasText: 'My notes' }).first().tap()
  await settle(800)

  await openFromList('long')
  await shot('4-reader')
  check('the note is shown from its start', (await topText()).text.startsWith('The long note'), JSON.stringify(await topText()))

  const table = await page.locator('.mobile-reader .markdown-table-box').boundingBox()
  await drag({ x: 300, y: table.y + 20 }, { x: 80, y: table.y + 24 }, { restMs: 80 })
  await settle()
  const across = await page.locator('.mobile-reader .markdown-table-box').evaluate((box) => box.scrollLeft)
  check('a finger pans a wide table sideways', across > 100, `${across}`)
  check('and the page stays', await scroller.evaluate((pane) => pane.scrollTop) === 0)
  await drag({ x: 200, y: table.y + 30 }, { x: 202, y: table.y - 60 }, { restMs: 80 })
  await settle()
  check('a finger moving up on the table scrolls the page', await scroller.evaluate((pane) => pane.scrollTop) > 40)

  const before = await topText()
  await drag({ x: 200, y: 600 }, { x: 200, y: 250 }, { steps: 6, stepMs: 10 })
  await settle(60)
  const lifted = await topText()
  await settle(2500)
  const coasted = await topText()
  check('a swipe scrolls the page, and it coasts on after the lift', !same(before, lifted) && !same(lifted, coasted), `${both(lifted, coasted)}`)
  for (let i = 0; i < 4; i += 1) { await drag({ x: 200, y: 650 }, { x: 200, y: 150 }, { steps: 5, stepMs: 8 }); await settle(400) }
  await settle(2500)
  const place = await topText()
  await shot('5-scrolled')

  await button('Back to the list').tap()
  await settle(600)
  await openFromList('long')
  check('it opens again where it was left', same(place, await topText()), both(place, await topText()))
  await start()
  await scroller.waitFor()
  await settle(1500)
  check('and after the app was closed in it', same(place, await topText()), both(place, await topText()))

  await button('Reader font').tap()
  await settle(700)
  await shot('6-font')
  check('the font controls leave the reader in place', same(place, await topText()), both(place, await topText()))
  await page.locator('.mobile-reader-font button').nth(5).tap()
  await settle(1200)
  check('another font keeps the paragraph', (await topText()).text === place.text, both(place, await topText()))
  await page.locator('.mobile-reader-font button').nth(0).tap()
  await button('Reader font').tap()
  await settle(700)

  const rail = await page.locator('.mobile-scrollbar-slot').last().boundingBox()
  /** Travels far by a tap on the scrollbar, and says how tall the stand-in text's picture was: 97 lines of it. */
  const travel = async (share) => {
    await page.evaluate(() => {
      window.__standIn = null
      const watch = new MutationObserver(() => {
        const band = document.querySelector('.mobile-reader .scroll-bridge-band')
        if (!band) return
        window.__standIn = parseFloat(band.style.backgroundSize.split(' ')[1]) / 97
        watch.disconnect()
      })
      watch.observe(document.querySelector('.mobile-reader'), { childList: true, subtree: true })
    })
    await page.touchscreen.tap(rail.x + rail.width / 2, rail.y + rail.height * share)
    await settle(2500)
    return page.evaluate(() => ({
      standIn: window.__standIn,
      text: parseFloat(getComputedStyle(document.querySelector('.mobile-reader .markdown-preview p')).lineHeight),
    }))
  }
  const setSize = (sizePx) => page.evaluate(async (size) => (await import('/src/noteStore.ts')).setReaderFont({ sizePx: size }), sizePx)
  const usual = await travel(0.2)
  await setSize(24)
  await settle(1200)
  const larger = await travel(0.8)
  await setSize(16)
  await settle(1200)
  const matches = ({ standIn, text }) => standIn !== null && Math.abs(standIn - text) < 0.1
  check('the stand-in text of a long journey has the text\'s size, also after a change of it', matches(usual) && matches(larger) && larger.text > usual.text, JSON.stringify({ usual, larger }))

  await page.touchscreen.tap(rail.x + rail.width / 2, rail.y + rail.height * 0.75)
  await settle(2500)
  const jumped = Number((await topText()).text.match(/\d+/)?.[0])
  check('a tap on the scrollbar travels there', jumped > 230 && jumped < 370, `${jumped}`)
  await shot('7-jumped')
  const thumb = await page.locator('.mobile-scroll-rail .thockdown-scroll-thumb').last().boundingBox()
  await drag({ x: thumb.x + thumb.width / 2, y: thumb.y + thumb.height / 2 }, { x: thumb.x + thumb.width / 2, y: rail.y + 4 }, { steps: 20, stepMs: 20 })
  await settle(1500)
  check('dragging the thumb to the top reaches the start', (await topText()).text.startsWith('The long note'), JSON.stringify(await topText()))

  await page.locator('.mobile-reader a', { hasText: 'To the middle' }).tap()
  await settle(3000)
  // A marked place is centered, as on the desktop.
  const halfway = async () => scroller.evaluate((pane) => {
    const heading = pane.querySelector('h2')?.getBoundingClientRect()
    const page = pane.getBoundingClientRect()
    return heading ? { text: pane.querySelector('h2').textContent, at: (heading.top + heading.height / 2 - page.top) / page.height } : { text: '', at: -1 }
  })
  const centered = async (text) => { const { text: shown, at } = await halfway(); return shown.startsWith(text) && Math.abs(at - 0.5) < 0.05 }
  check('a link goes to its place in the note', await centered('Halfway'), JSON.stringify(await halfway()))
  await shot('8-anchor')

  await page.evaluate(() => { window.__texts['long.md'] = window.__texts['long.md'].replace('## Halfway', '## Changed') })
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await settle(1500)
  check('a changed file shows its new text, in place', await centered('Changed'), JSON.stringify(await halfway()))

  await button('Next note').tap()
  await settle(1000)
  await shot('9-next')
  check('next opens the next note', (await page.locator('.mobile-reader-name').textContent()) !== 'long')
  await button('Previous note').tap()
  await settle(1000)
  check('previous returns, at its place', await centered('Changed'), JSON.stringify(await halfway()))
  await page.locator('.mobile-reader-dock-row .soundkeeper-dock-info').tap()
  await settle()
  await shot('10-help')
  check('info shows the help', await page.locator('.divider-entry', { hasText: 'Back to the list' }).count() === 1)
  await page.locator('.mobile-reader-dock-row .soundkeeper-dock-info').tap()
  await settle(1000)
  check('and again the note, at its place', await centered('Changed'), JSON.stringify(await halfway()))

  // The chapters of a book too long to be mounted whole.
  await button('Back to the list').tap()
  await settle(600)
  await openFromList('book')
  const name = page.locator('.mobile-reader-name')
  const contents = page.locator('.mobile-note-contents button')
  check('the dock names the chapter the reader is in', (await name.textContent()) === 'The book', await name.textContent())
  const hold = async (label) => {
    const box = await button(label).boundingBox()
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    await drag(at, at, { steps: 1, restMs: 600 })
    await settle(700)
  }
  const stands = async (text) => (await topText()).text.startsWith(text) && await name.textContent()
  await hold('Next note')
  check('a hold on next goes to the next chapter', await stands('Chapter 1') === 'Chapter 1', `${JSON.stringify(await topText())} ${await name.textContent()}`)
  await name.tap()
  await settle(700)
  await shot('14-contents')
  check('the contents list the chapters, and the sections of this one', (await contents.allTextContents()).join() === 'The book,Chapter 1,Section 1,Chapter 2,Chapter 3,Chapter 4,Chapter 5,Chapter 6', (await contents.allTextContents()).join())
  await contents.filter({ hasText: 'Chapter 5' }).tap()
  await settle(1500)
  check('a tap in the contents goes there', await stands('Chapter 5') === 'Chapter 5', `${JSON.stringify(await topText())} ${await name.textContent()}`)
  await shot('15-chapter')
  await drag({ x: 200, y: 600 }, { x: 200, y: 150 }, { steps: 5, stepMs: 8 })
  await settle(2500)
  await drag({ x: 200, y: 600 }, { x: 200, y: 150 }, { steps: 5, stepMs: 8 })
  await settle(2500)
  await hold('Previous note')
  check('a hold on previous goes to the start of the chapter', await stands('Chapter 5') === 'Chapter 5', `${JSON.stringify(await topText())} ${await name.textContent()}`)
  await hold('Previous note')
  check('and from there to the chapter before', await stands('Chapter 4') === 'Chapter 4', `${JSON.stringify(await topText())} ${await name.textContent()}`)
  await hold('Next note')
  await hold('Next note')
  await hold('Next note')
  const ending = await scroller.evaluate((pane) => pane.scrollHeight - pane.clientHeight - pane.scrollTop)
  check('and past the last chapter to the end of the note', Math.abs(ending) < 2 && await name.textContent() === 'Chapter 6', `${ending} ${await name.textContent()}`)

  // Page by page.
  await name.tap()
  await settle(600)
  await contents.filter({ hasText: 'Chapter 2' }).tap()
  await settle(1200)
  await button('Page by page').tap()
  await settle(700)
  await shot('16-paged')
  /** The lines the page shows, named by their paragraph and place in it, and whether one is cut by its edge. */
  const pageLines = () => scroller.evaluate((pane) => {
    const box = pane.getBoundingClientRect()
    const inset = /inset\(([^)]*)\)/.exec(pane.style.clipPath)?.[1].split(' ').map(parseFloat) ?? [0, 0, 0]
    const [top, bottom] = [box.top + inset[0], box.bottom - inset[2]]
    const lines = []
    let cut = 0
    for (const block of pane.querySelectorAll('p, h1, h2, h3')) {
      const range = document.createRange()
      range.selectNodeContents(block)
      const rows = [...new Set([...range.getClientRects()].map((rect) => `${rect.top}|${rect.bottom}`))].map((row) => row.split('|').map(Number))
      rows.forEach(([from, to], index) => {
        const middle = (from + to) / 2
        if (middle < top || middle > bottom) return
        lines.push(`${block.textContent.slice(0, 26)}#${index}/${rows.length}`)
        if (from < top - 1 || to > bottom + 1) cut += 1
      })
    }
    return { lines, cut, first: lines[0] }
  })
  let shown = await pageLines()
  check('page by page starts at the chapter', shown.first?.startsWith('Chapter 2#0'), shown.first)
  const read = [...shown.lines]
  let cuts = shown.cut
  let pages = 1
  const middlePages = [shown.first]
  while (pages < 25 && await name.textContent() === 'Chapter 2') {
    await button('Next page').tap()
    await settle(420)
    shown = await pageLines()
    read.push(...shown.lines)
    cuts += shown.cut
    middlePages.push(shown.first)
    pages += 1
  }
  // Every line once and in order: a line's successor is the next of its paragraph, or the first of another.
  const broken = read.filter((line, index) => {
    if (index === 0) return false
    const [, at] = line.match(/#(\d+)\//)
    const [, before, of] = read[index - 1].match(/#(\d+)\/(\d+)/)
    return Number(at) === 0 ? Number(before) !== Number(of) - 1 : Number(at) !== Number(before) + 1
  })
  check('its pages show every line once, and none cut', broken.length === 0 && new Set(read).size === read.length && cuts === 0 && read.filter((line) => /^Chapter 2, paragraph/.test(line) && line.includes('#0/')).length === 30, `${pages} pages, ${cuts} cut, ${read.length - new Set(read).size} twice, broken at ${broken.slice(0, 3).join(' and ')}`)
  check('and the next chapter starts a page', shown.first?.startsWith('Chapter 3#0') && await name.textContent() === 'Chapter 3', shown.first)
  await shot('17-paged-next')
  for (let i = 0; i < 2; i += 1) { await button('Previous page').tap(); await settle(420) }
  check('turning back shows the pages turned from', (await pageLines()).first === middlePages[pages - 3], `${(await pageLines()).first} for ${middlePages[pages - 3]}`)
  const here = (await pageLines()).first
  await drag({ x: 300, y: 400 }, { x: 120, y: 410 }, { steps: 5 })
  await settle(420)
  check('a swipe to the left turns to the next page', (await pageLines()).first === middlePages[pages - 2], (await pageLines()).first)
  await page.touchscreen.tap(40, 400)
  await settle(420)
  check('a tap on the left turns back', (await pageLines()).first === here, (await pageLines()).first)
  await page.touchscreen.tap(190, 400)
  await settle(420)
  check('and one in the middle turns nothing', (await pageLines()).first === here, (await pageLines()).first)
  await drag({ x: 300, y: 400 }, { x: 300, y: 400 }, { steps: 1, restMs: 600 })
  await settle(700)
  check('a hold on the right goes to the next chapter', (await pageLines()).first?.startsWith('Chapter 3#0'), (await pageLines()).first)
  await setSize(22)
  await settle(1200)
  shown = await pageLines()
  check('another size cuts the page anew where the reader was', shown.first?.startsWith('Chapter 3#0') && shown.cut === 0, `${shown.first}, ${shown.cut} cut`)
  await setSize(16)
  await settle(900)
  await page.touchscreen.tap(rail.x + rail.width / 2, rail.y + rail.height * 0.99)
  await settle(3000)
  for (let i = 0; i < 8; i += 1) { await button('Next page').tap(); await settle(300) }
  shown = await pageLines()
  check('the last page ends with the note, and next is dimmed', shown.lines.at(-1)?.startsWith('Chapter 6, paragraph 30') && shown.cut === 0 && (await button('Next page').getAttribute('class')).includes('is-dimmed'), `${shown.lines.at(-1)}, ${shown.cut} cut`)
  await shot('18-paged-last')
  await start()
  await scroller.waitFor()
  await settle(1500)
  check('the page is still there after the app was closed', (await pageLines()).first === shown.first, `${(await pageLines()).first} for ${shown.first}`)
  await button('Page by page').tap()
  await settle()

  await button('Back to the list').tap()
  await settle(600)
  await openFromList('short')
  await shot('11-beside')
  check('a picture beside the note is shown', await page.locator('.mobile-reader img').evaluateAll((all) => all.length === 1 && all[0].naturalWidth === 120))
  // The app draws a dark layout by inverting the page, and a picture is turned back: the plan is teal.
  const picture = await page.locator('.mobile-reader img').screenshot()
  const [red, green] = await page.evaluate(async (base64) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob())
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')
    canvas.drawImage(bitmap, 0, 0)
    return [...canvas.getImageData(bitmap.width / 2, bitmap.height / 2, 1, 1).data]
  }, picture.toString('base64'))
  check('in its own colors', green > red + 40, `red ${red}, green ${green}`)
  check('one that is not there says so', (await scroller.textContent()).includes('[Image not found: images/gone.png]'))
  await page.locator('.mobile-reader a', { hasText: 'a lost note' }).tap()
  await settle()
  check('a link to a note that is not there says so', (await page.locator('.mobile-reader-dock [role=alert]').textContent())?.includes('lost.md not opened'))
  await shot('12-lost')
  await page.locator('.mobile-reader-dock [role=alert]').tap()
  await page.locator('.mobile-reader a', { hasText: 'The middle of the long note' }).tap()
  await settle(1800)
  check('a link opens the note beside it, at the place it names', (await page.locator('.mobile-reader-name').textContent()) === 'Halfway here' && (await halfway()).text.startsWith('Halfway') && (await halfway()).at >= 0 && (await halfway()).at < 1, JSON.stringify(await halfway()))

  await button('Back to the list').tap()
  await settle(700)
  const remove = await button('Remove My notes').boundingBox()
  await page.touchscreen.tap(remove.x + 20, remove.y + 20)
  await settle(300)
  check('a tap on remove removes nothing', await button('Remove My notes').count() === 1)
  await drag({ x: remove.x + 20, y: remove.y + 20 }, { x: remove.x + 20, y: remove.y + 20 }, { restMs: 800 })
  await settle()
  check('a hold takes the folder off the list, and gives its access back', await page.locator('.sidebar-options-accordion', { hasText: 'My notes' }).count() === 0 && (await page.evaluate(() => window.__released))?.includes('content://tree/notes'))
  await shot('13-removed')
} catch (error) {
  check(`the check ran to its end: ${error.message}`, false)
} finally {
  await browser?.close()
  await server.stop()
}
process.exit(failures.length === 0 ? 0 : 1)
