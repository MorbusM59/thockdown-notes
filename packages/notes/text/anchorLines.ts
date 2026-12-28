// The line of a note an anchor names: a heading's own, or one the reader
// wrote. Apart from the reader, so that opening a note at a place needs no
// markdown renderer.
import { findHeadingAnchorLine, parseHeadingAnchorFragment } from './tableOfContentsText'

function escapeRegExpLiteral(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Exact match only — a link to `#anchor-id` resolves only a `](#anchor-id)` definition with that exact id. */
export function noteContainsAnchorDefinition(contentText: string, anchorId: string): boolean {
  const pattern = new RegExp(`\\]\\(#${escapeRegExpLiteral(anchorId)}\\)`)
  return pattern.test(contentText)
}

/**
 * 0-indexed source line of a `](#anchor-id)` definition, or null if absent --
 * same exact-match rule as noteContainsAnchorDefinition, and the same
 * 0-indexed-line convention PreviewBlockSplit.ts uses for `startLine`. Lets
 * preview-link navigation resolve a target block index before the anchor's
 * own element is necessarily mounted (see scrollToAnchorInPreview).
 */
export function findAnchorDefinitionLine(contentText: string, anchorId: string): number | null {
  const pattern = new RegExp(`\\]\\(#${escapeRegExpLiteral(anchorId)}\\)`)
  const match = pattern.exec(contentText)
  if (!match) return null
  let line = 0
  for (let index = 0; index < match.index; index += 1) {
    if (contentText.charCodeAt(index) === 10 /* \n */) {
      line += 1
    }
  }
  return line
}

/** The source line an anchor's id names in `text`: a heading's own anchor (`heading:`), or one the reader wrote (`[Anchor Text](#id)`). Null when it is not there. */
export function resolveAnchorSourceLine(text: string, anchorId: string): number | null {
  const headingSlug = parseHeadingAnchorFragment(anchorId)
  if (headingSlug !== null) return findHeadingAnchorLine(text, headingSlug)
  return noteContainsAnchorDefinition(text, anchorId) ? findAnchorDefinitionLine(text, anchorId) : null
}
