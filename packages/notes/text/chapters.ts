/**
 * THE CHAPTERS OF A BOOK KEPT IN ONE TEXT: read off its headings, which are
 * found as the generated Table of Contents finds them (tableOfContentsText.ts).
 *
 * A chapter is a heading of the highest level the text uses more than once,
 * or of a level above that; the headings below it are its sections. So a book
 * whose title is its one `#` has its `##` for chapters, and one written with a
 * `#` for every chapter has those.
 */
import { detachString } from './detachString'
import { listHeadings } from './tableOfContentsText'

export interface NoteSection {
  label: string
  /** The 0-based source line of the heading. */
  line: number
  /** How many # it has. */
  level: number
}

export interface NoteChapter {
  /** The heading's words, or null for what stands before the first heading. */
  label: string | null
  line: number
  level: number | null
  sections: readonly NoteSection[]
}

/** The chapters of `text` in order, the first being where the text begins. One entry, or none for an empty text, means it has no chapters to go between. */
export function listChapters(text: string): readonly NoteChapter[] {
  const headings = listHeadings(text)
  const counts = new Map<number, number>()
  for (const { level } of headings) counts.set(level, (counts.get(level) ?? 0) + 1)
  const repeated = [...counts].filter(([, count]) => count > 1).map(([level]) => level)
  // No level used twice: a title and one heading under it, say. Every heading then stands for itself.
  const chapterLevel = repeated.length > 0 ? Math.min(...repeated) : Infinity

  const start = firstLineOfText(text)
  if (start === null) return []
  const chapters: (NoteChapter & { sections: NoteSection[] })[] = []
  for (const { level, label, lineIndex } of headings) {
    // Kept as long as the note is open: its own characters, not a window onto the whole text (detachString.ts).
    const entry = { label: detachString(label), line: lineIndex, level }
    if (chapters.length === 0 && lineIndex > start) chapters.push({ label: null, line: start, level: null, sections: [] })
    if (level > chapterLevel && chapters.length > 0) chapters[chapters.length - 1].sections.push(entry)
    else chapters.push({ ...entry, sections: [] })
  }
  return chapters.length > 0 ? chapters : [{ label: null, line: start, level: null, sections: [] }]
}

/** Which of `chapters` source line `line` is in. */
export function chapterAt(chapters: readonly NoteChapter[], line: number): number {
  let at = 0
  while (at + 1 < chapters.length && chapters[at + 1].line <= line) at += 1
  return at
}

function firstLineOfText(text: string): number | null {
  const first = text.search(/\S/)
  return first < 0 ? null : lineOf(text, first)
}

/** The 0-based source line of the last words of `text`. */
export function lastLineOfText(text: string): number {
  let end = text.length
  while (end > 0 && /\s/.test(text[end - 1])) end -= 1
  return lineOf(text, end)
}

function lineOf(text: string, offset: number): number {
  let line = 0
  for (let at = text.indexOf('\n'); at >= 0 && at < offset; at = text.indexOf('\n', at + 1)) line += 1
  return line
}
