import { history, undo, redo } from '@codemirror/commands'
import { EditorState, Transaction, type StateCommand } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { findTableOfContents, insertTableOfContentsBlock, removeTableOfContents } from './noteTableOfContents'
import { createTableOfContentsUpkeep } from './tableOfContentsUpkeep'

const LEVELS = { titleLevel: 1, tocLevel: 2 }

function editorOn(doc: string, isOwnEdit = true) {
  let state = EditorState.create({ doc, extensions: [createTableOfContentsUpkeep(() => LEVELS, () => isOwnEdit), history()] })
  const run = (command: StateCommand) => command({ state, dispatch: (tr) => { state = tr.state } })
  return {
    text: () => state.doc.toString(),
    /** The text with `|` at the caret. */
    shown: () => `${state.sliceDoc(0, state.selection.main.head)}|${state.sliceDoc(state.selection.main.head)}`,
    /** Types at the end of `after`, one character at a time, the caret where the editor left it. */
    type: (after: string, typed: string) => {
      const at = state.doc.toString().indexOf(after) + after.length
      state = state.update({ selection: { anchor: at } }).state
      for (const char of typed) state = state.update({ ...state.replaceSelection(char), userEvent: 'input.type' }).state
    },
    /** Selects `target` and types over it. */
    typeOver: (target: string, typed: string) => {
      const at = state.doc.toString().indexOf(target)
      state = state.update({ selection: { anchor: at, head: at + target.length } }).state
      for (const char of typed) state = state.update({ ...state.replaceSelection(char), userEvent: 'input.type' }).state
    },
    replace: (from: number, to: number, insert: string) => { state = state.update({ changes: { from, to, insert } }).state },
    undo: () => run(undo),
    redo: () => run(redo),
  }
}

const withToc = insertTableOfContentsBlock('# Trip\n\n- passport\n- tickets\n\n## Day\n\nWalk.', 1, 2)

describe('the table of contents of a note being edited', () => {
  it('follows a heading as it is typed, and the caret stays in the heading', () => {
    const editor = editorOn(withToc)
    editor.type('## Day', ' one two')
    expect(editor.shown()).toBe('# Trip\n\n## Table of Contents\n\n- Day one two\n\n- passport\n- tickets\n\n## Day one two|\n\nWalk.')
  })

  it('is undone and redone with the heading it follows', () => {
    const editor = editorOn(withToc)
    editor.type('## Day', ' one')
    const typed = editor.text()
    editor.undo()
    expect(editor.text()).toBe(withToc)
    editor.redo()
    expect(editor.text()).toBe(typed)
  })

  it('keeps a list written straight below it, with the blank line between them gone', () => {
    const editor = editorOn(withToc)
    const gap = editor.text().indexOf('\n- passport')
    editor.replace(gap, gap + 1, '')
    editor.type('## Day', 's')
    expect(editor.text()).toContain('- Days\n\n- passport\n- tickets\n')
  })

  it('gains and loses entries with the headings', () => {
    const editor = editorOn(withToc)
    editor.type('Walk.', '\n### Noon\n')
    expect(editor.text()).toContain('- Day\n  - Noon\n\n- passport')
    const at = editor.text().indexOf('### Noon')
    editor.replace(at, at + 4, '')
    expect(editor.text()).toContain('- Day\n\n- passport')
  })

  it('drops the headings a code fence hides', () => {
    const editor = editorOn(withToc)
    const at = editor.text().indexOf('## Day')
    editor.replace(at, at, '```\n')
    expect(editor.text()).toContain('## Table of Contents\n\n\n- passport')
  })

  it('is started by typing its heading, above a list that stays the reader\'s', () => {
    const editor = editorOn('# Trip\n\n## Table of Content\n\n- passport\n\n## Day')
    editor.type('## Table of Content', 's')
    expect(editor.text()).toBe('# Trip\n\n## Table of Contents\n\n- Day\n\n- passport\n\n## Day')
  })

  it('leaves a note without one, and an edit made elsewhere, alone', () => {
    const plain = editorOn('# Trip\n\n## Day')
    plain.type('## Day', 's')
    expect(plain.text()).toBe('# Trip\n\n## Days')
    const remote = editorOn(withToc, false)
    remote.type('## Day', 's')
    expect(remote.text()).toContain('- Day\n')
  })

  it('never falls behind the headings or takes a line that is not its own, whatever is edited', () => {
    let seed = 20261223
    const random = (below: number) => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff
      return seed % below
    }
    const pieces = ['a', '#', '## ', '### ', '\n', '\n## New', ' ', 'word ', '\n\n', '```\n', '- mine\n']
    for (let run = 0; run < 40; run += 1) {
      const editor = editorOn(withToc)
      for (let step = 0; step < 40; step += 1) {
        const before = editor.text()
        // Below the block, where the reader's own text is.
        const from = before.indexOf('- passport') + 10 + random(before.length - before.indexOf('- passport') - 9)
        const to = Math.min(before.length, from + random(6))
        const insert = pieces[random(pieces.length)]
        editor.replace(from, to, insert)
        const text = editor.text()
        expect(findTableOfContents(text.split('\n'), LEVELS)?.list).not.toBeNull()
        const fresh = insertTableOfContentsBlock(removeTableOfContents(text, 1, 2), 1, 2)
        expect(text.slice(0, text.indexOf('- passport')).trimEnd()).toBe(fresh.slice(0, fresh.indexOf('- passport')).trimEnd())
        const edited = before.slice(0, from) + insert + before.slice(to)
        expect(text.slice(text.indexOf('- passport'))).toBe(edited.slice(edited.indexOf('- passport')))
      }
    }
  })
})

describe('an edit above it or beside it', () => {
  it('leaves the block where it is while the title is written anew', () => {
    const editor = editorOn(withToc)
    editor.typeOver('# Trip', '# New')
    expect(editor.shown()).toBe(withToc.replace('# Trip', '# New|'))
  })

  it('leaves the block where it is under a heading written above it, and goes on following', () => {
    const editor = editorOn(withToc)
    editor.replace(8, 8, '\n\n')
    editor.type('# Trip\n\n', '## Intro')
    expect(editor.shown()).toBe('# Trip\n\n## Intro|\n\n## Table of Contents\n\n- Intro\n- Day\n\n- passport\n- tickets\n\n## Day\n\nWalk.')
    editor.type('\n## Day', 's')
    expect(editor.text()).toContain('- Intro\n- Days\n\n- passport')
  })

  it('does not lose track of its list while the title is another level', () => {
    const editor = editorOn(insertTableOfContentsBlock('# Trip\n\n## Day\n\n## Night\n', 1, 2))
    editor.replace(0, 0, '#')
    editor.typeOver('\n## Night', '\n## Evening')
    editor.replace(0, 1, '')
    expect(editor.text()).toBe(insertTableOfContentsBlock('# Trip\n\n## Day\n\n## Evening\n', 1, 2))
  })

  it('takes in nothing typed on the lines around the heading being edited', () => {
    const editor = editorOn(withToc.replace('- passport\n- tickets\n\n', ''))
    const at = editor.text().indexOf('## Day')
    editor.replace(at, at, '\n')
    expect(editor.text()).toContain('- Day\n\n\n## Day')
  })

  const underHeading = (list: string) => `# Tool\n\n## Table of Contents\n\n${list}\n\n## Install\n\n## Use`
  it.each([
    ['links', '- [Install](#install)\n- [Use](#use)'],
    ['another bullet', '* Install\n* Use'],
    ['numbers', '1. Install\n2. Use'],
    ['their own words on an entry', '- Install\n- Use: how to run it'],
    ['an entry taken out and their own put in', '- Install\n- my own'],
    ['a sentence', 'Jump to what you need.'],
  ])('leaves a list the reader wrote under that heading alone: %s', (_name, list) => {
    const editor = editorOn(underHeading(list))
    editor.type('\n## Install', 'ing')
    expect(editor.text()).toBe(underHeading(list).replace('## Install', '## Installing'))
  })

  it('leaves a list alone once the reader has changed it, and follows again once it is as it was', () => {
    const editor = editorOn(withToc)
    editor.type('- Day', '!')
    editor.type('\n## Day', 's')
    expect(editor.text()).toContain('- Day!\n')
    editor.undo()
    editor.undo()
    editor.type('\n## Day', 's')
    expect(editor.text()).toContain('- Days\n')
  })

  it('knows its list with blank lines or a sentence before it', () => {
    const editor = editorOn(withToc)
    editor.type('## Table of Contents', '\n\n')
    editor.type('\n## Day', 's')
    expect(editor.text()).toBe('# Trip\n\n## Table of Contents\n\n\n\n- Days\n\n- passport\n- tickets\n\n## Days\n\nWalk.')
    editor.type('## Table of Contents\n', '\nJump to:')
    editor.type('\n## Day', ' of')
    expect(editor.text()).toContain('Jump to:\n\n\n- Day ofs\n\n- passport')
    expect(removeTableOfContents(editor.text(), 1, 2)).toContain('# Trip\n\nJump to:\n\n\n- passport')
  })

  it('fills an empty block when the note gets its first heading, above it or below', () => {
    const above = editorOn('# Trip\n\n## Table of Contents\n\nWalk.')
    above.replace(8, 8, '\n\n')
    above.type('# Trip\n\n', '## Intro')
    expect(above.text()).toBe('# Trip\n\n## Intro\n\n## Table of Contents\n\n- Intro\n\nWalk.')
    const below = editorOn('# Trip\n\n## Table of Contents\n')
    below.type('Contents\n', '\n## Day')
    expect(below.text()).toBe('# Trip\n\n## Table of Contents\n\n- Day\n\n## Day')
  })

  it('leaves the caret and undo of another view of the note where they were', () => {
    const doc = insertTableOfContentsBlock('# Trip\n\n## Day\n\nWalk far.\n\n## Night', 1, 2)
    let other = EditorState.create({ doc, extensions: [history()] })
    const far = doc.indexOf(' far')
    const deletion = other.update({ changes: { from: far, to: far + 4 }, selection: { anchor: far }, userEvent: 'delete' })
    other = deletion.state
    const mine = EditorState.create({ doc: other.doc, extensions: [createTableOfContentsUpkeep(() => LEVELS, () => true)] })
    const typed = mine.update({ changes: { from: mine.doc.length, insert: 's' } })
    // What CM6Editor.tsx's readTextEdits hands to the other views.
    const edits: Array<{ from: number; to: number; insert: string }> = []
    typed.changes.iterChanges((from, to, _fromB, _toB, inserted) => edits.push({ from, to, insert: inserted.toString() }))
    expect(edits).toHaveLength(2)
    other = other.update({ changes: edits, annotations: Transaction.addToHistory.of(false) }).state
    expect(other.doc.toString()).toBe(typed.state.doc.toString())
    expect(other.sliceDoc(0, other.selection.main.head).endsWith('\nWalk')).toBe(true)
    undo({ state: other, dispatch: (tr) => { other = tr.state } })
    expect(other.doc.toString()).toContain('\nWalk far.\n\n## Nights')
  })
})

describe('removing it', () => {
  it('leaves the reader\'s list under it', () => {
    expect(removeTableOfContents(withToc, 1, 2)).toBe('# Trip\n\n- passport\n- tickets\n\n## Day\n\nWalk.')
    expect(removeTableOfContents(withToc.replace('- Day\n\n', '- Day\n'), 1, 2)).toContain('# Trip\n\n- passport\n- tickets')
  })
})
