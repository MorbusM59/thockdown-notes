import { chromium, type Browser } from 'playwright'
import { afterAll, beforeAll, expect, it } from 'vitest'

import { fitTablesToPage } from './exportTableFit'

/**
 * Nothing of a table may be missing from a PDF, whatever it holds: laid out at
 * the paper's width, every table has to end inside the page. A table that fits
 * already is left alone, and one that fits a little smaller keeps its words
 * whole.
 */
let browser: Browser
beforeAll(async () => { browser = await chromium.launch() })
afterAll(async () => { await browser.close() })

const table = (columns: number, cell: (column: number) => string) => {
  const cells = Array.from({ length: columns }, (_, column) => `<td>${cell(column)}</td>`).join('')
  return `<div class="markdown-table-box"><table><tr>${cells}</tr></table></div>`
}

async function fitted(html: string) {
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } })
  await page.setContent(`<style>
    main { width: 686px; font: 16px/1.6 sans-serif; overflow-wrap: break-word }
    table { width: 100%; border-collapse: collapse }
    td { border: 1px solid; padding: 6px 8px }
  </style><main>${html}</main>`)
  await page.evaluate(fitTablesToPage)
  const result = await page.evaluate(() => {
    const box = document.querySelector('.markdown-table-box')!
    const fit = box.querySelector('table')!
    const right = Math.max(...[...fit.querySelectorAll('td')].map((cell) => cell.getBoundingClientRect().right))
    return {
      pastTheEdgePx: Math.max(0, Math.round(right - box.getBoundingClientRect().right)),
      fillsTheWidth: Math.abs(fit.getBoundingClientRect().width - box.getBoundingClientRect().width) < 2,
      zoom: Number(getComputedStyle(fit).zoom),
      breaksWords: getComputedStyle(fit.querySelector('td')!).overflowWrap === 'anywhere',
    }
  })
  await page.close()
  return result
}

it('leaves a table that fits as it is', async () => {
  const words = 'some words that wrap where a line ends '.repeat(20)
  expect(await fitted(table(3, () => words))).toEqual({ pastTheEdgePx: 0, fillsTheWidth: true, zoom: 1, breaksWords: false })
})

it('draws a table that is a little too wide smaller, its words whole', async () => {
  for (const columns of [9, 10, 11, 12]) {
    const result = await fitted(table(columns, (column) => `column${column}`))
    expect(result).toMatchObject({ pastTheEdgePx: 0, fillsTheWidth: true, breaksWords: false })
    expect(result.zoom).toBeLessThan(1)
  }
})

it('breaks the words of a table that is far too wide, rather than lose a column', async () => {
  for (const columns of [16, 24, 30]) {
    expect(await fitted(table(columns, (column) => `column${column}`))).toMatchObject({ pastTheEdgePx: 0, zoom: 0.666667, breaksWords: true })
  }
  expect(await fitted(table(2, (column) => (column === 0 ? 'Address' : `https://example.com/${'x'.repeat(400)}`)))).toMatchObject({ pastTheEdgePx: 0, breaksWords: true })
})
