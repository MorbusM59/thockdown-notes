/**
 * A LETTER THAT CAN STILL CHANGE: the one a thumb has just typed and is still
 * on. It is in the text from the moment the thumb landed, so typing waits for
 * nothing; what the thumb does next amends it (thumbKeyboard/keyDrag.ts). It
 * is known by its place, which follows whatever else is typed meanwhile.
 */
import type { EditorTextEdit } from '@thockdown/notes/editor/EditorContract'

export type Amendment =
  | { readonly kind: 'as typed' }
  | { readonly kind: 'become'; readonly text: string }
  /** The letter goes, and the last of `among` before it is a capital: in the word it was typed in, or the one before. */
  | { readonly kind: 'capitalize earlier'; readonly among: string }

export const AS_TYPED: Amendment = { kind: 'as typed' }

/** One character for one: 'ß' has a capital, which `toUpperCase` does not know. */
export function capitalOf(character: string): string {
  if (character === 'ß') return 'ẞ'
  const capital = character.toUpperCase()
  return capital.length === character.length ? capital : character
}

/** The word a text ends in, which may have no letter yet, and the word before it. */
const LAST_TWO_WORDS = /(?:[\p{L}\p{M}\p{N}'’]+[^\p{L}\p{M}\p{N}'’]+)?[\p{L}\p{M}\p{N}'’]*$/u
/** Longer than any two words worth the search. */
const REACH = 200

/** Where the last of the small letters `among` stands in the last two words before `end`, or -1. */
export function findEarlier(text: string, end: number, among: string): number {
  const before = text.slice(Math.max(0, end - REACH), end)
  const words = LAST_TWO_WORDS.exec(before)?.[0] ?? ''
  for (let i = words.length - 1; i >= 0; i -= 1) if (among.includes(words[i]) && capitalOf(words[i]) !== words[i]) return end - words.length + i
  return -1
}

export class LetterInText {
  /** What stands there now; '' while the letter is taken out. */
  private now: string
  /** The earlier letter that was made a capital, as it was. */
  private raised: { at: number; was: string } | null = null
  /** Something else changed the letter: it is no longer the thumb's. */
  private lost = false
  /** Where its own amendment begins, while that is being made. */
  private amendingFrom: number | null = null

  constructor(private readonly typed: string, private at: number) {
    this.now = typed
  }

  /** The text changed by `edits`, in its places before them; null when they are not known. */
  follow(edits: readonly EditorTextEdit[] | null): void {
    if (this.lost) return
    if (edits === null) {
      this.lost = true
      return
    }
    // Its own amendment, which may come with an edit of the editor's own further up: a table of contents.
    const first = this.amendingFrom
    if (first !== null) {
      const shift = edits.reduce((sum, { from, to, insert }) => (from < first && to <= first ? sum + insert.length - (to - from) : sum), 0)
      this.at += shift
      if (this.raised) this.raised.at += shift
      return
    }
    const moved = (at: number, length: number) => edits.reduce((sum, { from, to, insert }) => {
      if (from >= at + length) return sum
      if (to <= at) return sum + insert.length - (to - from)
      return NaN
    }, at)
    this.at = moved(this.at, this.now.length)
    if (this.raised) this.raised.at = moved(this.raised.at, 1)
    this.lost = Number.isNaN(this.at) || Number.isNaN(this.raised?.at)
  }

  /** `apply` makes the changes in the text given, and says whether it did. True when the text changed. */
  amend(to: Amendment, text: string, apply: (changes: EditorTextEdit[], expectedText: string) => boolean): boolean {
    const { at, now, raised } = this
    if (this.lost || !text.startsWith(now, at)) return false
    // Asked again, it would find the letter before the one it has made a capital.
    if (raised && to.kind === 'capitalize earlier') return false
    const earlier = to.kind === 'capitalize earlier' ? findEarlier(text, at, to.among) : -1
    const next = to.kind === 'become' ? to.text : earlier < 0 ? this.typed : ''
    const changes: EditorTextEdit[] = []
    if (raised) changes.push({ from: raised.at, to: raised.at + 1, insert: raised.was })
    if (earlier >= 0) changes.push({ from: earlier, to: earlier + 1, insert: capitalOf(text[earlier]) })
    if (next !== now) changes.push({ from: at, to: at + now.length, insert: next })
    if (changes.length === 0) return false
    // Set first: the text tells of the change while it is made.
    this.now = next
    this.raised = earlier >= 0 ? { at: earlier, was: text[earlier] } : null
    this.amendingFrom = Math.min(...changes.map(({ from }) => from))
    const done = apply(changes, text)
    this.amendingFrom = null
    if (!done) this.lost = true
    return done
  }
}
