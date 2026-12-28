#!/usr/bin/env node
// Speed reading in the phone app's Reader, with fingers: the pace it glides
// at, a finger that stops it and moves the text, the pace buttons, full
// screen, and what is left when it ends. The files are the check's own
// (phoneNotesHarness.mjs).
//
//   node apps/notes/scripts/perf/verifyPhoneSpeedReading.mjs [--shots=<directory>]
import { runPhoneNotesCheck } from './phoneNotesHarness.mjs'

await runPhoneNotesCheck(5393, async ({ page, check, settle, shot, button, start, drag, scroller, topText, openFromList, addFolder }) => {
  await addFolder()
  await openFromList('book')
  const name = page.locator('.mobile-reader-name')
  const offset = () => scroller.evaluate((pane) => pane.scrollTop)
  /** How far the page moves by itself in a second. */
  const drift = async () => {
    const from = await offset()
    await settle(1000)
    return await offset() - from
  }
  const pace = async () => Number((await name.textContent()).split(' | ')[0])
  const secondsLeft = async () => (await name.textContent()).split(' | ')[1].split(':').reduce((sum, part) => sum * 60 + Number(part), 0)

  // Past the title page, whose few words are no measure.
  await drag({ x: 200, y: 600 }, { x: 200, y: 150 }, { steps: 12, stepMs: 20, restMs: 200 })
  await settle(600)
  await button('Speed reading').tap()
  await settle(1800)
  await shot('21-speed')
  check('the dock shows the pace and the time left', /^250 \| \d\d:\d\d:\d\d$/.test(await name.textContent()), await name.textContent())
  // Words of the paragraphs that leave the top, against the clock.
  const wordsAbove = () => scroller.evaluate((pane) => {
    const top = pane.getBoundingClientRect().top
    let words = 0
    for (const block of pane.querySelectorAll('p, h1, h2, h3')) {
      const rect = block.getBoundingClientRect()
      const count = block.textContent.split(/\s+/).filter(Boolean).length
      words += count * Math.min(1, Math.max(0, (top - rect.top) / rect.height))
    }
    return { words, at: performance.now() }
  })
  const before = await wordsAbove()
  const leftBefore = await secondsLeft()
  await settle(20_000)
  const after = await wordsAbove()
  const measured = ((after.words - before.words) * 60_000) / (after.at - before.at)
  check('the text glides at that pace', measured > 212 && measured < 288, `${measured.toFixed(0)} words per minute`)
  const spent = leftBefore - await secondsLeft()
  check('and the time left runs down with the clock', spent >= 18 && spent <= 22, `${spent} s in 20 s`)

  // A finger on the text.
  await drag({ x: 200, y: 400 }, { x: 200, y: 400 }, { steps: 1, restMs: 1200 })
  const lifted = await drift()
  check('it glides on when the finger lifts', lifted > 3, `${lifted}`)
  const resting = drag({ x: 200, y: 400 }, { x: 200, y: 400 }, { steps: 1, restMs: 3200 })
  await settle(1500)
  const underFinger = await drift()
  await resting
  check('a finger on the text stops it', underFinger === 0, `${underFinger}`)
  await settle(500)
  const from = await offset()
  const dragging = drag({ x: 200, y: 300 }, { x: 200, y: 500 }, { steps: 8, stepMs: 60, restMs: 2500 })
  await settle(1600)
  const pulled = from - await offset()
  const stands = await drift()
  await dragging
  check('and moves it, back by as far as it is pulled', pulled > 150 && pulled < 205 && stands === 0, `${pulled} px, then ${stands}`)
  const top = await topText()
  await page.touchscreen.tap(300, 400)
  await settle(400)
  check('a tap on the text does nothing', await button('Speed reading').getAttribute('aria-pressed') === 'true' && Math.abs((await topText()).y - top.y) < 60)

  // The pace.
  await button('Faster').tap()
  await settle(200)
  check('a tap on faster is five words more', await pace() === 255, await name.textContent())
  const box = await button('Faster').boundingBox()
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  await drag(at, at, { steps: 1, restMs: 1800 })
  const fast = await pace()
  await settle(400)
  check('a hold goes on until the finger lifts', fast > 300 && await pace() === fast, await name.textContent())

  await button('Speed reading').tap()
  await settle(400)
  const still = await drift()
  check('it ends where it got to, and the dock is as before', still === 0 && await offset() > 600 && await name.textContent() === 'Chapter 1', `${still} ${await offset()} ${await name.textContent()}`)

  // From page by page and back to it, with the pace kept.
  await button('Page by page').tap()
  await settle(600)
  const clip = () => scroller.evaluate((pane) => pane.style.clipPath)
  check('page by page cuts the page', await clip() !== '')
  await button('Speed reading').tap()
  await settle(1500)
  check('speed reading shows it whole and glides', await clip() === '' && await drift() > 3)
  await button('Speed reading').tap()
  await settle(700)
  check('and its end returns to page by page', await clip() !== '' && await drift() === 0)
  await start()
  await scroller.waitFor()
  await settle(1200)
  await button('Speed reading').tap()
  await settle(700)
  check('the pace is kept after the app was closed', await pace() === fast, await name.textContent())

  // Full screen: the text belongs to speed reading. (The dock's way back is the back gesture, which only Android has.)
  await button('Full screen').tap()
  await settle(900)
  await page.touchscreen.tap(190, 400)
  await settle()
  check('full screen, a tap does not bring the dock', !(await page.locator('.mobile-reader-dock').isVisible()))
  const glides = await drift()
  check('and the text glides on', glides > 3, `${glides}`)
  await shot('22-speed-full')
})
