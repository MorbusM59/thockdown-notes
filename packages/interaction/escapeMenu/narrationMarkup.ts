// The narration's own markup, and nothing else.
//
// A mode's narration reads `**[what you did]:** *what happened*`, with any
// NUMBER in the description bold AND italic. That is the whole vocabulary
// for prose: bold for the action, italic for the outcome, both for a figure.
//
// It also carries ICONS, because one of them says what a sentence of prose
// would. A combat action is who acted, then a pill for each thing that
// came of it: a glyph and a number, learned once, against a line they have to
// re-read every round. Both live in ONE string because narration is
// persisted state (model/gameState.ts) and a structured pill would be a
// second serialisation format for the same sentence.
//
// It is NOT Markdown and must not become one. This text goes in a pill on a
// bar one line high, so a heading or a list would have nowhere to be, and
// reaching for the real renderer would drag a parser onto a path that shows
// twelve words.
//
// The two prose marks NEST, which is the whole reason this is a toggle rather
// than a pair-matcher: a bold-italic figure is `**8**` inside a `*...*` run,
// and a flat scanner reading pairs left to right cannot see the inner pair at
// all -- it closes the outer italic on the first star of the inner mark and
// produces nonsense from there on. A mark only opens if its partner is
// somewhere ahead, so a stray asterisk stays a stray asterisk instead of
// italicising the rest of the line.
//
// AN ICON CARRIES ITS OWN WORD -- `[tq-icon tq-combat-landed-blow|hit]` -- and the parser
// will not open one without the pipe. A glyph is nothing to a screen reader,
// and the alternative to writing the word beside it is a table here mapping
// every icon the game might ever use to a noun: the same hand-maintained
// list, and the same drift, that the icon contract test and `sanitizeMenu`
// are each a standing complaint about. The author of the pill knows the word;
// nobody downstream does.
//
// The word may be EMPTY -- `[tq-icon tq-controls-back|]` -- and that is a
// DECISION rather than an omission, in the same spirit as a control declaring
// `data-secondary-press="none"`: the second half of a mirrored pair of arrows
// adds nothing a reader needs to hear, and saying so is not the same as
// forgetting to. A token with no pipe at all is not an icon and stays text,
// so the two cases cannot be confused.

/**
 * WHAT GOES BETWEEN TWO DESCRIPTIONS: a space, a bar, a space. It was two
 * spaces a side, which beside the pill's own gap cost about a character per
 * line on a strip that holds about sixty (escapeMenu/chapterBarWidth.ts).
 *
 * One string, used by the rendered separator and by the accessible name
 * alike, so the two cannot describe the same row differently. It was a
 * centre dot, which reads as an ornament between words; a bar reads as a
 * division between statements, which is what these are.
 *
 * The spaces are IN the string rather than in the margin, because the
 * accessible name is plain text and has no margins -- and a rule about what
 * separates two descriptions has to hold in both renderings or it is two
 * rules. `white-space: pre` on the span is what keeps them from collapsing.
 */
export const DETAIL_SEPARATOR = ' | '

/** One run of the line: either styled text, or one glyph standing in for a word. */
export type NarrationSpan =
  | { kind: 'text'; text: string; bold: boolean; italic: boolean }
  | { kind: 'icon'; icon: string; label: string }

/** `[tq-icon tq-combat-landed-blow|hit]`: icon classes, a pipe, and what it means. */
const ICON_PATTERN = /^(fa-[a-z0-9- ]+|tq-stat tq-[a-z]+|tq-icon tq-[a-z0-9-]+)\|([^\]]*)$/

export function parseNarration(text: string): NarrationSpan[] {
  const spans: NarrationSpan[] = []
  let plain = ''
  let bold = false
  let italic = false
  let index = 0

  const flush = () => {
    if (plain.length > 0) spans.push({ kind: 'text', text: plain, bold, italic })
    plain = ''
  }

  while (index < text.length) {
    if (text[index] === '[') {
      const close = text.indexOf(']', index)
      const token = close === -1 ? null : ICON_PATTERN.exec(text.slice(index + 1, close))
      // A bracket that is not a well-formed icon is a bracket. Same rule as
      // the unmatched asterisk below: markup that cannot be completed is
      // text, so a stray one shows itself rather than eating the line.
      if (token) {
        flush()
        spans.push({ kind: 'icon', icon: token[1], label: token[2] })
        index = close + 1
        continue
      }
      plain += '['
      index += 1
      continue
    }

    if (text[index] !== '*') {
      plain += text[index]
      index += 1
      continue
    }

    const isDouble = text.startsWith('**', index)
    const mark = isDouble ? '**' : '*'
    const open = isDouble ? bold : italic

    // A closer always closes. An opener only opens if it has a partner --
    // otherwise the character is just a character.
    if (!open && text.indexOf(mark, index + mark.length) === -1) {
      plain += mark
      index += mark.length
      continue
    }

    flush()
    if (isDouble) bold = !bold
    else italic = !italic
    index += mark.length
  }

  flush()
  return spans
}

/**
 * The line as WORDS -- what a screen reader is given, and what a tooltip
 * shows. Every icon contributes the word it was written with, so a pill made
 * entirely of glyphs still reads as a sentence rather than as a bare number.
 */
export function narrationText(spans: readonly NarrationSpan[]): string {
  return spans
    .map((span) => (span.kind === 'icon' ? span.label : span.text))
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * AN ENTRY'S TWO HALVES: the pill's own line, and the arithmetic behind it.
 *
 * Everything after the first newline is DETAIL -- what the pill's tooltip
 * says under the words, one line per fact. It rides inside the same string
 * rather than in a richer type on purpose: narration is a `string[]` all the
 * way down, through the director, the save and the sanitizer, and a shape
 * change there would ripple through every one of them to carry something only
 * the renderer reads.
 *
 * A pill with nothing to explain is exactly the string it always was, so
 * every existing entry keeps working without saying so.
 */
export function splitNarration(entry: string): { line: string; detail: string[] } {
  const [line, ...rest] = entry.split('\n')
  return { line, detail: rest.filter((row) => row.trim().length > 0) }
}

/** The inverse: a line and its working, as one entry. */
export function withDetail(line: string, detail: readonly string[]): string {
  const rows = detail.filter((row) => row.trim().length > 0)
  return rows.length > 0 ? [line, ...rows].join('\n') : line
}

/**
 * AN ENTRY CAN BE SEVERAL PILLS: who acted, then each thing that came of it,
 * read left to right. A blank line stands between two pills, which
 * `withDetail` never writes inside one, so an entry stays a plain string and
 * an entry of one pill is exactly what it always was.
 *
 * Every host draws an entry through `narrationPills`. The entry, not the
 * pill, is what a history counts and orders: one thing that happened.
 */
export function joinPills(pills: readonly string[]): string {
  return pills.join('\n\n')
}

/** The pills of an entry, each split into its line and its working. */
export function narrationPills(entry: string): { line: string; detail: string[] }[] {
  return entry.split('\n\n').map(splitNarration)
}
