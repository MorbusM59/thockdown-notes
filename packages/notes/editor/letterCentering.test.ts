// verify: reads-siblings (serves the package's editor.css and CodeMirror through Vite and draws them in Chromium)
// @vitest-environment node
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createServer, type ViteDevServer } from 'vite'
import { chromium, type Browser } from 'playwright'
import { fileURLToPath } from 'node:url'

/**
 * THE EDITOR'S LETTERS STAND IN THE MIDDLE OF THEIR BOXES, drawn with the
 * CodeMirror that is installed: an update of it (6.44) took the text's
 * `transform` for itself, and every letter fell back to the left of its box.
 */

const ROOT = fileURLToPath(new URL('../../..', import.meta.url))
const PAGE = `<!doctype html><link rel="stylesheet" href="/packages/notes/editor/editor.css">
<div id="editor" style="width: 400px; --editor-font: monospace; --editor-font-size: 16px; --editor-line-height: 24px; --editor-glyph-width: 10px; --editor-cell-width: 30px"></div>
<script type="module">
  import { EditorState } from '@codemirror/state'
  import { EditorView } from '@codemirror/view'
  window.view = new EditorView({
    parent: document.querySelector('#editor'),
    state: EditorState.create({ doc: 'letters', extensions: EditorView.contentAttributes.of({ class: 'editor-text' }) }),
  })
</script>`

let server: ViteDevServer
let browser: Browser

beforeAll(async () => {
  server = await createServer({
    root: ROOT,
    configFile: false,
    logLevel: 'silent',
    appType: 'custom',
    cacheDir: `${ROOT}node_modules/.vite-letter-centering`,
    optimizeDeps: { include: ['@codemirror/state', '@codemirror/view'], noDiscovery: true },
    server: { port: 0 },
    plugins: [{
      name: 'page',
      configureServer: ({ middlewares, transformIndexHtml }) => {
        middlewares.use('/editor', async (_request, response) => {
          response.setHeader('content-type', 'text/html')
          response.end(await transformIndexHtml('/editor', PAGE))
        })
      },
    }],
  })
  await server.listen()
  browser = await chromium.launch()
}, 60_000)

afterAll(async () => {
  await browser?.close()
  await server?.close()
})

it('puts half of the room a box has left on either side of the letter', async () => {
  const page = await browser.newPage()
  await page.goto(`${server.resolvedUrls?.local[0]}editor`)
  await page.locator('.cm-line').waitFor()
  const shift = await page.evaluate(() => {
    const text = document.querySelector('.cm-content')!
    const letters = document.createRange()
    letters.selectNodeContents(document.querySelector('.cm-line')!)
    const { paddingLeft } = getComputedStyle(document.querySelector('.cm-line')!)
    const inset = parseFloat(paddingLeft) + parseFloat(getComputedStyle(text).paddingLeft)
    return letters.getBoundingClientRect().left - document.querySelector('#editor')!.getBoundingClientRect().left - inset
  })
  expect(shift).toBeCloseTo(10, 1)
}, 60_000)
