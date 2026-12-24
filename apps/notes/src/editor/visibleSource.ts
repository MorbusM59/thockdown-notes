import { parsePreviewPassage } from './previewParser'
import type { MdastAstNode } from './mdastShape'

/**
 * WHERE IN THE MARKDOWN EACH SHOWN CHARACTER IS WRITTEN, for one run of shown
 * text (a segment of PreviewVisibleText's projection).
 *
 * A run is seldom written as it is shown: a backslash escapes a character, an
 * entity stands for one, a code span has backticks, a quoted or indented line
 * a prefix, a fence its own line. So a replacement cannot count characters from
 * where the run starts. This walks the two texts side by side and says which
 * stretch of the Markdown each shown character is, and says "not known" rather
 * than guess, so nothing the reader cannot see is ever replaced.
 */
export type VisibleRunKind = 'text' | 'inlineCode' | 'code' | 'html'
  /** A web address that is its own link: shown as it is written, entities and backslashes included. */
  | 'address'
  /** The text of `[label]` or `[label][]`, which is also what finds the link's address: changed, the link is gone, so it has no place of its own. */
  | 'label'

/** Both hold one offset per shown character, from the start of the run's Markdown; -1 where it is not known. */
export interface VisibleSource {
  starts: Int32Array
  ends: Int32Array
}

const ENTITY = /&(?:#\d{1,7}|#[xX][0-9a-fA-F]{1,6}|[a-zA-Z][a-zA-Z0-9]{0,31});/y
const ESCAPABLE = /[!-/:-@[-`{-~]/
/** What a line of a quote or a list has before its text, which is not part of a run that goes on over it. */
const LINE_PREFIX = /[ \t>]*/y

const decodedEntities = new Map<string, string>()

/** What the Reader shows for an entity, asked of the parser it shows notes with; the entity itself where it knows none. */
function decodeEntity(entity: string): string {
  const known = decodedEntities.get(entity)
  if (known !== undefined) return known
  // A letter in front, because white space at the start of a line is dropped.
  let node: MdastAstNode | undefined = parsePreviewPassage(`x${entity}x`) ?? undefined
  while (node && typeof node.value !== 'string') node = node.children?.[0]
  const decoded = typeof node?.value === 'string' ? node.value.slice(1, -1) : entity
  decodedEntities.set(entity, decoded)
  return decoded
}

function leadingSpaces(text: string, at: number): number {
  let end = at
  while (text[end] === ' ' || text[end] === '\t') end += 1
  return end - at
}

/** A run of prose, or a code span between its backticks. */
function alignProse(written: string, shown: string, kind: 'text' | 'inlineCode', from: number, found: VisibleSource): void {
  let at = from
  for (let index = 0; index < shown.length; index += 1) {
    const character = shown[index]
    let length = 0
    let covers = 1
    if (kind === 'text' && written[at] === '&') {
      ENTITY.lastIndex = at
      const entity = ENTITY.exec(written)?.[0]
      const decoded = entity === undefined ? undefined : decodeEntity(entity)
      if (entity !== undefined && decoded !== entity && decoded && shown.startsWith(decoded, index)) {
        length = entity.length
        covers = decoded.length
      }
    } else if (written[at] === '\\' && written[at + 1] === character && (kind === 'text' ? ESCAPABLE.test(character) : character === '|')) {
      // In a code span only a table's own separator is escaped.
      length = 2
    }
    const breaks = character === '\n' || (kind === 'inlineCode' && character === ' ')
    if (length === 0 && breaks) {
      // A line of the paragraph ends here, perhaps behind spaces nobody sees.
      const spaces = character === '\n' ? leadingSpaces(written, at) : 0
      if (written[at + spaces] === '\n') {
        found.starts[index] = at
        at += spaces + 1
        found.ends[index] = at
        LINE_PREFIX.lastIndex = at
        const prefix = LINE_PREFIX.exec(written)?.[0].length ?? 0
        at += Math.max(0, prefix - leadingSpaces(shown, index + 1))
        continue
      }
    }
    if (length === 0) {
      if (written[at] !== character) return
      length = 1
    }
    for (let covered = 0; covered < covers; covered += 1) {
      found.starts[index + covered] = at
      found.ends[index + covered] = at + length
    }
    index += covers - 1
    at += length
  }
}

/** A block shown line for line: each shown line is the END of its written one, behind a quote's or a list's prefix. */
function alignLines(written: string, shown: string, isCode: boolean, found: VisibleSource): void {
  // A fence's own line is not shown.
  let at = isCode && /^(?:`{3,}|~{3,})/.test(written) ? written.indexOf('\n') + 1 : 0
  let index = 0
  for (const line of shown.split('\n')) {
    let end = written.indexOf('\n', at)
    if (end === -1) end = written.length
    const start = end - line.length
    if (start >= at && written.startsWith(line, start)) {
      for (let offset = 0; offset < line.length; offset += 1) {
        found.starts[index + offset] = start + offset
        found.ends[index + offset] = start + offset + 1
      }
    }
    index += line.length + 1
    at = end + 1
    if (at > written.length) return
  }
}

export function visibleSourceOf(kind: VisibleRunKind, written: string, shown: string): VisibleSource {
  const found = { starts: new Int32Array(shown.length).fill(-1), ends: new Int32Array(shown.length).fill(-1) }
  if (kind === 'label') return found
  if (kind === 'text') alignProse(written, shown, kind, 0, found)
  else if (kind === 'inlineCode') {
    const ticks = /^`+/.exec(written)?.[0].length ?? 0
    // One space inside the backticks is not shown where both ends have one.
    const padded = written.length - 2 * ticks > shown.length && /[ \n]/.test(written[ticks] ?? '') && /[ \n]/.test(written[written.length - ticks - 1] ?? '')
      && /[^ \n]/.test(written.slice(ticks, -ticks))
    alignProse(written, shown, kind, ticks + (padded ? 1 : 0), found)
  } else alignLines(written, shown, kind === 'code', found)
  return found
}
