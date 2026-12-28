// What a fast jump through a note costs, frame by frame, on a real phone (or
// any page with a devtools port). Taps the open note's scrollbar near its top
// and its bottom in turn, and reports from a trace: how evenly pictures were
// put on the screen during the jumps, and where the time of each thread went.
//
//   adb forward tcp:9333 localabstract:webview_devtools_remote_<pid>
//   node apps/notes/scripts/perf/measureReaderJourneys.mjs [--port=9333] [--jumps=8]
//
// A note longer than its window must be open in the phone app's Notes tab.
// Only geometry and timings are read, never the note.
const option = (name, fallback) => Number(process.argv.find((arg) => arg.startsWith(`--${name}=`))?.split('=')[1] ?? fallback)
const port = option('port', 9333)
const jumps = option('jumps', 8)

const pages = await (await fetch(`http://localhost:${port}/json`)).json()
const target = pages.find((page) => page.type === 'page' && page.webSocketDebuggerUrl)
if (!target) throw new Error('No page to measure on this port.')
const socket = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject })
let nextId = 0
const waiting = new Map()
const events = []
let traceDone = () => {}
socket.onmessage = ({ data }) => {
  const message = JSON.parse(data)
  if (message.id) {
    const { resolve, reject } = waiting.get(message.id)
    waiting.delete(message.id)
    if (message.error) reject(new Error(message.error.message)); else resolve(message.result)
  } else if (message.method === 'Tracing.dataCollected') events.push(...message.params.value)
  else if (message.method === 'Tracing.tracingComplete') traceDone()
}
const send = (method, params = {}) => new Promise((resolve, reject) => {
  nextId += 1
  waiting.set(nextId, { resolve, reject })
  socket.send(JSON.stringify({ id: nextId, method, params }))
})
const evaluate = async (expression) => {
  const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true })
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
  return result.value
}
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const page = await evaluate(`(() => {
  const pane = document.querySelector('.mobile-reader .markdown-preview')
  const rail = [...document.querySelectorAll('.mobile-scrollbar-slot')].pop()?.getBoundingClientRect()
  if (!pane || !rail) return null
  // The page outlives this script: a run before this one has left its observer there.
  window.__journeyMarks?.disconnect()
  const mark = window.__journeyMarks = new MutationObserver((changes) => { for (const { addedNodes, removedNodes } of changes) {
    for (const node of addedNodes) if (node.classList?.contains('scroll-bridge')) performance.mark('journey:begin')
    for (const node of removedNodes) if (node.classList?.contains('scroll-bridge')) performance.mark('journey:end')
  } })
  mark.observe(document.querySelector('.mobile-reader'), { childList: true, subtree: true })
  return { x: rail.x + rail.width / 2, top: rail.y, height: rail.height, screen: [innerWidth, innerHeight, devicePixelRatio] }
})()`)
if (!page) throw new Error('Open a long note in the Notes tab first.')

await send('Tracing.start', {
  transferMode: 'ReportEvents',
  categories: ['-*', 'devtools.timeline', 'disabled-by-default-devtools.timeline', 'blink.user_timing', 'toplevel', 'cc', 'gpu', 'viz'].join(','),
})
for (let i = 0; i < jumps; i += 1) {
  const point = { x: page.x, y: page.top + page.height * (i % 2 ? 0.15 : 0.85) }
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] })
  await wait(40)
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await wait(2200)
}
const complete = new Promise((resolve) => { traceDone = resolve })
await send('Tracing.end')
await complete
socket.close()

const ms = (us) => us / 1000
const begins = events.filter((event) => event.name === 'journey:begin').map((event) => event.ts)
const ends = events.filter((event) => event.name === 'journey:end').map((event) => event.ts)
const spans = begins.map((begin) => [begin, ends.find((end) => end > begin)]).filter(([, end]) => end)
const inSpan = (ts) => spans.some(([begin, end]) => ts >= begin && ts <= end)
const main = events.find((event) => event.name === 'journey:begin')
const quantile = (sorted, share) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))]
const spread = (values) => {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted.length ? `n=${sorted.length} median=${quantile(sorted, 0.5).toFixed(1)} p95=${quantile(sorted, 0.95).toFixed(1)} max=${sorted.at(-1).toFixed(1)} ms` : 'none'
}
/** The time between pictures: page frames as the page ran them, and frames as they were drawn. */
const gaps = (name) => spans.flatMap(([begin, end]) => {
  const at = events.filter((event) => event.name === name && event.ts >= begin && event.ts <= end && (name !== 'FireAnimationFrame' || event.pid === main.pid)).map((event) => event.ts).sort((a, b) => a - b)
  return at.slice(1).map((ts, i) => ms(ts - at[i])).filter((gap) => gap > 2)
})
console.log(`screen ${page.screen.join(' x ')}, ${spans.length} jumps, ${spread(spans.map(([begin, end]) => ms(end - begin)))}`)
console.log(`between page frames   ${spread(gaps('FireAnimationFrame'))}`)
// Which of these a page has depends on what draws it: a browser's own compositor, or the app a WebView is in.
for (const name of ['DrawFrame', 'Display::DrawAndSwap', 'ProxyImpl::ScheduledActionDraw', 'HardwareRenderer::DrawAndSwap', 'HardwareRenderer::Draw']) {
  const values = gaps(name)
  if (values.length) console.log(`between drawn frames  ${spread(values)} (${name})`)
}
console.log('where the time went inside the jumps (all threads, nested events counted in their parents too):')
const cost = new Map()
for (const event of events) {
  if (event.ph !== 'X' || !event.dur || !inSpan(event.ts)) continue
  const where = event.pid === main.pid && event.tid === main.tid ? 'main ' : 'other'
  const key = `${where} ${event.name}`
  const entry = cost.get(key) ?? []
  entry.push(ms(event.dur))
  cost.set(key, entry)
}
const total = (values) => values.reduce((sum, value) => sum + value, 0)
for (const [key, values] of [...cost].sort((a, b) => total(b[1]) - total(a[1])).slice(0, 40)) {
  console.log(`  ${key.padEnd(52)} ${(total(values) / spans.length).toFixed(1).padStart(7)} ms a jump  ${spread(values)}`)
}
