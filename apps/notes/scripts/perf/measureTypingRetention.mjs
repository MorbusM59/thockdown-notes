#!/usr/bin/env node
// How much memory does typing into a large note keep alive?
//
// Opens a 2MB note (dropped in as an external file, the one path the browser
// mock can hand a large document through) in edit mode and types in CYCLES:
// twenty characters 120ms apart, then a pause long enough for the save queue
// (350ms debounce) to save. So every cycle exercises both ways typing can
// retain the document -- per keystroke, and per save.
//
// The property is a FIXED POINT: once a couple of warm-up cycles have filled
// every bounded cache (the editor's previous text, the inline-state cache,
// the word-count baseline, the block-split cache...), further cycles must not
// grow the heap: nothing is retained per cycle.
//
// On a production build (`vite build --mode browser` + `vite preview`), so
// React's development-only fields (`_debugOwner` and friends) cannot hold
// anything. The heap is read through CDP after a forced GC:
// `performance.memory` is quantized unless Chromium runs with
// --enable-precise-memory-info, and read that way this script reported a
// flat heap through a 375MB leak.
//
// What it found: every keystroke kept about one full copy of the document
// alive for good (+267MB after 120 characters, linear). Every copy was held by
// a chain of stale render scopes -- memoized callbacks keep the scope they
// were created in, which holds the memoized callbacks current then, and so
// on -- and each scope held the text because the text was React state
// passed down as a string. See editorSection/useDisplayedNoteText.ts.
//
// What is judged is the growth of a TYPICAL cycle (the median), because that
// is what the defect does: one kept document copy per cycle, or per key. The
// heap also takes single steps of about one copy that never come again (30
// cycles measured: one, at the ninth, and flat after it), and comparing the
// first reading with the last alone could not tell such a step from a leak.
// The total is bounded too, so a copy kept every few cycles still fails.

import { chromium } from 'playwright'
import { existsSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { startPreviewServer, generateSyntheticDocument, waitForAppReady, installExternalFile, dropExternalFile, setViewByToggle } from './perfHarness.mjs'

function resolveChromiumExecutable() {
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH
  if (!root || !existsSync(root)) return undefined
  const dir = readdirSync(root).find((n) => n.startsWith('chromium-') && !n.includes('headless'))
  if (!dir) return undefined
  for (const rel of [['chrome-win', 'chrome.exe'], ['chrome-linux', 'chrome'], ['chrome-mac', 'Chromium.app', 'Contents', 'MacOS', 'Chromium']]) {
    const candidate = path.join(root, dir, ...rel)
    if (existsSync(candidate)) return candidate
  }
  return undefined
}

const port = Number(process.env.PORT || 5195)
const DOC_CHARS = Number(process.env.DOC_CHARS || 2_000_000)
const KEYS_PER_CYCLE = 20
const WARMUP_CYCLES = 2
const MEASURED_CYCLES = 8
/** Growth of the median cycle, in document copies. */
const MAX_COPIES_PER_CYCLE = 1 / 8
/** Growth over all measured cycles, in document copies. */
const MAX_RETAINED_COPIES = 2

const doc = generateSyntheticDocument(DOC_CHARS)
const server = await startPreviewServer(port)
const browser = await chromium.launch({ executablePath: resolveChromiumExecutable(), args: ['--js-flags=--expose-gc'] })
let failed = false
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } })
  await installExternalFile(page, doc)
  await page.goto(`http://localhost:${port}/`)
  await waitForAppReady(page)
  const cdp = await page.context().newCDPSession(page)
  const heapMb = async () => {
    await cdp.send('HeapProfiler.collectGarbage')
    // CDP rather than performance.memory, which Chromium quantizes into
    // coarse buckets unless launched with --enable-precise-memory-info --
    // read that way, this script reported a flat heap through a 375MB leak.
    return (await cdp.send('Runtime.getHeapUsage')).usedSize / 1e6
  }
  // Edit mode BEFORE the drop, so the note opens straight into the editor --
  // switching afterwards measured a flat heap and missed the retention.
  await setViewByToggle(page, 'edit')
  await dropExternalFile(page)
  await page.waitForTimeout(3000)
  await page.click('.cm-content')
  await page.keyboard.press('Control+End')
  const docMb = DOC_CHARS / 1e6
  const cycle = async () => {
    for (let k = 0; k < KEYS_PER_CYCLE; k += 1) { await page.keyboard.type('x'); await page.waitForTimeout(120) }
    await page.waitForTimeout(1500)
    return heapMb()
  }

  console.log(`      after open: ${(await heapMb()).toFixed(1)}MB`)
  for (let n = 1; n <= WARMUP_CYCLES; n += 1) console.log(`      warm-up ${n}: ${(await cycle()).toFixed(1)}MB`)
  const base = await heapMb()
  let end = base
  const growths = []
  for (let n = 1; n <= MEASURED_CYCLES; n += 1) {
    const before = end
    end = await cycle()
    growths.push(end - before)
    console.log(`      cycle ${n}: ${end.toFixed(1)}MB`)
  }

  // A pass is only evidence if the keystrokes reached the document.
  const expected = (WARMUP_CYCLES + MEASURED_CYCLES) * KEYS_PER_CYCLE
  const typedCount = await page.evaluate(() => (document.querySelector('.cm-content')?.textContent ?? '').match(/x+$/)?.[0].length ?? 0)
  if (typedCount < expected) {
    console.log(`FAIL  only ${typedCount} of ${expected} keystrokes reached the document; the measurement is void`)
    failed = true
  }
  const copies = (end - base) / docMb
  const sorted = [...growths].sort((a, b) => a - b)
  const middle = sorted.length / 2
  const medianCopies = (sorted[Math.floor(middle)] + sorted[Math.ceil(middle) - 1]) / 2 / docMb
  failed = failed || medianCopies > MAX_COPIES_PER_CYCLE || copies > MAX_RETAINED_COPIES
  console.log(`${failed ? 'FAIL' : 'PASS'}  a typical cycle of ${KEYS_PER_CYCLE} keystrokes and a save retained ${medianCopies.toFixed(3)} document copies (limit ${MAX_COPIES_PER_CYCLE}), ${MEASURED_CYCLES} cycles ${(end - base).toFixed(1)}MB, ${copies.toFixed(1)} copies (limit ${MAX_RETAINED_COPIES})`)
} finally {
  await browser.close()
  await server.stop()
}
process.exit(failed ? 1 : 0)
