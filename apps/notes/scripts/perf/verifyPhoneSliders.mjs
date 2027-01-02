/**
 * The phone's sliders under a finger (packages/interaction/sliderTouch.ts):
 * what a tap, a hold, a drag and a swipe of the page do to each, on every
 * section that has sliders.
 *
 *   node apps/notes/scripts/perf/verifyPhoneSliders.mjs [--shots=<folder>]
 */
import { runPhoneNotesCheck } from './phoneNotesHarness.mjs'

await runPhoneNotesCheck(5431, async ({ page, check, settle, shot, tab, start, drag }) => {
  const read = (slider) => slider.evaluate((element) => {
    const label = element.querySelector('.utility-setting-scrollbar-track-label')
    const mark = label.querySelector('.fa-solid')
    const value = label.querySelector('.utility-setting-scrollbar-value')?.getBoundingClientRect()
    const rail = element.querySelector('.utility-setting-scrollbar-rail').getBoundingClientRect()
    return {
      now: Number(element.getAttribute('aria-valuenow')),
      text: label.textContent,
      active: label.classList.contains('is-value'),
      mark: mark ? (mark.classList.contains('fa-caret-right') ? 'right' : 'left') : null,
      // A value too long for its half may reach past the middle, but not off the rail.
      cut: value ? value.left < rail.left - 0.5 || value.right > rail.right + 0.5 : label.scrollWidth > label.clientWidth,
    }
  })
  /** A place on the slider, `share` of its width from the left. */
  const at = async (slider, share) => {
    await slider.scrollIntoViewIfNeeded()
    const box = await slider.boundingBox()
    return { x: box.x + box.width * share, y: box.y + box.height / 2, width: box.width }
  }
  const tap = async (slider, share) => {
    const { x, y } = await at(slider, share)
    await page.touchscreen.tap(x, y)
    await settle(40)
  }

  await page.setViewportSize({ width: 360, height: 780 })
  await start()
  await settle(800)

  const volume = page.locator('#mobile-dashboard-soundscape-volume')
  const first = await read(volume)
  await tap(volume, 0.2)
  const shown = await read(volume)
  check('a volume: the first tap shows the value and leaves it', shown.active && shown.now === first.now && shown.text === `${first.now}%`, JSON.stringify([first, shown]))
  check('a volume has no mark', shown.mark === null)
  await tap(volume, 0.2)
  await tap(volume, 0.4)
  check('taps on the left half lower it by one each', (await read(volume)).now === first.now - 2, JSON.stringify(await read(volume)))
  await tap(volume, 0.6)
  check('a tap on the right half raises it by one', (await read(volume)).now === first.now - 1, JSON.stringify(await read(volume)))
  await shot('slider-volume')
  await tap(page.locator('#mobile-dashboard-music-volume'), 0.3)
  check('a touch on another slider gives the name back', (await read(volume)).text === 'soundscape' && (await read(page.locator('#mobile-dashboard-music-volume'))).active)

  await tab('Soundstages').tap()
  await settle(400)
  await page.locator('.mobile-tab-content summary', { hasText: 'Room' }).tap()
  await settle(400)
  // From 0 to 1.5, its default of 1 two thirds along.
  const width = page.locator('#music-stereo-width')
  const place = async (share) => {
    const spot = await at(width, share)
    await drag(spot, spot, { steps: 1, restMs: 400 })
    await settle(100)
    return read(width)
  }
  const high = await place(0.9)
  check('a hold sets it to the place held, marked above its default', high.now > 1.3 && high.active && high.mark === 'right', JSON.stringify(high))
  await shot('slider-above')
  const low = await place(0.1)
  check('and below it', low.now < 0.5 && low.mark === 'left', JSON.stringify(low))
  const near = await place(0.68)
  check('a hold beside the default is not caught by it', near.mark === 'right', JSON.stringify(near))
  const from = await at(width, 0.9)
  await drag(from, { x: from.x - from.width * 0.22, y: from.y })
  await settle(100)
  const caught = await read(width)
  check('a drag to beside the default gives the default, unmarked', caught.now === 1 && caught.mark === null, JSON.stringify(caught))
  await drag(from, { x: from.x - from.width * 0.12, y: from.y })
  await settle(100)
  check('a drag to further off does not', (await read(width)).now > 1.1, JSON.stringify(await read(width)))
  const above = await read(width)
  const wobbly = await at(width, 0.7)
  await drag(wobbly, { x: wobbly.x + 6, y: wobbly.y }, { steps: 2 })
  await settle(100)
  const wobble = await read(width)
  check('a tap that wobbles is still a tap', Math.abs(wobble.now - above.now - 0.01) < 1e-6, JSON.stringify([above, wobble]))
  const before = await read(width)
  const swipe = await at(width, 0.2)
  await drag(swipe, { x: swipe.x + 5, y: swipe.y - 150 })
  await settle(500)
  check('a swipe of the page that starts on it changes nothing', (await read(width)).now === before.now, JSON.stringify(await read(width)))
  await tab('Soundscapes').tap()

  // Every slider of every section, unfolded in turn: one tap changes nothing, the next changes what it reads.
  const cut = new Set()
  for (const section of ['Soundscapes', 'Soundstages', 'Visualization']) {
    await tab(section).tap()
    await settle(400)
    const dead = []
    const moved = []
    const seen = new Set()
    const tryAll = async () => {
      const sliders = page.locator('.mobile-tab-content [role=slider]:visible:not([aria-disabled])')
      for (const id of await sliders.evaluateAll((all) => all.map(({ id }) => id))) {
        if (seen.has(id)) continue
        seen.add(id)
        const slider = page.locator(`[id="${id}"]`)
        const rest = await read(slider)
        const half = await slider.evaluate((element) => (Number(element.getAttribute('aria-valuenow')) - Number(element.ariaValueMin)) / (element.ariaValueMax - element.ariaValueMin)) > 0.5 ? 0.25 : 0.75
        await tap(slider, half)
        const one = await read(slider)
        await tap(slider, half)
        const two = await read(slider)
        if (one.now !== rest.now || !one.active) moved.push(`${id} ${JSON.stringify([rest, one])}`)
        if (two.text === one.text) dead.push(`${id} ${JSON.stringify([one, two])}`)
        for (const one of [rest, two]) if (one.cut) cut.add(`${id}: ${one.text}`)
      }
    }
    await tryAll()
    const headings = page.locator('.mobile-tab-content summary')
    for (let index = 0; index < await headings.count(); index++) {
      await headings.nth(index).tap()
      await settle(350)
      await tryAll()
    }
    check(`${section}: the first tap moves none of its ${seen.size} sliders`, seen.size > 0 && moved.length === 0, moved.join('\n'))
    check(`${section}: and the second steps each`, dead.length === 0, dead.join('\n'))
    await shot(`sliders-${section.toLowerCase()}`)
  }
  check('every value and name fits its track', cut.size === 0, [...cut].join('\n'))

  // A mouse keeps its own rules: a click sets the value where it lands.
  await tab('Dashboard').tap()
  await settle(300)
  const spot = await at(volume, 0.5)
  await page.mouse.click(spot.x, spot.y)
  await settle(100)
  check('a mouse click sets it to the place clicked', Math.abs((await read(volume)).now - 50) <= 1 && !(await read(volume)).active, JSON.stringify(await read(volume)))
})
