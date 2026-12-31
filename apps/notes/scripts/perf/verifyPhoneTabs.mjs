/**
 * The phone's bar of primary tabs and the row of sections under it: what each
 * opens on, what is pressed in, and the ways between the open note and the
 * Keyboard tab.
 *
 *   node apps/notes/scripts/perf/verifyPhoneTabs.mjs [--shots=<folder>]
 */
import { runPhoneNotesCheck } from './phoneNotesHarness.mjs'

await runPhoneNotesCheck(5399, async ({ page, check, settle, shot, button, tab, isOn, toMode, start, openFromList, addFolder }) => {
  const pressed = async (name) => await tab(name).getAttribute('aria-selected') === 'true'
  const labels = (selector) => page.locator(selector).evaluateAll((all) => all.map((one) => one.getAttribute('aria-label')))
  const to = async (name) => { await tab(name).tap(); await settle(400); await shot(`tab-${name.toLowerCase()}`) }
  const sections = () => labels('.mobile-soundscape-shell > .sidebar-section-row [role=radio]')
  await start()

  check('six cells, one of them split', (await labels('.mobile-tab-selector [role=tab]')).join() === 'Soundkeeper,Visualizer,Notes,Library,Layouts,Keyboard,Options')
  const cells = await page.locator('.mobile-tab-selector').evaluate((bar) => {
    const size = (element) => { const { left, top, width, height } = element.getBoundingClientRect(); return { left, top, width, height } }
    return [...bar.querySelectorAll('[role=tab]')].map(size)
  })
  const [first, , , , layouts, keyboard, options] = cells
  const near = (a, b) => Math.abs(a - b) < 1
  check('the whole cells are one size, and the halves share one', near(first.width, options.width) && near(first.height, options.height) && near(first.width, layouts.width) && near(keyboard.top + keyboard.height, first.top + first.height), JSON.stringify([first, layouts, keyboard, options]))
  const glyph = await tab('Soundkeeper').locator('.td-glyph').evaluate((element) => { const { width, height } = element.getBoundingClientRect(); return [getComputedStyle(element).maskImage, width, height] })
  check('Soundkeeper has its own icon', glyph[0].includes('soundkeeper') || glyph[0].includes('svg'), glyph.join(' ').slice(0, 120))

  await to('Soundkeeper')
  check('Soundkeeper opens on the Dashboard', await isOn('Dashboard') && await pressed('Soundkeeper'))
  check('with the desktop\'s sections', (await sections()).join() === 'Dashboard,Songs,Soundscapes,Soundstages,Schedules,Visualization')
  for (const name of ['Songs', 'Soundscapes', 'Soundstages', 'Schedules', 'Visualization']) {
    await to(name)
    check(`${name} is a section of it`, await isOn(name) && await pressed('Soundkeeper') && await page.locator('.mobile-tab-content > *').count() > 0)
  }
  await to('Dashboard')
  await button('Schedule off').tap()
  await settle()
  check('the dock\'s schedule button leads to the schedules', await isOn('Schedules'))
  await to('Dashboard')
  await page.locator('.soundkeeper-dashboard-dock [aria-label="Options"]').tap()
  await settle()
  check('its cogwheel to the options', await pressed('Options'))
  await button('Info').tap()
  await settle()
  check('whose help explains them', await page.locator('.divider-entry', { hasText: 'Record button' }).count() === 1)
  await button('Close the info').tap()
  await to('Options')
  check('the options are a tab', await page.locator('[aria-label="UI Font"]').count() > 0 && (await sections()).length === 0)
  await to('Layouts')
  const other = page.locator('.mobile-tab-content [aria-label="Layouts"] button').nth(3)
  await other.tap()
  // Its textures are made first.
  const chosen = await page.waitForFunction((button) => button.classList.contains('is-active'), await other.elementHandle()).then(() => true, () => false)
  check('a layout is chosen in the Layouts tab', chosen && await pressed('Layouts'))

  await to('Keyboard')
  const strip = page.locator('.mobile-typing-strip')
  check('the Keyboard tab has the settings, the strip and the keys without a note', await page.locator('.mobile-tab-content [aria-label="Haptic Feedback"]').count() > 0 && await strip.isVisible() && await page.locator('.thumb-keyboard').isVisible())
  check('and no way to a note that is not there', await button('Keyboard settings').count() === 0)

  check('the Library is a placeholder', await tab('Library').isDisabled())
  await addFolder()
  await openFromList('long')
  check('Notes has the Editor and the Reader', await pressed('Notes') && (await sections()).join() === 'Editor,Reader')
  await shot('tab-notes')
  await toMode('Editor')
  await settle(700)
  await to('Keyboard')
  await button('Keyboard settings').tap()
  await settle(700)
  check('from the Keyboard tab back to the Editor', await isOn('Editor') && await page.locator('.mobile-reader .cm-content').isVisible())
  await to('Soundkeeper')
  await tab('Notes').tap()
  await settle(700)
  check('Notes has the open note still, as it was last shown', await isOn('Editor') && await page.locator('.mobile-reader .cm-content').isVisible())
  await button('Back to the list').tap()
  await settle()
  check('and its list once the note is closed', await pressed('Notes') && await button('Add a folder').isVisible())

  await tab('Visualizer').tap()
  await page.locator('.visualizer-scene').first().waitFor({ timeout: 8000 }).catch(() => {})
  check('Visualizer starts the visualizer', await page.locator('.visualizer-scene').count() > 0)
})
