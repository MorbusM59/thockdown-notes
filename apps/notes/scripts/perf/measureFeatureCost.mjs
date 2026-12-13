#!/usr/bin/env node
// Ranks what each optional visual feature costs per frame, in the real
// Electron app, by switching it off and measuring the difference.
//
//   xvfb-run -a -s "-screen 0 1920x1080x24" node scripts/perf/measureFeatureCost.mjs [flags]
//
// Flags:
//   --skip-build        reuse dist/dist-electron
//   --throttle=N        CPU throttle on the renderer's main thread (default 4)
//   --gpu=off           launch with --disable-gpu (software compositing)
//   --dark              press F3 first (the dark layouts)
//   --layout=N          press F4 N times before measuring (a heavier factory layout)
//   --scenarios=a,b     subset of: idle, type, mouse, scrollEdit, scrollRead, visualizer
//   --variants=a,b      subset of the variant ids below
//   --seconds=N         length of each measured window (default 4)
//   --json=path         also write the raw result
//   --base=a,b          state variants applied to EVERY run (to measure what is
//                       left once e.g. the custom cursor is off)
//
// HOW A FEATURE IS SWITCHED OFF. Two kinds, and the report says which:
//   - `state`: a real setting written to app-state.json before launch
//     (features.customCursor, typingTrail.effectPercent). What it saves is
//     exactly what the toggle would save, JavaScript included.
//   - `css`: a stylesheet hiding the layer or removing the property. This
//     removes the PAINT/COMPOSITE cost only; any JavaScript still driving the
//     hidden element keeps running, so a css row is a lower bound.
//
// WHAT IS MEASURED, per window: the frame interval as the page sees it
// (requestAnimationFrame; mean fps, p95, frames over 1.5x the median), and the
// busy time per second of each thread group, from the top-level tasks of a
// CDP trace: the renderer's main thread (script, style, layout, paint record),
// its compositor and raster threads, and the GPU process (where blending,
// filters and masks are drawn -- on xvfb that is SwiftShader, i.e. a CPU
// standing in for a weak GPU, which is the case this is for).
// The throttle slows the renderer's main thread only; GPU-side cost shows in
// the gpu column and is not throttled.

import { _electron } from 'playwright'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync, readFileSync, cpSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { APP_ROOT, generateSyntheticDocument } from './perfHarness.mjs'

const VARIANTS = {
  all: { kind: 'baseline', label: 'everything on' },
  noCursor: { kind: 'state', label: 'custom cursor off', state: (m) => { m.features = { ...(m.features ?? {}), customCursor: false } } },
  trail: { kind: 'state', label: 'typing trail ON (100%)', state: (m) => { m.typingTrail = { ...(m.typingTrail ?? {}), effectPercent: 100 } } },
  noGlaze: { kind: 'css', label: 'glaze off (glare, flair, gloom, sheen)', css: '[class*="glaze"]{display:none!important}' },
  noSceneFilter: { kind: 'css', label: 'scene colour filter and blend overlays off', css: '.app-saturate-wrapper,.app-saturate-wrapper *{filter:none!important} .theme-blend-overlay{display:none!important}' },
  noGrading: { kind: 'state', label: 'color grading off (invert and tint stay, as blends)', state: (m) => { m.features = { ...(m.features ?? {}), colorGrading: false } } },
  noBlendOverlays: { kind: 'css', label: 'invert and colorize blend overlays off', css: '.theme-blend-overlay{display:none!important}' },
  noTexture: { kind: 'css', label: 'textures off', css: '[class*="texture"]{background-image:none!important} canvas[class*="texture"]{display:none!important}' },
  noShadows: { kind: 'css', label: 'shadows/drop-shadows off', css: '*{box-shadow:none!important;text-shadow:none!important} *:not(.app-saturate-wrapper){filter:none!important}' },
  noMasks: { kind: 'css', label: 'mask fades off', css: '*{mask-image:none!important;-webkit-mask-image:none!important}' },
  noBlend: { kind: 'css', label: 'blend modes off', css: '*{mix-blend-mode:normal!important}' },
  noAnim: { kind: 'css', label: 'CSS animations/transitions off (caret blink, pulses)', css: '*,*::before,*::after{animation:none!important;transition:none!important}' },
  noBeatWash: { kind: 'css', label: 'grid beat layers off', css: '[class*="editor-beat"]{display:none!important}' },
  noVisGrid: { kind: 'css', label: 'visualizer wave/pulse canvas off', css: '[class*="grid-wave"],[class*="GridWave"],canvas[class*="wave"]{display:none!important}' },
  noVisSolid: { kind: 'css', label: 'visualizer solid off', css: 'canvas.empty-state-solid{display:none!important}' },
}

function parseArgs(argv) {
  const a = { dark: false, skipBuild: false, throttle: 4, gpu: 'on', layout: 0, seconds: 4, json: null, scenarios: ['idle', 'type', 'mouse', 'scrollEdit', 'scrollRead'], variants: Object.keys(VARIANTS) }
  for (const raw of argv) {
    const [k, v] = raw.replace(/^--/, '').split('=')
    if (k === 'skip-build') a.skipBuild = true
    else if (k === 'dark') a.dark = true
    else if (k === 'throttle') a.throttle = Number(v)
    else if (k === 'gpu') a.gpu = v
    else if (k === 'layout') a.layout = Number(v)
    else if (k === 'seconds') a.seconds = Number(v)
    else if (k === 'json') a.json = v
    else if (k === 'scenarios') a.scenarios = v.split(',')
    else if (k === 'variants') a.variants = v.split(',')
    else if (k === 'base') a.base = v.split(',')
    else throw new Error(`unknown flag ${raw}`)
  }
  return a
}

const THREAD_GROUPS = [
  ['main', /^CrRendererMain$/],
  ['compositor', /^Compositor$/],
  ['raster', /^CompositorTileWorker/],
  ['gpu', /^(CrGpuMain|VizCompositorThread|GpuMemoryThread)$/],
  ['browser', /^CrBrowserMain$/],
]

async function launch(dataDir, args) {
  const flags = ['--no-sandbox']
  if (args.gpu === 'off') flags.push('--disable-gpu')
  const app = await _electron.launch({ args: [...flags, 'dist-electron/main.js'], cwd: APP_ROOT, env: { ...process.env, THOCKDOWN_DATA_ROOT: dataDir } })
  const page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  // The custom cursor is off on Linux (platform.ts's IS_LINUX_DESKTOP: a
  // Wayland drag region swallows its pointer events). The harness measures
  // what a Windows reader runs, so the page is told it is on Windows.
  await app.context().addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'userAgent', { get: () => 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Electron Safari/537.36' })
  })
  await page.reload()
  await page.waitForLoadState('domcontentloaded')
  const deadline = Date.now() + 30000
  for (;;) {
    try { await page.evaluate(() => window.thockdownNotes.listNotes()); break } catch (e) { if (Date.now() > deadline) throw e; await page.waitForTimeout(200) }
  }
  await page.waitForSelector('.editor-shell', { timeout: 30000 })
  return { app, page }
}

/** First launch: seed a long note, pick the layout, let the app persist it all, quit. */
async function prepareDataDir(args) {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'thockdown-feature-cost-'))
  writeFileSync(path.join(dataDir, 'window-state.json'), JSON.stringify({ x: 0, y: 0, width: 1920, height: 1080, isMaximized: false }))
  const { app, page } = await launch(dataDir, args)
  await page.evaluate(async (text) => {
    const note = await window.thockdownNotes.createNote({ initialText: text })
    await window.thockdownSections.setActiveNote('default', note.id)
  }, generateSyntheticDocument(200_000))
  await page.reload()
  await page.waitForSelector('.editor-shell')
  await page.waitForTimeout(1500)
  await page.mouse.click(960, 500)
  if (args.dark) { await page.keyboard.press('F3'); await page.waitForTimeout(800) }
  for (let i = 0; i < args.layout; i++) { await page.keyboard.press('F4'); await page.waitForTimeout(400) }
  await page.waitForTimeout(1500)
  await app.close()
  return dataDir
}

function patchState(dir, fn) {
  const file = path.join(dir, 'app-state.json')
  const state = JSON.parse(readFileSync(file, 'utf8'))
  fn(state.menu)
  writeFileSync(file, JSON.stringify(state))
}

async function setPaneMode(page, mode) {
  const wantEdit = mode === 'edit'
  const editable = page.locator('.editor-text[contenteditable="true"]').first()
  const visible = await editable.isVisible().catch(() => false)
  if (visible !== wantEdit) { await page.keyboard.press('Escape'); await page.waitForTimeout(800) }
}

const SCENARIOS = {
  idle: { setup: async (page) => { await setPaneMode(page, 'edit'); await page.mouse.move(1700, 900) }, drive: async (page, ms) => { await page.waitForTimeout(ms) } },
  type: {
    setup: async (page) => { await setPaneMode(page, 'edit') },
    drive: async (page, ms) => {
      const end = Date.now() + ms
      let i = 0
      while (Date.now() < end) { await page.keyboard.type(i % 7 === 6 ? ' ' : 'abcdef'[i % 6]); i++; await page.waitForTimeout(60) }
    },
  },
  mouse: {
    setup: async (page) => { await setPaneMode(page, 'edit') },
    drive: async (page, ms) => {
      const end = Date.now() + ms
      let t = 0
      while (Date.now() < end) { t += 0.05; await page.mouse.move(960 + 500 * Math.cos(t), 540 + 300 * Math.sin(t * 1.3)); await page.waitForTimeout(16) }
    },
  },
  scrollEdit: {
    setup: async (page) => { await setPaneMode(page, 'edit'); await page.mouse.move(960, 540) },
    drive: async (page, ms) => { const end = Date.now() + ms; let d = 120; let n = 0; while (Date.now() < end) { await page.mouse.wheel(0, d); if (++n % 25 === 0) d = -d; await page.waitForTimeout(50) } },
  },
  scrollRead: {
    setup: async (page) => { await setPaneMode(page, 'read'); await page.mouse.move(960, 540) },
    drive: async (page, ms) => { const end = Date.now() + ms; let d = 120; let n = 0; while (Date.now() < end) { await page.mouse.wheel(0, d); if (++n % 25 === 0) d = -d; await page.waitForTimeout(50) } },
  },
  visualizer: {
    setup: async (page) => { await setPaneMode(page, 'edit'); await page.keyboard.press('F5'); await page.waitForTimeout(2500); await page.mouse.move(1700, 900) },
    drive: async (page, ms) => { await page.waitForTimeout(ms) },
    teardown: async (page) => { await page.keyboard.press('F5'); await page.waitForTimeout(1000) },
  },
}

async function measureWindow(page, client, drive, ms) {
  const events = []
  const onData = (p) => { events.push(...(p.value ?? [])) }
  client.on('Tracing.dataCollected', onData)
  await client.send('Tracing.start', { categories: 'toplevel,__metadata', transferMode: 'ReportEvents' })
  await page.evaluate(() => {
    const w = window
    w.__frames = []
    w.__frameRun = true
    let last = performance.now()
    const tick = (t) => { w.__frames.push(t - last); last = t; if (w.__frameRun) requestAnimationFrame(tick) }
    requestAnimationFrame(tick)
  })
  const t0 = Date.now()
  await drive(page, ms)
  const elapsed = (Date.now() - t0) / 1000
  const frames = await page.evaluate(() => { window.__frameRun = false; return window.__frames.slice(1) })
  await new Promise((resolve) => { client.once('Tracing.tracingComplete', resolve); client.send('Tracing.end') })
  client.off('Tracing.dataCollected', onData)

  const names = new Map()
  for (const ev of events) if (ev.ph === 'M' && ev.name === 'thread_name') names.set(`${ev.pid}:${ev.tid}`, ev.args.name)
  const busy = Object.fromEntries(THREAD_GROUPS.map(([g]) => [g, 0]))
  for (const ev of events) {
    if (ev.ph !== 'X' || typeof ev.dur !== 'number') continue
    if (!String(ev.cat).includes('toplevel')) continue
    const name = names.get(`${ev.pid}:${ev.tid}`) ?? ''
    const group = THREAD_GROUPS.find(([, re]) => re.test(name))
    if (group) busy[group[0]] += ev.dur / 1000
  }
  for (const g of Object.keys(busy)) busy[g] = busy[g] / elapsed // ms busy per second
  const sorted = [...frames].sort((a, b) => a - b)
  const median = sorted[Math.floor(sorted.length / 2)] ?? 0
  return {
    fps: frames.length / elapsed,
    p95: sorted[Math.floor(sorted.length * 0.95)] ?? 0,
    long: frames.filter((f) => f > median * 1.5).length,
    busy,
  }
}

async function runConfig(baseDir, args, stateVariant, cssVariants) {
  const dir = mkdtempSync(path.join(tmpdir(), 'thockdown-feature-cost-run-'))
  cpSync(baseDir, dir, { recursive: true })
  for (const b of args.base ?? []) patchState(dir, VARIANTS[b].state)
  if (stateVariant) patchState(dir, VARIANTS[stateVariant].state)
  const { app, page } = await launch(dir, args)
  const results = []
  try {
    await page.waitForTimeout(2500)
    await page.mouse.click(1100, 500)
    const client = await page.context().newCDPSession(page)
    await client.send('Emulation.setCPUThrottlingRate', { rate: args.throttle })
    console.error('[cost] scene:', await page.evaluate(() => JSON.stringify({
      glaze: document.querySelectorAll('[class*="glaze"]').length,
      canvases: [...document.querySelectorAll('canvas')].filter((c) => c.offsetWidth > 0).map((c) => c.className),
      filter: getComputedStyle(document.querySelector('.app-saturate-wrapper') ?? document.body).filter,
      linux: /Linux/.test(navigator.userAgent),
    })))
    for (const scenarioId of args.scenarios) {
      const scenario = SCENARIOS[scenarioId]
      await scenario.setup(page)
      for (const variantId of [...cssVariants, ...cssVariants]) {
        const css = VARIANTS[variantId].css
        const handle = css ? await page.addStyleTag({ content: css }) : null
        await page.waitForTimeout(600)
        const m = await measureWindow(page, client, scenario.drive, args.seconds * 1000)
        results.push({ scenario: scenarioId, variant: variantId, ...m })
        if (handle) await handle.evaluate((el) => el.remove())
        console.error(`[cost] ${scenarioId.padEnd(10)} ${variantId.padEnd(14)} fps=${m.fps.toFixed(1)} p95=${m.p95.toFixed(1)} long=${m.long} ${Object.entries(m.busy).map(([g, v]) => `${g}=${v.toFixed(0)}`).join(' ')}`)
      }
      if (scenario.teardown) await scenario.teardown(page)
    }
  } finally {
    await app.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  }
  return results
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (!args.skipBuild) {
    const r = spawnSync('npx', ['vite', 'build'], { cwd: APP_ROOT, stdio: 'inherit' })
    if (r.status !== 0) throw new Error('vite build failed')
  } else if (!existsSync(path.join(APP_ROOT, 'dist-electron', 'main.js'))) throw new Error('no build')

  const baseDir = await prepareDataDir(args)
  const chosen = args.variants.filter((v) => VARIANTS[v])
  const cssVariants = ['all', ...chosen.filter((v) => VARIANTS[v].kind === 'css')]
  const results = []
  results.push(...await runConfig(baseDir, args, null, cssVariants))
  for (const v of chosen.filter((v) => VARIANTS[v].kind === 'state')) {
    results.push(...(await runConfig(baseDir, args, v, ['all'])).map((r) => ({ ...r, variant: v })))
  }
  rmSync(baseDir, { recursive: true, force: true })

  // Two windows per variant (interleaved, so drift hits both): average them.
  const merged = []
  for (const r of results) {
    const m = merged.find((x) => x.scenario === r.scenario && x.variant === r.variant)
    if (!m) { merged.push({ ...r, busy: { ...r.busy }, n: 1 }); continue }
    m.fps += r.fps; m.p95 += r.p95; m.long += r.long; m.n++
    for (const g of Object.keys(m.busy)) m.busy[g] += r.busy[g]
  }
  for (const m of merged) { m.fps /= m.n; m.p95 /= m.n; m.long /= m.n; for (const g of Object.keys(m.busy)) m.busy[g] /= m.n }
  results.length = 0
  results.push(...merged)
  // Report: per scenario, each variant against the baseline.
  const lines = []
  for (const s of args.scenarios) {
    const base = results.find((r) => r.scenario === s && r.variant === 'all')
    if (!base) continue
    lines.push(`\n## ${s}  (baseline fps ${base.fps.toFixed(1)}, p95 ${base.p95.toFixed(1)}ms, main ${base.busy.main.toFixed(0)} gpu ${base.busy.gpu.toFixed(0)} raster ${base.busy.raster.toFixed(0)} ms/s)`)
    for (const r of results.filter((r) => r.scenario === s && r.variant !== 'all')) {
      const d = (g) => (base.busy[g] - r.busy[g]).toFixed(0).padStart(5)
      lines.push(`${VARIANTS[r.variant].label.padEnd(52)} fps ${r.fps.toFixed(1).padStart(5)}  p95 ${r.p95.toFixed(1).padStart(5)}  saves main ${d('main')} comp ${d('compositor')} raster ${d('raster')} gpu ${d('gpu')} ms/s`)
    }
  }
  console.log(`throttle=${args.throttle}x gpu=${args.gpu} layout=${args.dark ? 'dark' : 'light'}+${args.layout} base=${(args.base ?? []).join('+') || 'none'}${lines.join('\n')}`)
  if (args.json) writeFileSync(args.json, JSON.stringify({ args, results }, null, 2))
  process.exit(0)
}

main().catch((err) => { console.error(err); process.exit(1) })
