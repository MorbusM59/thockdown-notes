// THE LIST OF NOTES AS A FILTER HAS IT: every note's text in memory, so that a
// letter typed into the filter asks the database nothing. Told of the notes
// that changed (NoteStore.readNoteListing) and read by whoever shows the list.

import { lastChangeOf } from './lastChange'
import { stripMarkdownInlineFormatting } from '../text/tableOfContentsText'

export interface IndexedNote {
  id: string
  text: string
  tags: readonly string[]
  updatedAtMs: number
  /** The newest step its undo takes back, where the app stores them. */
  lastUndoStep: string | null
}

/** A note as the list shows it. */
export interface ListedNote {
  id: string
  title: string
  updatedAtMs: number
  /** The line of the text the filter met, where that is not the title. */
  line: string | null
  /** What was last written in it (lastChange.ts). */
  lastChange: string
  tags: readonly string[]
}

/** What a list calls a note: its first line with anything in it, without its markup. */
export function listTitleOf(text: string): string {
  const line = /\S[^\n]*/.exec(text)?.[0] ?? ''
  const title = stripMarkdownInlineFormatting(line.replace(/^(?:#{1,6}|>|[-*+]|\d+\.)\s+(?:\[[ xX]\]\s+)?/, '')).trim()
  return title.slice(0, 200) || 'Empty note'
}

export interface NoteFilter {
  /** Each somewhere in the title, the tags or the text. */
  words: string[]
  /** Each the beginning of a tag. */
  tags: string[]
}

/** Words apart by spaces, or together in quotes; one after a `#` is looked for in the tags alone. */
export function parseNoteFilter(query: string): NoteFilter {
  const terms = [...query.toLowerCase().matchAll(/(#?)(?:"([^"]*)"?|([^\s"]+))/g)].map(([, mark, quoted, word]) => ({ isTag: mark === '#', term: quoted ?? word }))
  const isTerm = ({ term }: { term: string }) => term.trim() !== '' && term !== '#'
  return {
    words: terms.filter((term) => !term.isTag && isTerm(term)).map(({ term }) => term),
    // As a tag is stored (normalizeTagName).
    tags: terms.filter((term) => term.isTag && isTerm(term)).map(({ term }) => term.trim().replace(/\s+/g, '-')),
  }
}

/** Characters of a line shown before what was met in it, and in all. */
const LINE_LEAD = 24
const LINE_LENGTH = 160

interface Entry extends Omit<IndexedNote, 'lastUndoStep'> {
  title: string
  lastChange: string
  /** The text in lower case, once it was looked through. */
  lowered: string | null
}

export class NoteIndex {
  private readonly entries = new Map<string, Entry>()
  /** Newest first; null once something changed. */
  private ordered: Entry[] | null = null

  set({ lastUndoStep, ...note }: IndexedNote): void {
    this.entries.set(note.id, { ...note, title: listTitleOf(note.text), lastChange: lastChangeOf(note.text, lastUndoStep), lowered: null })
    this.ordered = null
  }

  get(id: string): Pick<IndexedNote, 'text' | 'tags'> | undefined {
    return this.entries.get(id)
  }

  remove(id: string): void {
    if (this.entries.delete(id)) this.ordered = null
  }

  clear(): void {
    this.entries.clear()
    this.ordered = null
  }

  /** The notes `query` lets through, last edited first: those in the trash, or all others. */
  list(query: string, inTrash: boolean): ListedNote[] {
    this.ordered ??= [...this.entries.values()].sort((a, b) => b.updatedAtMs - a.updatedAtMs || (a.id < b.id ? 1 : -1))
    const filter = parseNoteFilter(query)
    return this.ordered.flatMap((entry) => {
      if (entry.tags.includes('deleted') !== inTrash) return []
      const met = lineMet(entry, filter)
      return met === undefined ? [] : [{ id: entry.id, title: entry.title, updatedAtMs: entry.updatedAtMs, line: met, lastChange: entry.lastChange, tags: entry.tags }]
    })
  }
}

/** The line the first word that is not in the title was met in, null when all are; undefined for a note the filter keeps out. */
function lineMet(entry: Entry, { words, tags }: NoteFilter): string | null | undefined {
  // Being in the trash is a tag every note there has, so it tells none of them apart.
  const own = entry.tags.filter((tag) => tag !== 'deleted')
  if (!tags.every((wanted) => own.some((tag) => tag.toLowerCase().startsWith(wanted)))) return undefined
  if (words.length === 0) return null
  const title = entry.title.toLowerCase()
  const text = entry.lowered ??= entry.text.toLowerCase()
  let at = -1
  for (const word of words) {
    const found = title.includes(word) ? -1 : text.indexOf(word)
    if (found < 0 && !title.includes(word) && !own.some((tag) => tag.toLowerCase().includes(word))) return undefined
    if (at < 0) at = found
  }
  return at < 0 ? null : lineAt(entry.text, text, at)
}

/** The line of `text` that `lowered`, its lower case, has at `at`. Found by its number: a letter's lower case can be longer. */
function lineAt(text: string, lowered: string, at: number): string {
  let number = 0
  for (let next = lowered.indexOf('\n'); next >= 0 && next < at; next = lowered.indexOf('\n', next + 1)) number += 1
  let from = 0
  for (; number > 0; number -= 1) from = text.indexOf('\n', from) + 1
  const end = text.indexOf('\n', from)
  const column = Math.max(0, at - (lowered.lastIndexOf('\n', at - 1) + 1) - LINE_LEAD)
  const line = text.slice(from, end < 0 ? undefined : end)
  // From the start of a word.
  const start = column === 0 ? 0 : line.indexOf(' ', column - 1) + 1 || column
  const shown = line.slice(Math.min(start, column + LINE_LEAD), column + LINE_LENGTH)
  return `${start > 0 ? '…' : ''}${stripMarkdownInlineFormatting(shown).trim()}`
}
