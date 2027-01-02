#!/usr/bin/env node
// The phone app's Library, with fingers: a folder is added, its files are
// listed, one opens in the Reader, scrolls and coasts, keeps its place over
// going back and over a reload, a wide table pans sideways without the page,
// links go to places in the note, the font changes in place, and a file that
// changed shows its new text. The files are this check's own (noteFiles.ts).
//
//   node apps/notes/scripts/perf/verifyPhoneNotes.mjs [--shots=<directory>]
import { runPhoneNotesCheck } from './phoneNotesHarness.mjs'

await runPhoneNotesCheck(5391, async ({ page, check, settle, shot, button, start, drag, scroller, topText, same, both, openFromList, setSize, addFolder, backToList, showSections }) => {
  await addFolder()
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

  await backToList()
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

  // By one screen, as far as the block in the middle says, which the windowed pane keeps mounted.
  const marked = () => scroller.evaluate((pane) => pane.querySelector('h2').getBoundingClientRect().top)
  const screen = await scroller.evaluate((pane) => pane.clientHeight)
  const at = await marked()
  await button('Next page').tap()
  await settle(150)
  const under = at - await marked()
  await settle(1000)
  await shot('9-next')
  check('next scrolls on by exactly one screen, smoothly', Math.abs(at - await marked() - screen) < 1 && under > 0 && under < screen, `${at - await marked()} of ${screen}, ${under} on the way`)
  await button('Previous page').tap()
  await settle(1100)
  check('previous back', Math.abs(await marked() - at) < 1, `${await marked()} ${at}`)
  for (let i = 0; i < 3; i += 1) { await button('Next page').tap(); await settle(60) }
  await settle(1500)
  for (let i = 0; i < 3; i += 1) { await button('Previous page').tap(); await settle(60) }
  await settle(1500)
  check('and quick taps add up', Math.abs(await marked() - at) < 1, `${await marked()} ${at}`)
  await showSections()
  await button('User guide').tap()
  await settle()
  await shot('10-help')
  check('info shows the guide', await page.locator('.divider-entry', { hasText: 'The title in the section bar' }).count() === 1)
  await button('Close the user guide').tap()
  await settle(1000)
  check('and again the note, at its place', await centered('Changed'), JSON.stringify(await halfway()))

  await backToList()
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
  check('a link opens the note beside it, at the place it names', (await page.locator(':is(.mobile-reader-name, .mobile-reader-line)').textContent()) === 'Changed here' && (await halfway()).text.startsWith('Changed') && (await halfway()).at >= 0 && (await halfway()).at < 1, JSON.stringify(await halfway()))

  await backToList()
  await settle(700)
  const remove = await button('Remove My notes').boundingBox()
  await page.touchscreen.tap(remove.x + 20, remove.y + 20)
  await settle(300)
  check('a tap on remove removes nothing', await button('Remove My notes').count() === 1)
  await drag({ x: remove.x + 20, y: remove.y + 20 }, { x: remove.x + 20, y: remove.y + 20 }, { restMs: 800 })
  await settle()
  check('a hold takes the folder off the list, and gives its access back', await page.locator('.sidebar-options-accordion', { hasText: 'My notes' }).count() === 0 && (await page.evaluate(() => window.__released))?.includes('content://tree/notes'))
  await shot('13-removed')
})
