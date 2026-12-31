/**
 * The phone's info bar: on top of the dock of every section of Soundkeeper but
 * the Dashboard, it says what the control touched last is, and steps it.
 *
 *   node apps/notes/scripts/perf/verifyPhoneInfoBar.mjs [--shots=<folder>]
 */
import { runPhoneNotesCheck } from './phoneNotesHarness.mjs'

await runPhoneNotesCheck(5424, async ({ page, check, settle, shot, button, tab, start }) => {
  const bar = page.locator('.soundkeeper-info-text')
  const height = async () => (await bar.boundingBox()).height
  /** What the explanations of a section's controls are cut at: those with more than the bar's two lines. */
  const cut = () => page.evaluate(async () => {
    const root = document.querySelector('.mobile-tab-content')
    const text = document.querySelector('.soundkeeper-info-text > span')
    const long = new Set()
    for (const element of root.querySelectorAll('[data-tooltip], [data-live-tooltip]')) {
      element.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 1 }))
      await new Promise((done) => requestAnimationFrame(() => setTimeout(done)))
      if (text.scrollHeight > text.clientHeight + 1) long.add(text.textContent)
    }
    return [...long]
  })

  // A narrow phone, where the bar has the least room.
  await page.setViewportSize({ width: 360, height: 780 })
  await start()
  await settle(800)
  check('the Dashboard keeps its own bar', await bar.count() === 0 && await page.locator('.soundkeeper-dock-bar').count() === 1)
  await button('Schedule off').tap()
  await settle(300)
  check('Schedules: has it with no entry open', await bar.isVisible())
  await shot('info-schedules')
  for (const section of ['Songs', 'Soundscapes', 'Soundstages', 'Visualization']) {
    await tab(section).tap()
    await settle(400)
    check(`${section}: has it, empty`, await bar.textContent() === 'Touch a control to see what it does.')
    const empty = await height()
    // Every subsection unfolded in turn (they fold each other), its controls read.
    const long = new Set(await cut())
    const headings = page.locator('.mobile-tab-content summary')
    for (let at = 0; at < await headings.count(); at++) {
      await headings.nth(at).tap()
      await settle(350)
      for (const text of await cut()) long.add(text)
    }
    check(`${section}: every explanation fits`, long.size === 0, [...long].join('\n      '))
    check(`${section}: and it stays as tall`, await height() === empty)
    await shot(`info-${section.toLowerCase()}`)
  }

  await tab('Soundscapes').tap()
  await settle(300)
  const slider = page.locator('.mobile-tab-content [role="slider"]').first()
  await slider.scrollIntoViewIfNeeded()
  const box = await slider.boundingBox()
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
  await settle(300)
  const at = async () => Number(await slider.getAttribute('aria-valuenow'))
  const before = await at()
  await shot('info-slider')
  const [minus, text] = [await button('Lower').boundingBox(), await bar.boundingBox()]
  check('its buttons stand off the text', text.x - minus.x - minus.width > 2, String(text.x - minus.x - minus.width))
  await button('Raise').tap()
  await settle(300)
  const raised = await at()
  check('the plus raises the touched slider', raised > before, `${before} | ${raised}`)
  await button('Lower').tap()
  await settle(300)
  check('and the minus lowers it', await at() === before, `${raised} | ${await at()}`)
  await tab('Songs').tap()
  await settle(300)
  check('another section starts it anew', (await bar.textContent()).startsWith('Touch') && await button('Raise').count() === 0)
})
