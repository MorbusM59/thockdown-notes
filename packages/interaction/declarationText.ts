// The text every scroll curtain borrows its words from: the note bridge's
// spoof prose (apps/notes/src/scroll/scrollBridgeTexture.ts) and the song
// lists' spoof names (packages/visualizer/library/songListCurtain.ts).

import declarationMarkdown from './assets/hrd.md?raw'

/**
 * The Universal Declaration of Human Rights, in full.
 *
 * Published by the United Nations and freely reproducible with attribution;
 * the attribution belongs in the help guide rather than on the bridge, which
 * is meant to be glimpsed rather than read.
 *
 * In full rather than as one quoted article because one tile holds most of it
 * anyway -- ninety-seven lines at the width of an ordinary pane is around ten
 * thousand characters, and the Declaration is eleven -- so a reader who slows
 * the scroll down enough to read the bridge gets something that carries on
 * rather than something that loops every other line.
 *
 * The markdown is stripped rather than rendered: the bridge draws plain lines
 * of text, so heading hashes and rules would appear as literal characters in
 * the middle of the prose.
 */
export const DECLARATION_TEXT = declarationMarkdown
  .replace(/^#{1,6}\s+/gm, '')
  .replace(/^-{3,}$/gm, '')
  .replace(/\s+/g, ' ')
  .trim()

/** The Declaration's words fit for a name: letters only, four or more of them (no "the", "and"). */
export const DECLARATION_NAME_WORDS: readonly string[] = DECLARATION_TEXT
  .split(/\s+/)
  .map((word) => word.replace(/[^\p{L}]/gu, ''))
  .filter((word) => word.length >= 4)
