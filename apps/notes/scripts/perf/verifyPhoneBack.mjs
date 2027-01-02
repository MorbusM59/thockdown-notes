/**
 * Android's back gesture in the phone app: one step back at a time from every
 * page, out of the app only from the Dashboard, and never while the visualizer
 * comes or goes. The app's native side is a stand-in here that takes the
 * gesture as BackgroundAudioPlugin.java does: `back` when the page has it,
 * out of the app when not.
 *
 *   node apps/notes/scripts/perf/verifyPhoneBack.mjs [--shots=<folder>]
 */
import { runPhoneNotesCheck } from './phoneNotesHarness.mjs'

await runPhoneNotesCheck(5417, async ({ page, keyboardSwitch, check, settle, button, tab, isOn, start, openFromList, addNotes, showSections }) => {
  await page.route('**/src/backgroundAudioHost.ts*', (route) => route.fulfill({
    contentType: 'text/javascript',
    body: `const listeners = new Set()
const session = { regular: 'stopped', source: 'none', currentId: null, scheduleEnabled: false, endsAtMs: -1, channel: true }
window.__back = { taken: false, left: 0, press() { if (this.taken) for (const listener of [...listeners]) listener(); else this.left += 1 } }
const answers = {
  isRendererSupported: async () => ({ supported: localStorage.getItem('__oldWebView') === null }),
  takeBack: async ({ taken }) => { window.__back.taken = taken },
  addListener: async (event, listener) => {
    // The same function twice is two listeners, as with Capacitor.
    const entry = () => listener()
    if (event === 'back') listeners.add(entry)
    return { remove: async () => { listeners.delete(entry) } }
  },
}
export const nativeSoundscape = new Proxy({}, { get: (_, name) => (name === 'then' ? undefined : answers[name] ?? (async () => session)) })`,
  }))
  const back = async () => { await page.evaluate(() => window.__back.press()); await settle(500) }
  const left = () => page.evaluate(() => window.__back.left)
  const pressed = async (name) => await tab(name).getAttribute('aria-selected') === 'true'
  const scene = page.locator('.visualizer-scene')
  const isUp = (locator) => locator.first().isVisible()

  await start()
  await settle(800)
  await back()
  check('from the Dashboard it leaves the app', await left() === 1)

  await addNotes()
  await tab('Library').tap()
  await button('Add a folder').tap()
  await settle(800)

  const pages = [
    ...['Songs', 'Soundscapes', 'Soundstages', 'Visualization'].map((name) => [name, async () => { await tab('Soundkeeper').tap(); await tab(name).tap() }, () => isOn(name)]),
    ['Schedules', async () => { await tab('Soundkeeper').tap(); await button('Schedule off').tap() }, () => isUp(button('New schedule entry'))],
    ...['Notes', 'Library', 'Layouts', 'Keyboard', 'Options'].map((name) => [name, () => tab(name).tap(), () => pressed(name)]),
  ]
  for (const [name, open, isShown] of pages) {
    await open()
    await settle(300)
    const before = await left()
    await tab('Visualizer').tap()
    await scene.first().waitFor()
    await settle(400)
    await back()
    await scene.waitFor({ state: 'detached' }).catch(() => {})
    check(`${name}: the visualizer goes back to it`, await isShown() && await scene.count() === 0 && await left() === before)
    // The gesture right behind the tap, with the visualizer still on its way.
    await tab('Visualizer').tap()
    await back()
    check(`${name}: back at once from the visualizer stays in the app`, await left() === before)
    if (await scene.count() > 0) await back()
    await scene.waitFor({ state: 'detached' }).catch(() => {})
    await back()
    check(`${name}: and it to the Dashboard`, await isOn('Dashboard') && await left() === before, `left ${await left() - before} times`)
    await page.evaluate((count) => { window.__back.left = count }, before)
  }
  const before = await left()
  await back()
  check('and there out of the app', await left() === before + 1)

  // What is up over a page goes first, one thing at a time.
  await tab('Library').tap()
  await openFromList('short')
  const reader = page.locator('.mobile-reader .markdown-preview')
  await page.locator('.mobile-reader a', { hasText: 'The middle' }).tap()
  await settle(1200)
  await button('Contents of').tap()
  await settle()
  await showSections()
  await button('User guide').tap()
  await settle()
  const inside = await left()
  await back()
  check('the guide closes to the contents', await isUp(page.locator('.mobile-note-contents')))
  await back()
  check('the contents to the text', await isUp(reader) && (await reader.textContent()).includes('Halfway'))
  await button('Reader font').tap()
  await settle(300)
  await back()
  check('the font controls fold in', await page.locator('.mobile-reader-font').count() === 0 && await isUp(reader))
  await button('Full screen').tap()
  await settle(600)
  await back()
  check('full screen ends', await page.locator('.is-reader-full').count() === 0 && await isUp(reader))
  await button('Auto scroll').tap()
  await settle(600)
  await back()
  check('speed reading ends', await button('Auto scroll').getAttribute('aria-pressed') === 'false' && await button('Slower').count() === 0)
  await back()
  await settle(700)
  check('a followed link goes back to its text', (await reader.textContent()).includes('A short note'))
  await back()
  check('the text to its list', await pressed('Library') && await isUp(button('Add a folder')))
  await tab('Notes').tap()
  await settle()
  await page.locator(':is(.options-music-song-title, .mobile-note-title)', { hasText: 'Short' }).last().tap()
  await settle(900)
  await keyboardSwitch.tap()
  await settle()
  await button('Keyboard settings').tap()
  await settle()
  check('the keyboard leads to its settings', await pressed('Keyboard'))
  await back()
  check('the settings back to the note', await isOn('Editor') && await isUp(page.locator('.thumb-keyboard')))
  await back()
  check('the keyboard to the dock', await page.locator('.thumb-keyboard').count() === 0 && await isUp(button('Undo')))
  await back()
  check('the note to its list', await isUp(page.locator('.mobile-notes-months')))
  await tab('Trash').tap()
  await settle()
  await back()
  check('nothing of it left the app', await left() === inside)

  // A WebView too old for the native sound engine has the gesture all the same.
  await tab('Library').tap()
  await page.evaluate(() => localStorage.setItem('__oldWebView', '1'))
  await start()
  await settle(800)
  await back()
  check('without the native sound engine it stays in the app too', await isOn('Dashboard') && await left() === 0)
})
