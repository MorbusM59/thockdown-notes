/**
 * THE THUMB KEYBOARD: draws the keys of keyboardLayout.ts and hands on what is
 * typed on them, as the names keys have in a `keydown`. It knows nothing of
 * what it types into.
 *
 * The keys themselves take no touch: the board does, and gives it to the key
 * whose middle it is near enough to. A character, Space, Enter and Backspace are typed as
 * the thumb lands, so two thumbs may overlap; a thumb that slides on a
 * character's key amends what it typed (keyDrag.ts). Which keys are pressed is
 * written to the elements directly, since a press is no reason to render anything.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'
import { HOLD_CONFIRM_MS } from '@thockdown/interaction/holdTiming'
import { frameDelta, frameRect, pointInElement } from '@thockdown/interaction/screenFrame'
import { ON_SCREEN_KEYS } from '@thockdown/interaction/onScreenKeys'
import { PRESSED_ATTRIBUTE } from '@thockdown/interaction/pressTracking'
import { AS_TYPED, type Amendment } from '../typedLetter'
import { ACCENTS, amendmentFor, charactersAt, faceOf, type PageName, type PickedAccents } from './keyboardKeys'
import { followDrag, stepLength, type KeyDrag } from './keyDrag'
import { inCorners, keyAt, layOutKeyboard, nearestKey, sectionAt, type KeyboardLayout, type PlacedKey } from './keyboardLayout'
import type { KeyboardShape } from './keyboardShape'
import { readKeyPage, turnKeyPage, useKeyPage } from './keyPage'
import { useTakesTouch } from './takeTouch'
import { BAR_SECTIONS, barKey, isForTextAlone, PAGE_KEY, runsOf, sectionsOf, type BarKey, type KeyBar, type SectionRange } from './keyBar'
import { markTap, touchCircle, type TapMarkSettings } from './tapMarks'
import './thumbKeyboard.css'

/** What is kept free under a slide, as a share of the board's width. */
const EDGE_SHARE = 0.02
/** How wide an accent on offer is, in percent of the width of a board that is not split. */
const OFFER_CELL = 9
/** How often Backspace is typed again while it is held. */
const REPEAT_MS = 50

/** Typed again and again while they are held. */
const REPEATED: ReadonlySet<string> = new Set(['Backspace', 'ArrowLeft', 'ArrowRight'])

/** The classes of what stands at an end of the bar, in a corner of the screen when it is on its side (mobile.css). */
const barEnds = ({ first, count }: { first: number; count: number }) => `${first === 0 ? ' is-first' : ''}${first + count === BAR_SECTIONS ? ' is-last' : ''}`

/** What a key other than a letter's does, as a key of the bar. */
const barKeyOf = ({ slot }: PlacedKey): BarKey | null => (slot.kind === 'letter' ? null : barKey(slot.tap))

/** A key a thumb landed on, or the same again while it is held. */
export interface KeyPress {
  /** What it types, as a `keydown` names it, or what else it does (keyBar.ts); null for a key that is silent and does nothing to the text. */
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
  /** Whether its bar is slid on, to choose sections. */
  isBarEdited: boolean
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
  accents: string
  at: number
}

function pressOn({ keys }: KeyboardLayout, index: number, page: PageName, isBarEdited: boolean): KeyPress {
  const other = barKeyOf(keys[index])
  const isSilent = other?.id === PAGE_KEY || (isBarEdited && keys[index].slot.kind === 'bar')
  return { key: isSilent ? null : charactersAt(page, keys[index].slot)?.tap ?? other?.id ?? null, across: keys[index].x / 50 - 1, index }
}

/** In the order the thumb passes them: to the right from the left half, to the left from the right one. */
function AccentOffer({ over, accents, at, scale }: Offer & { scale: number }) {
  const cell = OFFER_CELL * scale
  const isRight = over.x > 50
  const half = (accents.length * cell) / 2
  return (
    <span
      className="thumb-key-offer"
      style={{
        left: `${Math.max(1, Math.min(99 - 2 * half, over.x - half))}%`,
        top: `${over.y - over.halfHeight - 1.75 * cell}cqw`,
        flexDirection: isRight ? 'row-reverse' : 'row',
        fontSize: `${cell * 0.6}cqw`,
      }}
      aria-hidden="true"
    >
      {[...accents].map((accent, index) => (
        <span key={accent} className={index === at ? 'is-picked' : undefined} style={{ width: `${cell}cqw`, height: `${cell}cqw` }}>{accent}</span>
      ))}
    </span>
  )
}

interface ThumbKeyboardProps {
  shape: KeyboardShape
  /** Whether what is drawn on a turned key turns with it. */
  slantedLetters: boolean
  bar: KeyBar
  /** Whether its halves stand in the lower corners of a wide screen, with something else between them. */
  split: boolean
  /** While the bar is given keys: its sections stand apart, a tap chooses one and a slide several, and they type nothing. */
  barEdit: { readonly chosen: SectionRange | null } | null
  onSectionsChosen: (sections: SectionRange) => void
  /** Whether it types into a text field, where some keys of the bar have nothing to do. */
  forField: boolean
  /** Whether to draw how near a touch must be. */
  showsTouch: boolean
  /** How the places where thumbs landed are marked. */
  tapMarks: TapMarkSettings
  /** The accent a slide down types, by the letter. */
  pickedAccents: PickedAccents
  onAccentPicked: (letter: string, accent: string) => void
  /** Types the key, and returns what a slide on it amends. */
  onPress: (press: KeyPress) => TypedKey | null
  /** Told where the keys stand and what they type, at first and on every change of either. */
  onKeys: (keys: KeysOnScreen) => void
}

interface Room { width: number; height: number; upright: number; edge: number }

/** What a split keyboard has for itself, how wide the screen is when it is upright, and what stays free between the keyboard and the screen's edge (its padding at the foot); null for one that is not split. */
function useRoom(rootRef: RefObject<HTMLElement | null>, split: boolean): Room | null {
  const [room, setRoom] = useState<Room | null>(null)
  useLayoutEffect(() => {
    const root = rootRef.current
    if (!split || !root) return undefined
    const measure = () => setRoom((now) => {
      const edge = parseFloat(getComputedStyle(root).paddingBottom)
      const next = { width: root.clientWidth, height: root.clientHeight - edge, upright: window.innerHeight, edge }
      if (next.width === 0 || next.height === 0) return now
      return now && now.width === next.width && now.height === next.height && now.upright === next.upright && now.edge === next.edge ? now : next
    })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(root)
    return () => {
      observer.disconnect()
      setRoom(null)
    }
  }, [rootRef, split])
  return split ? room : null
}

export function ThumbKeyboard({ shape, slantedLetters, bar, split, barEdit, onSectionsChosen, forField, showsTouch, tapMarks, pickedAccents, onAccentPicked, onPress, onKeys }: ThumbKeyboardProps) {
  const isBarEdited = barEdit !== null
  const rootRef = useRef<HTMLDivElement | null>(null)
  const room = useRoom(rootRef, split)
  const layout = useMemo(() => {
    const runs = isBarEdited ? sectionsOf(bar) : runsOf(bar, split)
    const whole = layOutKeyboard(shape, runs, split ? 0 : null)
    if (!room) return whole
    // As large as on the phone held upright, unless it is too tall for that.
    const size = Math.min(room.upright, room.height / (whole.height / 100))
    return inCorners(layOutKeyboard(shape, runs, (room.edge / size) * 100), size / room.width)
  }, [shape, bar, isBarEdited, split, room])
  const page = useKeyPage()
  const [shownOffer, setShownOffer] = useState<Offer | null>(null)
  const offerRef = useRef(shownOffer)
  const boardRef = useRef<HTMLDivElement | null>(null)
  const thumbsRef = useRef(new Map<number, Thumb>())
  const marksRef = useRef<HTMLDivElement | null>(null)
  /** Where each thumb that is down landed, on a key or beside one. */
  const landingsRef = useRef(new Map<number, { x: number; y: number; missed: PlacedKey | null }>())
  /** The section each thumb that chooses some began at. */
  const chosenFromRef = useRef(new Map<number, number>())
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
  useTakesTouch(boardRef)

  const onKeysRef = useRef(onKeys)
  onKeysRef.current = onKeys
  useEffect(() => {
    const board = boardRef.current
    if (!board) return undefined
    const presses = layout.keys.map((_, index) => pressOn(layout, index, page, isBarEdited))
    const tell = () => onKeysRef.current({ board, layout, presses, isBarEdited })
    // Its first call comes by itself, and one with every change of size. A window that only changes in height moves the board alone.
    const observer = new ResizeObserver(tell)
    observer.observe(board)
    window.addEventListener('resize', tell)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', tell)
    }
  }, [layout, page, isBarEdited])

  const landingOf = (event: ReactPointerEvent) => {
    const { width, height } = frameRect(event.currentTarget)
    const at = pointInElement(event.currentTarget, event.clientX, event.clientY)
    const [x, y] = [(at.x / width) * 100, (at.y / width) * 100]
    const key = keyAt(layout.keys, x, y)
    return { x, y, index: key ? layout.keys.indexOf(key) : -1, width, below: height - at.y }
  }
  const showPressed = (index: number) => {
    boardRef.current?.children[index]?.toggleAttribute(PRESSED_ATTRIBUTE, [...thumbsRef.current.values()].some((thumb) => thumb.index === index))
  }

  const press = (event: ReactPointerEvent) => {
    if (event.button !== 0) return
    // A finger's touch is the board's until it lifts; a mouse or a pen let go beside the board would leave its key held.
    if (event.pointerType !== 'touch') event.currentTarget.setPointerCapture(event.pointerId)
    const landing = landingOf(event)
    if (isBarEdited && landing.index >= 0 && layout.keys[landing.index].slot.kind === 'bar') {
      const from = sectionAt(layout, landing.x)
      chosenFromRef.current.set(event.pointerId, from)
      onSectionsChosen({ from, to: from })
      return
    }
    if (landing.index >= 0) pressKey(event, landing)
    const { x, y } = landing
    landingsRef.current.set(event.pointerId, { x, y, missed: landing.index < 0 ? nearestKey(layout.keys, x, y) : null })
  }

  const pressKey = (event: ReactPointerEvent, { index, width, below }: ReturnType<typeof landingOf>) => {
    const key = layout.keys[index]
    const typedOn = readKeyPage()
    const characters = charactersAt(typedOn, key.slot)
    const thumb: Thumb = {
      index,
      page: typedOn,
      x: event.clientX,
      y: event.clientY,
      stepPx: characters ? stepLength(key, ACCENTS[characters.tap]?.length ?? 0, below - width * EDGE_SHARE) : 0,
      drag: null,
      typed: null,
    }
    thumbsRef.current.set(event.pointerId, thumb)
    showPressed(index)
    // Another key typed while one is held ends its run.
    stopRepeat()
    const pressed = pressOn(layout, index, typedOn, isBarEdited)
    thumb.typed = onPress(pressed)
    const action = barKeyOf(key)?.id
    if (action === PAGE_KEY) turnKeyPage()
    if (action === undefined || !REPEATED.has(action)) return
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
  /** The accents the thumb slides over, and which it is on; null while it is on none. */
  const accentsUnder = ({ index, page: typedOn, drag }: Thumb) => {
    const letter = charactersAt(typedOn, layout.keys[index].slot)?.tap ?? ''
    const accents = ACCENTS[letter]
    return accents && drag?.direction === 'center' ? { letter, accents, at: Math.min(drag.step, accents.length - 1) } : null
  }
  const slide = (event: ReactPointerEvent) => {
    const chosenFrom = chosenFromRef.current.get(event.pointerId)
    if (chosenFrom !== undefined) {
      const at = sectionAt(layout, landingOf(event).x)
      const [from, to] = [Math.min(chosenFrom, at), Math.max(chosenFrom, at)]
      if (from !== barEdit?.chosen?.from || to !== barEdit.chosen.to) onSectionsChosen({ from, to })
      return
    }
    const thumb = thumbsRef.current.get(event.pointerId)
    if (!thumb) return
    const { x, y } = frameDelta(event.clientX - thumb.x, event.clientY - thumb.y)
    slideTo(event.pointerId, thumb, x, y)
  }
  const slideTo = (pointerId: number, thumb: Thumb, dx: number, dy: number) => {
    const key = layout.keys[thumb.index]
    const characters = charactersAt(thumb.page, key.slot)
    if (!characters || !thumb.typed) return
    const drag = followDrag(thumb.drag, key, dx, dy, thumb.stepPx)
    if (drag === thumb.drag) return
    thumb.drag = drag
    thumb.typed.amend(amendmentFor(characters, drag, pickedAccents))
    const under = accentsUnder(thumb)
    if (under) setOffer({ pointerId, over: key, accents: under.accents, at: under.at })
    else withdrawOffer(pointerId)
  }

  const end = (event: ReactPointerEvent, lifted: boolean) => {
    if (chosenFromRef.current.delete(event.pointerId)) return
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
    // Read off the thumb: the accents shown may be the other thumb's.
    const picked = lifted ? accentsUnder(thumb) : null
    if (picked) onAccentPicked(picked.letter, picked.accents[picked.at])
    withdrawOffer(event.pointerId)
    thumb.typed?.release()
    thumbsRef.current.delete(event.pointerId)
    showPressed(index)
    if (repeatRef.current?.pointerId === event.pointerId) stopRepeat()
  }

  return (
    <div ref={rootRef} className={`thumb-keyboard${split ? ' is-split' : ''}`} {...ON_SCREEN_KEYS}>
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
          const other = barKeyOf(key)
          const { slot } = key
          const isOnBar = slot.kind === 'bar'
          const isChosen = isOnBar && barEdit?.chosen != null && slot.first >= barEdit.chosen.from && slot.first <= barEdit.chosen.to
          const [label, icon] =
            characters ? [characters.tap, null]
              : other?.id === PAGE_KEY && page !== 'letters' ? ['Letters', 'ABC']
              : [other?.name, other?.icon ? <span key="icon" className={`fa-solid ${other.icon}`} aria-hidden="true" /> : other?.face]
          return (
            <span
              key={index}
              role="button"
              aria-label={label}
              className={`ui-btn thumb-key is-${slot.kind}${slot.kind === 'bar' ? barEnds(slot) : ''}${isChosen ? ' is-active' : ''}${isOnBar && forField && isForTextAlone(slot.tap) ? ' is-idle' : ''}`}
              style={{
                left: `${key.x - key.halfWidth}%`,
                top: `${key.y - key.halfHeight}cqw`,
                width: `${2 * key.halfWidth}%`,
                height: `${2 * key.halfHeight}cqw`,
                rotate: `${key.turn}deg`,
                borderRadius: shape.radius === null || isOnBar ? undefined : shape.radius,
                fontSize: `${2 * key.halfHeight * shape.letterSize * (characters ? 1 : (other?.face?.length ?? 0) > 1 ? 0.65 : 0.8)}cqw`,
              }}
            >
              {face ? (
                <span className="thumb-key-face" style={slantedLetters ? undefined : { rotate: `${-key.turn}deg` }}>
                  {face.main}
                  {face.up !== null ? <span className="thumb-key-second">{face.up}</span> : null}
                  {face.down !== null ? <span className="thumb-key-second is-down">{face.down}</span> : null}
                </span>
              ) : icon}
            </span>
          )
        })}
        {layout.barFrames.map(({ x, y, width, height, first, count }) => <span key={`frame-${first}`} className={`thumb-key-bar${barEnds({ first, count })}`} style={{ left: `${x}%`, top: `${y}cqw`, width: `${width}%`, height: `${height}cqw` }} aria-hidden="true" />)}
        {/* Where a split board takes touches: what is between its halves has its own. */}
        {split ? (['left', 'right'] as const).map((side) => <span key={side} className="thumb-keyboard-half" style={{ [side]: 0, width: `${50 * layout.scale}%` }} aria-hidden="true" />) : null}
        {showsTouch ? layout.keys.filter(({ slot }) => slot.kind === 'letter').map((key, index) => (
          <span
            key={`touch-${index}`}
            className="thumb-key-touch"
            style={touchCircle(key)}
            aria-hidden="true"
          />
        )) : null}
        <div ref={marksRef} aria-hidden="true" />
        {shownOffer ? <AccentOffer {...shownOffer} scale={layout.scale} /> : null}
      </div>
    </div>
  )
}
