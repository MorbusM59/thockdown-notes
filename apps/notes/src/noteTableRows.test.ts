// verify: reads-siblings
// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser } from 'playwright'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { buildExportCss } from './exportStyles'

/**
 * A table row whose cells are all empty is as high as one with a line of text,
 * in the Reader and in the exported page.
 */
let browser: Browser
beforeAll(async () => { browser = await chromium.launch() })
afterAll(async () => { await browser.close() })

const readerCss = () => readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../../packages/notes/reader/reader.css'), 'utf8')

describe.each([
  ['Reader', async () => readerCss()],
  ['exported page', async () => buildExportCss('modern', 16, 1.6, 0)],
])('a table in the %s', (_name, css) => {
  it('has no row lower than one line', async () => {
    const page = await browser.newPage()
    await page.setContent(`<style>* { box-sizing: border-box } ${await css()}</style>
      <div class="markdown-preview"><div class="markdown-table-box"><table>
        <thead><tr><th>a</th><th>b</th></tr></thead>
        <tbody><tr><td>c</td><td></td></tr><tr><td></td><td></td></tr></tbody>
      </table></div></div>`)
    const [text, empty] = await page.evaluate(() => [...document.querySelectorAll('tbody tr')].map((row) => row.getBoundingClientRect().height))
    await page.close()
    expect(text).toBeGreaterThan(10)
    expect(empty).toBeCloseTo(text, 1)
  })
})
