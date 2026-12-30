/**
 * THE THUMB KEYBOARD: draws the keys of keyboardLayout.ts and hands on what is
 * typed on them, as the names keys have in a `keydown`. It knows nothing of
 * what it types into.
 *
 * The keys themselves take no touch: the board does, and gives it to the key
 * whose middle it is near enough to. A character, Space, Enter and Backspace are typed as
 * the thumb lands, so two thumbs may overlap; a tool acts as it lifts, because
 * it may take the board away. Which keys are pressed is written to the
 * elements directly, since a press is no reason to render anything.
 */
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { HOLD_CONFIRM_MS } from '@thockdown/interaction/holdTiming'
import { PRESSED_ATTRIBUTE } from '@thockdown/interaction/pressTracking'
import { afterCharacter, characterAt, pressShift, releaseShift, START_STATE, switchPage, type KeyboardState } from './keyboardKeys'
import { keyAt, layOutKeyboard, type KeyboardLayout, type PlacedKey } from './keyboardLayout'
import type { KeyboardShape } from './keyboardShape'
import './thumbKeyboard.css'

/** How often Backspace is typed again while it is held. */
const REPEAT_MS = 50

export interface KeyboardTool {
  label: string
  icon: string
  active?: boolean
  dimmed?: boolean
  onTap: () => void
}

type Action = 'shift' | 'page' | 'Backspace' | 'Enter' | ' '

function actionOf({ slot }: PlacedKey): Action | null {
  if (slot.kind === 'space') return ' '
  if (slot.kind !== 'corner') return null
  if (slot.side === 'left') return slot.place === 'side' ? 'shift' : 'page'
  return slot.place === 'side' ? 'Backspace' : 'Enter'
}

/** A key a thumb landed on, or Backspace again while it is held. */
export interface KeyPress {
  /** What it types, as a `keydown` names it; null for a key that types nothing. */
  key: string | null
  /** Where it stands, from -1 at the left edge to 1 at the right. */
  across: number
  /** Which of the layout's keys. */
  index: number
  isRepeat?: boolean
}

/** The keys as they stand, and what a press on each would be now. */
export interface KeysOnScreen {
  board: HTMLElement
  layout: KeyboardLayout
  presses: readonly KeyPress[]
}

function pressOn({ keys }: KeyboardLayout, index: number, state: KeyboardState): KeyPress {
  const action = actionOf(keys[index])
  return { key: characterAt(state, keys[index].slot) ?? (action === 'shift' || action === 'page' ? null : action), across: keys[index].x / 50 - 1, index }
}

interface ThumbKeyboardProps {
  shape: KeyboardShape
  /** Whether what is drawn on a turned key turns with it. */
  slantedLetters: boolean
  /** Whether to draw how near a touch must be. */
  showsTouch: boolean
  /** Drawn between the halves, as many as the layout has places for (`TOOL_COUNT`). */
  tools: readonly KeyboardTool[]
  onPress: (press: KeyPress) => void
  /** Told where the keys stand and what they type, at first and on every change of either. */
  onKeys: (keys: KeysOnScreen) => void
}

export function ThumbKeyboard({ shape, slantedLetters, showsTouch, tools, onPress, onKeys }: ThumbKeyboardProps) {
  const layout = useMemo(() => layOutKeyboard(shape), [shape])
  const [state, setState] = useState(START_STATE)
  // Two presses can come before one render: each types by what the one before it left.
  const stateRef = useRef(state)
  const change = (next: typeof state) => {
    if (next === stateRef.current) return
    stateRef.current = next
    setState(next)
  }
  const boardRef = useRef<HTMLDivElement | null>(null)
  const pressesRef = useRef(new Map<number, number>())
  const repeatRef = useRef<{ pointerId: number; timer: number } | null>(null)

  const stopRepeat = () => {
    window.clearTimeout(repeatRef.current?.timer)
    repeatRef.current = null
  }
  useEffect(() => stopRepeat, [])
  // No mouse press or click follows a touch here: after a tool that takes the
  // board away it would land on the note beneath. React's own touchstart
  // listener is passive, so it cannot say so.
  useEffect(() => {
    const board = boardRef.current
    const takeTouch = (event: TouchEvent) => event.preventDefault()
    board?.addEventListener('touchstart', takeTouch, { passive: false })
    return () => board?.removeEventListener('touchstart', takeTouch)
  }, [])

  const onKeysRef = useRef(onKeys)
  onKeysRef.current = onKeys
  useEffect(() => {
    const board = boardRef.current
    if (!board) return undefined
    const presses = layout.keys.map((_, index) => pressOn(layout, index, state))
    const tell = () => onKeysRef.current({ board, layout, presses })
    // Its first call comes by itself, and one with every change of size. A window that only changes in height moves the board alone.
    const observer = new ResizeObserver(tell)
    observer.observe(board)
    window.addEventListener('resize', tell)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', tell)
    }
  }, [layout, state])

  const indexAt = (event: ReactPointerEvent) => {
    const { left, top, width } = event.currentTarget.getBoundingClientRect()
    const key = keyAt(layout.keys, ((event.clientX - left) / width) * 100, ((event.clientY - top) / width) * 100)
    return key ? layout.keys.indexOf(key) : -1
  }
  const showPressed = (index: number) => {
    boardRef.current?.children[index]?.toggleAttribute(PRESSED_ATTRIBUTE, [...pressesRef.current.values()].includes(index))
  }
  const isShiftDown = () => [...pressesRef.current.values()].some((index) => actionOf(layout.keys[index]) === 'shift')

  const press = (event: ReactPointerEvent) => {
    if (event.button !== 0) return
    const index = indexAt(event)
    if (index < 0) return
    pressesRef.current.set(event.pointerId, index)
    showPressed(index)
    // Another key typed while Backspace is held ends its run.
    stopRepeat()
    const key = layout.keys[index]
    const pressed = pressOn(layout, index, stateRef.current)
    onPress(pressed)
    if (key.slot.kind === 'letter') {
      change(afterCharacter(stateRef.current, isShiftDown()))
      return
    }
    const action = actionOf(key)
    if (action === 'shift') change(pressShift(stateRef.current))
    else if (action === 'page') change(switchPage(stateRef.current))
    if (action !== 'Backspace') return
    const again = () => {
      onPress({ ...pressed, isRepeat: true })
      if (repeatRef.current) repeatRef.current.timer = window.setTimeout(again, REPEAT_MS)
    }
    repeatRef.current = { pointerId: event.pointerId, timer: window.setTimeout(again, HOLD_CONFIRM_MS) }
  }

  const end = (event: ReactPointerEvent, lifted: boolean) => {
    const index = pressesRef.current.get(event.pointerId)
    if (index === undefined) return
    pressesRef.current.delete(event.pointerId)
    showPressed(index)
    if (repeatRef.current?.pointerId === event.pointerId) stopRepeat()
    const key = layout.keys[index]
    if (actionOf(key) === 'shift' && !isShiftDown()) change(releaseShift(stateRef.current))
    if (key.slot.kind === 'tool' && lifted && indexAt(event) === index) tools[key.slot.index]?.onTap()
  }

  return (
    <div className="thumb-keyboard">
      <div
        ref={boardRef}
        className="thumb-keyboard-board"
        style={{ height: `${layout.height}cqw` }}
        role="group"
        aria-label="Keyboard"
        onPointerDown={press}
        onPointerUp={(event) => end(event, true)}
        onPointerCancel={(event) => end(event, false)}
      >
        {layout.keys.map((key, index) => {
          const character = characterAt(state, key.slot)
          const action = actionOf(key)
          const tool = key.slot.kind === 'tool' ? tools[key.slot.index] : undefined
          const [label, face, active] =
            character !== null ? [character, character, false]
              : tool ? [tool.label, <span key="icon" className={`fa-solid ${tool.icon}`} aria-hidden="true" />, tool.active === true]
              : action === 'shift' ? [state.shift === 'locked' ? 'Shift, locked' : 'Shift', <span key="icon" className={`fa-solid ${state.shift === 'locked' ? 'fa-angles-up' : 'fa-angle-up'}`} aria-hidden="true" />, state.shift !== 'off']
              : action === 'page' ? (state.page === 'letters' ? ['Numbers and symbols', '123', false] : ['Letters', 'ABC', false])
              : action === 'Backspace' ? ['Backspace', <span key="icon" className="fa-solid fa-delete-left" aria-hidden="true" />, false]
              : action === 'Enter' ? ['Enter', <span key="icon" className="fa-solid fa-arrow-turn-down fa-rotate-90" aria-hidden="true" />, false]
              : ['Space', null, false]
          return (
            <span
              key={index}
              role="button"
              aria-label={label}
              className={`ui-btn thumb-key is-${key.slot.kind}${active ? ' is-active' : ''}${tool?.dimmed ? ' is-dimmed' : ''}`}
              style={{
                left: `${key.x - key.stretch - key.halfHeight}%`,
                top: `${key.y - key.halfHeight}cqw`,
                width: `${2 * (key.stretch + key.halfHeight)}%`,
                height: `${2 * key.halfHeight}cqw`,
                rotate: `${key.turn}deg`,
                fontSize: `${key.halfHeight * (character !== null ? 1 : action === 'page' ? 0.65 : 0.8)}cqw`,
              }}
            >
              {character !== null && !slantedLetters ? <span style={{ rotate: `${-key.turn}deg` }}>{face}</span> : face}
            </span>
          )
        })}
        {showsTouch ? layout.keys.map(({ x, y, stretch, touch }, index) => (
          <span
            key={`touch-${index}`}
            className="thumb-key-touch"
            style={{ left: `${x - stretch - touch}%`, top: `${y - touch}cqw`, width: `${2 * (stretch + touch)}%`, height: `${2 * touch}cqw` }}
            aria-hidden="true"
          />
        )) : null}
      </div>
    </div>
  )
}
