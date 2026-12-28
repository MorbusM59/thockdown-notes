import { describe, expect, it } from 'vitest'
import type { EditorSelectionState } from './EditorContract'
import { resolveMarkdownEnterTransform, type EnterTransformEvent } from './EnterTransformPolicy'
import { normalizeInternalText } from '@thockdown/notes/text/TextPolicy'

function collapsedSelection(offset: number): EditorSelectionState {
  return {
    anchor: offset,
    focus: offset,
    start: offset,
    end: offset,
    isCollapsed: true,
  }
}

function buildEvent(
  text: string,
  selection: EditorSelectionState,
  overrides: Partial<EnterTransformEvent> = {},
): EnterTransformEvent {
  return {
    shiftKey: false,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    text,
    selection,
    ...overrides,
  }
}

describe('resolveMarkdownEnterTransform', () => {
  it('returns null when a modifier key is active', () => {
    const text = '- item'
    const selection = collapsedSelection(text.length)

    const result = resolveMarkdownEnterTransform(
      buildEvent(text, selection, { ctrlKey: true }),
    )

    expect(result).toBeNull()
  })

  it('continues markdown list items for plain Enter', () => {
    const text = '- item'
    const selection = collapsedSelection(text.length)

    const result = resolveMarkdownEnterTransform(buildEvent(text, selection))

    expect(result).not.toBeNull()
    expect(result?.text).toBe('- item\n- ')
    expect(result?.selection.anchor).toBe(result?.text.length)
    expect(result?.selection.focus).toBe(result?.text.length)
  })

  it('continues markdown checklist items for plain Enter', () => {
    const text = '- [ ] task'
    const selection = collapsedSelection(text.length)

    const result = resolveMarkdownEnterTransform(buildEvent(text, selection))

    expect(result).not.toBeNull()
    expect(result?.text).toBe('- [ ] task\n- [ ] ')
    expect(result?.selection.anchor).toBe(result?.text.length)
    expect(result?.selection.focus).toBe(result?.text.length)
  })

  it('continues markdown checked checklist items for plain Enter', () => {
    const text = '- [x] task'
    const selection = collapsedSelection(text.length)

    const result = resolveMarkdownEnterTransform(buildEvent(text, selection))

    expect(result).not.toBeNull()
    expect(result?.text).toBe('- [x] task\n- [ ] ')
    expect(result?.selection.anchor).toBe(result?.text.length)
    expect(result?.selection.focus).toBe(result?.text.length)
  })

  it('strips a duplicate bullet marker left over from a manually-wrapped list line', () => {
    const text = '- list item - list item'
    const selection = collapsedSelection('- list item'.length)

    const result = resolveMarkdownEnterTransform(buildEvent(text, selection))

    expect(result).not.toBeNull()
    expect(result?.text).toBe('- list item\n- list item')
  })

  it('strips excess whitespace along with the duplicate bullet marker', () => {
    const text = '- list item   -    list item'
    const selection = collapsedSelection('- list item'.length)

    const result = resolveMarkdownEnterTransform(buildEvent(text, selection))

    expect(result).not.toBeNull()
    expect(result?.text).toBe('- list item\n- list item')
  })

  it('strips a duplicate ordered marker left over from a manually-wrapped list line', () => {
    const text = '1. list item 2. list item'
    const selection = collapsedSelection('1. list item'.length)

    const result = resolveMarkdownEnterTransform(buildEvent(text, selection))

    expect(result).not.toBeNull()
    expect(result?.text).toBe('1. list item\n2. list item')
  })

  it.each([
    ['- Born in 1990. He left', '- Born in', '- Born in\n- 1990. He left'],
    ['1. Born in 1990. He left', '1. Born in', '1. Born in\n2. 1990. He left'],
    ['- 5 * 3 is 15', '- 5', '- 5\n- * 3 is 15'],
    ['- one - [ ] two', '- one', '- one\n- [ ] two'],
    ['- [ ] one - [ ] two', '- [ ] one', '- [ ] one\n- [ ] two'],
    ['- one -two', '- one', '- one\n- -two'],
  ])('splitting %j takes only a repeat of the marker it inserts', (text, before, expected) => {
    expect(resolveMarkdownEnterTransform(buildEvent(text, collapsedSelection(before.length)))?.text).toBe(expected)
  })

  it('continues leading indentation on plain indented lines', () => {
    const text = '   indented line'
    const selection = collapsedSelection(text.length)

    const result = resolveMarkdownEnterTransform(buildEvent(text, selection))

    expect(result).not.toBeNull()
    expect(result?.text).toBe('   indented line\n   ')
  })

  it('continues leading indentation on whitespace-only lines without inflating trailing spaces', () => {
    const text = '  '
    const selection = collapsedSelection(1)

    const result = resolveMarkdownEnterTransform(buildEvent(text, selection))

    expect(result).not.toBeNull()
    expect(result?.text).toBe(' \n  ')
    expect(result?.selection.anchor).toBe(3)
    expect(result?.selection.focus).toBe(3)
  })

  it('terminates empty markdown list items in place', () => {
    const text = '- '
    const selection = collapsedSelection(text.length)

    const result = resolveMarkdownEnterTransform(buildEvent(text, selection))

    expect(result).not.toBeNull()
    expect(result?.text).toBe('')
    expect(result?.selection.anchor).toBe(0)
    expect(result?.selection.focus).toBe(0)
  })

  // Replaces an older case that fed this policy RAW text containing a tab
  // alongside a selection offset measured against the NORMALIZED string. It
  // passed only because the mismatched offset clamped to the end of the
  // line; any tab further from the caret would have made the policy edit the
  // wrong place. Canonicalization is now an ingress invariant of the
  // document (CanonicalTextFilter.ts), so the policy is entitled to assume
  // canonical input and its offsets always mean what they say.
  it('applies enter continuation semantics to an indented list line', () => {
    const text = normalizeInternalText('\t  - item')
    const selection = collapsedSelection(text.length)

    const result = resolveMarkdownEnterTransform(buildEvent(text, selection))

    expect(text).toBe('     - item')
    expect(result).not.toBeNull()
    expect(result?.text).toBe('     - item\n     - ')
  })

  it('inserts a plain newline when no markdown-aware continuation applies', () => {
    const text = 'plain line'
    const selection = collapsedSelection(text.length)

    const result = resolveMarkdownEnterTransform(buildEvent(text, selection))

    expect(result).not.toBeNull()
    expect(result?.text).toBe('plain line\n')
    expect(result?.selection.anchor).toBe(result?.text.length)
    expect(result?.selection.focus).toBe(result?.text.length)
  })

  it('splits a plain line into exactly one additional line when Enter lands mid-word', () => {
    // Regression guard for a repro that looked like a "line count jumps by 2"
    // bug when measured via a contenteditable's innerText (which inserts its
    // own extra blank line between adjacent <p> block elements) -- the
    // canonical text model here must only ever gain exactly one '\n' per
    // Enter, regardless of caret position within the line.
    const text = 'The quick brown fox jumps over the lazy dog.'
    const caretOffset = 'The qu'.length
    const selection = collapsedSelection(caretOffset)

    const result = resolveMarkdownEnterTransform(buildEvent(text, selection))

    expect(result).not.toBeNull()
    expect(result?.text).toBe('The qu\nick brown fox jumps over the lazy dog.')
    expect(result?.text.split('\n').length).toBe(text.split('\n').length + 1)
    expect(result?.selection.anchor).toBe(caretOffset + 1)
    expect(result?.selection.focus).toBe(caretOffset + 1)
  })
})