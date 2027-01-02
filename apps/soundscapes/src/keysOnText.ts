/**
 * A TEXT TYPED INTO BY KEYS ALONE, in the desktop's editor: what the open note
 * (MobileEditor.tsx) and the strip to try the keyboard on (TypingStripText.tsx)
 * have in common. One such text is on screen at a time. It has the keyboard, a
 * connected one and the app's own, and the dock's buttons work on it
 * (editorActions.ts).
 */
import { useCallback, useEffect, useMemo, useState, type RefObject } from 'react'
import { isTextEntryElement } from '@thockdown/interaction/focusOwnership'
import { createEditingRules } from '@thockdown/notes/editor/editingRules'
import type { EditorAdapter } from '@thockdown/notes/editor/EditorContract'
import type { EditorFont } from '@thockdown/notes/editor/editorFont'
import type { EditorHost } from '@thockdown/notes/editor/editorHost'
import { resolveEditorFontFamily, resolveEditorRuntimeMetrics } from '@thockdown/notes/editor/EditorTypography'
import { pressKey } from '@thockdown/notes/editor/keyInput'
import { takeComposedCharacters } from './connectedKeyboard'
import { installEditorText } from './editorActions'
import { typeLetterInField } from './typedField'

export const KEYS_HOST: EditorHost = { input: 'keys' }

// The headings Ctrl+T makes, as deep as the desktop's before it has seen one.
export const KEY_RULES = createEditingRules({ isEditable: () => true, inlineCache: () => null, lastHeadingLevel: () => 1 })

/** The font as the editor takes it, once its face is there to be measured; the grid's boxes are cut to its letters. */
export function useEditorFace({ style, sizePx, lineHeight, boxPaddingPx }: EditorFont) {
  const family = resolveEditorFontFamily(style)
  const [loaded, setLoaded] = useState<string | null>(null)
  useEffect(() => {
    let current = true
    const done = () => { if (current) setLoaded(family) }
    document.fonts.load(`400 16px ${family}`).then(done, done)
    return () => { current = false }
  }, [family])
  const metrics = useMemo(
    () => resolveEditorRuntimeMetrics(style, sizePx, lineHeight, boxPaddingPx),
    // Not read here: a face that has loaded changes what the same settings measure.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [style, sizePx, lineHeight, boxPaddingPx, loaded],
  )
  return { family, metrics, fontReady: loaded !== null }
}

/** Gives the text in `paneRef` the keys for as long as it `isShown`. Returns what hands it the keyboard, for once it shows. */
export function useKeysOnText(paneRef: RefObject<HTMLElement | null>, adapterRef: RefObject<EditorAdapter | null>, read: () => string, isShown = true): () => void {
  const readTextElement = useCallback(() => paneRef.current?.querySelector<HTMLElement>('.editor-text') ?? null, [paneRef])
  const takeKeyboard = useCallback(() => readTextElement()?.focus({ preventScroll: true }), [readTextElement])

  // It stays the text's: a button that was tapped gives it back.
  useEffect(() => {
    if (!isShown) return undefined
    let frame = 0
    const onFocusMoved = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (!isTextEntryElement(document.activeElement) && document.activeElement !== readTextElement()) takeKeyboard()
      })
    }
    document.addEventListener('focusin', onFocusMoved)
    document.addEventListener('focusout', onFocusMoved)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('focusin', onFocusMoved)
      document.removeEventListener('focusout', onFocusMoved)
    }
  }, [readTextElement, takeKeyboard, isShown])

  useEffect(() => (isShown ? takeComposedCharacters((characters) => {
    const text = readTextElement()
    // A field over it, as a preset's name is over the typing strip.
    if (document.activeElement !== text) for (const character of characters) typeLetterInField(character)?.release()
    else if (text) for (const character of characters) pressKey(text, character)
  }) : undefined), [readTextElement, isShown])

  // What the dock's editing buttons work on.
  useEffect(() => (isShown ? installEditorText(() => {
    const adapter = adapterRef.current
    const element = readTextElement()
    return adapter && element ? { adapter, element, read } : null
  }) : undefined), [adapterRef, readTextElement, read, isShown])

  // Shown again, with its text already there.
  useEffect(() => {
    if (isShown && !isTextEntryElement(document.activeElement)) takeKeyboard()
  }, [isShown, takeKeyboard])

  return takeKeyboard
}
