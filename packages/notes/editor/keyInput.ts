import { Prec, type Extension } from '@codemirror/state'
import { EditorView, ViewPlugin } from '@codemirror/view'

/*
 * TYPING INTO AN EDITOR THAT IS NOT A TEXT FIELD (`EditorHost.input`, 'keys').
 *
 * A text field turns the key presses it gets into text, and CodeMirror reads
 * that off the page. Here the presses are all there is: what types a
 * character is put into the note from the `keydown` itself, through the same
 * input handlers, and every other key goes through the editor's keymaps as
 * ever. So `keydown` on the text is the one door, for a connected keyboard and
 * for any the app draws or composes itself (`pressKey`).
 */

type KeyPress = Pick<KeyboardEvent, 'key' | 'keyCode' | 'ctrlKey' | 'altKey' | 'metaKey' | 'getModifierState'>

/** The character a press types, or null for one that asks for something else. */
export function typedCharacter(event: KeyPress): string | null {
  if ([...event.key].length !== 1 || event.metaKey) return null
  if (event.getModifierState('AltGraph')) return event.key
  if (event.ctrlKey) return null
  // Android tells AltGr from Alt by nothing but what it makes of the key: the
  // letter or figure the key has anyway is Alt's, and a shortcut.
  if (event.altKey && String.fromCharCode(event.keyCode).toLowerCase() === event.key.toLowerCase()) return null
  return event.key
}

function type(view: EditorView, text: string): void {
  const { state } = view
  if (state.readOnly) return
  const { from, to } = state.selection.main
  const insert = () => state.update(state.replaceSelection(text), { userEvent: 'input.type', scrollIntoView: true })
  if (!state.facet(EditorView.inputHandler).some((handler) => handler(view, from, to, text, insert))) view.dispatch(insert())
}

const typing = (applies: (event: KeyboardEvent) => boolean) => EditorView.domEventHandlers({
  keydown: (event, view) => {
    const text = applies(event) ? typedCharacter(event) : null
    if (text === null) return false
    type(view, text)
    return true
  },
})

/** On Android CodeMirror holds Enter and Backspace back for what the on-screen keyboard makes of them; presses marked as its own it takes as they come. */
const pressesAsTheyCome = ViewPlugin.define((view) => {
  const mark = (event: KeyboardEvent) => { (event as KeyboardEvent & { synthetic?: boolean }).synthetic = true }
  view.dom.addEventListener('keydown', mark, true)
  return { destroy: () => view.dom.removeEventListener('keydown', mark, true) }
})

/**
 * The browser sends `copy` and `cut` to what is selected on the page, and the
 * app's text is not selectable for it (a finger's hold would raise Android's
 * own handles and menu): they go to some other element. While the text has
 * the keyboard they are meant for it.
 */
const clipboardIsTheTexts = ViewPlugin.define((view) => {
  const { ownerDocument } = view.dom
  const pass = (event: ClipboardEvent) => {
    if (ownerDocument.activeElement !== view.contentDOM || view.contentDOM.contains(event.target as Node)) return
    event.stopImmediatePropagation()
    const passed = new ClipboardEvent(event.type, { clipboardData: event.clipboardData, bubbles: true, cancelable: true })
    if (!view.contentDOM.dispatchEvent(passed)) event.preventDefault()
  }
  for (const type of ['copy', 'cut', 'paste'] as const) ownerDocument.addEventListener(type, pass, true)
  return { destroy: () => { for (const type of ['copy', 'cut', 'paste'] as const) ownerDocument.removeEventListener(type, pass, true) } }
})

export const keyInput: Extension = [
  clipboardIsTheTexts,
  pressesAsTheyCome,
  // Before the keymaps: AltGr and L is a letter in Polish, and Alt and L a command.
  Prec.highest(typing((event) => event.altKey)),
  Prec.lowest(typing((event) => !event.altKey)),
]

/** Presses `key` on the text `target`, for a keyboard that is not one of the browser's, or a button that is a key's twin. False where the key was taken: its own effect is not wanted then. */
export function pressKey(target: HTMLElement, key: string, modifiers: Pick<KeyboardEventInit, 'ctrlKey' | 'shiftKey'> = {}): boolean {
  return target.dispatchEvent(new KeyboardEvent('keydown', { key, ...modifiers, bubbles: true, cancelable: true }))
}
