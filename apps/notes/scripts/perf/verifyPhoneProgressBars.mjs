#!/usr/bin/env node
// The two bars of the phone's Reader page by page: how far they are filled,
// where a tap and a drag lead, that they agree with the
// page at any size and on the phone's side, and that they stand in for the
// scrollbar there and nowhere else.
//
//   node apps/notes/scripts/perf/verifyPhoneProgressBars.mjs [--shots=<directory>]
import { runPhoneNotesCheck } from './phoneNotesHarness.mjs'

await runPhoneNotesCheck(5494, async ({ page, check, settle, shot, button, drag, scroller, addNotes, putNote, toMode, setSize }) => {
  const words = 'lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor '
  const tome = ['# The tome', '', 'By nobody.', '']
  for (let c = 1; c <= 40; c += 1) {
    tome.push(`## Chapter ${c}`, '')
    for (let s = 1; s <= 3; s += 1) {
      tome.push(`### Section ${c}.${s}`, '')
      for (let u = 1; u <= 2; u += 1) tome.push(`#### Part ${c}.${s}.${u}`, '', ...[1, 2, 3, 4].flatMap((p) => [`Place ${c}.${s}.${u}.${p}: ${words.repeat(1 + ((c + p) % 4))}`, '']))
    }
  }
  const plain = Array.from({ length: 70 }, (_, i) => `Place ${i + 1}: ${words.repeat(3)}`).join('\n\n')

  await addNotes()
  await putNote('long', tome.join('\n'))
  await putNote('plan', plain)
  await settle()
  const open = async (title) => {
    await page.locator(':is(.options-music-song-title, .mobile-note-title)', { hasText: title }).first().tap()
    await page.locator('.mobile-reader .cm-content').waitFor()
    await toMode('Reader')
    await scroller.waitFor()
    await settle(800)
  }
  /** How far each bar is filled, in shares of its way, and the first words on the page with the shares of the text and the chapter the page ends at, as the store's text has them. */
  const read = () => page.evaluate(async () => {
    const text = (await import('/src/noteStore.ts')).readNoteText()
    const bar = (part) => {
      const rail = document.querySelector(`.reader-progress.is-${part} .reader-progress-rail`)
      if (!rail?.checkVisibility()) return null
      const box = rail.getBoundingClientRect()
      const start = box.left + box.height / 2
      const length = box.width - box.height
      const fill = rail.querySelector('.reader-progress-fill')?.getBoundingClientRect()
      return {
        y: box.top + box.height / 2, start, length, top: box.top, bottom: box.bottom,
        gap: fill && fill.left - box.left,
        to: fill && (fill.right - fill.height / 2 - start) / length,
      }
    }
    const pane = document.querySelector('.mobile-reader .markdown-preview')
    const box = pane.getBoundingClientRect()
    const [, above, below] = /inset\(([\d.]+)px \S+ ([\d.]+)px/.exec(pane.style.clipPath) ?? [0, 0, 0]
    const top = box.top + Number(above)
    const bottom = box.bottom - Number(below)
    const shown = [...pane.querySelectorAll('h1, h2, h3, h4, p')].filter((element) => { const rect = element.getBoundingClientRect(); return rect.bottom > top + 12 && rect.top < bottom - 12 })
    const name = (element) => element.textContent.slice(0, 24)
    const last = shown.at(-1)
    const rect = last.getBoundingClientRect()
    const end = text.indexOf(name(last)) + Math.min(1, (bottom - rect.top) / rect.height) * last.textContent.length
    const first = text.indexOf(name(shown[0]))
    const from = Math.max(0, text.lastIndexOf('\n## ', first) + 1)
    const next = text.indexOf('\n## ', first)
    const to = next < 0 ? text.trimEnd().length : next
    return { book: bar('book'), chapter: bar('chapter'), name: name(shown[0]), last: name(last), share: end / text.trimEnd().length, within: (end - from) / (to - from), pane: { top: box.top, bottom: box.bottom } }
  })
  const tapAt = async (x, y) => { await page.touchscreen.tap(x, y); await settle(350) }
  const agrees = ({ book, chapter, share, within }) => Math.abs(book.to - share) < 0.006 && Math.abs(chapter.to - within) < 0.02 && Math.abs(book.gap - chapter.gap) < 0.1 && book.gap < 4
  const say = ({ name, last, share, within, book, chapter }) => `${name} to ${last}: text ${share.toFixed(4)}, filled ${book?.to?.toFixed(4)}; chapter ${within.toFixed(3)}, filled ${chapter?.to?.toFixed(3)}`

  await open('tome')
  const pageScrollbar = page.locator('.mobile-scrollbar-slot')
  check('scrolled, the Reader has its scrollbar and no bars', await pageScrollbar.count() === 1 && await page.locator('.reader-progress').count() === 0)
  await button('Page by page').tap()
  await settle(600)
  let now = await read()
  check('page by page it has two bars instead, above and below the page', await pageScrollbar.count() === 0 && now.book.bottom < now.pane.top && now.chapter.top > now.pane.bottom)
  check('the page meets the screen on both sides, the bars do not', await page.evaluate(() => {
    const box = (selector) => { const { left, right } = document.querySelector(selector).getBoundingClientRect(); return [left, window.innerWidth - right] }
    const panel = document.querySelector('.sidebar-content-column > .sidebar-wrapper > .sidebar-content')
    const [barLeft, barRight] = box('.reader-progress')
    return box('.sidebar-content-column > .sidebar-wrapper > .sidebar-content').every((gap) => gap === 0) && getComputedStyle(panel).borderRightWidth === '0px' && barLeft > 0 && Math.abs(barLeft - barRight) < 0.1
  }))
  check('filled from their start to where the first page ends, a chapter of its own', Math.abs(now.book.to - now.share) < 0.003 && now.chapter.to > 0.99 && now.book.gap < 4, say(now))

  const at = (bar, share) => bar.start + bar.length * share
  await tapAt(at(now.book, 0.5), now.book.y)
  now = await read()
  check('a tap fills the upper bar to the finger', Math.abs(now.book.to - 0.5) < 0.004 && agrees(now), say(now))
  await shot('1-half')
  await tapAt(at(now.chapter, 0.02), now.chapter.y)
  now = await read()
  const chapter = Number(now.name.match(/^Chapter (\d+)/)?.[1])
  check('one at the start of the lower bar shows the chapter\'s first page', chapter > 0 && agrees(now), say(now))
  // Every page fills both bars further, up to the chapter's end.
  // A short chapter's last page may be less than a pixel of the whole text.
  let wrong = 0
  const ends = [now.chapter.to]
  const names = [now.name]
  while (ends.length < 20) {
    const before = now
    await button('Next page').tap()
    await settle(150)
    now = await read()
    if (!agrees(now) || now.book.to < before.book.to) wrong += 1
    if (now.name === `Chapter ${chapter + 1}`) break
    if (now.chapter.to <= before.chapter.to) wrong += 1
    ends.push(now.chapter.to)
    names.push(now.name)
  }
  check('each page fills them further, the chapter\'s last one the lower bar, which then starts over', wrong === 0 && ends.length > 2 && Math.abs(ends.at(-1) - 1) < 0.004 && now.chapter.to < 0.6, `${wrong} wrong, ${ends.map((end) => end.toFixed(3)).join(' ')}, then ${say(now)}`)
  await button('Previous page').tap()
  await settle(300)
  now = await read()
  await tapAt(at(now.chapter, 0.6), now.chapter.y)
  now = await read()
  check('a tap in the lower bar fills it to the finger', Math.abs(now.chapter.to - 0.6) < 0.04 && agrees(now), say(now))
  await tapAt(at(now.chapter, 1), now.chapter.y)
  now = await read()
  check('at its end it shows the chapter\'s last page, a full one', Math.abs(now.chapter.to - 1) < 0.004 && now.name.includes(`${chapter}.3`) && agrees(now), say(now))
  await tapAt(at(now.book, 1), now.book.y)
  now = await read()
  check('and at the end of the upper one the last of all', Math.abs(now.book.to - 1) < 0.003 && Math.abs(now.chapter.to - 1) < 0.004 && now.last.includes('40.3.2.4') && agrees(now), say(now))

  // A drag through the chapter: whole pages, each the one turned to otherwise.
  await tapAt(at(now.book, 0.3), now.book.y)
  now = await read()
  await tapAt(at(now.chapter, 0), now.chapter.y)
  const expected = [(await read()).name]
  const stops = []
  for (let i = 0; i < 2; i += 1) { await button('Next page').tap(); await settle(150); now = await read(); expected.push(now.name); stops.push(now.chapter.to) }
  await tapAt(at(now.chapter, 0), now.chapter.y)
  now = await read()
  await page.evaluate(() => {
    window.__tops = []
    const pane = document.querySelector('.mobile-reader .markdown-preview')
    window.__watch = new MutationObserver(() => { if (pane.style.clipPath) window.__tops.push(pane.style.clipPath) })
    window.__watch.observe(pane, { attributes: true, attributeFilter: ['style'] })
  })
  await drag({ x: at(now.chapter, now.chapter.to), y: now.chapter.y }, { x: at(now.chapter, stops[1] - 0.02), y: now.chapter.y + 30 }, { steps: 40, stepMs: 12 })
  await settle(400)
  now = await read()
  check('a drag goes through the pages themselves', now.name === expected[2] && agrees(now), `${say(now)}, of ${expected.join(' | ')}`)
  const turns = await page.evaluate(() => { window.__watch.disconnect(); return window.__tops.length })
  check('a page at a time, not a line', turns <= 6, `${turns} pages drawn`)
  const grabbed = at(now.book, now.book.to)
  await drag({ x: grabbed, y: now.book.y }, { x: grabbed + 150, y: now.book.y }, { steps: 20, stepMs: 16 })
  await settle(400)
  const dragged = await read()
  check('dragged along the upper bar, the fill ends at the finger', Math.abs(at(dragged.book, dragged.book.to) - grabbed - 150) < 6 && agrees(dragged), say(dragged))

  // The same place at another size, and on the phone's side.
  await setSize(24)
  await settle(800)
  now = await read()
  check('a larger font keeps the place on the bar', Math.abs(now.book.to - dragged.book.to) < 0.01 && agrees(now), say(now))
  await shot('2-large')
  await setSize(16)
  await settle(800)
  const upright = page.viewportSize()
  await page.locator('[aria-label="Landscape"]').tap()
  await page.setViewportSize({ width: upright.height, height: upright.width })
  await settle(900)
  now = await read()
  check('so does the phone on its side, where the bars frame the note', Math.abs(now.book.to - dragged.book.to) < 0.01 && agrees(now) && now.book.top >= 0 && now.book.bottom < now.pane.top && now.chapter.top > now.pane.bottom && now.chapter.bottom <= upright.width, say(now))
  await shot('3-landscape')
  await tapAt(at(now.book, 0.2), now.book.y)
  now = await read()
  check('and work there', Math.abs(now.book.to - 0.2) < 0.005 && agrees(now), say(now))
  await page.locator('[aria-label="Landscape"]').tap()
  await page.setViewportSize(upright)
  await settle(900)

  await button('Full screen').tap()
  await settle(700)
  check('full screen has the text alone', !await page.locator('.reader-progress').first().isVisible())
  await page.touchscreen.tap(190, 400)
  await settle()
  check('also with the dock shown', await page.locator('.mobile-reader-dock').isVisible() && !await page.locator('.reader-progress').first().isVisible())
  await button('Full screen').tap()
  await settle(700)
  await button('Page by page').tap()
  await settle(600)
  check('scrolled again, the scrollbar is back', await pageScrollbar.count() === 1 && await page.locator('.reader-progress').count() === 0)
  await button('Page by page').tap()
  await settle(400)

  await button('Back to the list').tap()
  await settle(500)
  await open('Place 1')
  now = await read()
  check('in a note without headings both bars show all of it', Math.abs(now.book.to - now.chapter.to) < 0.003)
  await tapAt(now.chapter.start + now.chapter.length / 2, now.chapter.y)
  now = await read()
  check('a tap half way along shows the middle', Math.abs(now.chapter.to - 0.5) < 0.02 && agrees(now), say(now))
  await shot('4-plain')
})
