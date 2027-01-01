// verify: reads-repository (serves both apps' sources and stylesheets through Vite and draws them in Chromium)
// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createServer, type ViteDevServer } from 'vite'
import { chromium, type Browser, type Page } from 'playwright'
import { fileURLToPath } from 'node:url'

/** How long a page may take to say what is on it. Among the whole suite it can be busy for longer than the second `expect.poll` gives by itself. */
const PAGE_ANSWERS = { timeout: 10_000 }

/**
 * THE DASHBOARD DOCK AS DRAWN, on both apps. The desktop renders the phone's
 * `Dashboard.tsx` without its `phone` prop, so a phone commit to the dock's
 * markup or to `soundkeeper.css` reaches the desktop unseen; 0b17fe1 deleted
 * the desktop's soundstage grid and the phone's info text rules that way, and
 * the repair restored only the part its author was looking at (failure log,
 * "a concurrent change deletes another's work in a shared file"). Types and
 * jsdom cannot see a lost rule, so this draws each app's real page, desktop
 * in its browser mode (the mock bridges) and phone at a phone's viewport, and
 * checks two properties no legitimate layout change can break:
 *
 * - every control lies inside its dock and no two controls overlap, in every
 *   state the dock can be in (the phone's soundstage fold, both
 *   apps' play presets, the phone's context bar);
 * - every `soundkeeper-*` class on a drawn element is matched by some rule in
 *   the page's stylesheets, so a rule deleted from under its markup fails here
 *   by name. A class no rule styles is dead and is deleted with its rule.
 */

const ROOT = fileURLToPath(new URL('../../..', import.meta.url))
const DOCK = '.soundkeeper-dashboard-dock'
/** The dock with the phone's bar above its grid. */
const WHOLE_DOCK = `.sidebar-plain-dock:has(> ${DOCK}, > .soundkeeper-dock-bar)`
/** The dock's controls: what is pressed or dragged, and the text cells between them. */
const CONTROLS = ['button', '.soundkeeper-dock-slider', '.options-curve-cell', '.soundkeeper-info-text'].map((control) => `${WHOLE_DOCK} ${control}`).join()

interface Box { name: string, x: number, y: number, w: number, h: number }

let browser: Browser
const servers: ViteDevServer[] = []

async function serve(app: 'notes' | 'soundscapes', mode: string): Promise<string> {
  const server = await createServer({
    configFile: `${ROOT}apps/${app}/vite.config.ts`,
    mode,
    logLevel: 'silent',
    server: { port: 0, strictPort: false },
  })
  await server.listen()
  servers.push(server)
  const url = server.resolvedUrls?.local[0]
  if (!url) throw new Error(`no URL for ${app}`)
  return url
}

async function open(url: string, viewport: { width: number, height: number }, mobile: boolean): Promise<Page> {
  const page = await browser.newPage({ viewport, hasTouch: mobile, isMobile: mobile })
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(String(error)))
  await page.goto(url, { waitUntil: 'networkidle' })
  // The phone opens on the dashboard, the desktop on its notes.
  await page.locator(mobile ? DOCK : '[aria-label*="Soundkeeper"]').first().waitFor()
  expect(errors).toEqual([])
  return page
}

/** Every control's box, and the dock's, each named for a failure message. */
async function boxes(page: Page): Promise<{ dock: Box, controls: Box[] }> {
  return page.evaluate(({ dockSelector, controlSelector }) => {
    const box = (element: Element): Box => {
      const r = element.getBoundingClientRect()
      const name = `${element.tagName.toLowerCase()}.${[...element.classList].join('.')}[${element.getAttribute('aria-label') ?? ''}]`
      return { name, x: r.x, y: r.y, w: r.width, h: r.height }
    }
    const dock = document.querySelector(dockSelector)
    if (!dock) throw new Error('no dock')
    const controls = [...document.querySelectorAll(controlSelector)]
      // Outermost controls only: a chip inside a text cell belongs to it.
      .filter((element, _index, all) => !all.some((other) => other !== element && other.contains(element)))
      .filter((element) => element.getBoundingClientRect().width > 0)
      .map(box)
    const { paddingLeft, paddingTop } = getComputedStyle(dock)
    const [left, top] = [parseFloat(paddingLeft), parseFloat(paddingTop)]
    const outer = box(dock)
    return { dock: { ...outer, x: outer.x + left, y: outer.y + top, w: outer.w - left, h: outer.h - top }, controls }
  }, { dockSelector: WHOLE_DOCK, controlSelector: CONTROLS })
}

function layoutFaults({ dock, controls }: { dock: Box, controls: Box[] }): string[] {
  const faults: string[] = []
  const EPSILON = 0.5
  for (const c of controls) {
    if (c.x < dock.x - EPSILON || c.y < dock.y - EPSILON || c.x + c.w > dock.x + dock.w + EPSILON || c.y + c.h > dock.y + dock.h + EPSILON) {
      faults.push(`outside the dock: ${c.name}`)
    }
  }
  for (let i = 0; i < controls.length; i++) {
    for (let j = i + 1; j < controls.length; j++) {
      const a = controls[i]!
      const b = controls[j]!
      const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
      const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
      if (w > EPSILON && h > EPSILON) faults.push(`overlap: ${a.name} / ${b.name}`)
    }
  }
  return faults
}

/** The `soundkeeper-*` classes drawn in the dock that no stylesheet rule matches. */
async function unstyledClasses(page: Page): Promise<string[]> {
  return page.evaluate((dockSelector) => {
    const selectors: string[] = []
    const collect = (rules: CSSRuleList) => {
      for (const rule of rules) {
        if (rule instanceof CSSStyleRule) selectors.push(rule.selectorText)
        if ('cssRules' in rule && (rule as CSSGroupingRule).cssRules) collect((rule as CSSGroupingRule).cssRules)
      }
    }
    for (const sheet of document.styleSheets) collect(sheet.cssRules)
    const missing = new Set<string>()
    for (const dock of document.querySelectorAll(dockSelector)) {
      for (const element of [dock, ...dock.querySelectorAll('*')]) {
        for (const name of element.classList) {
          if (!name.startsWith('soundkeeper-')) continue
          const pattern = new RegExp(`\\.${name}(?![\\w-])`)
          if (!selectors.some((selector) => pattern.test(selector))) missing.add(name)
        }
      }
    }
    return [...missing].sort()
  }, WHOLE_DOCK)
}

async function expectSound(page: Page, state: string): Promise<void> {
  expect({ state, faults: layoutFaults(await boxes(page)) }).toEqual({ state, faults: [] })
  expect({ state, unstyled: await unstyledClasses(page) }).toEqual({ state, unstyled: [] })
}

/** Drive the real cards with a local library fixture. No media file is opened. */
async function checkSongPreviews(page: Page, mobile: boolean) {
  // Keep the browser's import out of Vitest's server-side module transform.
  const load = await page.evaluateHandle<(name: string) => Promise<unknown>>(`
    name => import(performance.getEntriesByType('resource').find(entry => entry.name.includes('/' + name + '.ts')).name)
  `)
  await page.evaluate(async ({ phone, load }) => {
    const library = await load('musicLibraryReads') as typeof import('../shared/musicLibraryReads')
    const player = await load('nowPlaying') as typeof import('../sound/nowPlaying')
    const calls: string[] = []
    Object.assign(window, { previewCalls: calls })
    const path = phone ? 'content://local/test/' : '/test/'
    library.setMusicLibraryReads({
      getPlaylist: async slot => [1, 2, 3].map(id => ({
        id, title: 'Test ' + id, filePath: path + id + '.mp3', artist: 'Test', album: 'Album',
        durationSec: 55, setIds: [slot], due: id, likes: 1,
      })),
      getPool: async () => [],
    })
    const now = player.readNowPlaying()
    player.publishNowPlaying({
      ...now, musicPlaying: false, musicChannel: false,
      musicSets: now.musicSets.length ? now.musicSets : [{ slot: 1, name: 'Test', icon: null }],
      playFromPool: () => calls.push('pool'),
      setMusicChannel: () => calls.push('channel'),
    })
    Object.assign(window, { Audio: function () {
      const audio = document.createElement('audio')
      audio.preload = 'none'
      audio.play = async () => { calls.push(decodeURIComponent(audio.src).split('/').pop()!) }
      audio.pause = () => calls.push('pause')
      return audio
    } })
  }, { phone: mobile, load })
  await page.locator('.notes-sidebar button[aria-label="Songs"]').first().click()
  await page.locator('.options-music-song-heading').first().click()
  for (const id of [2, 3]) await page.getByText('Test ' + id, { exact: true }).first().click()
  await page.locator('.notes-sidebar button[aria-label="Dashboard"]').first().click()
  await expect.poll(() => page.evaluate(() => (window as Window & { previewCalls?: string[] }).previewCalls), PAGE_ANSWERS)
    .toEqual(['2.mp3', 'pause', '3.mp3', 'pause'])
  if (!mobile) {
    await page.evaluate(async load => {
      const { MusicPlayerService, musicPlayerService } = await load('MusicPlayerService') as typeof import('../sound/MusicPlayerService')
      const { soundscapeEngine } = await load('SoundscapeEngine') as typeof import('@thockdown/soundscape/SoundscapeEngine')
      const calls: string[] = []
      Object.assign(window, { scheduleCalls: calls })
      musicPlayerService.setPreviewing = on => { calls.push(on ? 'hold' : 'restore') }
      MusicPlayerService.prototype.play = async function (path) {
        calls.push(this === musicPlayerService ? 'regular' : path)
      }
      MusicPlayerService.prototype.clearPreview = () => { calls.push('clear') }
      soundscapeEngine.apply = scene => { calls.push(scene.enabled ? 'scene' : 'silent') }
    }, load)
    const calls = () => page.evaluate(() => (window as Window & { scheduleCalls?: string[] }).scheduleCalls)
    const click = (label: string) => page.locator(`.notes-sidebar button[aria-label="${label}"]`).first().click()
    await click('Schedules')
    await click('New schedule entry')
    await click('Song set: none')
    await page.locator('[aria-label="Song set"] button').nth(1).click()
    await click('Soundscape: none')
    await page.locator('[aria-label="Soundscape"] button').nth(2).click()
    await click('Edit Schedule 1')
    await expect.poll(calls, PAGE_ANSWERS).toEqual(['hold', 'scene', '/test/1.mp3'])
    await click('Stop editing Schedule 1')
    await expect.poll(calls, PAGE_ANSWERS).toEqual(['hold', 'scene', '/test/1.mp3', 'restore', 'clear', 'silent'])
  }
  await load.dispose()
}

beforeAll(async () => {
  browser = await chromium.launch()
}, 60_000)

afterAll(async () => {
  await browser?.close()
  await Promise.all(servers.map((server) => server.close()))
})

describe('the dashboard dock as drawn', () => {
  it('desktop: the Soundkeeper dashboard', async () => {
    const page = await open(await serve('notes', 'browser'), { width: 1600, height: 1000 }, false)
    await page.locator('[aria-label*="Soundkeeper"]').first().click()
    await page.locator(DOCK).waitFor()
    await expectSound(page, 'desktop dashboard')

    // A right press of play opens the presets in place of the bottom rows;
    // a "+" saves into its slot, which then shows a face and is the one in
    // force; a press outside the row returns the rows.
    const dock = page.locator(DOCK).first()
    expect(await dock.locator('.soundkeeper-dock-slider').evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-label')))).toEqual(['Song position'])
    expect(await dock.locator('button[aria-label*="visualizer"]').count()).toBe(0)
    const rowBoxes = await dock.locator('.soundkeeper-dock-playback').evaluate((row) => {
      const gap = parseFloat(getComputedStyle(row).columnGap)
      const bounds = row.getBoundingClientRect()
      const unit = (bounds.width + gap) / 8
      return [...row.children].map((child) => {
        const box = child.getBoundingClientRect()
        return [Math.round((box.x - bounds.x) / unit), Math.round((box.width + gap) / unit)]
      })
    })
    expect(rowBoxes).toEqual([[0, 2], [2, 1], [3, 2], [5, 1], [6, 2]])
    expect(await dock.locator('.soundkeeper-dock-stages button').count()).toBe(6)
    const widths = await dock.locator('.soundkeeper-dock-tools button').evaluateAll(buttons =>
      buttons.map(button => button.getBoundingClientRect().width))
    expect(widths).toHaveLength(3)
    const previous = await dock.locator('.soundkeeper-dock-playback > button').first().boundingBox()
    for (const width of widths) expect(width).toBeCloseTo(previous!.width, 1)
    await dock.locator('button[aria-label*="play presets"]').click({ button: 'right' })
    const row = page.locator('.soundkeeper-dock-presets')
    await row.waitFor()
    await expectSound(page, 'desktop play presets')
    await row.locator('button[aria-label^="Preset 2, empty"]').click()
    await row.locator('button[aria-label^="Preset 2:"][aria-pressed="true"] .soundkeeper-preset-face').waitFor()
    await expectSound(page, 'desktop play presets with one saved')
    await page.mouse.click(5, 5)
    await row.waitFor({ state: 'detached' })
    await dock.locator('button[aria-label*="play presets"]').waitFor()
    await checkSongPreviews(page, false)
  }, 120_000)

  it('phone: the dashboard, its folds and its play presets', async () => {
    const page = await open(await serve('soundscapes', 'development'), { width: 412, height: 915 }, true)
    const dock = page.locator(DOCK).first()
    await expectSound(page, 'phone dashboard')

    const stages = dock.locator('button[aria-label^="Soundstage"]')
    await stages.click()
    await expectSound(page, 'phone soundstage row open')
    await dock.locator('button[aria-label="Wide"]').click()
    await dock.locator('button[aria-label^="Soundstage Wide"]').waitFor()

    // The line naming the pool gives its place to the filter and the tags.
    await page.locator('.soundkeeper-dock-bar .soundkeeper-dock-line').click()
    await expectSound(page, 'phone pool fields')
    const filterField = page.locator('.soundkeeper-pool-fields button[aria-label^="Filter"]')
    await filterField.click()
    const input = page.locator('.soundkeeper-dock-bar input')
    await input.fill('a filter far too long for the field it is shown in')
    await expectSound(page, 'phone pool filter being written')
    await input.press('Enter')
    await filterField.waitFor()
    await page.locator('button[aria-label="Back to what plays"]').click()
    await page.locator('.soundkeeper-dock-bar .soundkeeper-dock-line').waitFor()

    await dock.locator('button[aria-label="Play presets"]').click()
    await page.locator('.soundkeeper-dock-presets').waitFor()
    await expectSound(page, 'phone play presets')
    await page.mouse.click(5, 5)
    await dock.locator('button[aria-label="Play presets"]').waitFor()

    // A hold of play opens the audio outputs in the song list's place.
    const play = dock.locator('button[aria-label*="audio outputs"]')
    const target = await play.boundingBox()
    if (!target) throw new Error('no play button')
    await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2)
    await page.mouse.down()
    // Empty in a browser, which has none to name.
    await page.locator('.soundkeeper-outputs').waitFor({ state: 'attached' })
    await page.mouse.up()
    await expectSound(page, 'phone audio outputs')
    await play.click({ button: 'right' })
    await page.locator('.soundkeeper-outputs').waitFor({ state: 'detached' })
    await checkSongPreviews(page, true)
  }, 120_000)

  it('phone: the guide opens on tap, ThockQuest takes the dashboard on hold, and its dock is the dashboard\'s but for play, in every state', async () => {
    const page = await open(await serve('soundscapes', 'development'), { width: 360, height: 740 }, true)
    await page.locator('button[aria-label="User guide"]').tap()
    await page.locator('button[aria-label="Close the user guide"]').tap()

    /** Where every control below row 1 stands, whatever it is: the geometry alone. Row 1 is each dock's own. */
    const geometry = async () => {
      const { controls } = await boxes(page)
      const rowOne = Math.min(...controls.filter(({ name }) => name.includes('soundkeeper-dock-slider')).map(({ y }) => y))
      // Measured from the first row: the keyboard for a text field lifts the whole dock.
      return controls.filter(({ y }) => Math.abs(y - rowOne) > 1).map(({ x, y, w, h }) => [x, y - rowOne, w, h].map(Math.round).join(' ')).sort()
    }
    /** Holds a control until `shown` is up, with the finger down past the threshold as a reader's is. */
    const hold = async (target: string, shown: string) => {
      await page.locator(target).hover()
      await page.mouse.down()
      await page.locator(shown).waitFor()
      await page.mouse.up()
    }
    /** The dock's states, each reached by the control that opens it and left by the one that closes it. */
    const statesOf = async (dock: string, names: { lead: string, trail: string, lower?: string, upper?: string }) => {
      const states: Record<string, string[]> = {}
      const record = async (state: string) => {
        states[state] = await geometry()
        await expectSound(page, `${dock}: ${state}`)
      }
      const toggle = (name: string) => page.locator(`${dock} button[aria-label^="${name}"]`).tap()
      await record('at rest')
      await toggle(names.lead)
      await record('middle: one field')
      await toggle(names.lead)
      await toggle(names.trail)
      await record('middle: three choices')
      await page.locator(`${dock} button.is-active`).last().tap()
      if (names.lower) {
        await toggle(names.lower)
        await record('last row from the left toggle')
        await toggle(names.lower)
      }
      if (names.upper) {
        await toggle(names.upper)
        await record('last row from the right toggle')
        await toggle(names.upper)
      }
      return states
    }
    const dashboard = await statesOf(DOCK, { lead: 'Filter', trail: 'Choose play order' })

    const enter = () => hold('button[aria-label="User guide"]', '.quest-dock')
    await enter()
    const confirm = page.getByLabel('Confirm choice')
    await confirm.tap()
    const quest = await statesOf('.quest-dock', { lead: 'Armor', trail: 'Tier', lower: 'Stats', upper: 'Auto play limit' })
    // The one difference: ThockQuest's play fills previous's, play's and next's places.
    for (const [state, theirs] of Object.entries(dashboard)) {
      const own = quest[state]!
      const steps = theirs.filter((box) => !own.includes(box)).map((box) => box.split(' ').map(Number)).sort((a, b) => a[0]! - b[0]!)
      const play = own.filter((box) => !theirs.includes(box)).map((box) => box.split(' ').map(Number))
      expect({ state, steps: steps.length, play: play.length }).toEqual({ state, steps: 3, play: 1 })
      const [x, y, w, h] = play[0]!
      const [previous, , next] = steps
      expect([x, y, h]).toEqual([previous![0], previous![1], previous![3]])
      expect(Math.abs(x! + w! - next![0]! - next![2]!)).toBeLessThanOrEqual(1)
    }

    // Drag away from the left corner to step through the choices, back to
    // return to the first; lifting takes nothing, a tap takes the one shown.
    const options = page.locator('.quest-choices button')
    const chosen = () => options.evaluateAll((all) => all.findIndex((one) => one.classList.contains('is-active')))
    const names = await options.allTextContents()
    expect(names.length).toBeGreaterThan(3)
    const corner = page.locator('.quest-dock button[aria-label^="Choose"]')
    const from = (await corner.boundingBox())!
    const x = from.x + from.width / 2
    const y = from.y + from.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    const seen: number[] = []
    for (const distance of [20, 26, 41, 56, 40, 0]) {
      await page.mouse.move(x, y - distance)
      seen.push(await chosen())
    }
    expect(seen).toEqual([0, 1, 2, 3, 2, 0])
    await page.mouse.move(x, y - 26)
    await page.mouse.up()
    expect(await options.allTextContents()).toEqual(names)
    // The choices are the last thing on the page, and in view.
    const pane = (await page.locator('.sidebar-content:has(.quest-content)').boundingBox())!
    const last = (await options.last().boundingBox())!
    expect(last.y + last.height).toBeLessThanOrEqual(pane.y + pane.height)
    expect(pane.y + pane.height - last.y - last.height).toBeLessThan(40)
    await corner.tap()
    expect(await options.allTextContents()).not.toEqual(names)

    // Leaving gives the dashboard back; the game comes back where it was.
    const choices = page.locator('.quest-choices button')
    const offered = await choices.allTextContents()
    expect(offered.length).toBeGreaterThan(0)
    await page.getByLabel('Leave ThockQuest').tap()
    await page.locator('button[aria-label="User guide"]').waitFor()
    await page.reload()
    await enter()
    await page.getByRole('button', { name: 'Continue previous adventure' }).tap()
    await confirm.tap()
    expect(await choices.allTextContents()).toEqual(offered)
  }, 120_000)

  it('phone: ThockQuest starts afresh on a save it cannot read, marks the run on the scrollbar, and auto play ends with the finger', async () => {
    const page = await open(await serve('soundscapes', 'development'), { width: 360, height: 740 }, true)
    const KEY = 'thockdown:mobile-thockquest'
    await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ version: -1 })), KEY)
    await page.locator('button[aria-label="User guide"]').hover()
    await page.mouse.down()
    const confirm = page.getByLabel('Confirm choice')
    await confirm.waitFor()
    await page.mouse.up()
    const thumb = page.locator('.quest-track .thockdown-scroll-thumb')
    expect(await page.locator('.quest-track-stop').count()).toBe(12)
    expect(await thumb.count()).toBe(0)

    const stage = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).director.stack.at(-1).stageId as string, KEY)
    for (let press = 0; press < 40 && await stage() !== 'encounterSelect'; press++) await confirm.tap()
    expect(await stage()).toBe('encounterSelect')
    // The thumb lies under the first encounter's icon: the third stop from the bottom, the boss being at the top.
    const stops = page.locator('.quest-track-stop')
    expect((await stops.last().boundingBox())!.y).toBeLessThan((await stops.first().boundingBox())!.y)
    const stop = (await stops.nth(2).boundingBox())!
    const mark = (await thumb.boundingBox())!
    expect(Math.abs(mark.y - stop.y)).toBeLessThan(1)
    expect(Math.abs(mark.height - stop.height)).toBeLessThan(1)

    // While the limit lets nothing play on, a hold of play shows the limits instead.
    await confirm.hover()
    await page.mouse.down()
    await page.locator('.quest-dock button[aria-label="Auto play: nothing"]').waitFor()
    await page.mouse.up()
    await page.locator('.quest-dock button[aria-label="Auto play: choices until the end of the level"]').tap()
    const saved = () => page.evaluate((key) => localStorage.getItem(key), KEY)
    const before = await saved()
    await confirm.hover()
    await page.mouse.down()
    await expect.poll(saved, PAGE_ANSWERS).not.toBe(before)
    const first = await saved()
    // It plays on by itself while held.
    await expect.poll(saved, PAGE_ANSWERS).not.toBe(first)
    await page.mouse.up()
    await expect.poll(() => confirm.getAttribute('aria-pressed'), PAGE_ANSWERS).toBe('false')
    const released = await saved()
    await page.waitForTimeout(1000)
    expect(await saved()).toBe(released)
  }, 120_000)

  it('phone: the song list comes back as it was left, its top included', async () => {
    const page = await open(await serve('soundscapes', 'development'), { width: 412, height: 915 }, true)
    await page.evaluate(`(async () => {
      const load = name => import(performance.getEntriesByType('resource').find(entry => entry.name.includes('/' + name + '.ts')).name)
      const [library, player] = [await load('musicLibraryReads'), await load('nowPlaying')]
      const songs = Array.from({ length: 60 }, (_, i) => ({
        id: i + 1, title: 'Test ' + (i + 1), filePath: 'content://local/test/' + i + '.mp3', artist: 'Test', album: 'Album',
        durationSec: 55, setIds: [1], due: i, likes: 0,
      }))
      library.setMusicLibraryReads({ getPlaylist: async () => songs, getPool: async () => songs })
      const now = player.readNowPlaying()
      player.publishNowPlaying({ ...now, musicSets: [{ slot: 1, name: 'Test', icon: null }], pool: { active: [1], counts: { 1: 60 }, filter: { query: '', enabled: false }, playMode: 'mix', playOrder: 'artist', tags: [], narrowing: null } })
    })()`)
    const first = page.locator('.pool-list-slot').first()
    await first.waitFor()
    // The first card's distance from the page's top edge: the page's padding shows above it.
    const above = () => page.locator('.pool-list-list').evaluate((list) => {
      let scroller = list.parentElement!
      while (scroller.scrollHeight <= scroller.clientHeight || getComputedStyle(scroller).overflowY === 'visible') scroller = scroller.parentElement!
      return Math.round(list.getBoundingClientRect().top - scroller.getBoundingClientRect().top)
    })
    const opened = await above()
    expect(opened).toBeGreaterThan(0)
    const section = (name: string) => page.locator(`.sidebar-section-row button[aria-label="${name}"]`).click()
    await section('Soundscapes')
    await page.locator('.pool-list-list').waitFor({ state: 'detached' })
    await section('Dashboard')
    await first.waitFor()
    await expect.poll(above, PAGE_ANSWERS).toBe(opened)
  }, 120_000)

  it('phone: the context bar', async () => {
    const page = await open(await serve('soundscapes', 'development'), { width: 412, height: 915 }, true)
    // On top of the soundstages' dock, opened by what holding their button does.
    await page.locator('.soundkeeper-dashboard-dock button[aria-label^="Soundstage "]').click({ button: 'right' })
    await page.locator('.soundkeeper-info-text').waitFor()
    await expectSound(page, 'phone context bar')
  }, 120_000)
})
