/**
 * The phone's user guide: the info button of every tab opens it at what the tab
 * shows, its bar and its contents go to the other sections, and closing it
 * finds the tab as it was left.
 *
 *   node apps/notes/scripts/perf/verifyPhoneGuide.mjs [--shots=<folder>]
 */
import { runPhoneNotesCheck } from './phoneNotesHarness.mjs'

await runPhoneNotesCheck(5423, async ({ page, check, settle, shot, button, tab, toMode, start, openFromList, addNotes, drag, showSections }) => {
  const name = page.locator('[aria-label="Contents of the guide"]')
  const heading = page.locator('[aria-label="User guide"] .sidebar-options-section-heading')
  const scroller = page.locator('.sidebar-content:has([aria-label="User guide"])')
  const opensAt = async (where, section) => {
    await showSections()
    await button('User guide').tap()
    await settle(200)
    const shown = await name.count() ? `${await name.textContent()} / ${await heading.textContent()}` : 'nothing'
    check(`${where}: opens at ${section}`, shown === `${section} / ${section}`, shown)
    check(`${where}: from the last cell of the row`, await page.locator('.mobile-soundscape-shell > .sidebar-section-row button').last().getAttribute('aria-label') === 'Close the user guide')
    await shot(`guide-${section.toLowerCase()}`)
    await button('Close the user guide').tap()
    await settle(200)
    check(`${where}: and closes`, await name.count() === 0)
  }

  await start()
  await settle(800)
  await opensAt('Dashboard', 'Dashboard')
  for (const section of ['Songs', 'Soundscapes', 'Soundstages', 'Visualization']) {
    await tab(section).tap()
    await settle(300)
    await opensAt(section, section)
  }
  await tab('Dashboard').tap()
  await button('Schedule off').tap()
  await settle(300)
  await opensAt('Schedules', 'Schedule')
  await tab('Options').tap()
  await settle(300)
  await shot('options')
  await opensAt('Options', 'Options')

  // The page under it is where it was, with what was folded out.
  await tab('Soundkeeper').tap()
  await tab('Visualization').tap()
  await settle(300)
  // A short window, so that the page scrolls.
  const size = page.viewportSize()
  await page.setViewportSize({ width: size.width, height: 520 })
  await settle(300)
  await page.locator('.mobile-tab-content .sidebar-options-section-heading', { hasText: 'Glaze' }).first().tap()
  await settle(600)
  const under = page.locator('.mobile-tab-frame .sidebar-content')
  await under.evaluate((element) => { element.scrollTop = 200 })
  await settle(200)
  const before = await under.evaluate((element) => [element.scrollTop, element.scrollHeight])
  await button('User guide').tap()
  await settle(200)

  // Its own ways round.
  await button('Next section').tap()
  check('the bar goes to the next section', await name.textContent() === 'Visualizer')
  await button('Previous section').tap()
  await button('Previous section').tap()
  check('and to the one before', await name.textContent() === 'Schedule')
  await name.tap()
  await settle(200)
  await shot('contents')
  const contents = page.locator('.mobile-note-contents')
  check('its name lists every section', await contents.locator('button:not(.is-section)').count() === 15)
  await contents.locator('button', { hasText: 'Keyboard' }).first().tap()
  await settle(200)
  check('which go there', await heading.textContent() === 'Keyboard' && await contents.count() === 0)
  await name.tap()
  await contents.locator('.is-section', { hasText: 'Keyboard presets' }).tap()
  await settle(200)
  const offset = await page.locator('[data-guide-entry="Keyboard presets"]').evaluate((element) => element.getBoundingClientRect().top - element.closest('.sidebar-content').getBoundingClientRect().top)
  check('and so do the entries of one', Math.abs(offset) < 2, String(offset))
  await shot('entry')
  await drag({ x: 200, y: 350 }, { x: 200, y: 200 }, { restMs: 200 })
  const swiped = await page.locator('[data-guide-entry="Keyboard presets"]').evaluate((element) => element.getBoundingClientRect().top - element.closest('.sidebar-content').getBoundingClientRect().top)
  check('a finger scrolls it', swiped < offset - 100, `${offset} then ${swiped}`)
  await button('Next section').tap()
  check('another section begins at its start', await scroller.evaluate((element) => element.scrollTop) === 0)
  const wide = await page.evaluate(() => [...document.querySelectorAll('.mobile-guide-dock-row > *')].map((element) => { const { width, height } = element.getBoundingClientRect(); return `${Math.round(width)}x${Math.round(height)}` }).join())
  check('its bar has room for a finger', wide.split(',').every((size) => size.split('x').every((side) => Number(side) >= 40)), wide)
  await button('Close the user guide').tap()
  await settle(300)
  const after = await under.evaluate((element) => [element.scrollTop, element.scrollHeight])
  check('the page under it is as it was left', String(before) === String(after) && before[0] > 0, `${before} then ${after}`)

  await page.setViewportSize(size)
  await settle(300)

  await button('User guide').tap()
  await tab('Songs').tap()
  await settle(300)
  check('another tab closes it', await name.count() === 0 && await button('User guide').count() === 1)

  await addNotes()
  // A list draws only the rows in view, and measures them: it keeps its place all the same.
  await page.setViewportSize({ width: size.width, height: 420 })
  await settle(300)
  await under.evaluate((element) => { element.scrollTop = 60 })
  await settle(200)
  const listed = await under.evaluate((element) => element.scrollTop)
  await opensAt('the list of notes', 'Notes')
  check('the list keeps its place', listed > 0 && await under.evaluate((element) => element.scrollTop) === listed, String(listed))
  await under.evaluate((element) => { element.scrollTop = 0 })
  await page.setViewportSize(size)
  await settle(300)
  await openFromList('short')
  await opensAt('a note in the Reader', 'Reader')
  check('the note is there again', await page.locator('.mobile-reader .markdown-preview').isVisible())
  await toMode('Editor')
  await settle(700)
  await shot('editor')
  await opensAt('a note in the Editor', 'Editor')
  await tab('Library').tap()
  await settle(300)
  await opensAt('the Library', 'Library')
})
