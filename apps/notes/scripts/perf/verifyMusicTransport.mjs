/**
 * The desktop's music transport, played for real: AudioControls and
 * MusicPlayerService in Chromium over a library held in memory
 * (musicTransport/page.tsx). Covers what play, next, previous, a missing file,
 * a restored position and a scheduled run do to the song that is heard.
 *
 *   node apps/notes/scripts/perf/verifyMusicTransport.mjs [part of a case's name]
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { build } from 'vite'

const page = path.join(path.dirname(fileURLToPath(import.meta.url)), 'musicTransport')
const root = path.resolve(page, '../../../../..')
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'music-transport-'))
await build({
  configFile: false, root: page, logLevel: 'error',
  resolve: { alias: [{ find: /^@thockdown\/([^/]+)/, replacement: `${root}/packages/$1` }] },
  build: { outDir: out, emptyOutDir: true, minify: false },
})

const cases = []
const test = (name, setup, run) => cases.push({ name, setup, run })
const CASES_AT_ONCE = 4

const twoSets = `[song(1,[1]), song(2,[1]), song(3,[2]), song(4,[2])]`
test('next plays the next song', `{ slots: [1], songs: [song(1,[1]), song(2,[1])] }`, async ({ act, expect }) => {
  await act('music().startMusic()')
  await act('music().jumpSong(1)', 500)
  await expect('the second song is heard', { song: 2, playing: true, sounding: 1 })
})
test('a run ending leaves silence', `{ slots: [1], songs: ${twoSets} }`, async ({ act, expect }) => {
  await act(`controls.setRun({ id: 'a', setId: 2 })`, 500)
  await expect('the run plays its own set', { song: 3, playing: true, sounding: 1 })
  await act('controls.setRun(null)', 800)
  await expect('nothing starts once it is over', { playing: false, sounding: 0 })
})
test('a run starting over a cued song', `{ slots: [1], restore: { id: 1, positionSec: 50 }, songs: ${twoSets} }`, async ({ act, expect }) => {
  await act(`controls.setRun({ id: 'a', setId: 2 })`, 900)
  await expect('plays the run\'s set, not the song cued', { song: 3, playing: true, sounding: 1 })
})
test('a run whose set is empty', `{ slots: [1], songs: ${twoSets} }`, async ({ act, expect }) => {
  await act(`controls.setRun({ id: 'a', setId: 7 })`, 600)
  await expect('is silent', { playing: false, sounding: 0 })
})
test('a run followed by one without music', `{ slots: [1], songs: ${twoSets} }`, async ({ act, expect }) => {
  await act(`controls.setRun({ id: 'a', setId: 2 })`, 500)
  await act(`controls.setRun({ id: 'b', setId: null })`, 800)
  await expect('takes the music out over the long fade', { playing: false, sounding: 1 })
  await act('controls.setRun(null)', 300)
  await expect('and the run\'s end cuts that fade short', { playing: false, sounding: 0 })
})
test('a pause during the long fade', `{ slots: [2], songs: ${twoSets} }`, async ({ act, expect }) => {
  await act(`controls.setRun({ id: 'a', setId: 2 })`, 500)
  await act(`controls.setRun({ id: 'b', setId: null })`, 500)
  await act('music().pauseMusic()', 300)
  await expect('silences the music at once', { playing: false, sounding: 0 })
})
test('a seek during the long fade', `{ slots: [2], songs: ${twoSets} }`, async ({ act, expect }) => {
  await act(`controls.setRun({ id: 'a', setId: 2 })`, 500)
  await act(`controls.setRun({ id: 'b', setId: null })`, 6000)
  const before = await act('seekFaded(60)', 500)
  await expect('does not bring the music back up', { playing: false, gain: (gain) => gain < before.gain })
})
test('a song ending during the long fade', `{ slots: [2], songs: ${twoSets} }`, async ({ act, expect }) => {
  await act(`controls.setRun({ id: 'a', setId: 2 })`, 500)
  await act(`controls.setRun({ id: 'b', setId: null })`, 300)
  await act('seek(599.7)', 0)
  await act('controls.setRun(null)', 900)
  await expect('starts no other', { song: 3, playing: false, sounding: 0 })
})
test('favourites on a drive that is not connected', `{ slots: [1], songs: [song(1,[1]), song(2,[1],'unreachable',10), song(3,[1],'unreachable-too',5), song(4,[1]), song(5,[1]), song(6,[1])] }`, async ({ act, expect }) => {
  await act('music().startMusic()')
  await act('music().jumpSong(1)', 1000)
  await expect('are passed over until a song plays', { song: 4, playing: true, sounding: 1, library: [1, 2, 3, 4, 5, 6] })
})
test('equal favourites on a drive that is not connected', `{ slots: [1], songs: [song(1,[1]), ...[2,3].map((id) => song(id,[1],'unreachable',10)), ...[4,5,6,7,8,9,10].map((id) => song(id,[1]))] }`, async ({ act, expect }) => {
  await act('music().startMusic()')
  await act('music().jumpSong(1)', 1000)
  await expect('do not keep the others from their turn', { song: 4, playing: true, sounding: 1 })
})
test('sets changed during a run', `{ slots: [1, 3], songs: [song(1,[1]), song(2,[3]), song(3,[2]), song(4,[2])] }`, async ({ act, expect }) => {
  await act(`controls.setRun({ id: 'a', setId: 2 })`, 500)
  await act(`music().selectSlot(1, 'toggle')`)
  await expect('are the listener\'s own, the run playing on', { song: 3, playing: true, slots: [3] })
  await act('music().purgeMusicSet(2)', 500)
  await expect('and purging the run\'s set leaves them alone', { playing: false, slots: [3] })
})
test('the music channel during a run', `{ slots: [1], channel: false, songs: ${twoSets} }`, async ({ act, expect }) => {
  await act(`controls.setRun({ id: 'a', setId: 2 })`, 500)
  await expect('switched off, does not silence the run', { song: 3, playing: true, sounding: 1, channel: false })
  await act('music().setMusicChannel(true)')
  await act('music().setMusicChannel(false)', 400)
  await expect('nor does switching it off then', { song: 3, playing: true, sounding: 1, channel: false })
})
test('the filter during a run', `{ slots: [1], songs: ${twoSets} }`, async ({ act, expect }) => {
  await act(`controls.setFilter({ query: 't1', enabled: true })`)
  await act(`controls.setRun({ id: 'a', setId: 2 })`, 500)
  await expect('does not narrow the run', { song: 3, playing: true, sounding: 1 })
})
test('a missing file reached while a song plays', `{ slots: [1], songs: [song(1,[1]), song(2,[1],'missing'), song(3,[1])] }`, async ({ act, expect }) => {
  await act('music().startMusic()')
  await act('music().jumpSong(1)', 700)
  await expect('is passed over and dropped', { song: 3, playing: true, sounding: 1, library: [1, 3] })
})
test('a missing file in folder order', `{ slots: [1], mode: 'folder', songs: [1,2,3,4,5,6].map((id) => song(id, [1], id === 5 ? 'missing' : 'song')) }`, async ({ act, expect }) => {
  await act('music().playFromPool(4)')
  await act('music().jumpSong(1)', 700)
  await expect('goes on to the song after it', { song: 6, playing: true, library: [1, 2, 3, 4, 6] })
})
test('a pool of missing files', `{ slots: [1], songs: [song(1,[1],'missing'), song(2,[1],'missing-too')] }`, async ({ act, expect }) => {
  await act('music().startMusic()', 700)
  await expect('ends in silence', { song: null, playing: false, sounding: 0, library: [] })
})
test('previous reaching a missing file', `{ slots: [1], songs: [song(1,[1]), song(2,[1])] }`, async ({ act, expect }) => {
  await act('music().startMusic()')
  await act('music().jumpSong(1)')
  await act('lose(1)')
  await act('music().jumpSong(-1)', 700)
  await expect('plays on with the song it interrupted', { song: 2, playing: true, sounding: 1, library: [2] })
})
test('next with no set active', `{ slots: [1], songs: [song(1,[1]), song(2,[1])] }`, async ({ act, expect }) => {
  await act('music().startMusic()')
  await act('controls.setSlots([])')
  await act('music().jumpSong(1)', 400)
  await expect('pauses with the song kept, from its start', { song: 1, playing: false, sounding: 0, 'saved.positionSec': 0 })
})
test('next in a pool of one', `{ slots: [1], songs: [song(1,[1])] }`, async ({ act, expect }) => {
  await act('music().startMusic()')
  await act('seek(300)')
  await act('music().jumpSong(1)', 500)
  await expect('starts the song again', { song: 1, playing: true, sounding: 1, at: (seconds) => seconds < 2 })
})
test('a restored position', `{ slots: [1], restore: { id: 1, positionSec: 192 }, songs: [song(1,[1]), song(2,[1])] }`, async ({ act, expect }) => {
  await expect('is kept while the song is only cued', { song: 1, 'saved.positionSec': 192 })
  await act('music().playFromPool(2)')
  await act('music().pauseMusic()')
  await act('music().startMusic()', 400)
  await expect('is not given to another song', { song: 2, playing: true, at: (seconds) => seconds < 5 })
})
test('a restored song played', `{ slots: [1], restore: { id: 1, positionSec: 192 }, songs: [song(1,[1]), song(2,[1])] }`, async ({ act, expect }) => {
  await act('music().startMusic()', 400)
  await expect('starts at its position', { song: 1, playing: true, at: (seconds) => seconds >= 192 && seconds < 195 })
})
test('no song yet', `{ slots: [1], songs: ${twoSets} }`, async ({ act, expect }) => {
  await expect('shows the top of the pool, without cueing it', { song: 1, playing: false, 'saved.songId': null })
  await act('controls.setSlots([2])')
  await expect('and the new top when the pool changes', { song: 3, playing: false })
  await act('music().startMusic()')
  await expect('which play starts', { song: 3, playing: true, sounding: 1 })
})
test('next with no song yet', `{ slots: [1], songs: [song(1,[1]), song(2,[1])] }`, async ({ act, expect }) => {
  await act('music().jumpSong(1)', 500)
  await expect('goes on from the top shown', { song: 2, playing: true, sounding: 1 })
})
test('a paused song the pool no longer holds', `{ slots: [1], restore: { id: 1, positionSec: 50 }, songs: ${twoSets} }`, async ({ act, expect }) => {
  await act('watchSongs()')
  await act('controls.setSlots([2])')
  await expect('gives its place to the top of the pool, with no moment of no song', { song: 3, playing: false, shown: [3] })
})
test('a saved song that is gone', `{ slots: [1], restore: { id: 9, positionSec: 50 }, songs: ${twoSets} }`, async ({ expect }) => {
  await expect('leaves the top of the pool', { song: 1, playing: false })
})
test('a saved song', `{ slots: [1], restore: { id: 2, positionSec: 50 }, songs: ${twoSets} }`, async ({ expect }) => {
  await expect('is the first song shown', { song: 2, shown: [2] })
})
test('an empty pool', `{ slots: [], songs: ${twoSets} }`, async ({ expect }) => {
  await expect('has no song to show', { song: null })
})

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] })
let failed = 0

async function play({ name, setup, run }) {
  const lines = []
  const check = (pass, text) => { if (!pass) failed += 1; lines.push(`  ${pass ? 'PASS' : 'FAIL'}  ${text}`) }
  const tab = await browser.newPage()
  tab.on('pageerror', (error) => check(false, `page error: ${error.message}`))
  await tab.route('http://harness/**', (route) => {
    const file = path.join(out, new URL(route.request().url()).pathname.replace(/^\/$/, '/index.html'))
    if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: '' })
    return route.fulfill({ contentType: file.endsWith('.js') ? 'text/javascript' : 'text/html', body: fs.readFileSync(file) })
  })
  /** Does something, waits, and answers with how things stood before it. */
  const act = async (code, waitMs = 300) => {
    const before = await tab.evaluate(`{ const before = state(); void (${code}); before }`)
    await tab.waitForTimeout(waitMs)
    return before
  }
  const expect = async (text, wanted) => {
    const state = await tab.evaluate('state()')
    const wrong = Object.entries(wanted).filter(([key, value]) => {
      const got = key.split('.').reduce((at, part) => at[part], state)
      return typeof value === 'function' ? !value(got) : JSON.stringify(got) !== JSON.stringify(value)
    })
    check(wrong.length === 0, `${text}${wrong.length ? ` (${wrong.map(([key]) => key).join(', ')} wrong in ${JSON.stringify(state)})` : ''}`)
  }
  try {
    await tab.goto('http://harness/')
    await tab.waitForFunction('window.ready', null, { timeout: 10000 })
    await act(`start(${setup})`)
    await run({ act, expect })
  } catch (error) {
    check(false, error.message)
  }
  await tab.close()
  console.log([name, ...lines].join('\n'))
}

const waiting = cases.filter(({ name }) => name.includes(process.argv[2] ?? ''))
await Promise.all(Array.from({ length: CASES_AT_ONCE }, async () => {
  while (waiting.length > 0) await play(waiting.shift())
}))
await browser.close()
fs.rmSync(out, { recursive: true })
console.log(failed === 0 ? 'all good' : `${failed} FAILED`)
process.exit(failed === 0 ? 0 : 1)
