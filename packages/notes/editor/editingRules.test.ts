import { describe, expect, it, vi } from 'vitest'
import { createEditingRules } from './editingRules'
import type { EditorSelectionState, EditorTransformResult } from './EditorContract'

const at = (offset: number): EditorSelectionState => ({ anchor: offset, focus: offset, start: offset, end: offset, isCollapsed: true })
const rulesFor = (editable = true, onEnter?: () => void) => createEditingRules({
  isEditable: () => editable,
  inlineCache: () => null,
  lastHeadingLevel: () => 2,
  onEnter,
})
const plain = { shiftKey: false, altKey: false, ctrlKey: false, metaKey: false }

/** The text a result leads to, and that its edit leads there too. */
function applied(before: string, next: EditorTransformResult | null): string | null {
  if (!next) return null
  const base = next.prelude ? next.prelude.text : before
  expect(base.slice(0, next.edit.from) + next.edit.insert + base.slice(next.edit.to)).toBe(next.text)
  return next.text
}

describe('editing rules', () => {
  it('Tab deepens a heading and Shift+Tab lifts it, the caret staying on its letter', () => {
    const text = 'intro\n## Title'
    const deeper = rulesFor().onTabIndentTransform({ shiftKey: false, text, selection: at(text.length) })
    expect(applied(text, deeper)).toBe('intro\n### Title')
    expect(deeper?.selection.focus).toBe(text.length + 1)
    expect(applied(text, rulesFor().onTabIndentTransform({ shiftKey: true, text, selection: at(text.length) }))).toBe('intro\n# Title')
  })

  it('a heading at the last level answers Tab with nothing but an indent', () => {
    const text = '# Title'
    expect(applied(text, rulesFor().onTabIndentTransform({ shiftKey: true, text, selection: at(3) }))).toBeNull()
  })

  it('Enter carries a list on, and says that Enter was pressed', () => {
    const onEnter = vi.fn()
    const text = '- one'
    expect(applied(text, rulesFor(true, onEnter).onEnterTransform({ ...plain, text, selection: at(text.length) }))).toBe('- one\n- ')
    expect(onEnter).toHaveBeenCalledOnce()
  })

  it('the shortcuts format, a new heading taking the last level used', () => {
    const text = 'word'
    expect(applied(text, rulesFor().onMarkdownShortcutTransform({ shortcut: 'bold', text, selection: at(2) }))).toBe('**word**')
    expect(applied(text, rulesFor().onMarkdownShortcutTransform({ shortcut: 'heading-toggle', text, selection: at(2) }))).toBe('## word')
  })

  it('leaves a text that may not be changed alone, and is silent about it', () => {
    const onEnter = vi.fn()
    const rules = rulesFor(false, onEnter)
    const text = '- one'
    expect(rules.onEnterTransform({ ...plain, text, selection: at(5) })).toBeNull()
    expect(rules.onTabIndentTransform({ shiftKey: false, text, selection: at(5) })).toBeNull()
    expect(rules.onMarkdownShortcutTransform({ shortcut: 'bold', text, selection: at(3) })).toBeNull()
    expect(rules.onCaretClickTransform({ text, selection: at(5), clickOffset: 1 })).toBeNull()
    expect(onEnter).not.toHaveBeenCalled()
  })
})
