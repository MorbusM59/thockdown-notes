import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { openNumberKeys, useHasNumberKeys } from './numberKeysRegister'
import { cleanNumberText, numberOfText, pressNumberKey } from './numberText'
import { HAS_OWN_KEYS_ATTRIBUTE, isOnScreenKeysPress } from './onScreenKeys'
import { useGracedWheel } from './useGracedWheel'

export interface NumberFieldProps {
  ariaLabel: string
  /** What the number is, for the context bar: shown by the first tap where the number keys are. */
  description?: string
  /** Shown while the field is not being typed in. */
  display: string
  /** Put in the field to type over. */
  raw: string
  /** Whether the number may be negative. */
  signed: boolean
  /** A number that is shown and cannot be changed. */
  readOnly?: boolean
  /** The reader turned to this field. */
  onSelect: () => void
  onType: (value: number) => void
  /** One wheel notch: +1 up, -1 down. */
  onStep: (direction: 1 | -1) => void
}

/**
 * A number field drawn as a slider track: type a value, or wheel over it one
 * step at a time. It takes nothing but a number.
 *
 * With a keyboard it is typed into as soon as it has the focus. Where the
 * number keys are on screen (numberKeysRegister.ts) a tap explains it, as a tap does
 * for every control there, and the next tap on it enters it: the keys come
 * up, its value selected to be typed over. The system's keyboard is kept away
 * by `inputMode="none"`; a connected one still types.
 */
export function NumberField({ ariaLabel, description, display, raw, signed, readOnly = false, onSelect, onType, onStep }: NumberFieldProps) {
  const ref = useRef<HTMLInputElement>(null)
  const hasKeys = useHasNumberKeys()
  /** What has been typed; null while the field is not being typed into. */
  const [draft, setDraft] = useState<string | null>(null)
  const entered = draft !== null
  /** Whether the draft is the reader's. One left as it was entered is dropped: it may be rounded, or older than a wheel step made since. */
  const typedRef = useRef(false)
  const type = (text: string) => {
    typedRef.current = true
    setDraft(text)
  }

  const onWheel = useCallback((event: WheelEvent) => {
    if (readOnly || event.deltaY === 0) return
    event.preventDefault()
    event.stopPropagation()
    onStep(event.deltaY < 0 ? 1 : -1)
  }, [onStep, readOnly])
  useGracedWheel(ref, onWheel)

  const enter = () => {
    if (readOnly || entered) return
    typedRef.current = false
    setDraft(raw)
    requestAnimationFrame(() => {
      ref.current?.focus({ preventScroll: true })
      ref.current?.select()
    })
  }
  const commit = () => {
    const value = draft !== null && typedRef.current ? numberOfText(draft) : null
    setDraft(null)
    if (value !== null) onType(value)
  }

  // The first tap explains; a press anywhere else makes the next tap a first one again.
  const [explained, setExplained] = useState(false)
  useEffect(() => {
    if (!explained) return undefined
    const onPress = (event: PointerEvent) => {
      if (event.target !== ref.current && !isOnScreenKeysPress(event.target)) setExplained(false)
    }
    window.addEventListener('pointerdown', onPress, true)
    return () => window.removeEventListener('pointerdown', onPress, true)
  }, [explained])

  // Where a pressed key leaves the caret, set once its text is in the field.
  const caretRef = useRef<{ start: number; end: number } | null>(null)
  useLayoutEffect(() => {
    if (caretRef.current) ref.current?.setSelectionRange(caretRef.current.start, caretRef.current.end)
    caretRef.current = null
  }, [draft])
  useLayoutEffect(() => {
    if (!hasKeys || !entered) return undefined
    return openNumberKeys({
      signed,
      press: (key) => {
        const input = ref.current
        if (!input) return
        const next = pressNumberKey({ text: input.value, start: input.selectionStart ?? 0, end: input.selectionEnd ?? 0 }, key)
        typedRef.current = true
        if (next.text === input.value) {
          // The same digit typed over itself: only the caret moves.
          input.setSelectionRange(next.start, next.end)
          return
        }
        caretRef.current = next
        setDraft(next.text)
      },
      leave: () => ref.current?.blur(),
    })
  }, [entered, hasKeys, signed])

  return (
    <input
      ref={ref}
      className="options-curve-cell options-curve-field"
      aria-label={ariaLabel}
      data-tooltip={hasKeys ? description : undefined}
      {...{ [HAS_OWN_KEYS_ATTRIBUTE]: hasKeys ? '' : undefined }}
      inputMode={hasKeys ? 'none' : 'decimal'}
      autoComplete="off"
      spellCheck={false}
      readOnly={readOnly || (hasKeys && !entered)}
      value={draft ?? display}
      onFocus={() => {
        if (hasKeys) return
        onSelect()
        enter()
      }}
      // mouse-default: focus suppression. A tap that only explains the field
      // must not put a text cursor in it; `enter` gives it the focus.
      onMouseDown={(event) => { if (hasKeys && !entered) event.preventDefault() }}
      onClick={() => {
        if (!hasKeys || entered) return
        onSelect()
        if (explained) enter()
        else setExplained(true)
      }}
      onChange={(event) => type(cleanNumberText(event.target.value, signed))}
      onBlur={commit}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.key === 'Enter') {
          event.preventDefault()
          if (hasKeys && !entered) enter()
          else event.currentTarget.blur()
        } else if (event.key === 'Escape') {
          event.preventDefault()
          setDraft(null)
          requestAnimationFrame(() => ref.current?.blur())
        }
      }}
    />
  )
}
