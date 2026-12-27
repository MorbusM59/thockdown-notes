import { createRequire } from 'node:module'
import { mkdtempSync, writeFileSync, readFileSync, readdirSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
// node zzwin.mjs <apps/notes folder> <dev server address or - for the built app> [Electron flags]
const APP = path.resolve(process.argv[2]), URL_ = process.argv[3] === '-' ? '' : process.argv[3], EXTRA = process.argv.slice(4)
const { _electron } = createRequire(path.join(APP, 'package.json'))('playwright')
const root = mkdtempSync(path.join(os.tmpdir(), 'zz-'))
// 12 s of kicks and snares
const R = 44100, N = R * 12, wav = Buffer.alloc(44 + N * 2)
wav.write('RIFF', 0); wav.writeUInt32LE(36 + N * 2, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(R, 24); wav.writeUInt32LE(R * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(N * 2, 40)
for (let i = 0; i < N; i++) { const t = i / R, b = Math.floor(t * 2), p = t * 2 % 1 / 2; wav.writeInt16LE(Math.round(20000 * (b % 2 ? Math.exp(-p * 30) * (Math.random() * 2 - 1) : Math.exp(-p * 18) * Math.sin(2 * Math.PI * (50 * p + 6 * (1 - Math.exp(-p * 30)))))), 44 + i * 2) }
const song = path.join(root, 'drums.wav'); writeFileSync(song, wav)
const open = async () => { const app = await _electron.launch({ args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', `--user-data-dir=${path.join(root, 'ud')}`, ...EXTRA, 'dist-electron/main.js'], cwd: APP, env: { ...process.env, THOCKDOWN_DATA_ROOT: root, VITE_DEV_SERVER_URL: URL_ } }); const page = await app.firstWindow(); page.on('pageerror', e => console.log('PAGEERROR', e.message)); await page.waitForTimeout(4000); return [app, page] }
let [app, page] = await open()
await page.evaluate(async ([c, s]) => {
  const n = await window.thockdownNotes.createNote({ initialText: c }); localStorage.zz = n.id; await window.thockdownAudioPlayer.addSongs(2, [s])
  for (const e of (await window.thockdownLoadouts.list()).entries) { const p = structuredClone(e.payload ?? e.loadout); p.editorTextColors.editorRenderText = 'rgba(60, 60, 60, 0.3)'; await window.thockdownLoadouts.edit(e.id, p) }
}, ['# Heading\n\n' + 'This is an ordinary line of text to look at while the music plays.\n\n'.repeat(60), song])
await page.waitForTimeout(1500); await app.close()
const find = d => readdirSync(d, { withFileTypes: true }).flatMap(e => e.name === 'ud' ? [] : e.isDirectory() ? find(path.join(d, e.name)) : e.name === 'app-state.json' ? [path.join(d, e.name)] : [])
const f = find(root)[0], st = JSON.parse(readFileSync(f, 'utf8')); st.menu.musicActiveSlots = [2]; writeFileSync(f, JSON.stringify(st))
;[app, page] = await open()
console.log('gpu', JSON.stringify(await app.evaluate(({ app }) => app.getGPUFeatureStatus())))
await page.locator(`.note-list-item[data-note-id="${await page.evaluate(() => localStorage.zz)}"]`).click(); await page.waitForTimeout(800)
for (let i = 0; i < 3 && !(await page.$('.is-active .editor-stage.is-preview-mode')); i++) { await page.locator('.is-active .cm-content').first().click().catch(() => {}); await page.keyboard.press('Escape'); await page.waitForTimeout(1000) }
// mean difference of the reader from full contrast, straight from the drawn window
const ink = () => app.evaluate(async ({ BrowserWindow }) => { const im = await BrowserWindow.getAllWindows()[0].webContents.capturePage(), { width: w, height: h } = im.getSize(), b = im.toBitmap(); const v = []; const W = Math.round(Math.sqrt(b.length / 4 * w / h)), H = b.length / 4 / W; for (let y = Math.floor(H * .3); y < H * .8; y += 1) for (let x = Math.floor(W * .3); x < W * .85; x += 1) v.push(b[(y * W + x) * 4 + 1]); v.sort((a, c) => a - c); const n = v.length / 60 | 0, m = a => a.reduce((s, c) => s + c, 0) / a.length; return [m(v.slice(0, n)).toFixed(1), m(v.slice(-n)).toFixed(1)].join('/') })
const set = (a, css) => page.evaluate(([a, css]) => { document.documentElement.toggleAttribute('data-beat-reader-text', a); document.querySelector('.is-active .reader-text-layer').style.cssText = css }, [a, css])
for (const mode of ['light', 'dark']) {
  if (mode === 'dark') { await page.keyboard.press('F3'); await page.waitForTimeout(1200) }
  for (const [name, a, css] of [['nothing', false, ''], ['variable step 0', true, '--beat-reader-text:url(#reader-text-lift-0)'], ['variable step 55', true, '--beat-reader-text:url(#reader-text-lift-55)'], ['inline step 55', false, 'filter:url(#reader-text-lift-55)'], ['opacity .3', false, 'opacity:.3']]) { await set(a, css); await page.waitForTimeout(500); console.log(mode, name.padEnd(17), 'darkest/lightest', await ink(), await page.evaluate(() => getComputedStyle(document.querySelector('.is-active .reader-text-layer')).filter)) }
  await set(true, '')
}
await page.reload(); await page.waitForTimeout(4000)
const sw = page.locator('[data-tooltip*="witch the music in"]').first(); if (await sw.count()) await sw.click()
await page.waitForTimeout(300); await page.locator('button:has(.fa-play)').first().click(); await page.waitForTimeout(5000)
for (let i = 0; i < 14; i++) { console.log('playing', await page.evaluate(() => [document.documentElement.hasAttribute('data-beat-reader-text'), document.documentElement.hasAttribute('data-beat-edge'), !!document.querySelector('.is-active .editor-stage.is-preview-mode'), getComputedStyle(document.querySelector('.is-active .reader-text-layer')).filter, getComputedStyle(document.querySelector('.is-active .editor-beat-edge') ?? document.body).opacity].join(' ')), await ink()); await page.waitForTimeout(41) }
await app.close()
