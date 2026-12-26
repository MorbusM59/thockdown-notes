import { describe, expect, it } from 'vitest'
import {
  cellIndexAt,
  dividerColumnWidths,
  findTableAt,
  isTableDividerLine,
  parseTableRow,
  renderDividerRow,
  rowStretchesTable,
  tidyRowText,
  tidyTableText,
  withColumnTimes,
  type TableAlignment,
  type TableMarker,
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

describe('dividerColumnWidths', () => {
  it('leaves the widths to the content while no column has more than three dashes', () => {
    for (const divider of ['|---|---|', '|:--|---|:-:|', '| :--- | :---: |', '---|---', '|-|-|', '|:-:|:-:|']) {
      expect(new Set(dividerColumnWidths(divider)), divider).toEqual(new Set(['content']))
    }
  })

  it('shares the width out by the dashes alone', () => {
    expect(dividerColumnWidths('|----|------------|')).toEqual([0.25, 0.75])
    expect(dividerColumnWidths('> | :----   |------------:|')).toEqual([0.25, 0.75])
    expect(dividerColumnWidths('---- | ----')).toEqual([0.5, 0.5])
  })

  it('makes a column of one dash minimal, whatever sizes the others', () => {
    expect(dividerColumnWidths('|---|-|---|')).toEqual(['content', 'minimal', 'content'])
    expect(dividerColumnWidths('|----|:-:|------------|')).toEqual([0.25, 'minimal', 0.75])
  })
})

describe('withColumnTimes', () => {
  const ALIGNMENTS = ['none', 'left', 'center'] as const
  const markersOf = (dashes: number[], alignment: TableAlignment) => dashes.map((count, index) => ({
    alignment: index === 1 ? alignment : 'none' as const, dashes: count,
  }))
  const widthsOf = (markers: TableMarker[]) => dividerColumnWidths(renderDividerRow(markers))
  const cases = (check: (markers: TableMarker[], label: string) => void) => {
    const counts = [1, 2, 3, 4, 7, 40]
    for (const alignment of ALIGNMENTS) for (const a of counts) for (const b of counts) for (const c of counts) {
      const markers = markersOf([a, b, c], alignment)
      check(markers, renderDividerRow(markers))
    }
  }

  it('gives the column the multiple asked for, from any divider, and is a fixed point', () => {
    cases((markers, label) => {
      const before = widthsOf(markers)
      for (let times = 1; times <= 9; times += 1) {
        const next = withColumnTimes(markers, 1, times)
        const widths = widthsOf(next)
        const measured = [widths[0], widths[2]].filter((width) => typeof width === 'number')
        expect(typeof widths[1], label).toBe('number')
        if (measured.length > 0) expect((widths[1] as number) / Math.min(...measured), label).toBeCloseTo(times)
        for (const other of [0, 2]) expect(widths[other] === 'minimal', label).toBe(before[other] === 'minimal')
        expect(withColumnTimes(next, 1, times), label).toEqual(next)
      }
    })
  })

  it('makes the column minimal for 0, from any divider, and leaves the others sized as they were', () => {
    cases((markers, label) => {
      const before = widthsOf(markers)
      const next = withColumnTimes(markers, 1, 0)
      const widths = widthsOf(next)
      expect(widths[1], label).toBe('minimal')
      expect(withColumnTimes(next, 1, 0), label).toEqual(next)
      if (before[0] === 'minimal' && before[2] === 'minimal') return
      for (const other of [0, 2]) {
        expect(typeof widths[other] === 'number', label).toBe(typeof before[other] === 'number')
        expect(widths[other] === 'minimal', label).toBe(before[other] === 'minimal')
      }
      if (typeof before[0] === 'number' && typeof before[2] === 'number') {
        expect((widths[0] as number) / (widths[2] as number), label).toBeCloseTo(before[0] / before[2])
      }
    })
  })

  it('leaves the other columns alone where it can, and never measures by a minimal one', () => {
    const dashes = (counts: number[], times: number) => (
      withColumnTimes(markersOf(counts, 'none'), 1, times).map((marker) => marker.dashes)
    )
    expect(dashes([4, 6, 9], 2)).toEqual([4, 8, 9])
    expect(dashes([3, 3], 2)).toEqual([3, 6])
    expect(dashes([1, 6, 4], 2)).toEqual([1, 8, 4])
    expect(dashes([3, 3, 3], 0)).toEqual([3, 1, 3])
  })
})
