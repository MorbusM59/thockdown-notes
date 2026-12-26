/**
 * The one reading of a markdown pipe table that every table feature in the
 * edit view shares: the Tab/Enter/typing/delete transforms in
 * MarkdownTableTransforms.ts, the toolbar's insert-or-tidy button, and the
 * edit view's line classification (MarkdownLineClassification.ts). Nothing
 * else splits a row on pipes, so a rule about what a cell is cannot be
 * stated one way here and another way there.
 *
 * Zero framework imports, like MarkdownLineClassification.ts: this is plain
 * string arithmetic over the note text.
 *
 * What counts as a table. A TABLE LINE is a line whose first non-space
 * character is `|`. A TABLE BLOCK is a maximal run of consecutive table lines.
 * A block is a real GFM table when its second line is a divider with the same
 * cell count as its first line; that is the only position in which a divider
 * means anything (a divider-shaped line anywhere else is an ordinary row whose
 * cells happen to contain dashes, and the render view shows it as such). Lines
 * without a leading pipe, which GFM also accepts, are deliberately not
 * recognised: the feature acts only on text that visibly looks like a table.
 *
 * Why widths are character counts. Every character in a note occupies exactly
 * one cell of the editor's monospace grid (packages/visualizer/shared/singleCellText.ts), so
 * a string's length IS its on-screen width, and padding with spaces aligns the
 * pipes exactly.
 *
 * The tidy layout. A tidied row starts at the line's first column (leading
 * spaces are dropped: indenting a table means nothing in Markdown), then is
 * `| ` + each cell's content padded with
 * trailing spaces to its column width, joined by ` | `, + ` |`. A column's
 * width is the longest content in it, at least 1. An empty cell in a width-1
 * column is therefore `|   |`, which is exactly what the toolbar inserts.
 *
 * The divider is not part of that layout: its dashes belong to the writer, and
 * their number sets the column widths in the Reader and in exports
 * (dividerColumnWidths). Nothing in the text says whether dashes were typed or
 * generated, so no tidy changes their number or pads them, and the divider's
 * pipes stand under the rows' only where the lengths happen to agree. A table
 * made here starts at DEFAULT_DASHES per column, which leaves the widths to
 * the content.
 */

export type TableAlignment = 'none' | 'left' | 'center' | 'right'

/** A divider cell: its alignment (the colons) and its number of dashes. */
export interface TableMarker {
  alignment: TableAlignment
  dashes: number
}

/** The dashes of a new column, and the most that set no width (dashesSetWidths). */
export const DEFAULT_DASHES = 3

export interface TableCell {
  /** Offset just after the pipe that opens this cell. */
  from: number
  /** Offset of the pipe that closes this cell, or the line end for an unclosed last cell. */
  to: number
  /** The cell's text with surrounding spaces removed. */
  content: string
  /** Offsets of `content` inside the note; both equal `from` when the cell is blank. */
  contentFrom: number
  contentTo: number
}

export interface TableRow {
  lineFrom: number
  /** Offset of the line's end (the newline, or the end of the text). */
  lineTo: number
  text: string
  cells: TableCell[]
  /** Whether the row ends with a pipe (trailing spaces after it allowed). */
  closed: boolean
}

export interface MarkdownTable {
  rows: TableRow[]
  /** True when rows[1] is a divider with as many cells as rows[0]: a table the renderer shows. */
  hasDivider: boolean
  /** The index of the row containing the offset the table was located from. */
  caretRow: number
}

export const EMPTY_TABLE_ROW = '|   |'

const TABLE_LINE = /^[ \t]*\|/
const DIVIDER_CELL = /^:?-+:?$/

/**
 * The offset where `offset`'s line starts. Not `lastIndexOf('\n', offset - 1)`
 * alone: at offset 0 that searches from -1, which JavaScript clamps to 0, and
 * so finds a newline AT 0 when the text begins with one.
 */
export function lineStartAt(text: string, offset: number): number {
  return offset <= 0 ? 0 : text.lastIndexOf('\n', offset - 1) + 1
}

export function isTableLine(line: string): boolean {
  return TABLE_LINE.test(line)
}

/** Splits one table line into cells. Pipes escaped with a backslash are content. */
export function parseTableRow(text: string, lineFrom: number): TableRow {
  // Whitespace before the leading pipe is read past and never written back:
  // indenting a table changes nothing in Markdown, so a tidied row starts
  // with its pipe (renderContentRow).
  const indentLength = text.length - text.trimStart().length
  const pipePositions: number[] = []
  for (let index = indentLength + 1; index < text.length; index += 1) {
    const code = text.charCodeAt(index)
    if (code === 92 /* \ */) {
      index += 1
      continue
    }
    if (code === 124 /* | */) pipePositions.push(index)
  }

  const boundaries = [indentLength, ...pipePositions]
  let closed = false
  let segmentCount = boundaries.length
  // Whatever follows the last pipe is a cell of its own unless it is only
  // whitespace, in which case the row is closed and that remainder is not a cell.
  const lastPipe = boundaries[boundaries.length - 1]
  if (pipePositions.length > 0 && text.slice(lastPipe + 1).trim() === '') {
    closed = true
    segmentCount -= 1
  }

  const cells: TableCell[] = []
  for (let index = 0; index < segmentCount; index += 1) {
    const start = boundaries[index] + 1
    const end = index + 1 < boundaries.length ? boundaries[index + 1] : text.length
    const segment = text.slice(start, end)
    const leading = segment.length - segment.trimStart().length
    const content = segment.trim()
    const contentFrom = content.length > 0 ? lineFrom + start + leading : lineFrom + start
    cells.push({
      from: lineFrom + start,
      to: lineFrom + end,
      content,
      contentFrom,
      contentTo: contentFrom + content.length,
    })
  }

  return { lineFrom, lineTo: lineFrom + text.length, text, cells, closed }
}

export function isDividerRow(row: TableRow): boolean {
  return row.cells.length > 0 && row.cells.every((cell) => DIVIDER_CELL.test(cell.content))
}

export function isBlankRow(row: TableRow): boolean {
  return row.cells.every((cell) => cell.content.length === 0)
}

export function alignmentOf(marker: string): TableAlignment {
  const starts = marker.startsWith(':')
  const ends = marker.length > 1 && marker.endsWith(':')
  if (starts && ends) return 'center'
  if (starts) return 'left'
  if (ends) return 'right'
  return 'none'
}

/** Reads a divider cell's content, which must be one (DIVIDER_CELL). */
export function markerOf(content: string): TableMarker {
  const colons = Number(content.startsWith(':')) + Number(content.endsWith(':'))
  return { alignment: alignmentOf(content), dashes: content.length - colons }
}

/**
 * Whether a divider's dashes set the column widths. Dividers of up to three
 * dashes are how Markdown is written everywhere by people and tools that mean
 * no widths by them, so those leave the widths to the content; one longer
 * column makes every column's dashes count.
 */
function dashesSetWidths(markers: readonly TableMarker[]): boolean {
  return markers.some(({ dashes }) => dashes > DEFAULT_DASHES)
}

/**
 * Which columns are MINIMAL, as narrow as their content allows: those of one
 * dash. Not where every column has one dash, and not in a divider written with
 * three characters per column (`|:--|:-:|---|`), a common habit in which `:-:`
 * says "centered" and nothing about width.
 */
function minimalColumnsOf(markers: readonly TableMarker[]): boolean[] {
  const saysNothing = markers.every(({ dashes }) => dashes === 1)
    || markers.every((marker) => renderMarker(marker).length === 3)
  return markers.map(({ dashes }) => !saysNothing && dashes === 1)
}

/**
 * How wide a column is drawn: a share of the table's width (the shares add up
 * to 1), as narrow as its content allows, or as its content asks.
 */
export type ColumnWidth = number | 'minimal' | 'content'

/**
 * The width each column's dashes give it. `divider` is the source line of a
 * divider the Markdown parser has accepted, with whatever list or quote prefix
 * it stands behind.
 */
export function dividerColumnWidths(divider: string): ColumnWidth[] {
  const markers = (divider.match(/:?-+:?/g) ?? []).map(markerOf)
  const minimal = minimalColumnsOf(markers)
  const setsWidths = dashesSetWidths(markers)
  const total = markers.reduce((sum, { dashes }, index) => sum + (minimal[index] ? 0 : dashes), 0)
  return markers.map(({ dashes }, index) => {
    if (minimal[index]) return 'minimal'
    return setsWidths ? dashes / total : 'content'
  })
}

/**
 * The divider after making `column` so many times as wide as the narrowest of
 * the OTHER columns, wider or narrower than it was, or minimal for 0. Minimal
 * columns stay minimal and are not what the others are measured against.
 * Doing the same twice changes nothing more. There must be another column.
 *
 * The other columns keep their dashes, except where the result would not read
 * as what was asked for: dashes that set no widths yet count as equal, and
 * dashes that would no longer set any are scaled up.
 */
export function withColumnTimes(markers: readonly TableMarker[], column: number, times: number): TableMarker[] {
  const minimal = minimalColumnsOf(markers)
  const setsWidths = dashesSetWidths(markers)
  const change = (from: readonly TableMarker[], dashesOf: (dashes: number, index: number) => number) => (
    from.map((marker, index) => ({ ...marker, dashes: dashesOf(marker.dashes, index) }))
  )
  const scaledToSetWidths = (from: readonly TableMarker[], fixed: readonly boolean[]) => {
    if (dashesSetWidths(from)) return [...from]
    const longest = Math.max(...from.map(({ dashes }) => dashes))
    const scale = Math.ceil((DEFAULT_DASHES + 1) / longest)
    return change(from, (dashes, index) => (fixed[index] ? dashes : dashes * scale))
  }

  if (times === 0) {
    const reduced = change(markers, (dashes, index) => (index === column ? 1 : dashes))
    const next = setsWidths ? scaledToSetWidths(reduced, minimal.map((isMinimal, index) => isMinimal || index === column)) : reduced
    if (minimalColumnsOf(next)[column]) return next
    // One dash does not read as minimal beside these, so the others, which
    // the content sizes either way, get a number of dashes beside which it does.
    const [three, two] = [DEFAULT_DASHES, 2].map((count) => change(next, (_, index) => (index === column ? 1 : count)))
    return minimalColumnsOf(three)[column] ? three : two
  }

  const equalized = setsWidths ? markers : change(markers, (dashes, index) => (minimal[index] ? dashes : DEFAULT_DASHES))
  const measured = equalized.filter((_, index) => index !== column && !minimal[index]).map(({ dashes }) => dashes)
  const narrowest = measured.length > 0 ? Math.min(...measured) : DEFAULT_DASHES
  const next = change(equalized, (dashes, index) => (index === column ? times * narrowest : dashes))
  return scaledToSetWidths(next, minimal.map((isMinimal, index) => isMinimal && index !== column))
}

/**
 * Whether the line is a real table's divider, given the two lines above it:
 * the table's header must be directly above and must not itself be preceded
 * by a table line (it would then be a body row, not the header).
 */
export function isTableDividerLine(line: string, previous: string | null, beforePrevious: string | null): boolean {
  if (!isTableLine(line) || previous === null || !isTableLine(previous)) return false
  if (beforePrevious !== null && isTableLine(beforePrevious)) return false
  const divider = parseTableRow(line, 0)
  return isDividerRow(divider) && divider.cells.length === parseTableRow(previous, 0).cells.length
}

/**
 * The table block around `offset`, or null when that offset's line is not a
 * table line. Walks outwards line by line, so it costs the size of the table,
 * not the size of the note.
 */
export function findTableAt(text: string, offset: number): MarkdownTable | null {
  const caretLineFrom = lineStartAt(text, offset)
  const lineEndAt = (from: number) => {
    const end = text.indexOf('\n', from)
    return end === -1 ? text.length : end
  }
  if (!isTableLine(text.slice(caretLineFrom, lineEndAt(caretLineFrom)))) return null

  let firstFrom = caretLineFrom
  while (firstFrom > 0) {
    const previousFrom = lineStartAt(text, firstFrom - 1)
    if (!isTableLine(text.slice(previousFrom, firstFrom - 1))) break
    firstFrom = previousFrom
  }

  const rows: TableRow[] = []
  let caretRow = 0
  let from = firstFrom
  for (;;) {
    const to = lineEndAt(from)
    const lineText = text.slice(from, to)
    if (!isTableLine(lineText)) break
    if (from === caretLineFrom) caretRow = rows.length
    rows.push(parseTableRow(lineText, from))
    if (to >= text.length) break
    from = to + 1
  }

  const hasDivider = rows.length >= 2
    && isDividerRow(rows[1])
    && rows[1].cells.length === rows[0].cells.length
  return { rows, hasDivider, caretRow }
}

/**
 * The cell an offset on the row belongs to. An offset on a pipe belongs to the
 * cell that pipe closes; one before the leading pipe to the first cell; one
 * past the closing pipe to the last.
 */
export function cellIndexAt(row: TableRow, offset: number): number {
  for (let index = 0; index < row.cells.length; index += 1) {
    if (offset <= row.cells[index].to) return index
  }
  return Math.max(0, row.cells.length - 1)
}

/** Whether a row index holds content (every row but a real table's divider). */
export function isContentRow(table: MarkdownTable, rowIndex: number): boolean {
  return !(table.hasDivider && rowIndex === 1)
}

/** The number of columns the table currently renders with: the header's cell count. */
export function columnCountOf(table: MarkdownTable): number {
  return table.rows[0].cells.length
}

/**
 * Column widths over the content rows, for `columnCount` columns: the longest
 * content in each, at least 1.
 */
export function columnWidthsOf(table: MarkdownTable, columnCount: number): number[] {
  const widths = new Array<number>(columnCount).fill(1)
  table.rows.forEach((row, rowIndex) => {
    if (!isContentRow(table, rowIndex)) return
    row.cells.forEach((cell, column) => {
      if (column < columnCount) widths[column] = Math.max(widths[column], cell.content.length)
    })
  })
  return widths
}

export function renderContentRow(contents: readonly string[], widths: readonly number[]): string {
  const cells = widths.map((width, column) => (contents[column] ?? '').padEnd(width))
  return `| ${cells.join(' | ')} |`
}

export function renderMarker({ alignment, dashes }: TableMarker): string {
  const left = alignment === 'left' || alignment === 'center' ? ':' : ''
  const right = alignment === 'right' || alignment === 'center' ? ':' : ''
  return `${left}${'-'.repeat(dashes)}${right}`
}

export function renderDividerRow(markers: readonly TableMarker[]): string {
  return `|${markers.map(renderMarker).join('|')}|`
}

/**
 * Whether the content row at `rowIndex` stretches the table: more cells than
 * the table has columns, or a cell wider than its column is without this row.
 * Only then does tidying the row have to re-lay out the whole table.
 */
export function rowStretchesTable(table: MarkdownTable, rowIndex: number): boolean {
  const columnCount = columnCountOf(table)
  const row = table.rows[rowIndex]
  if (row.cells.length > columnCount) return true
  const widthsWithout = new Array<number>(columnCount).fill(1)
  table.rows.forEach((other, index) => {
    if (index === rowIndex || !isContentRow(table, index)) return
    other.cells.forEach((cell, column) => {
      if (column < columnCount) widthsWithout[column] = Math.max(widthsWithout[column], cell.content.length)
    })
  })
  return row.cells.some((cell, column) => cell.content.length > widthsWithout[column])
}

/**
 * The row at `rowIndex` padded to the table's columns and widths, with missing
 * cells added. Only for a row that does not stretch the table
 * (rowStretchesTable), whose cells therefore all fit the existing columns.
 */
export function tidyRowText(table: MarkdownTable, rowIndex: number): string {
  const columnCount = columnCountOf(table)
  const widths = columnWidthsOf(table, columnCount)
  const row = table.rows[rowIndex]
  return renderContentRow(row.cells.map((cell) => cell.content), widths)
}

/**
 * A table as data: the content of every content row (header first, divider
 * excluded), and the divider's markers -- null when the table has no
 * divider yet. What the structural edits (move a row or a column, delete a
 * column) operate on, and what every whole-table rewrite is rendered from,
 * so a restructure and a tidy lay a table out in exactly the same way.
 */
export interface TableGrid {
  rows: string[][]
  markers: TableMarker[] | null
}

export function gridOf(table: MarkdownTable): TableGrid {
  const rows = table.rows
    .filter((_, rowIndex) => isContentRow(table, rowIndex))
    .map((row) => row.cells.map((cell) => cell.content))
  return { rows, markers: table.hasDivider ? table.rows[1].cells.map((cell) => markerOf(cell.content)) : null }
}

/** The table row index of a grid row: the divider sits between grid rows 0 and 1. */
export function tableRowOfGridRow(table: MarkdownTable, gridRow: number): number {
  return table.hasDivider && gridRow > 0 ? gridRow + 1 : gridRow
}

/** The grid row of a content row's table index (the inverse of tableRowOfGridRow). */
export function gridRowOfTableRow(table: MarkdownTable, rowIndex: number): number {
  return table.hasDivider && rowIndex > 1 ? rowIndex - 1 : rowIndex
}

/**
 * The grid laid out as table text: every row given the widest cell count,
 * every column padded to its widest content, the divider (when there is one)
 * under the first row with its markers as they were. Joined
 * with `\n`, to replace the table from its first row's start to its last
 * row's end.
 */
export function renderGrid(grid: TableGrid): string {
  const { rows, markers } = squared(grid)
  const widths = new Array<number>(columnCountOfGrid(grid)).fill(1)
  for (const row of rows) row.forEach((content, column) => { widths[column] = Math.max(widths[column], content.length) })
  const lines = rows.map((row) => renderContentRow(row, widths))
  if (markers) lines.splice(1, 0, renderDividerRow(markers))
  return lines.join('\n')
}

/** Every line of the table re-laid out (renderGrid over the table as it stands). */
export function tidyTableText(table: MarkdownTable): string {
  return renderGrid(gridOf(table))
}

function columnCountOfGrid(grid: TableGrid): number {
  return grid.rows.reduce((count, row) => Math.max(count, row.length), 0)
}

/**
 * A marker for a column the divider does not have yet: as long as the others
 * are on average, minimal ones aside, so a new column gets an even share of a table whose widths
 * are set, and leaves the widths to the content in one whose are not.
 */
function newColumnMarker(markers: readonly TableMarker[]): TableMarker {
  const minimal = minimalColumnsOf(markers)
  const measured = markers.filter((_, index) => !minimal[index])
  const total = measured.reduce((sum, marker) => sum + marker.dashes, 0)
  return { alignment: 'none', dashes: Math.round(total / measured.length) }
}

/** Every row and the divider extended to the full column count, so a column exists everywhere before it is moved. */
function squared(grid: TableGrid): TableGrid {
  const columnCount = columnCountOfGrid(grid)
  const { rows, markers } = grid
  return {
    rows: rows.map((row) => [...row, ...new Array<string>(columnCount - row.length).fill('')]),
    markers: markers && markers.length < columnCount
      ? [...markers, ...new Array<TableMarker>(columnCount - markers.length).fill(newColumnMarker(markers))]
      : markers,
  }
}

/** The grid with column `from` moved to position `to`, its marker going with it. */
export function moveGridColumn(grid: TableGrid, from: number, to: number): TableGrid {
  const full = squared(grid)
  const move = <T>(items: T[]) => {
    const next = [...items]
    const [moved] = next.splice(from, 1)
    next.splice(to, 0, moved)
    return next
  }
  return { rows: full.rows.map(move), markers: full.markers ? move(full.markers) : null }
}

/** The grid with row `from` moved to position `to`. Row 0 is the header, so moving a row there makes it the header. */
export function moveGridRow(grid: TableGrid, from: number, to: number): TableGrid {
  const rows = [...grid.rows]
  const [moved] = rows.splice(from, 1)
  rows.splice(to, 0, moved)
  return { rows, markers: grid.markers }
}

/** The grid without column `column`, or null when that was its only column. */
export function deleteGridColumn(grid: TableGrid, column: number): TableGrid | null {
  const full = squared(grid)
  if (columnCountOfGrid(full) <= 1) return null
  return {
    rows: full.rows.map((row) => row.filter((_, index) => index !== column)),
    markers: full.markers ? full.markers.filter((_, index) => index !== column) : null,
  }
}

export function tableFrom(table: MarkdownTable): number {
  return table.rows[0].lineFrom
}

export function tableTo(table: MarkdownTable): number {
  return table.rows[table.rows.length - 1].lineTo
}
