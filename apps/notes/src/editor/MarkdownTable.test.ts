import { describe, expect, it } from 'vitest'
import {
  cellIndexAt,
  columnSharesOf,
  findTableAt,
  isTableDividerLine,
  parseTableRow,
  rowStretchesTable,
  tidyRowText,
  tidyTableText,
  withColumnTimesNarrowest,
} from './MarkdownTable'

describe('parseTableRow', () => {
  it('splits cells on pipes and trims their content', () => {
    const row = parseTableRow('| a  | bb |', 0)
    expect(row.cells.map((cell) => cell.content)).toEqual(['a', 'bb'])
    expect(row.closed).toBe(true)
  })

  it('treats a trailing cell without a closing pipe as a cell', () => {
    const row = parseTableRow('| a | b', 0)
    expect(row.cells.map((cell) => cell.content)).toEqual(['a', 'b'])
    expect(row.closed).toBe(false)
  })

  it('keeps an escaped pipe inside its cell', () => {
    const row = parseTableRow('| a \\| b | c |', 0)
    expect(row.cells.map((cell) => cell.content)).toEqual(['a \\| b', 'c'])
  })

  it('places cells at absolute offsets', () => {
    const row = parseTableRow('|   |', 10)
    expect(row.cells).toHaveLength(1)
    expect(row.cells[0]).toMatchObject({ from: 11, to: 14, content: '' })
  })
})

describe('findTableAt', () => {
  const text = 'prose\n| a | b |\n|---|---|\n| c | d |\nmore prose'

  it('finds the block of pipe lines around the offset', () => {
    const table = findTableAt(text, text.indexOf('| c'))
    expect(table?.rows).toHaveLength(3)
    expect(table?.hasDivider).toBe(true)
    expect(table?.caretRow).toBe(2)
  })

  it('returns null off a table line', () => {
    expect(findTableAt(text, 2)).toBeNull()
  })

  it('does not call a block a table when its second line is not a divider', () => {
    const table = findTableAt('| a |\n| b |', 0)
    expect(table?.hasDivider).toBe(false)
  })

  it('does not call a block a table when the divider has a different cell count', () => {
    const table = findTableAt('| a | b |\n|---|', 0)
    expect(table?.hasDivider).toBe(false)
  })
})

describe('cellIndexAt', () => {
  const row = parseTableRow('| ab | cd |', 0)

  it('assigns a closing pipe to the cell it closes', () => {
    expect(cellIndexAt(row, 5)).toBe(0)
    expect(cellIndexAt(row, 6)).toBe(1)
  })

  it('assigns offsets before the leading pipe and past the last to the edge cells', () => {
    expect(cellIndexAt(row, 0)).toBe(0)
    expect(cellIndexAt(row, 11)).toBe(1)
  })
})

describe('isTableDividerLine', () => {
  it('accepts a divider directly under a header', () => {
    expect(isTableDividerLine('|:--|--:|', '| a | b |', null)).toBe(true)
  })

  it('rejects a divider under a body row', () => {
    expect(isTableDividerLine('|---|', '| b |', '| a |')).toBe(false)
  })
})

describe('tidying', () => {
  it("pads every column to its widest content and leaves the divider's dashes alone", () => {
    const table = findTableAt('| a | bbbb |\n|:-:|---|\n| cc | d |', 0)!
    expect(tidyTableText(table)).toBe([
      '| a  | bbbb |',
      '|:-:|---|',
      '| cc | d    |',
    ].join('\n'))
  })

  it('extends every row, the header and the divider to the widest cell count', () => {
    const table = findTableAt('| a |\n|---|\n| b | c |', 0)!
    expect(tidyTableText(table)).toBe([
      '| a |   |',
      '|---|---|',
      '| b | c |',
    ].join('\n'))
  })

  it('keeps a blank header as a blank header (a headless table)', () => {
    const table = findTableAt('|  |  |\n|---|---|\n| a | b |', 0)!
    expect(tidyTableText(table)).toBe([
      '|   |   |',
      '|---|---|',
      '| a | b |',
    ].join('\n'))
  })

  it('drops leading spaces from every row', () => {
    const table = findTableAt('  | a |\n |---|\n   | b |', 0)!
    expect(tidyTableText(table)).toBe('| a |\n|---|\n| b |')
  })

  it('is a fixed point: tidying tidy text changes nothing', () => {
    const tables = [
      '| a | bbbb |\n|:-:|---|\n| cc | d |',
      '| x |\n|--:|\n| longer cell | y | z |\n|  |',
      '|  |  |\n|---|---|\n| a \\| b | c |',
      '| only a header |',
    ]
    for (const source of tables) {
      let text = source
      for (let round = 0; round < 3; round += 1) {
        const next = tidyTableText(findTableAt(text, 0)!)
        if (round > 0) expect(next).toBe(text)
        text = next
      }
    }
  })

  it('pads a row that fits to the existing column widths, adding missing cells', () => {
    const table = findTableAt('| aaa | b |\n|---|---|\n| c |', 0)!
    expect(rowStretchesTable(table, 2)).toBe(false)
    expect(tidyRowText(table, 2)).toBe('| c   |   |')
  })

  it('reports a row with a cell wider than its column as stretching the table', () => {
    const table = findTableAt('| a | b |\n|---|---|\n| wide | c |', 0)!
    expect(rowStretchesTable(table, 2)).toBe(true)
  })

  it('reports a row with more cells than columns as stretching the table', () => {
    const table = findTableAt('| a |\n|---|\n| b | c |', 0)!
    expect(rowStretchesTable(table, 2)).toBe(true)
  })

  it('neither fits the dashes to the text nor the text to the dashes', () => {
    const text = '| a | bbbb |\n|--------|--|\n| c | d    |'
    expect(tidyTableText(findTableAt(text, 0)!)).toBe(text)
  })

  it('gives a new column an even share of the divider', () => {
    const table = findTableAt('| a | b |\n|----|--------|\n| c | d | e |', 0)!
    expect(tidyTableText(table).split('\n')[1]).toBe('|----|--------|------|')
  })
})

describe('columnSharesOf', () => {
  it('leaves the widths to the content while no column has more than three dashes', () => {
    for (const divider of ['|---|---|', '| :-- | --- | :-: |', '| :--- | :---: |', '---|---']) {
      expect(columnSharesOf(divider)).toBeNull()
    }
  })

  it('shares the width out by the dashes alone', () => {
    expect(columnSharesOf('|----|------------|')).toEqual([0.25, 0.75])
    expect(columnSharesOf('> | :----   |------------:|')).toEqual([0.25, 0.75])
    expect(columnSharesOf('---- | ----')).toEqual([0.5, 0.5])
  })
})

describe('withColumnTimesNarrowest', () => {
  it('sets the widths asked for, from any dashes, and repeating it changes nothing', () => {
    const counts = [1, 2, 3, 4, 7, 40]
    for (const a of counts) for (const b of counts) for (const c of counts) for (let times = 1; times <= 9; times += 1) {
      const next = withColumnTimesNarrowest([a, b, c], 1, times)
      const label = `${a}|${b}|${c} x${times}`
      expect(next[1] / Math.min(next[0], next[2]), label).toBe(times)
      expect(columnSharesOf(`|${next.map((count) => '-'.repeat(count)).join('|')}|`), label).not.toBeNull()
      expect(withColumnTimesNarrowest(next, 1, times), label).toEqual(next)
    }
  })

  it('leaves the other columns alone where it can', () => {
    expect(withColumnTimesNarrowest([4, 6, 9], 1, 2)).toEqual([4, 8, 9])
    expect(withColumnTimesNarrowest([3, 3], 1, 2)).toEqual([3, 6])
  })
})
