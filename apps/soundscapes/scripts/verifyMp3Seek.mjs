// verify: reads-temp
/**
 * Proves the mp3 JUMP (`packages/visualizer/sound/mp3Seek.ts`, `MusicDecodeStream`'s `jumpTo`) sample-exact:
 * each file is decoded once from its start and then from several positions, in Chromium (WebCodecs, the decoder
 * the apps use), and every sample of each window must EQUAL the same sample of the whole decode, at the same
 * sample index. A beat map is only as good as the timeline it reads, so the tolerance is zero.
 *
 *   node apps/soundscapes/scripts/verifyMp3Seek.mjs file.mp3 [more.mp3 ...]
 *   node apps/soundscapes/scripts/verifyMp3Seek.mjs --timing 600,1800,3000 long.mp3
 *
 * `--timing` skips the comparison (a whole decode of an hour-long mix is too large to hold) and reports only how
 * long each position took to its first chunk and what it read.
 *
 * Exits non-zero on any mismatch or any first sample stamped off a whole sample.
 */
import { createReadStream, mkdtempSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import { chromium } from 'playwright'

const here = dirname(fileURLToPath(import.meta.url))
const args = process.argv.slice(2)
const timingAt = args[0] === '--timing' ? args[1].split(',').map(Number) : null
const files = args.slice(timingAt ? 2 : 0).map((file) => resolve(file))
if (files.length === 0) throw new Error('usage: verifyMp3Seek.mjs [--timing s,s,...] file.mp3 ...')
const POSITIONS = timingAt ?? [0.5, 3.7, 20, 61.3, 95.77, 150.01]
const WINDOW_SEC = timingAt ? 1 : 8

const out = mkdtempSync(join(tmpdir(), 'mp3seek-'))
await build({
  configFile: false,
  logLevel: 'error',
  build: { outDir: out, emptyOutDir: true, lib: { entry: join(here, 'verifyMp3SeekPage.ts'), formats: ['es'], fileName: () => 'page.js' } },
})

const served = new Map(files.map((file, i) => [`/f${i}.mp3`, file]))
const server = createServer((request, response) => {
  if (request.url === '/') { response.end('<script type="module" src="/page.js"></script>'); return }
  const file = request.url === '/page.js' ? join(out, 'page.js') : served.get(request.url)
  if (!file) { response.statusCode = 404; response.end(); return }
  const size = statSync(file).size
  const range = /bytes=(\d+)-(\d*)/.exec(request.headers.range ?? '')
  const type = file.endsWith('.js') ? 'text/javascript' : 'audio/mpeg'
  if (!range) { response.writeHead(200, { 'Content-Type': type, 'Content-Length': size }); createReadStream(file).pipe(response); return }
  const start = Number(range[1])
  const end = Math.min(size - 1, range[2] ? Number(range[2]) : size - 1)
  if (start > end) { console.error(`asked ${request.headers.range} of ${size}`); response.writeHead(416, { 'Content-Range': `bytes */${size}` }); response.end(); return }
  response.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 })
  createReadStream(file, { start, end }).pipe(response)
})
await new Promise((done) => server.listen(0, done))
const base = `http://127.0.0.1:${server.address().port}`

const browser = await chromium.launch()
const page = await browser.newPage()
page.on('pageerror', (error) => console.error('page error:', error.message))
await page.goto(base)
await page.waitForFunction(() => 'verifyMp3Seek' in window)
let failed = false
for (const [path, file] of served) {
  const report = await page.evaluate(([url, positions, windowSec, timingOnly]) => window.verifyMp3Seek(url, positions, windowSec, timingOnly), [path, POSITIONS, WINDOW_SEC, timingAt !== null])
  console.log(`\n${basename(file)}: ${report.rate} Hz, whole decode ${(report.referenceLength / report.rate).toFixed(1)}s from sample ${report.referenceStart}`)
  for (const r of report.results) {
    const ok = timingAt !== null || r.mismatches === 0 && Math.abs(r.stampError) < 1e-3
    if (!ok) failed = true
    console.log(`  ${timingAt ? 'timed' : ok ? 'exact' : 'DIFFERS'}  from ${String(r.position).padStart(6)}s: first sample ${r.startIndex} (stamp off ${r.stampError.toExponential(1)}), ${r.compared} samples, ${r.mismatches} differ, max ${r.maxDiff}, first chunk ${r.firstChunkSec.toFixed(3)}s  [${r.trace}]`)
  }
}
await browser.close()
server.close()
process.exit(failed ? 1 : 0)
