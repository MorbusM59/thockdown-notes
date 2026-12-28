import { isTableLine } from '../text/MarkdownTable'
import type { EditorSelectionState, EditorTextEdit } from './EditorContract'
import { resolveMarkdownSelectionContextIncremental, type InlineStateLineCache } from './MarkdownContext'

/** The formats the caret is in: what the buttons for them are lit by, in every app that has some. */
export interface SelectionFormats {
  readonly bold: boolean
  readonly italic: boolean
  readonly strikethrough: boolean
  readonly inlineCode: boolean
  readonly codeBlock: boolean
  /** 1 to 6, or 0 outside a heading. */
  readonly headingLevel: number
  readonly bulletedList: boolean
  readonly numberedList: boolean
  readonly checklist: boolean
  readonly blockquote: boolean
  /** In a table line outside code: the table button then tidies the table rather than starting one. */
  readonly table: boolean
}

/**
 * Reads them, from `cache` as far as it still fits (and `change`, the edit
 * that led to `text`, where it is known), and gives back the cache for the
 * next reading. The formats are flags on purpose: the resolver's own answer
 * holds pieces of the text, and with them all of it.
 */
export function readSelectionFormats(
  text: string,
  selection: EditorSelectionState,
  cache: InlineStateLineCache | null,
  change: { previousText: string; edit: EditorTextEdit } | null,
): { formats: SelectionFormats; cache: InlineStateLineCache } {
  const { context: { inline, line }, cache: nextCache } = resolveMarkdownSelectionContextIncremental(text, selection, cache, change)
  const checklist = /^\s*(?:>\s*)*[-*+]\s+\[[ xX]\]\s+/.test(line.lineText)
  return {
    formats: {
      bold: inline.inBold,
      italic: inline.inItalic,
      strikethrough: inline.inStrikethrough,
      inlineCode: inline.inInlineCode,
      codeBlock: inline.inFencedCodeBlock,
      headingLevel: line.headingLevel,
      bulletedList: line.listKind === 'unordered' && !checklist,
      numberedList: line.listKind === 'ordered',
      checklist,
      blockquote: line.blockquoteDepth > 0,
      table: isTableLine(line.lineText) && !inline.inFencedCodeBlock,
    },
    cache: nextCache,
  }
}
