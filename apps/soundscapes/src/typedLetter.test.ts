import { ChangeSet, Text } from '@codemirror/state'
import { readTextEdits } from '@thockdown/notes/editor/textEdits'
import { describe, expect, it } from 'vitest'
import type { EditorTextEdit } from '@thockdown/notes/editor/EditorContract'
import { AS_TYPED, findEarlier, LetterInText, type Amendment } from './typedLetter'

/** A text whose last character, or the one at `at`, was just typed. `upkeep`: an edit the editor adds to each amendment. */
function typed(start: string, at = start.length - 1, upkeep?: EditorTextEdit) {
  let text = start
  const letter = new LetterInText(start[at], at)
  const apply = (edits: readonly EditorTextEdit[]) => {
    // Told as the editor tells it, which makes one of two that touch.
    const changes = ChangeSet.of([...edits], text.length)
    const told = readTextEdits(changes, null)
    text = changes.apply(Text.of(text.split('\n'))).toString()
    letter.follow(told)
  }
  return {
    amend: (to: Amendment) => {
      letter.amend(to, text, (changes) => { apply(upkeep ? [upkeep, ...changes] : changes); return true })
      return text
    },
    edit: (from: number, to: number, insert: string) => { apply([{ from, to, insert }]); return text },
  }
}
const become = (text: string): Amendment => ({ kind: 'become', text })
const raise = (among: string): Amendment => ({ kind: 'capitalize earlier', among })

describe('the letter under a thumb', () => {
  it('becomes another one, and itself again', () => {
    const { amend } = typed('ha')
    expect(amend(become('ä'))).toBe('hä')
    expect(amend(become('à'))).toBe('hà')
    expect(amend(AS_TYPED)).toBe('ha')
  })

  it('goes and makes an earlier one a capital, and takes both back', () => {
    const { amend } = typed('hallo welth')
    expect(amend(raise('h'))).toBe('Hallo welt')
    expect(amend(AS_TYPED)).toBe('hallo welth')
  })

  it('does so right beside it', () => {
    const { amend } = typed('hh')
    expect(amend(raise('h'))).toBe('H')
    expect(amend(AS_TYPED)).toBe('hh')
    expect(amend(raise('h'))).toBe('H')
    expect(amend(raise('h'))).toBe('H')
    expect(amend(AS_TYPED)).toBe('hh')
    expect(amend(become('B'))).toBe('hB')
  })

  it('keeps to the capital it made, however often it is asked', () => {
    const { amend } = typed('xollo welo')
    expect(amend(raise('o'))).toBe('xollO wel')
    expect(amend(raise('o'))).toBe('xollO wel')
  })

  it('stays where there is no earlier one', () => {
    expect(typed('hallo dex').amend(raise('x'))).toBe('hallo dex')
  })

  it('is found again after what the other thumb types or deletes, and what changes above', () => {
    const one = typed('ab')
    one.edit(2, 2, 'c')
    one.edit(0, 0, 'xx')
    expect(one.amend(become('B'))).toBe('xxaBc')
    one.edit(0, 1, '')
    expect(one.amend(AS_TYPED)).toBe('xabc')
  })

  it('is no longer the thumb\'s once something else changed it', () => {
    const one = typed('ab')
    one.edit(1, 2, '')
    one.edit(1, 1, 'b')
    expect(one.amend(become('B'))).toBe('ab')
  })

  it('keeps its place when the editor adds an edit of its own further up', () => {
    const one = typed('list\nha', 6, { from: 0, to: 0, insert: '>>' })
    expect(one.amend(become('ä'))).toBe('>>list\nhä')
    expect(one.amend(AS_TYPED)).toBe('>>>>list\nha')
    expect(one.amend(raise('h'))).toBe('>>>>>>list\nH')
    expect(one.amend(AS_TYPED)).toBe('>>>>>>>>list\nha')
  })
})

describe('the earlier letter', () => {
  const found = (text: string, among: string) => findEarlier(text, text.length, among)
  it('is the last small one', () => {
    expect(found('anna', 'n')).toBe(2)
    expect(found('anNa', 'n')).toBe(1)
    expect(found('schön', 'oö')).toBe(3)
  })
  it('is in the word at the caret or the one before', () => {
    expect(found('one two three', 'w')).toBe(5)
    expect(found('one two three', 'n')).toBe(-1)
    expect(found('one two ', 'w')).toBe(5)
    expect(found('one two ', 'n')).toBe(-1)
    expect(found("it's fine", 's')).toBe(3)
  })
})
