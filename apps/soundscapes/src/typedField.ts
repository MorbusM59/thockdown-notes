/**
 * THE TEXT FIELD BEING TYPED INTO on the phone (a filter, a name, a tag), and
 * the way the app's own keyboard types into it (thumbKeyboard/Keys.tsx). The
 * field is found by where the focus is, so a new one anywhere needs nothing.
 *
 * ANDROID'S KEYBOARD NEVER COMES UP: every field is told so as it takes the
 * focus, before Android asks what keyboard it wants. A connected keyboard still
 * types into it.
 *
 * A number field draws keys of its own (NumberField.tsx) and is none of these.
 */
import { useSyncExternalStore } from 'react'
import { HAS_OWN_KEYS_ATTRIBUTE } from '@thockdown/interaction/onScreenKeys'
import type { EditorTextEdit } from '@thockdown/notes/editor/EditorContract'
import { pressKey } from '@thockdown/notes/editor/keyInput'
import { LetterInText } from './typedLetter'
import type { LetterInHand } from './editorActions'

type TextField = HTMLInputElement | HTMLTextAreaElement

const TEXT_FIELD = 'input:not([type]), input[type="text"], input[type="search"], textarea'
/** A finger's click comes this soon after its lift, if it comes at all. */
const CLICK_BOUND_MS = 100

let field: TextField | null = null
/** The field has been left, by a press that is not over yet. */
let leaving = false
let endTimer = 0
const pressed = new Set<number>()
const listeners = new Set<() => void>()
/** The letters whose keys still have a thumb on them. */
const lettersInHand = new Set<LetterInText>()
let typingItself = false

/** A field that is taken off the page may never say that it lost the focus. */
const removals = typeof MutationObserver === 'undefined' ? null : new MutationObserver(() => { if (field && !field.isConnected) leave() })

const isTextField = (target: EventTarget | null): target is TextField =>
  target instanceof HTMLElement && target.matches(TEXT_FIELD) && !target.hasAttribute(HAS_OWN_KEYS_ATTRIBUTE) && !(target as TextField).readOnly && !(target as TextField).disabled

function setField(next: TextField | null): void {
  window.clearTimeout(endTimer)
  leaving = false
  if (next === field) return
  field = next
  lettersInHand.clear()
  removals?.disconnect()
  if (next) removals?.observe(document.body, { childList: true, subtree: true })
  for (const listener of listeners) listener()
}

/**
 * The keyboard goes with the field, which moves what is above it. While a
 * press is down it stays, so that the press ends on what it began on.
 */
function leave(): void {
  if (pressed.size === 0) setField(null)
  else leaving = true
}

export function installTypedField(): void {
  document.addEventListener('focusin', ({ target }) => {
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) target.inputMode = 'none'
    if (isTextField(target)) setField(target)
  }, true)
  document.addEventListener('focusout', ({ target }) => {
    // Still the document's, where only the app has lost the focus.
    if (target === field && document.activeElement !== field) leave()
  }, true)
  document.addEventListener('input', () => { if (!typingItself) for (const letter of lettersInHand) letter.follow(null) }, true)

  const over = (afterMs: number) => {
    window.clearTimeout(endTimer)
    if (leaving) endTimer = window.setTimeout(() => { if (leaving && pressed.size === 0) setField(null) }, afterMs)
  }
  window.addEventListener('pointerdown', ({ pointerId }) => { pressed.add(pointerId) }, true)
  window.addEventListener('pointerup', ({ pointerId }) => { if (pressed.delete(pointerId)) over(CLICK_BOUND_MS) }, true)
  window.addEventListener('pointercancel', ({ pointerId, isTrusted }) => { if (isTrusted && pressed.delete(pointerId)) over(0) }, true)
  // Once whatever the click is for has run.
  window.addEventListener('click', () => over(0), true)
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** The field being typed into, or null. */
export const useTypedField = (): TextField | null => useSyncExternalStore(subscribe, () => field)

/** Leaves the field, as a press outside it does. One that was kept because it refuses what it holds (a name already taken) is given up. */
export function leaveTypedField(): void {
  if (field?.getAttribute('aria-invalid') === 'true') pressKey(field, 'Escape')
  else field?.blur()
}

/** The field as a keyboard types into it, or null while none has the focus. */
const focused = (): TextField | null => (field && document.activeElement === field ? field : null)
export const isFieldTyped = (): boolean => focused() !== null
export const readTypedField = (): string => focused()?.value ?? ''

/** Makes `edits`, in places of the text as it is; false where the field did not take them as they are. */
function edit(into: TextField, edits: readonly EditorTextEdit[], inputType: string, caret: number): boolean {
  let wanted = into.value
  for (const { from, to, insert } of [...edits].sort((a, b) => b.from - a.from)) wanted = wanted.slice(0, from) + insert + wanted.slice(to)
  if (into.maxLength >= 0 && wanted.length > into.maxLength && wanted.length > into.value.length) return false
  for (const letter of lettersInHand) letter.follow(edits)
  into.setRangeText(wanted, 0, into.value.length, 'end')
  into.setSelectionRange(caret, caret)
  typingItself = true
  into.dispatchEvent(new InputEvent('input', { bubbles: true, inputType }))
  typingItself = false
  return into.value === wanted
}

const selectionOf = (of: TextField) => ({ from: of.selectionStart ?? of.value.length, to: of.selectionEnd ?? of.value.length })

/** Presses the key on the field as a connected keyboard would; true where that is all there is to it. */
const taken = (by: TextField, key: string): boolean => !pressKey(by, key) || focused() !== by

function insert(into: TextField, text: string): number | null {
  if (taken(into, text)) return null
  const { from, to } = selectionOf(into)
  return edit(into, [{ from, to, insert: text }], 'insertText', from + text.length) ? from : null
}

/** A key by its name in a `keydown`: Space, an arrow, Backspace or Enter, which leaves a field that does nothing else with it. */
export function typeKeyInField(key: string): void {
  const into = focused()
  if (!into) return
  if (key === ' ') {
    insert(into, key)
    return
  }
  if (taken(into, key)) return
  if (key === 'Enter') into.blur()
  const { from, to } = selectionOf(into)
  if (key === 'ArrowLeft' || key === 'ArrowRight') {
    const caret = from < to ? (key === 'ArrowLeft' ? from : to)
      : key === 'ArrowLeft' ? from - ([...into.value.slice(0, from)].at(-1)?.length ?? 0)
      : to + ([...into.value.slice(to)][0]?.length ?? 0)
    into.setSelectionRange(caret, caret)
  }
  if (key !== 'Backspace') return
  const start = from < to ? from : from - ([...into.value.slice(0, from)].at(-1)?.length ?? 0)
  if (start < to) edit(into, [{ from: start, to, insert: '' }], 'deleteContentBackward', start)
}

/** Types a character that may still become another one; null where it did not come out as itself. */
export function typeLetterInField(character: string): LetterInHand | null {
  const into = focused()
  const at = into && insert(into, character)
  if (into === null || at === null) return null
  const letter = new LetterInText(character, at)
  lettersInHand.add(letter)
  return {
    amend: (to) => focused() === into && lettersInHand.has(letter) && letter.amend(to, into.value, (changes) => {
      const { from: caret } = selectionOf(into)
      const moved = changes.reduce((sum, change) => (change.to <= caret ? sum + change.insert.length - (change.to - change.from) : sum), caret)
      return edit(into, changes, 'insertText', moved)
    }),
    release: () => { lettersInHand.delete(letter) },
  }
}
