import { chromium, type Browser } from 'playwright'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ReactMarkdown from 'react-markdown'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { PREVIEW_MARKDOWN_REMARK_PLUGINS } from './PreviewMarkdown'

/**
 * A table's column widths follow the dashes of its divider, wherever the table
 * stands in the note, and are laid out by a real browser because what a
 * percentage comes to under an automatic table layout is the browser's answer.
 */
let browser: Browser
beforeAll(async () => { browser = await chromium.launch() })
afterAll(async () => { await browser.close() })

const markup = (source: string) => renderToStaticMarkup(
  createElement(ReactMarkdown, { remarkPlugins: PREVIEW_MARKDOWN_REMARK_PLUGINS, children: source }),
)

const columnWidths = async (source: string) => {
  const page = await browser.newPage()
  await page.setContent(`<style>
    body { margin: 0; width: 800px; font: 16px monospace }
    blockquote, ul { margin: 0; padding: 0 }
    table { width: 100%; border-collapse: collapse }
    th, td { padding: 4px 8px; border: 1px solid }
  </style>${markup(source)}`)
  const widths = await page.$$eval('th', (cells) => cells.map((cell) => cell.getBoundingClientRect().width))
  await page.close()
  return widths
}

const long = 'some words that go on for quite a while '.repeat(8)

describe('table column widths', () => {
  it.each([
    ['on its own', `| a | b |\n|----|------------|\n| ${long} | c |`],
    ['with alignments', `| a | b |\n|:----:|------------:|\n| ${long} | c |`],
    ['without outer pipes', `a | b\n---- | ------------\n${long} | c`],
    ['with Windows line ends', `| a | b |\r\n|----|------------|\r\n| ${long} | c |`],
    ['below other text', `text\n\n| x |\n|---|\n\n| a | b |\n|----|------------|\n| ${long} | c |`],
    ['in a quote', `> | a | b |\n> |----|------------|\n> | ${long} | c |`],
    ['in a list', `- | a | b |\n  |----|------------|\n  | ${long} | c |`],
  ])('follow the dashes %s', async (_, source) => {
    const [a, b] = (await columnWidths(source)).slice(-2)
    expect(Math.abs(b / a - 3)).toBeLessThan(0.05)
  })

  it('never squeeze a column below its longest word', async () => {
    const [narrow] = await columnWidths(`| a | b |\n|-|${'-'.repeat(99)}|\n| unbreakable | c |`)
    expect(narrow).toBeGreaterThan(11 * 9)
  })

  it.each([
    ['beside widths that are set', '|----|-|------------|'],
    ['beside columns the content sizes', '|---|-|---|'],
  ])('are as narrow as the longest word for one dash, %s', async (_, divider) => {
    const table = (cell: string) => `| a | b | c |\n${divider}\n| ${long} | ${cell} | ${long} |`
    const [[a, several, c], [, one]] = await Promise.all([columnWidths(table('two words here')), columnWidths(table('words'))])
    expect(several).toBeCloseTo(one)
    expect(one).toBeLessThan(5 * 10 + 20)
    expect(c / a).toBeCloseTo(divider.includes('----') ? 3 : 1, 0)
  })

  it('are left to the content by three dashes or fewer', () => {
    expect(markup('| a | b |\n|:--|---|\n| c | d |')).not.toContain('width')
  })
})
