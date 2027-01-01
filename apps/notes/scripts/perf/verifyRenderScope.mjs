// What React renders for the things a reader does all day. A caret move must
// render nothing that holds the editor, and a key pressed nothing above the
// slot it was pressed in: both once rendered the whole app.
//
//   node apps/notes/scripts/perf/verifyRenderScope.mjs

import { chromium } from 'playwright'
import { startDevServer, waitForAppReady, ensureEditMode, EDITABLE_SELECTOR } from './perfHarness.mjs'

const PORT = 5257
const server = await startDevServer(PORT)
const browser = await chromium.launch()
let failed = false
const check = (name, ok, detail = '') => {
  failed ||= !ok
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail && `  (${detail})`}`)
}
try {
  const page = await browser.newPage({ viewport: { width: 1500, height: 900 } })
  page.setDefaultTimeout(5000)
  page.on('pageerror', (error) => check('no page error', false, String(error)))
  await page.addInitScript(() => {
    // The hook React reports every commit to. A fiber whose first flag is set ran in this commit.
    const rendered = new Map()
    const walk = (first) => {
      for (let fiber = first; fiber; fiber = fiber.sibling) {
        const name = fiber.type?.displayName || fiber.type?.name
        if (name && fiber.alternate && (fiber.flags & 1)) rendered.set(name, (rendered.get(name) ?? 0) + 1)
        // A subtree React did not enter keeps the very children it had.
        if (!fiber.alternate || fiber.child !== fiber.alternate.child) walk(fiber.child)
      }
    }
    window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
      renderers: new Map(), supportsFiber: true, inject: () => 1, onCommitFiberUnmount() {}, onPostCommitFiberRoot() {}, onScheduleFiberRoot() {},
      onCommitFiberRoot: (_id, root) => walk(root.current),
    }
    window.takeRendered = () => { const taken = Object.fromEntries(rendered); rendered.clear(); return taken }
  })
  await page.goto(`http://localhost:${PORT}/`)
  await waitForAppReady(page)
  await ensureEditMode(page)
  await page.locator(EDITABLE_SELECTOR).click()
  await page.keyboard.type('one two three')
  // Past the save, whose answer belongs to the notes list and so to the app.
  await page.waitForTimeout(1500)

  const during = async (act) => {
    await page.evaluate(() => window.takeRendered())
    await act()
    await page.waitForTimeout(150)
    return page.evaluate(() => window.takeRendered())
  }
  const holders = ['App', 'EditorSection', 'SectionEditorArea', 'CM6Editor']
  const key = await during(() => page.keyboard.type('x'))
  check('the instrument sees a key pressed', (key.CM6Editor ?? 0) > 0, JSON.stringify(key))
  check('a key pressed does not render the app', !key.App)
  await page.waitForTimeout(1500)
  // The first move after typing also takes the caret off what was typed.
  await page.keyboard.press('ArrowLeft')
  await page.waitForTimeout(300)
  const move = await during(async () => { for (let index = 0; index < 4; index += 1) await page.keyboard.press('ArrowLeft') })
  check('a caret move renders neither the app nor the editor', holders.every((name) => !move[name]), JSON.stringify(move))
  // Starting a selection hides the caret, which is the editor's own; extending one is not.
  await page.keyboard.press('Shift+ArrowRight')
  await page.waitForTimeout(150)
  const select = await during(async () => { for (let index = 0; index < 3; index += 1) await page.keyboard.press('Shift+ArrowRight') })
  check('extending a selection does not render the editor', !select.CM6Editor && !select.App, JSON.stringify(select))
} finally {
  await browser.close()
  await server.stop()
}
process.exitCode = failed ? 1 : 0
