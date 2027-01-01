/**
 * WHAT THE DOCK DOES TO THE TEXT IN THE EDITOR, and what its buttons show of
 * it: the text typed into by keys (keysOnText.ts) is installed here while it is on
 * screen, and the dock (NotesTab.tsx) works on whatever is installed.
 *
 * Undo and redo are the keyboard's own keys, pressed on the text, and the
 * clipboard's three go through the text's own copy, cut and paste, so a button
 * and a key cannot come to do different things.
 */
import { useEffect, useSyncExternalStore } from 'react'
import { reportActionFailure } from '@thockdown/interaction/actionFailures'
import type { EditorAdapter, EditorSelectionState, EditorTextEdit, EditorTransformResult } from '@thockdown/notes/editor/EditorContract'
import { isOffsetInFencedCodeBlock, type InlineStateLineCache } from '@thockdown/notes/editor/MarkdownContext'
import { resolveTableToolbarTransform } from '@thockdown/notes/editor/MarkdownTableTransforms'
import { applyHeadingLevel, insertHorizontalRule, toggleBlockquoteLines, toggleCodeBlock, toggleInlineCode, toggleList, toggleTextDecoration, toggleWrappedMarker } from '@thockdown/notes/editor/ToolbarTransforms'
import { pressKey } from '@thockdown/notes/editor/keyInput'
import { readSelectionFormats, type SelectionFormats } from '@thockdown/notes/editor/selectionFormats'
import { hasSameFields } from '@thockdown/interaction/stableProps'
import { readClipboard, writeClipboard } from './clipboard'
import { showNotesNotice } from './noteStore'
import { LetterInText, type Amendment } from './typedLetter'

/** The text on screen. */
export interface EditorText {
  readonly adapter: EditorAdapter
  readonly element: HTMLElement
  /** Its characters, without asking the editor. */
  readonly read: () => string
}

export interface EditorActionsState {
  readonly hasSelection: boolean
  readonly canUndo: boolean
  readonly canRedo: boolean
}

const NOTHING: EditorActionsState = { hasSelection: false, canUndo: false, canRedo: false }

let readText: () => EditorText | null = () => null
let state = NOTHING
let formats: SelectionFormats | null = null
/** How many show the formats: they are read off the text only while someone does. */
let formatReaders = 0
let cache: InlineStateLineCache | null = null
const listeners = new Set<() => void>()

/** The text and selection an edit or a move of the caret led to. */
export interface EditorNow {
  readonly text: string
  readonly selection: EditorSelectionState
  /** What led to it: the text before, and the edits in its places; none where the caret moved, null where they are not known. */
  readonly previousText: string
  readonly edits: readonly EditorTextEdit[] | null
}

/** The letters whose keys still have a thumb on them (typedLetter.ts). */
const lettersInHand = new Set<LetterInText>()
/** Where the text stood after the last edit or move of the caret. */
let latest: EditorNow | null = null

/** The Editor's text changed, or its selection or undo history did. With every key: `now` spares asking the editor, which measures the page to answer. */
export function editorChanged(now?: EditorNow): void {
  latest = now ?? null
  if (now) for (const letter of lettersInHand) letter.follow(now.edits)
  const text = readText()
  const snapshot = now ?? text?.adapter.getSnapshot() ?? null
  const depths = text?.adapter.readUndoDepths()
  const next = text && snapshot && depths
    ? { hasSelection: !snapshot.selection.isCollapsed, canUndo: depths.undo > 0, canRedo: depths.redo > 0 }
    : NOTHING
  let nextFormats: SelectionFormats | null = null
  if (snapshot && formatReaders > 0) {
    const read = readSelectionFormats(snapshot.text, snapshot.selection, cache, now?.edits?.length === 1 ? { previousText: now.previousText, edit: now.edits[0] } : null)
    cache = read.cache
    nextFormats = read.formats
  } else {
    cache = null
  }
  const sameFormats = formats === nextFormats || (formats !== null && nextFormats !== null && hasSameFields(formats, nextFormats))
  if (hasSameFields(state, next) && sameFormats) return
  if (!hasSameFields(state, next)) state = next
  if (!sameFormats) formats = nextFormats
  for (const listener of listeners) listener()
}

/** Installs the Editor's text for as long as it is on screen. */
export function installEditorText(read: () => EditorText | null): () => void {
  readText = read
  lettersInHand.clear()
  editorChanged()
  return () => {
    if (readText !== read) return
    readText = () => null
    editorChanged()
  }
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export const useEditorActions = (): EditorActionsState => useSyncExternalStore(subscribe, () => state)

/** The formats the caret is in, read from here on for as long as this is shown. */
export function useSelectionFormats(): SelectionFormats | null {
  useEffect(() => {
    formatReaders += 1
    editorChanged()
    return () => {
      formatReaders -= 1
      editorChanged()
    }
  }, [])
  return useSyncExternalStore(subscribe, () => formats)
}

/** The characters of the text on screen. */
export const readTextOnScreen = (): string => readText()?.read() ?? ''

/** The text with the keyboard, which a tapped button has just taken: only the text that has it copies. */
function focusedText(): EditorText | null {
  const text = readText()
  text?.element.focus({ preventScroll: true })
  return text
}

const press = (key: string, modifiers?: Parameters<typeof pressKey>[2]) => {
  const text = focusedText()
  if (text) pressKey(text.element, key, modifiers)
}

/** A key of the app's own keyboard, by its name in a `keydown`. */
export const typeKey = (key: string): void => press(key)

/** A letter as long as the thumb that typed it is on its key. */
export interface LetterInHand {
  /** What the letter is to be instead, or as it was typed; whether that changed the text. */
  amend: (to: Amendment) => boolean
  release: () => void
}

/** Types a character that may still become another one; null where it did not come out as itself. */
export function typeLetter(character: string): LetterInHand | null {
  latest = null
  press(character)
  // The text said so as it changed: asking it would measure the page.
  const after = latest as EditorNow | null
  const at = after ? after.selection.start - character.length : -1
  if (!after || !after.selection.isCollapsed || at < 0 || !after.text.startsWith(character, at)) return null
  const letter = new LetterInText(character, at)
  lettersInHand.add(letter)
  return {
    amend: (to) => {
      const text = lettersInHand.has(letter) ? readText() : null
      return text !== null && letter.amend(to, text.read(), (changes, expected) => text.adapter.amendTyping(changes, expected))
    },
    release: () => { lettersInHand.delete(letter) },
  }
}

export const undo = (): void => press('z', { ctrlKey: true })
export const redo = (): void => press('y', { ctrlKey: true })

const clipboardEvent = (type: 'copy' | 'cut' | 'paste', data: DataTransfer) => new ClipboardEvent(type, { clipboardData: data, bubbles: true, cancelable: true })

/** Puts the selected text on the clipboard; false when nothing is selected or it was not taken. */
async function copySelection(text: EditorText): Promise<boolean> {
  const data = new DataTransfer()
  text.element.dispatchEvent(clipboardEvent('copy', data))
  const selected = data.getData('text/plain')
  if (selected === '') return false
  try {
    await writeClipboard(selected)
    return true
  } catch (error) {
    reportActionFailure('Text not copied', error)
    showNotesNotice('The text was not copied: the clipboard did not take it.')
    return false
  }
}

export async function copy(): Promise<void> {
  const text = state.hasSelection ? focusedText() : null
  if (text) await copySelection(text)
}

/** Takes the text out only once the clipboard has it. */
export async function cut(): Promise<void> {
  const text = state.hasSelection ? focusedText() : null
  if (!text) return
  const before = text.adapter.getSnapshot()
  if (!await copySelection(text)) return
  const now = readText()?.adapter === text.adapter ? text.adapter.getSnapshot() : null
  if (!before || !now || now.text !== before.text || now.selection.start !== before.selection.start || now.selection.end !== before.selection.end) return
  text.element.dispatchEvent(clipboardEvent('cut', new DataTransfer()))
}

export async function paste(): Promise<void> {
  const text = focusedText()
  if (!text) return
  try {
    const pasted = await readClipboard()
    if (pasted === '') showNotesNotice('Nothing was pasted: the clipboard holds no text.')
    if (pasted === '' || readText()?.adapter !== text.adapter) return
    const data = new DataTransfer()
    data.setData('text/plain', pasted)
    text.element.dispatchEvent(clipboardEvent('paste', data))
  } catch (error) {
    reportActionFailure('Text not pasted', error)
    showNotesNotice('Nothing was pasted: the clipboard could not be read.')
  }
}

type Transform = (text: string, selection: EditorSelectionState) => EditorTransformResult | null

/** The text formats the dock offers, in its order. */
export const FORMATS = {
  bold: (text, selection) => toggleTextDecoration(text, selection, 'bold'),
  italic: (text, selection) => toggleTextDecoration(text, selection, 'italic'),
  strikethrough: (text, selection) => toggleTextDecoration(text, selection, 'strikethrough'),
  inlineCode: toggleInlineCode,
  link: (text, selection) => toggleWrappedMarker(text, selection, '[', '](url)', 'link'),
  heading1: (text, selection) => applyHeadingLevel(text, selection, 1),
  heading2: (text, selection) => applyHeadingLevel(text, selection, 2),
  heading3: (text, selection) => applyHeadingLevel(text, selection, 3),
  blockquote: toggleBlockquoteLines,
  codeBlock: toggleCodeBlock,
  bulletedList: (text, selection) => toggleList(text, selection, 'bulleted'),
  numberedList: (text, selection) => toggleList(text, selection, 'numbered'),
  checklist: (text, selection) => toggleList(text, selection, 'checklist'),
  table: (text, selection) => resolveTableToolbarTransform({ text, selection }, (offset) => isOffsetInFencedCodeBlock(text, offset, cache)),
  horizontalRule: insertHorizontalRule,
} satisfies Record<string, Transform>

export type FormatName = keyof typeof FORMATS

export function applyFormat(name: FormatName): void {
  const text = focusedText()
  const snapshot = text?.adapter.getSnapshot()
  if (!text || !snapshot) return
  const transform: Transform = FORMATS[name]
  const next = transform(snapshot.text, snapshot.selection)
  if (next) text.adapter.applyEdit([next.edit], snapshot.text, next.selection)
}
