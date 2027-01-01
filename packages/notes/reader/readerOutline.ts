/**
 * A TEXT AS THE READER'S PROGRESS BARS SHOW IT (ReaderProgressBar.tsx): where
 * its chapters are, counted in characters of the source. A font or the turning
 * of the phone moves every pixel and page of a text and none of its
 * characters, so a page is the stretch between the characters it starts and
 * ends at.
 *
 * A chapter is a `##`; what stands before the first one is a chapter of its
 * own. In a text with a `#` for every chapter (chapters.ts) those are.
 */
import type { NoteChapter } from '../text/chapters'
import { START_OF_NOTE, type ReaderPlace } from './readerPlace'

/** A stretch of the text, from its first character to the one after its last. */
export interface OutlineSpan { from: number; to: number }
export interface ReadSpan extends OutlineSpan {
  /** Its last character that is no space: what its last page ends with. */
  last: number
}

export interface ReaderOutline {
  /** The whole text. None of an empty text. */
  book: ReadSpan | null
  chapters: readonly ReadSpan[]
  /** The stretch between two places, null being the text's start and its end. */
  spanOf: (from: ReaderPlace | null, to: ReaderPlace | null) => OutlineSpan
  placeOf: (at: number) => ReaderPlace
}

export function outlineOf(text: string, chapters: readonly NoteChapter[]): ReaderOutline {
  const lineStarts = [0]
  for (let at = text.indexOf('\n'); at >= 0; at = text.indexOf('\n', at + 1)) lineStarts.push(at + 1)
  const startOf = (line: number) => lineStarts[line] ?? text.length
  /** The line's own characters, without its break. */
  const lengthOf = (line: number) => Math.max(0, (line + 1 < lineStarts.length ? lineStarts[line + 1] - 1 : text.length) - startOf(line))

  const from = chapters.length > 0 ? startOf(chapters[0].line) : 0
  const to = Math.max(from, text.trimEnd().length)
  const headings = chapters.flatMap(({ line, level, sections }) => [...(level === null ? [] : [{ line, level }]), ...sections])
  const chapterLevel = headings.filter(({ level }) => level === 1).length > 1 ? 1 : 2

  const withLast = (span: OutlineSpan): ReadSpan => {
    let last = span.to - 1
    while (last > span.from && /\s/.test(text[last])) last -= 1
    return { ...span, last }
  }

  const spans: OutlineSpan[] = [{ from, to }]
  for (const { line, level } of headings) {
    const at = startOf(line)
    if (level > chapterLevel || at <= from) continue
    spans[spans.length - 1].to = at
    spans.push({ from: at, to })
  }

  const offsetOf = ({ line, into }: ReaderPlace) => startOf(line) + Math.round(Math.max(0, Math.min(1, into)) * lengthOf(line))
  const within = (at: number) => Math.max(from, Math.min(to, at))
  return {
    book: to > from ? withLast({ from, to }) : null,
    chapters: to > from ? spans.map(withLast) : [],
    spanOf: (start, end) => ({ from: start ? within(offsetOf(start)) : from, to: end ? within(offsetOf(end)) : to }),
    placeOf: (at) => {
      if (at <= from) return START_OF_NOTE
      // The last line that starts at or before it.
      let low = 0
      let high = lineStarts.length - 1
      while (low < high) {
        const middle = (low + high + 1) >> 1
        if (lineStarts[middle] <= at) low = middle
        else high = middle - 1
      }
      const length = lengthOf(low)
      return { line: low, into: length > 0 ? Math.min(1, (at - lineStarts[low]) / length) : 0 }
    },
  }
}

/** The stretch the bar `part` shows while the reader is on a page that starts at character `at`. */
export function shownSpan(outline: ReaderOutline, part: 'book' | 'chapter', at: number): ReadSpan | null {
  return part === 'book' ? outline.book : outline.chapters.find(({ to }) => at < to) ?? outline.chapters.at(-1) ?? null
}
