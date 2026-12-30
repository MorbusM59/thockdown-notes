/**
 * AN EDITED NOTE PUT BACK INTO ITS FILE'S TEXT. A note holds one character
 * per box (TextPolicy.ts), so an emoji, Asian script or a tab in the file is
 * missing or changed in the note, and writing the note as it stands would
 * take those out of the whole file. Only what was edited is written: every
 * other line keeps the file's own characters and line ending, and within an
 * edited line so does the text before, between and after the edits.
 */
import { isCanonicalInternalText, normalizeInternalText } from './TextPolicy'

interface Lines {
  texts: string[]
  /** The ending of each line; '' for the last. */
  ends: string[]
}

function linesOf(text: string): Lines {
  const texts: string[] = []
  const ends: string[] = []
  let from = 0
  for (const match of text.matchAll(/\r\n|[\n\r\u2028\u2029]/g)) {
    texts.push(text.slice(from, match.index))
    ends.push(match[0])
    from = match.index + match[0].length
  }
  texts.push(text.slice(from))
  ends.push('')
  return { texts, ends }
}

/** Up to this many comparisons the longest common run of lines is worked out exactly. */
const MAX_EXACT = 1_000_000

/** For each line of `after` between the given bounds the line of `before` it is, in order, written to `into`. */
function matchLines(before: readonly string[], after: readonly string[], into: Int32Array): void {
  const gaps: Array<[number, number, number, number]> = [[0, before.length, 0, after.length]]
  for (let gap = gaps.pop(); gap; gap = gaps.pop()) {
    let [a0, a1, b0, b1] = gap
    while (a0 < a1 && b0 < b1 && before[a0] === after[b0]) into[b0++] = a0++
    while (a0 < a1 && b0 < b1 && before[a1 - 1] === after[b1 - 1]) into[--b1] = --a1
    if (a0 === a1 || b0 === b1) continue
    if ((a1 - a0) * (b1 - b0) <= MAX_EXACT) {
      matchExactly(before, after, a0, a1, b0, b1, into)
      continue
    }
    const anchors = uniqueLinesInOrder(before, after, a0, a1, b0, b1)
    let [fromA, fromB] = [a0, b0]
    for (const [a, b] of anchors) {
      into[b] = a
      gaps.push([fromA, a, fromB, b])
      fromA = a + 1
      fromB = b + 1
    }
    if (anchors.length > 0) gaps.push([fromA, a1, fromB, b1])
    else matchForward(before, after, a0, a1, b0, b1, into)
  }
}

function matchExactly(before: readonly string[], after: readonly string[], a0: number, a1: number, b0: number, b1: number, into: Int32Array): void {
  const width = b1 - b0 + 1
  const longest = new Uint32Array((a1 - a0 + 1) * width)
  for (let a = a1 - 1; a >= a0; a -= 1) {
    for (let b = b1 - 1; b >= b0; b -= 1) {
      const at = (a - a0) * width + (b - b0)
      longest[at] = before[a] === after[b] ? longest[at + width + 1] + 1 : Math.max(longest[at + width], longest[at + 1])
    }
  }
  let [a, b] = [a0, b0]
  while (a < a1 && b < b1) {
    const at = (a - a0) * width + (b - b0)
    if (before[a] === after[b]) into[b++] = a++
    else if (longest[at + width] >= longest[at + 1]) a += 1
    else b += 1
  }
}

/** The lines that stand once in each text, as many of them as are in the same order in both. */
function uniqueLinesInOrder(before: readonly string[], after: readonly string[], a0: number, a1: number, b0: number, b1: number): Array<[number, number]> {
  const seen = new Map<string, { a: number; b: number }>()
  for (let a = a0; a < a1; a += 1) seen.set(before[a], { a: seen.has(before[a]) ? -1 : a, b: -1 })
  for (let b = b0; b < b1; b += 1) {
    const line = seen.get(after[b])
    if (line) line.b = line.b === -1 ? b : -2
  }
  const pairs = [...seen.values()].filter(({ a, b }) => a >= 0 && b >= 0).sort((one, other) => one.a - other.a)
  // The longest run rising in `b` too: the last pair of the best run of each length, and what comes before it.
  const tails: number[] = []
  const previous = new Int32Array(pairs.length)
  pairs.forEach(({ b }, index) => {
    let low = 0
    for (let high = tails.length; low < high;) {
      const middle = (low + high) >> 1
      if (pairs[tails[middle]].b < b) low = middle + 1
      else high = middle
    }
    previous[index] = low === 0 ? -1 : tails[low - 1]
    tails[low] = index
  })
  const run: Array<[number, number]> = []
  for (let index = tails.at(-1) ?? -1; index >= 0; index = previous[index]) run.push([pairs[index].a, pairs[index].b])
  return run.reverse()
}

/** Each line of `after` with the next line of `before` like it. */
function matchForward(before: readonly string[], after: readonly string[], a0: number, a1: number, b0: number, b1: number, into: Int32Array): void {
  const places = new Map<string, number[]>()
  for (let a = a1 - 1; a >= a0; a -= 1) places.set(before[a], [...(places.get(before[a]) ?? []).slice(-64), a])
  let from = a0
  for (let b = b0; b < b1; b += 1) {
    const left = places.get(after[b])
    while (left && left.length > 0 && left[left.length - 1] < from) left.pop()
    const a = left?.pop()
    if (a === undefined) continue
    into[b] = a
    from = a + 1
  }
}

/** One edit: `shown` from `from` to `to` became `edited` from `start` to `end`. */
interface Change {
  from: number
  to: number
  start: number
  end: number
}

/** The single change between the given bounds, without what both texts begin and end with. */
function trimmed(shown: string, edited: string, { from, to, start, end }: Change): Change {
  while (from < to && start < end && shown[from] === edited[start]) { from += 1; start += 1 }
  while (from < to && start < end && shown[to - 1] === edited[end - 1]) { to -= 1; end -= 1 }
  return { from, to, start, end }
}

/** `change` taken apart at the pieces, as `pattern` cuts them, that are in both of its texts. */
function split(shown: string, edited: string, change: Change, pattern: RegExp): Change[] {
  if (change.from === change.to || change.start === change.end) return [change]
  const before = shown.slice(change.from, change.to).match(pattern) ?? []
  const after = edited.slice(change.start, change.end).match(pattern) ?? []
  const source = new Int32Array(after.length).fill(-1)
  matchLines(before, after, source)
  const changes: Change[] = []
  let { from, start } = change
  let [at, piece] = [from, 0]
  let end = start
  after.forEach((text, index) => {
    if (source[index] >= 0) {
      while (piece < source[index]) at += before[piece++].length
      if (from < at || start < end) changes.push({ from, to: at, start, end })
      at += text.length
      piece += 1
      from = at
      start = end + text.length
    }
    end += text.length
  })
  if (from < change.to || start < change.end) changes.push({ from, to: change.to, start, end: change.end })
  return changes
}

const WORDS = /[\p{L}\p{N}]+|[^\p{L}\p{N}]/gu
const CHARACTERS = /[^]/g

/**
 * The edits that lead from `shown` to `edited`, in order. Whole words are
 * matched first, so that what is unchanged between two edits is found as
 * such, and then the characters of the words that were changed.
 */
function changesBetween(shown: string, edited: string): Change[] {
  const whole = trimmed(shown, edited, { from: 0, to: shown.length, start: 0, end: edited.length })
  return split(shown, edited, whole, WORDS).flatMap((change) => split(shown, edited, trimmed(shown, edited, change), CHARACTERS))
}

/** `raw`, shown in the note as `shown`, changed as the note's text was to `edited`: what stands before, between and after the edits stays the file's. */
function editWithin(raw: string, shown: string, edited: string): string {
  if (raw === shown || edited === '') return edited
  // A letter with the marks written after it is one character of the note.
  const parts = raw.match(/\P{M}\p{M}*|\p{M}+/gu) ?? []
  const widths = parts.map((part) => normalizeInternalText(part).length)
  if (widths.reduce((sum, width) => sum + width, 0) !== shown.length) return edited

  let written = ''
  let part = 0
  /** Where `part` begins in `shown`. */
  let at = 0
  /** How much of `edited` is written. */
  let done = 0
  // What the note does not show at the edge of an edit goes with words that were taken out there, and stays where text was put in or lines were joined.
  let keepsEdge = true
  const keepUntil = (to: number, start: number, keepsEnd: boolean) => {
    const from = to - (start - done)
    while (part < parts.length && (at < from || (at === from && widths[part] === 0 && !keepsEdge))) at += widths[part++]
    // A part an edit reached into is written as the note shows it.
    written += edited.slice(done, done + Math.min(at, to) - from)
    while (part < parts.length && at + widths[part] <= to && (keepsEnd || at < to)) {
      written += parts[part]
      at += widths[part++]
    }
    written += edited.slice(start - Math.max(to - at, 0), start)
  }
  for (const { from, to, start, end } of changesBetween(shown, edited)) {
    const keepsEdges = shown.slice(from, to).trim() === ''
    keepUntil(from, start, keepsEdges)
    written += edited.slice(start, end)
    done = end
    keepsEdge = keepsEdges
  }
  keepUntil(shown.length, edited.length, true)
  return normalizeInternalText(written) === edited ? written : edited
}

/**
 * The text of the file `fileText` once the note read from it
 * (`normalizeInternalText`) was edited to `edited`; new lines end in
 * `lineEnding`. Read again, it is `edited` exactly.
 */
export function keepFileText(fileText: string, edited: string, lineEnding: string): string {
  const file = linesOf(fileText)
  if (isCanonicalInternalText(fileText.replace(/\r\n?/g, '\n')) && file.ends.every((end) => end === lineEnding || end === '')) {
    return lineEnding === '\n' ? edited : edited.replace(/\n/g, lineEnding)
  }
  const shown = file.texts.map(normalizeInternalText)
  const lines = edited.split('\n')
  const source = new Int32Array(lines.length).fill(-1)
  matchLines(shown, lines, source)

  let result = ''
  const write = (line: number, text: string, end: string | undefined) => {
    if (line === lines.length - 1) result += text
    // An empty line after one that ends in a lone \r: a \n here would make the two endings one.
    else if (text === '' && result.endsWith('\r') && (end || lineEnding) === '\n') result += '\r'
    else result += text + (end || lineEnding)
  }
  let next = 0
  for (let line = 0; line < lines.length;) {
    if (source[line] >= 0) {
      next = source[line] + 1
      write(line, file.texts[source[line]], file.ends[source[line]])
      line += 1
      continue
    }
    let until = line
    while (until < lines.length && source[until] < 0) until += 1
    const last = until < lines.length ? source[until] : file.texts.length
    // As many lines as there were: each is the one it was, changed. Else lines were split, joined, added or taken away.
    const edits = last - next === until - line
      ? lines.slice(line, until).map((text, index) => editWithin(file.texts[next + index], shown[next + index], text))
      : last > next
        ? editWithin(file.texts.slice(next, last).join('\n'), shown.slice(next, last).join('\n'), lines.slice(line, until).join('\n')).split('\n')
        : lines.slice(line, until)
    edits.forEach((text, index) => write(line + index, text, next + index < last ? file.ends[next + index] : undefined))
    line = until
  }
  return result
}
