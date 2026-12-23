import { history, undo, redo } from '@codemirror/commands'
import { EditorState, type StateCommand } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { insertTableOfContentsBlock, noteHasTableOfContents, refreshTableOfContents, removeTableOfContents } from './noteTableOfContents'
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
        if (!noteHasTableOfContents(text, 1, 2)) break
        expect(refreshTableOfContents(text, 1, 2, Number.MAX_SAFE_INTEGER).startsWith(text.slice(0, text.indexOf('- passport')).trimEnd())).toBe(true)
        const edited = before.slice(0, from) + insert + before.slice(to)
        expect(text.slice(text.indexOf('- passport'))).toBe(edited.slice(edited.indexOf('- passport')))
      }
    }
  })
})

describe('removing it', () => {
  it('leaves the reader\'s list under it', () => {
    expect(removeTableOfContents(withToc, 1, 2)).toBe('# Trip\n\n- passport\n- tickets\n\n## Day\n\nWalk.')
    expect(removeTableOfContents(withToc.replace('- Day\n\n', '- Day\n'), 1, 2)).toContain('# Trip\n\n- passport\n- tickets')
  })
})
