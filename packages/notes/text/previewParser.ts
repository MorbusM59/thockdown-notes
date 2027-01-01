import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import type { MdastAstNode } from './mdastShape'

/**
 * The Markdown the render view shows, parsed and not rendered: the grammar
 * PreviewMarkdown.tsx's ReactMarkdown calls use, so whatever asks this about
 * a text gets the answer the reader sees.
 */
const previewParser = unified().use(remarkParse).use(remarkGfm).freeze()

/** A text of any length: the worker's (wholeDocumentParse.contract.test.ts). */
export function parsePreviewMarkdown(text: string): MdastAstNode {
  return previewParser.parse(text) as MdastAstNode
}

/** The longest text that is parsed on a key press. */
export const PREVIEW_PASSAGE_MAX = 20_000

/** A paragraph or the like, for the main thread; null when it is too long to parse there. */
export function parsePreviewPassage(text: string): MdastAstNode | null {
  return text.length > PREVIEW_PASSAGE_MAX ? null : parsePreviewMarkdown(text)
}
