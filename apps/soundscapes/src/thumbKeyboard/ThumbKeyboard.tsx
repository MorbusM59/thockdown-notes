/**
 * THE THUMB KEYBOARD: draws the keys of keyboardLayout.ts and hands on what is
 * typed on them, as the names keys have in a `keydown`. It knows nothing of
 * what it types into.
 *
 * The keys themselves take no touch: the board does, and gives it to the key
 * whose middle it is near enough to. A character, Space, Enter and Backspace are typed as
 * the thumb lands, so two thumbs may overlap; a thumb that slides on a
 * character's key amends what it typed (keyDrag.ts). A tool acts as it lifts, because
 * it may take the board away. Which keys are pressed is written to the
 * elements directly, since a press is no reason to render anything.
 */
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { HOLD_CONFIRM_MS } from '@thockdown/interaction/holdTiming'
import { PRESSED_ATTRIBUTE } from '@thockdown/interaction/pressTracking'
import { AS_TYPED, type Amendment } from '../typedLetter'
import { ACCENTS, amendmentFor, charactersAt, faceOf, type PageName, type PickedAccents } from './keyboardKeys'
import { followDrag, stepLength, type KeyDrag } from './keyDrag'
import { keyAt, layOutKeyboard, nearestKey, type KeyboardLayout, type PlacedKey } from './keyboardLayout'
import type { KeyboardShape } from './keyboardShape'
import { markTap, touchCircle, type TapMarkSettings } from './tapMarks'
import './thumbKeyboard.css'

/** What is kept free under a slide, as a share of the board's width. */
const EDGE_SHARE = 0.02
/** How wide an accent on offer is, in percent of the board's width. */
const OFFER_CELL = 9
/** How often Backspace is typed again while it is held. */
const REPEAT_MS = 50

export interface KeyboardTool {
  label: string
  icon: string
  active?: boolean
  dimmed?: boolean
  onTap: () => void
}

type Action = 'page' | 'Backspace' | 'Enter' | ' '

function actionOf({ slot }: PlacedKey): Action | null {
  if (slot.kind === 'space') return ' '
  if (slot.kind !== 'corner') return null
  if (slot.side === 'left') return 'page'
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

/** What was typed, for as long as the thumb is on its key. */
export interface TypedKey {
  amend: (to: Amendment) => void
  release: () => void
}

/** A thumb on a key. */
interface Thumb {
  index: number
  /** The page it typed from, which another thumb may turn. */
  page: PageName
  x: number
  y: number
  stepPx: number
  drag: KeyDrag | null
  typed: TypedKey | null
}

/** The accents a thumb slides over, above its key. */
interface Offer {
  pointerId: number
  over: PlacedKey
  letter: string
  accents: string
  at: number
}

function pressOn({ keys }: KeyboardLayout, index: number, page: PageName): KeyPress {
  const action = actionOf(keys[index])
  return { key: charactersAt(page, keys[index].slot)?.tap ?? (action === 'page' ? null : action), across: keys[index].x / 50 - 1, index }
}

/** In the order the thumb passes them: to the right from the left half, to the left from the right one. */
function AccentOffer({ over, accents, at }: Offer) {
  const isRight = over.x > 50
  const half = (accents.length * OFFER_CELL) / 2
  return (
    <span
      className="thumb-key-offer"
      style={{
        left: `${Math.max(1, Math.min(99 - 2 * half, over.x - half))}%`,
        top: `${over.y - over.halfHeight - 1.75 * OFFER_CELL}cqw`,
        flexDirection: isRight ? 'row-reverse' : 'row',
        fontSize: `${OFFER_CELL * 0.6}cqw`,
      }}
      aria-hidden="true"
    >
      {[...accents].map((accent, index) => (
        <span key={accent} className={index === at ? 'is-picked' : undefined} style={{ width: `${OFFER_CELL}cqw`, height: `${OFFER_CELL}cqw` }}>{accent}</span>
      ))}
    </span>
  )
}

interface ThumbKeyboardProps {
  shape: KeyboardShape
  /** Whether what is drawn on a turned key turns with it. */
  slantedLetters: boolean
  /** Whether to draw how near a touch must be. */
  showsTouch: boolean
  /** How the places where thumbs landed are marked. */
  tapMarks: TapMarkSettings
  /** Drawn between the halves, as many as the layout has places for (`TOOL_COUNT`). */
  tools: readonly KeyboardTool[]
  /** The accent a slide down types, by the letter. */
  pickedAccents: PickedAccents
  onAccentPicked: (letter: string, accent: string) => void
  /** Types the key, and returns what a slide on it amends. */
  onPress: (press: KeyPress) => TypedKey | null
  /** Told where the keys stand and what they type, at first and on every change of either. */
  onKeys: (keys: KeysOnScreen) => void
}

export function ThumbKeyboard({ shape, slantedLetters, showsTouch, tapMarks, tools, pickedAccents, onAccentPicked, onPress, onKeys }: ThumbKeyboardProps) {
  const layout = useMemo(() => layOutKeyboard(shape), [shape])
  const [page, setPage] = useState<PageName>('letters')
  // Two presses can come before one render: each types by what the one before it left.
  const pageRef = useRef(page)
  const [shownOffer, setShownOffer] = useState<Offer | null>(null)
  const offerRef = useRef(shownOffer)
  const boardRef = useRef<HTMLDivElement | null>(null)
  const thumbsRef = useRef(new Map<number, Thumb>())
  const marksRef = useRef<HTMLDivElement | null>(null)
  /** Where each thumb that is down landed, on a key or beside one. */
  const landingsRef = useRef(new Map<number, { x: number; y: number; missed: PlacedKey | null }>())
  const repeatRef = useRef<{ pointerId: number; timer: number } | null>(null)

  const stopRepeat = () => {
    window.clearTimeout(repeatRef.current?.timer)
    repeatRef.current = null
  }
  useEffect(() => stopRepeat, [])
  useEffect(() => {
    const thumbs = thumbsRef.current
    return () => { for (const { typed } of thumbs.values()) typed?.release() }
  }, [])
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
    const presses = layout.keys.map((_, index) => pressOn(layout, index, page))
    const tell = () => onKeysRef.current({ board, layout, presses })
    // Its first call comes by itself, and one with every change of size. A window that only changes in height moves the board alone.
    const observer = new ResizeObserver(tell)
    observer.observe(board)
    window.addEventListener('resize', tell)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', tell)
    }
  }, [layout, page])

  const landingOf = (event: ReactPointerEvent) => {
    const { left, top, width, bottom } = event.currentTarget.getBoundingClientRect()
    const [x, y] = [((event.clientX - left) / width) * 100, ((event.clientY - top) / width) * 100]
    const key = keyAt(layout.keys, x, y)
    return { x, y, index: key ? layout.keys.indexOf(key) : -1, width, bottom }
  }
  const showPressed = (index: number) => {
    boardRef.current?.children[index]?.toggleAttribute(PRESSED_ATTRIBUTE, [...thumbsRef.current.values()].some((thumb) => thumb.index === index))
  }

  const press = (event: ReactPointerEvent) => {
    if (event.button !== 0) return
    const landing = landingOf(event)
    if (landing.index >= 0) pressKey(event, landing)
    const { x, y } = landing
    landingsRef.current.set(event.pointerId, { x, y, missed: landing.index < 0 ? nearestKey(layout.keys, x, y) : null })
  }

  const pressKey = (event: ReactPointerEvent, { index, width, bottom }: ReturnType<typeof landingOf>) => {
    const key = layout.keys[index]
    const characters = charactersAt(pageRef.current, key.slot)
    const thumb: Thumb = {
      index,
      page: pageRef.current,
      x: event.clientX,
      y: event.clientY,
      stepPx: characters ? stepLength(key, ACCENTS[characters.tap]?.length ?? 0, bottom - event.clientY - width * EDGE_SHARE) : 0,
      drag: null,
      typed: null,
    }
    thumbsRef.current.set(event.pointerId, thumb)
    showPressed(index)
    // Another key typed while Backspace is held ends its run.
    stopRepeat()
    const pressed = pressOn(layout, index, pageRef.current)
    thumb.typed = onPress(pressed)
    const action = actionOf(key)
    if (action === 'page') {
      pageRef.current = pageRef.current === 'letters' ? 'symbols' : 'letters'
      setPage(pageRef.current)
    }
    if (action !== 'Backspace') return
    const again = () => {
      onPress({ ...pressed, isRepeat: true })
      if (repeatRef.current) repeatRef.current.timer = window.setTimeout(again, REPEAT_MS)
    }
    repeatRef.current = { pointerId: event.pointerId, timer: window.setTimeout(again, HOLD_CONFIRM_MS) }
  }

  const setOffer = (next: Offer) => {
    offerRef.current = next
    setShownOffer(next)
  }
  const withdrawOffer = (pointerId: number) => {
    if (offerRef.current?.pointerId !== pointerId) return
    offerRef.current = null
    setShownOffer(null)
  }
  const slide = (event: ReactPointerEvent) => {
    const thumb = thumbsRef.current.get(event.pointerId)
    if (thumb) slideTo(event.pointerId, thumb, event.clientX - thumb.x, event.clientY - thumb.y)
  }
  const slideTo = (pointerId: number, thumb: Thumb, dx: number, dy: number) => {
    const key = layout.keys[thumb.index]
    const characters = charactersAt(thumb.page, key.slot)
    if (!characters || !thumb.typed) return
    const drag = followDrag(thumb.drag, key, dx, dy, thumb.stepPx)
    if (drag === thumb.drag) return
    thumb.drag = drag
    thumb.typed.amend(amendmentFor(characters, drag, pickedAccents))
    const accents = drag?.direction === 'center' ? ACCENTS[characters.tap] : undefined
    if (drag && accents) setOffer({ pointerId, over: key, letter: characters.tap, accents, at: Math.min(drag.step, accents.length - 1) })
    else withdrawOffer(pointerId)
  }

  const end = (event: ReactPointerEvent, lifted: boolean) => {
    const landing = landingsRef.current.get(event.pointerId)
    landingsRef.current.delete(event.pointerId)
    if (landing && marksRef.current) markTap(marksRef.current, tapMarks, landing)
    const thumb = thumbsRef.current.get(event.pointerId)
    if (!thumb) return
    const { index } = thumb
    // A quick slide may lift before it was told of; one that Android took for its own gesture means nothing.
    if (lifted) slide(event)
    else {
      thumb.drag = null
      thumb.typed?.amend(AS_TYPED)
    }
    const offered = offerRef.current
    if (lifted && offered?.pointerId === event.pointerId) onAccentPicked(offered.letter, offered.accents[offered.at])
    withdrawOffer(event.pointerId)
    thumb.typed?.release()
    thumbsRef.current.delete(event.pointerId)
    showPressed(index)
    if (repeatRef.current?.pointerId === event.pointerId) stopRepeat()
    const key = layout.keys[index]
    if (key.slot.kind === 'tool' && lifted && landingOf(event).index === index) tools[key.slot.index]?.onTap()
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
        onPointerMove={slide}
        onPointerUp={(event) => end(event, true)}
        onPointerCancel={(event) => end(event, false)}
      >
        {layout.keys.map((key, index) => {
          const characters = charactersAt(page, key.slot)
          const face = characters && faceOf(characters)
          const action = actionOf(key)
          const tool = key.slot.kind === 'tool' ? tools[key.slot.index] : undefined
          const [label, icon, active] =
            characters ? [characters.tap, null, false]
              : tool ? [tool.label, <span key="icon" className={`fa-solid ${tool.icon}`} aria-hidden="true" />, tool.active === true]
              : action === 'page' ? (page === 'letters' ? ['Numbers and symbols', '123', false] : ['Letters', 'ABC', false])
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
                fontSize: `${key.halfHeight * (characters ? 1 : action === 'page' ? 0.65 : 0.8)}cqw`,
              }}
            >
              {face ? (
                <span className="thumb-key-face" style={slantedLetters ? undefined : { rotate: `${-key.turn}deg` }}>
                  {face.main}
                  {face.second !== null ? <span className="thumb-key-second">{face.second}</span> : null}
                </span>
              ) : icon}
            </span>
          )
        })}
        {showsTouch ? layout.keys.map((key, index) => (
          <span
            key={`touch-${index}`}
            className="thumb-key-touch"
            style={touchCircle(key)}
            aria-hidden="true"
          />
        )) : null}
        <div ref={marksRef} aria-hidden="true" />
        {shownOffer ? <AccentOffer {...shownOffer} /> : null}
      </div>
    </div>
  )
}
