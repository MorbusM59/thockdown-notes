#!/usr/bin/env node
// The two bars of the phone's Reader page by page: what they stand for, where
// a tap on a mark, a tap beside one and a drag lead, that they agree with the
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
    await page.locator('.options-music-song-title', { hasText: title }).first().tap()
    await page.locator('.mobile-reader .cm-content').waitFor()
    await toMode('Reader')
    await scroller.waitFor()
    await settle(800)
  }
  /** What a bar shows, in shares of the way between the middles of a mark at either end, and the first words on the page with their share of the text. */
  const read = () => page.evaluate(async () => {
    const text = (await import('/src/noteStore.ts')).readNoteText()
    const bar = (part) => {
      const rail = document.querySelector(`.reader-progress.is-${part} .reader-progress-rail`)
      if (!rail?.checkVisibility()) return null
      const box = rail.getBoundingClientRect()
      const start = box.left + box.height / 2
      const length = box.width - box.height
      const handle = rail.querySelector('.reader-progress-page')?.getBoundingClientRect()
      return {
        y: box.top + box.height / 2, start, length, top: box.top, bottom: box.bottom,
        from: handle && (handle.left + handle.height / 2 - start) / length,
        to: handle && (handle.right - handle.height / 2 - start) / length,
        marks: [...rail.querySelectorAll('.reader-progress-mark')].map((mark) => { const { left, width } = mark.getBoundingClientRect(); return { x: left + width / 2, width, minor: mark.classList.contains('is-minor') } }),
      }
    }
    const pane = document.querySelector('.mobile-reader .markdown-preview')
    const box = pane.getBoundingClientRect()
    const top = box.top + (/inset\(([\d.]+)px/.exec(pane.style.clipPath) ?? [0, 0])[1] * 1
    const first = [...pane.querySelectorAll('h1, h2, h3, h4, p')].find((element) => element.getBoundingClientRect().bottom > top + 12)
    const name = first.textContent.slice(0, 24)
    const at = text.indexOf(name)
    const within = Math.max(0, (top - first.getBoundingClientRect().top) / first.getBoundingClientRect().height) * first.textContent.length
    return { book: bar('book'), chapter: bar('chapter'), name, share: (at + within) / text.trimEnd().length, pane: { top: box.top, bottom: box.bottom } }
  })
  const tapAt = async (x, y) => { await page.touchscreen.tap(x, y); await settle(350) }
  const agrees = ({ book, share }) => Math.abs(book.from - share) < 0.006
  const say = ({ name, share, book }) => `${name}: ${share.toFixed(4)} of the text, handle at ${book?.from?.toFixed(4)}`

  await open('tome')
  const pageScrollbar = page.locator('.mobile-scrollbar-slot')
  check('scrolled, the Reader has its scrollbar and no bars', await pageScrollbar.count() === 1 && await page.locator('.reader-progress').count() === 0)
  await button('Page by page').tap()
  await settle(600)
  let now = await read()
  check('page by page it has two bars instead, above and below the page', await pageScrollbar.count() === 0 && now.book.bottom < now.pane.top && now.chapter.top > now.pane.bottom)
  check('the upper one has a dot for each chapter', now.book.marks.length === 40, `${now.book.marks.length}`)
  check('which do not run into each other', now.book.marks.every(({ x, width }, i, all) => i === 0 || x - width / 2 > all[i - 1].x + all[i - 1].width / 2))
  check('the handle starts at the left', Math.abs(now.book.from) < 0.003 && Math.abs(now.chapter.from) < 0.003, say(now))

  await tapAt(now.book.marks[19].x + 2, now.book.y)
  now = await read()
  check('a tap near a dot goes to that chapter', now.name === 'Chapter 20' && agrees(now), say(now))
  check('the lower bar is then that chapter, with its sections and, smaller, their parts but those right under a section\'s heading', now.chapter.marks.filter(({ minor }) => !minor).length === 3 && now.chapter.marks.filter(({ minor }) => minor).length === 3 && Math.abs(now.chapter.from) < 0.003)
  await shot('1-chapter')
  // Every page of the chapter starts on the bar where the one before ended.
  let gaps = 0
  let pages = 1
  for (let before = now; pages < 20; pages += 1) {
    await button('Next page').tap()
    await settle(150)
    now = await read()
    if (!agrees(now)) gaps += 1
    if (now.chapter.from < before.chapter.from) { if (Math.abs(before.chapter.to - 1) > 0.004) gaps += 1; break }
    if (Math.abs(now.chapter.from - before.chapter.to) > 0.006) gaps += 1
    before = now
  }
  check('each page starts on the bar where the last one ended, and the last at the end', gaps === 0 && pages > 2 && now.name === 'Chapter 21', `${gaps} gaps in ${pages} pages, then ${say(now)}`)

  await tapAt(now.chapter.marks[2].x + 9, now.chapter.y)
  now = await read()
  check('a tap by a section\'s dot starts the page there', now.name === 'Section 21.2', say(now))
  await tapAt(now.chapter.start + now.chapter.length, now.chapter.y)
  now = await read()
  check('a tap at the end of the chapter shows its last page, a full one', Math.abs(now.chapter.to - 1) < 0.004 && now.chapter.to - now.chapter.from > 0.1 && now.name.includes('21.3'), say(now))
  await tapAt(now.book.start + now.book.length, now.book.y)
  now = await read()
  check('and one at the end of the text the last of all', Math.abs(now.book.to - 1) < 0.003 && now.name.includes('40.3') && agrees(now), say(now))

  // A drag through the chapter: whole pages, each the one turned to otherwise.
  await tapAt(now.book.marks[9].x, now.book.y)
  const expected = [(await read()).name]
  for (let i = 0; i < 3; i += 1) { await button('Next page').tap(); await settle(150); expected.push((await read()).name) }
  now = await read()
  await tapAt(now.book.marks[9].x, now.book.y)
  now = await read()
  await page.evaluate(() => {
    window.__tops = []
    const pane = document.querySelector('.mobile-reader .markdown-preview')
    window.__watch = new MutationObserver(() => { if (pane.style.clipPath) window.__tops.push(pane.style.clipPath) })
    window.__watch.observe(pane, { attributes: true, attributeFilter: ['style'] })
  })
  const fourth = await (async () => { const { chapter } = now; return chapter.start + chapter.length * Math.min(0.99, chapter.to * 3.4) })()
  await drag({ x: now.chapter.start + 12, y: now.chapter.y }, { x: fourth, y: now.chapter.y + 30 }, { steps: 40, stepMs: 12 })
  await settle(400)
  now = await read()
  check('a drag goes through the pages themselves', expected.includes(now.name) && now.name !== expected[0] && agrees(now), `${say(now)}, of ${expected.join(' | ')}`)
  const turns = await page.evaluate(() => { window.__watch.disconnect(); return window.__tops.length })
  check('a page at a time, not a line', turns <= 8, `${turns} pages drawn`)
  now = await read()
  const handle = now.book.start + now.book.length * now.book.from
  await drag({ x: handle, y: now.book.y }, { x: handle + 150, y: now.book.y }, { steps: 20, stepMs: 16 })
  await settle(400)
  const dragged = await read()
  check('dragged along the upper bar, the handle stays with the finger', Math.abs(dragged.book.start + dragged.book.length * dragged.book.from - handle - 150) < 6 && agrees(dragged), say(dragged))

  // The same place at another size, and on the phone's side.
  await setSize(24)
  await settle(800)
  now = await read()
  check('a larger font keeps the place on the bar', Math.abs(now.book.from - dragged.book.from) < 0.01 && agrees(now), say(now))
  await shot('2-large')
  await setSize(16)
  await settle(800)
  const upright = page.viewportSize()
  await page.locator('[aria-label="Landscape"]').tap()
  await page.setViewportSize({ width: upright.height, height: upright.width })
  await settle(900)
  now = await read()
  check('so does the phone on its side, where the bars frame the note', Math.abs(now.book.from - dragged.book.from) < 0.01 && agrees(now) && now.book.top >= 0 && now.book.bottom < now.pane.top && now.chapter.top > now.pane.bottom && now.chapter.bottom <= upright.width, say(now))
  await shot('3-landscape')
  await tapAt(now.book.marks[4].x, now.book.y)
  now = await read()
  check('and work there', now.name === 'Chapter 5' && agrees(now), say(now))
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
  check('a note without headings has no dots, and both bars show all of it', now.book.marks.length === 0 && now.chapter.marks.length === 0 && Math.abs(now.book.to - now.chapter.to) < 0.003)
  await tapAt(now.chapter.start + now.chapter.length / 2, now.chapter.y)
  now = await read()
  check('a tap half way along shows the middle', Math.abs(now.share - 0.5) < 0.02 && agrees(now), say(now))
  await shot('4-plain')
})
