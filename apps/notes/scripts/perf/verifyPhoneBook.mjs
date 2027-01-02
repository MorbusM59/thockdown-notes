#!/usr/bin/env node
// A book in the phone app's Reader, with fingers: its contents, the holds
// that go between its chapters, page by page (every line shown once and none
// cut) and full screen. The files are the check's own (phoneNotesHarness.mjs).
//
//   node apps/notes/scripts/perf/verifyPhoneBook.mjs [--shots=<directory>]
import { runPhoneNotesCheck } from './phoneNotesHarness.mjs'

await runPhoneNotesCheck(5392, async ({ page, check, settle, shot, button, start, drag, hold, scroller, topText, openFromList, setSize, addFolder }) => {
  await addFolder()
  // The chapters of a book too long to be mounted whole.
  await openFromList('book')
  const name = page.locator(':is(.mobile-reader-name, .mobile-reader-line)')
  const contents = page.locator('.mobile-note-contents button')
  check('the dock names the chapter the reader is in', (await name.textContent()) === 'The book', await name.textContent())
  const stands = async (text) => (await topText()).text.startsWith(text) && await name.textContent()
  await hold('Next page')
  check('a hold on next goes to the next chapter', await stands('Chapter 1') === 'Chapter 1', `${JSON.stringify(await topText())} ${await name.textContent()}`)
  await name.tap()
  await settle(700)
  await shot('14-contents')
  check('the contents list the chapters, and the sections of this one', (await contents.allTextContents()).join() === 'The book,Chapter 1,Section 1,Chapter 2,Chapter 3,Chapter 4,Chapter 5,Chapter 6', (await contents.allTextContents()).join())
  await contents.filter({ hasText: 'Chapter 5' }).tap()
  await settle(1500)
  check('a tap in the contents goes there', await stands('Chapter 5') === 'Chapter 5', `${JSON.stringify(await topText())} ${await name.textContent()}`)
  await shot('15-chapter')
  // At rest before the lift, so it does not coast into the next chapter.
  await drag({ x: 200, y: 600 }, { x: 200, y: 150 }, { restMs: 200 })
  await settle()
  await hold('Previous page')
  check('a hold on previous goes to the start of the chapter', await stands('Chapter 5') === 'Chapter 5', `${JSON.stringify(await topText())} ${await name.textContent()}`)
  await hold('Previous page')
  check('and from there to the chapter before', await stands('Chapter 4') === 'Chapter 4', `${JSON.stringify(await topText())} ${await name.textContent()}`)
  await hold('Next page')
  await hold('Next page')
  await hold('Next page')
  const ending = await scroller.evaluate((pane) => pane.scrollHeight - pane.clientHeight - pane.scrollTop)
  check('and past the last chapter to the end of the note', Math.abs(ending) < 2 && await name.textContent() === 'Chapter 6', `${ending} ${await name.textContent()}`)
  const dimmed = async (label) => (await button(label).getAttribute('class')).includes('is-dimmed')
  check('where there is nothing to scroll on to, next is dimmed', await dimmed('Next page') && !await dimmed('Previous page'))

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
  const bar = await page.locator('.reader-progress.is-book').boundingBox()
  await page.touchscreen.tap(bar.x + bar.width * 0.9, bar.y + bar.height / 2)
  await settle()
  for (let i = 0; i < 8; i += 1) { await button('Next page').tap(); await settle(300) }
  shown = await pageLines()
  check('the last page ends with the note, and next is dimmed', shown.lines.at(-1)?.startsWith('Chapter 6, paragraph 30') && shown.cut === 0 && (await button('Next page').getAttribute('class')).includes('is-dimmed'), `${shown.lines.at(-1)}, ${shown.cut} cut`)
  await shot('18-paged-last')
  // Full screen.
  await hold('Previous page')
  const dock = page.locator('.mobile-reader-dock')
  const paneBox = () => scroller.evaluate((pane) => { const { width, height } = pane.getBoundingClientRect(); return { width, height, screen: [window.innerWidth, window.innerHeight] } })
  const top = (await pageLines()).first
  await button('Full screen').tap()
  await settle(900)
  shown = await pageLines()
  const full = await paneBox()
  check('full screen gives the text the whole screen, from the same line', !(await dock.isVisible()) && full.width >= full.screen[0] - 2 && full.height >= full.screen[1] - 14 && shown.first === top && shown.cut === 0, `${JSON.stringify(full)} ${shown.first} for ${top}, ${shown.cut} cut`)
  await shot('19-full')
  await page.touchscreen.tap(190, 400)
  await settle()
  check('a tap in the middle shows the dock over the text, which stays', await dock.isVisible() && (await pageLines()).lines.join() === shown.lines.join() && (await paneBox()).height === full.height)
  await shot('20-full-dock')
  await page.touchscreen.tap(190, 300)
  await settle()
  check('and another hides it', !(await dock.isVisible()))
  await page.touchscreen.tap(360, 400)
  await settle()
  check('pages turn by a tap there too', (await pageLines()).first !== shown.first)
  await page.touchscreen.tap(190, 400)
  await settle()
  await name.tap()
  await settle(800)
  check('the contents have the tabs back', await page.locator('.mobile-tab-selector').isVisible())
  await contents.filter({ hasText: 'Chapter 6' }).tap()
  await settle(1200)
  check('and picking a chapter returns to full screen', !(await page.locator('.mobile-tab-selector').isVisible()) && (await pageLines()).first?.startsWith('Chapter 6#0'), (await pageLines()).first)
  if (!(await dock.isVisible())) { await page.touchscreen.tap(190, 400); await settle() }
  await button('Full screen').tap()
  await settle(900)
  check('its button leaves it', await page.locator('.mobile-tab-selector').isVisible() && (await paneBox()).height < full.height)
  shown = await pageLines()

  // The navigation bar's place is kept clear although the bar is hidden.
  const [dockEnd, shellEnd] = await page.evaluate(() => [document.querySelector('.mobile-reader-dock').getBoundingClientRect().bottom, window.innerHeight])
  await button('Full screen').tap()
  await settle(900)
  await page.evaluate(() => document.documentElement.style.setProperty('--navigation-bar-height', '40px'))
  await settle(200)
  const readTo = await page.evaluate(() => document.querySelector('.mobile-reader').getBoundingClientRect().bottom)
  check('full screen text ends above the navigation buttons', Math.abs(shellEnd - readTo - 40 - (shellEnd - dockEnd)) < 1.5, `${readTo} of ${shellEnd}, dock ${dockEnd}`)
  await page.touchscreen.tap(190, 400)
  await settle()
  await button('Full screen').tap()
  await settle(900)

  await start()
  await scroller.waitFor()
  await settle(1500)
  check('the page is still there after the app was closed', (await pageLines()).first === shown.first, `${(await pageLines()).first} for ${shown.first}`)
  await button('Page by page').tap()
  await settle()
})
