// WHERE A NOTE WAS LAST EDITED, and what stands there: read off the newest of
// its stored undo steps, so nothing is stored for it.

import { stripMarkdownInlineFormatting } from '../text/tableOfContentsText'

/**
 * The end, in the note's text as it is, of what the edit that `step` takes back
 * put there; null where a step says nothing of it. A step
 * (editor/storedUndoHistory.ts) holds its changes as a CodeMirror change set:
 * a number for characters that stay, a list beginning with how many go.
 */
export function endOfLastChange(step: string): number | null {
  const changes = changesOf(step)
  if (!Array.isArray(changes)) return null
  let at = 0
  let end: number | null = null
  for (const part of changes as unknown[]) {
    const length: unknown = Array.isArray(part) ? part[0] : part
    if (typeof length !== 'number') return null
    at += length
    if (Array.isArray(part)) end = at
  }
  return end
}

/** Undefined for a step that cannot be read: what a list says of a note must not keep the list away. */
function changesOf(step: string): unknown {
  try {
    return (JSON.parse(step) as { changes?: unknown } | null)?.changes
  } catch {
    return undefined
  }
}

/** The most of a sentence that is kept, and how far back its start is looked for. */
const SENTENCE_LENGTH = 400
const LOOKED_BACK = 4000

/** What a line begins with that is its markup: headings, quotes, lists, tasks. */
const LINE_MARKUP = /^\s*(?:(?:#{1,6}|>|[-*+]|\d+[.)])(?:\s+|$))*(?:\[[ xX]\](?:\s+|$))?/
const SENTENCE_END = /[.!?…]["'”’»)\]*_]*\s+/g

/** The text before `end` from the start of its sentence, or of its line; the line above's where there is nothing in that one but markup. */
function sentenceBefore(text: string, end: number): string {
  for (const line of text.slice(Math.max(0, end - LOOKED_BACK), end).split('\n').reverse()) {
    const words = line.trimEnd().replace(LINE_MARKUP, '')
    const last = [...words.matchAll(SENTENCE_END)].at(-1)
    const sentence = stripMarkdownInlineFormatting(last ? words.slice(last.index + last[0].length) : words)
    if (sentence !== '') return sentence.slice(0, SENTENCE_LENGTH)
  }
  return ''
}

/** The sentence last written in, up to the last character put there; the note's last one where that is not known. */
export function lastChangeOf(text: string, step: string | null): string {
  const end = step === null ? null : endOfLastChange(step)
  return (end !== null && end <= text.length && sentenceBefore(text, end)) || sentenceBefore(text, text.length)
}
