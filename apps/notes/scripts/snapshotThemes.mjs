/**
 * Records what every factory visual preset (5 light, 5 dark) puts on screen:
 * the inline style of <html>, .app-root, .app-saturate-wrapper and .app-shell,
 * the shell's classes, which glaze layers are mounted, and the blend overlays.
 *
 * For refactors of the theme pipeline (packages/look/loadoutTheme.ts): take a
 * snapshot before, one after, and compare them parsed (property order in a
 * style attribute is not meaningful). Texture image URLs are blob URLs minted
 * per load and always differ; everything else must match.
 *
 *   node scripts/snapshotThemes.mjs out.json
 */
import { chromium } from 'playwright'
import fs from 'node:fs'
import { startDevServer, waitForAppReady } from './perf/perfHarness.mjs'

const outPath = process.argv[2]
if (!outPath) { console.error('usage: node scripts/snapshotThemes.mjs <out.json>'); process.exit(2) }
const server = await startDevServer(5180)
const b = await chromium.launch()
const p = await b.newPage({ viewport: { width: 1400, height: 900 } })
const errs = []; p.on('pageerror', e => errs.push(String(e)))
await p.goto('http://localhost:5180/'); await waitForAppReady(p); await p.waitForTimeout(3000)
const out = {}
const snap = () => p.evaluate(() => {
  const s = (sel) => document.querySelector(sel)?.getAttribute('style') ?? null
  const overlays = [...document.querySelectorAll('.app-root > div > div[aria-hidden="true"], .app-saturate-wrapper ~ div')].map(e => e.getAttribute('style'))
  return {
    html: document.documentElement.getAttribute('style'),
    root: s('.app-root'), wrapper: s('.app-saturate-wrapper'), shell: s('.app-shell'),
    shellClass: document.querySelector('.app-shell')?.className,
    glaze: [...document.querySelectorAll('.glaze-overlay-layer')].map(e => e.className),
    fixedOverlays: [...document.querySelectorAll('div')].filter(e => e.style.position === 'fixed' && e.style.mixBlendMode).map(e => e.getAttribute('style')),
  }
})
/** A snapshot without the texture URLs, which differ on every load. */
const comparable = (shot) => JSON.stringify(shot).replace(/blob:[^"')]+/g, '')
// A layout is shown once its textures are drawn, so a press is over when what is shown has changed.
const pressAndWait = async (key) => {
  const before = comparable(await snap())
  await p.keyboard.press(key)
  const until = Date.now() + 10_000
  while (comparable(await snap()) === before) {
    if (Date.now() > until) throw new Error(`${key} changed nothing`)
    await p.waitForTimeout(100)
  }
  await p.waitForTimeout(300)
}
// F3 turns light and dark, F4 steps the mode's presets round, starting on the first.
for (const mode of ['light', 'dark']) {
  if (mode === 'dark') await pressAndWait('F3')
  for (let i = 0; i < 5; i++) {
    out[`${mode}-${i}`] = await snap()
    await pressAndWait('F4')
  }
}
fs.writeFileSync(outPath, JSON.stringify(out, null, 1))
const distinct = new Set(Object.values(out).map(comparable)).size
console.log(`${Object.keys(out).length} snapshots, ${distinct} of them different; errors ${errs.length}`, errs.slice(0, 2))
await b.close()
server.stop()
process.exit(distinct === 10 && errs.length === 0 ? 0 : 1)
