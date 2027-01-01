import { useCallback, useEffect, useRef, useState } from 'react'
import { useGracedWheel } from './useGracedWheel'
import { clamp } from './clamp'
import { encodeTooltip } from './tooltipContent'
import { armHold, hasLeftHoldGrace, HOLD_CONFIRM_MS, type PressOrigin } from './holdTiming'
import { isOnDefault, sideOfDefault, steppedByTap } from './sliderTouch'

/** The short fade (docs/fades.md): the halo's pulse out when a hold completes. */
const HALO_PULSE_MS = 250
/** How far the halo has grown, relative to the thumb, when the hold completes. */
const HALO_HELD_SCALE = 1.6


function formatCompactSettingNumber(value: number, step: number): string {
  const normalizedStep = String(step)
  const decimalIndex = normalizedStep.indexOf('.')
  const decimalPlaces = decimalIndex >= 0 ? normalizedStep.length - decimalIndex - 1 : 0
  return value.toFixed(decimalPlaces).replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1')
}

type CompactScrollbarSliderProps = {
  id: string
  value: number
  min: number
  max: number
  step: number
  trackLabel: string
  /** `trackLabel` is a value rather than a name (the song's time), and is drawn where values are. */
  labelsValue?: boolean
  /**
   * What the tooltip calls the value, when that is not what the rail calls
   * the control.
   *
   * The rail's own label has to fit inside the track, so it names the
   * setting; the tooltip has room to name the UNIT the number is in, which
   * is often the more useful of the two ("note size threshold" on the rail,
   * "characters: 20000" on hover). Defaults to `trackLabel`, which is right
   * whenever the setting and its unit are the same word.
   */
  tooltipLabel?: string
  /** What the slider is for, in a few words, read by the phone's context bar after the word on the track (TooltipContent.description). */
  description?: string
  ariaLabel: string
  reverseScale?: boolean
  defaultValue?: number
  /**
   * Greys the control out and ignores every input.
   *
   * For a setting that another control has taken out of play -- the value is
   * still shown, and still stored, because it is what the setting returns to
   * when that other control lets go of it.
   */
  disabled?: boolean
  /**
   * A gauge rather than a control (the phone's indexing progress): drawn at
   * full strength, out of the tab order, and every input ignored.
   */
  readOnly?: boolean
  /**
   * What the tooltip shows, when that is not the stored number itself.
   *
   * A control's steps and the quantity a user is actually tuning are not
   * always the same thing -- the wheel-spin dampen slider steps through a
   * divisor and displays the decay it computes from it. The stored value
   * still drives everything else (position, keyboard, aria-valuenow); this
   * only changes what is read out.
   */
  formatValue?: (value: number) => string
  /**
   * What a right click does: `reset` returns to `defaultValue`, `type` opens a
   * field inside the slider's own box for typing a value in. The field takes
   * the box's exact size, so opening it cannot move the layout; Enter commits,
   * Escape or leaving the field cancels.
   */
  secondaryPress?: 'reset' | 'type'
  /**
   * Shows the slider as not in effect while leaving it fully usable -- for a
   * value that is still edited but that a press elsewhere will not apply.
   * Unlike `disabled`, input is not ignored.
   */
  dimmed?: boolean
  onCommit: (value: number) => void
  /**
   * Told when a drag starts and ends. A host whose commit is costly (a seek)
   * shows the dragged value itself meanwhile and applies it on the end; the
   * last `onCommit` of a drag always comes before its end.
   */
  onDraggingChange?: (dragging: boolean) => void
  /**
   * What a finger's tap does in place of a step: -1 on the left half, 1 on the
   * right. Every tap does, the one that makes the slider active as well.
   */
  onTapHalf?: (side: -1 | 1) => void
}

export function CompactScrollbarSlider({
  id,
  value,
  min,
  max,
  step,
  trackLabel,
  labelsValue = false,
  tooltipLabel,
  description,
  ariaLabel,
  reverseScale = false,
  defaultValue,
  disabled = false,
  readOnly = false,
  onDraggingChange,
  onTapHalf,
  formatValue,
  secondaryPress = 'reset',
  dimmed = false,
  onCommit: onCommitToHost,
}: CompactScrollbarSliderProps) {
  /**
   * The value the reader has asked for and the host has not yet shown back.
   *
   * The thumb, the tooltip and every relative input (wheel, arrows) read
   * this before `value`, so the slider follows the hand on the frame the
   * input arrives instead of waiting for the host's round trip (on the phone
   * a volume goes through the native service and back, and the thumb moved
   * in steps of that latency). It is let go once the host shows the value
   * back, or shows a value the reader never sent (a change from elsewhere,
   * or a host that clamped it); a late echo of an earlier value from the same
   * gesture is ignored, so the thumb never steps back along its own path.
   */
  const [requested, setRequested] = useState<number | null>(null)
  const sentRef = useRef(new Set<number>())
  const onCommitRef = useRef(onCommitToHost)
  useEffect(() => { onCommitRef.current = onCommitToHost })
  /**
   * Commits are coalesced to at most one per frame: a pointer can report
   * several moves a frame and the host gains nothing from the ones it would
   * overwrite before anything is heard. The frame is requested only when a
   * value is waiting, so nothing runs while the slider is still.
   */
  const pendingRef = useRef<number | null>(null)
  const frameRef = useRef(0)
  const flushCommit = useCallback(() => {
    if (frameRef.current) cancelAnimationFrame(frameRef.current)
    frameRef.current = 0
    const pending = pendingRef.current
    if (pending === null) return
    pendingRef.current = null
    sentRef.current.add(pending)
    onCommitRef.current(pending)
  }, [])
  const onCommit = useCallback((next: number) => {
    setRequested(next)
    pendingRef.current = next
    if (!frameRef.current) frameRef.current = requestAnimationFrame(flushCommit)
  }, [flushCommit])
  useEffect(() => flushCommit, [flushCommit])
  useEffect(() => {
    if (requested === null) return
    if (value === requested || !sentRef.current.has(value)) {
      setRequested(null)
      sentRef.current.clear()
    }
    // Only a change of the host's value can release the request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])
  const hostValue = value
  value = requested ?? hostValue

  /** Input is ignored both when the setting is out of play and when it is a gauge. */
  const inert = disabled || readOnly
  const [entry, setEntry] = useState<string | null>(null)
  /** The kind of pointer that last pressed the slider: a `contextmenu` cannot say whether it came from a mouse. */
  const pressPointerTypeRef = useRef('mouse')
  const railRef = useRef<HTMLDivElement | null>(null)
  const shellRef = useRef<HTMLDivElement | null>(null)
  const [isDragging, setIsDragging] = useState(false)
  const draggingRef = useRef(false)
  // The host is told as the drag starts and ends, not after the next render: a
  // hold starts one from a timer, where a commit's frame may come before that
  // render, and the host would take the commit for one outside a drag.
  const setDragging = (dragging: boolean) => {
    if (draggingRef.current === dragging) return
    draggingRef.current = dragging
    setIsDragging(dragging)
    onDraggingChange?.(dragging)
  }

  /**
   * ACTIVE: the slider a finger touched last. Its track reads its value in
   * place of its name, and a tap steps it (sliderTouch.ts); the tap that makes
   * it active changes nothing. A press on anything else ends it.
   */
  const [isActive, setIsActive] = useState(false)
  useEffect(() => {
    if (!isActive) return undefined
    const onPointerDown = (event: PointerEvent) => {
      if (!shellRef.current?.contains(event.target as Node | null)) setIsActive(false)
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    return () => window.removeEventListener('pointerdown', onPointerDown, true)
  }, [isActive])

  const valueSpan = Math.max(max - min, Number.EPSILON)

  const valueToRatio = useCallback((nextValue: number) => {
    const normalized = clamp((nextValue - min) / valueSpan, 0, 1)
    return reverseScale ? 1 - normalized : normalized
  }, [min, reverseScale, valueSpan])

  const ratioToValue = useCallback((ratioFromLeft: number) => {
    const normalized = reverseScale ? 1 - ratioFromLeft : ratioFromLeft
    return min + (clamp(normalized, 0, 1) * valueSpan)
  }, [min, reverseScale, valueSpan])

  const ratio = valueToRatio(value)

  const snapValue = useCallback((nextValue: number) => {
    const steps = Math.round((nextValue - min) / step)
    return clamp(min + (steps * step), min, max)
  }, [max, min, step])

  /** Commits the value at `clientX`; with `catchesDefault`, the default on the part of the track around it (a finger's drag). */
  const applyPointerValue = useCallback((clientX: number, catchesDefault = false) => {
    const rail = railRef.current
    if (!rail) return

    const rect = rail.getBoundingClientRect()
    if (rect.width <= 0) return

    // The thumb's own laid-out width and offset from the rail's top edge,
    // rather than the CSS tokens: a token declared as calc() (as it is in the
    // colour picker's sliders) reads back as text, not a number. The thumb
    // sits as far in from the rail's ends as from its top edge
    // (interaction.css: top is gap - 2px, and so is the end inset).
    const thumb = rail.querySelector<HTMLElement>('.utility-setting-scrollbar-thumb')
    if (!thumb) return
    const thumbSize = thumb.offsetWidth
    const thumbInset = thumb.offsetTop
    const startX = rect.left + thumbInset + (thumbSize / 2)
    const travel = Math.max(1, rect.width - (thumbInset * 2) - thumbSize)
    if (catchesDefault && defaultValue !== undefined) {
      const resetTo = snapValue(defaultValue)
      if (isOnDefault(clientX, startX + (valueToRatio(resetTo) * travel), rect.width)) {
        onCommit(resetTo)
        return
      }
    }
    const nextRatio = clamp((clientX - startX) / travel, 0, 1)
    onCommit(snapValue(ratioToValue(nextRatio)))
  }, [defaultValue, onCommit, ratioToValue, snapValue, valueToRatio])

  const nudgeBy = useCallback((delta: number) => {
    onCommit(snapValue(value + delta))
  }, [onCommit, snapValue, value])

  // The value as last drawn, for the native wheel listener below, which must
  // not be bound again on every value change.
  const latestRef = useRef({ value, step, commit: (next: number) => onCommit(snapValue(next)) })
  latestRef.current = { value, step, commit: (next: number) => onCommit(snapValue(next)) }

  // Reads the value through the ref: the native listener is bound again
  // whenever this callback changes, which was at every step of a drag.
  const handleWheel = useCallback((event: WheelEvent) => {
    if (inert) return
    const dominantDelta = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX
    if (dominantDelta === 0) return

    event.preventDefault()
    event.stopPropagation()
    // Shift moves ten steps at a time, as PageUp/PageDown do.
    const { value: current, step: baseStep, commit } = latestRef.current
    const stepSize = event.shiftKey ? baseStep * 10 : baseStep
    commit(current + (dominantDelta > 0 ? -stepSize : stepSize))
  }, [inert])

  const commitEntry = (text: string) => {
    setEntry(null)
    const parsed = Number.parseFloat(text.replace(',', '.'))
    if (Number.isFinite(parsed)) onCommit(snapValue(parsed))
  }

  const readValue = (shown: number) => (formatValue ? formatValue(shown) : formatCompactSettingNumber(shown, step))

  /**
   * A finger that is down and has not left the tap radius: where it landed,
   * and whether it has been held long enough to set the value there. Null
   * once it drags, and when no finger is down.
   */
  const touchRef = useRef<{ origin: PressOrigin; held: boolean } | null>(null)
  // A finger held still sets the slider to where it is held (HOLD_CONFIRM_MS).
  // The halo shows the hold: it grows with it, pulses out when it completes
  // and shrinks back if it is abandoned.
  // Only `transform` and `opacity` animate, through the Web Animations API,
  // so the compositor runs it and nothing is laid out or repainted.
  const cancelHoldRef = useRef<(() => void) | null>(null)
  const haloRef = useRef<HTMLSpanElement | null>(null)
  const haloAnimationRef = useRef<Animation | null>(null)
  const animateHalo = (keyframes: Keyframe[], durationMs: number, easing: string) => {
    const halo = haloRef.current
    if (!halo || typeof halo.animate !== 'function') return
    // Start from wherever the running animation has got to, so an abandoned
    // hold shrinks back from its real size rather than jumping.
    const from = haloAnimationRef.current ? getComputedStyle(halo) : null
    const start: Keyframe = from ? { transform: from.transform, opacity: from.opacity } : keyframes[0]
    haloAnimationRef.current?.cancel()
    haloAnimationRef.current = halo.animate([start, ...keyframes.slice(1)], { duration: durationMs, easing })
    const animation = haloAnimationRef.current
    animation.onfinish = () => { if (haloAnimationRef.current === animation) haloAnimationRef.current = null }
  }
  const endHold = (completed: boolean) => {
    const cancel = cancelHoldRef.current
    if (!cancel) return
    cancelHoldRef.current = null
    cancel()
    if (!completed) animateHalo([{}, { transform: 'scale(1)', opacity: 0 }], HOLD_CONFIRM_MS / 2, 'ease-out')
  }
  useEffect(() => () => {
    cancelHoldRef.current?.()
    haloAnimationRef.current?.cancel()
  }, [])

  useGracedWheel(shellRef, handleWheel)

  const side = sideOfDefault(value, defaultValue === undefined ? undefined : snapValue(defaultValue), step)

  // A value stands in the half of the track the thumb is not in.
  const valueClass = `utility-setting-scrollbar-track-label is-value ${ratio > 0.5 ? 'is-in-left-half' : 'is-in-right-half'}`

  return (
    <div
      id={id}
      role="slider"
      tabIndex={inert ? -1 : 0}
      aria-label={ariaLabel}
      aria-orientation="horizontal"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Number(formatCompactSettingNumber(value, step))}
      aria-valuetext={formatValue ? formatValue(value) : undefined}
      aria-disabled={disabled || undefined}
      aria-readonly={readOnly || undefined}
      className={`utility-setting-scrollbar-shell${isDragging ? ' is-dragging' : ''}${disabled ? ' is-disabled' : ''}${dimmed ? ' is-dimmed' : ''}`}
      data-live-tooltip={encodeTooltip({
        intention: tooltipLabel ?? trackLabel,
        name: trackLabel,
        description,
        value: readValue(value),
        gestures: inert
          ? undefined
          : secondaryPress === 'type'
            ? [{ press: 'right', intention: 'Type a value' }]
            : defaultValue !== undefined ? [{ press: 'right', intention: 'Reset' }] : undefined,
      })}
      ref={shellRef}
      onKeyDown={(event) => {
        if (inert) return
        if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
          event.preventDefault()
          nudgeBy(-step)
          return
        }
        if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
          event.preventDefault()
          nudgeBy(step)
          return
        }
        if (event.key === 'PageUp') {
          event.preventDefault()
          nudgeBy(step * 10)
          return
        }
        if (event.key === 'PageDown') {
          event.preventDefault()
          nudgeBy(-(step * 10))
          return
        }
        if (event.key === 'Home') {
          event.preventDefault()
          onCommit(reverseScale ? max : min)
          return
        }
        if (event.key === 'End') {
          event.preventDefault()
          onCommit(reverseScale ? min : max)
        }
      }}
      onPointerDown={(event) => {
        pressPointerTypeRef.current = event.pointerType
        if (inert) return
        if (event.button !== 0) return
        event.preventDefault()
        event.currentTarget.setPointerCapture(event.pointerId)
        // A finger may be starting a swipe of the page (touchScroll.ts),
        // decided once it leaves the tap radius: until then the value is
        // left alone, and a release inside the radius is a tap.
        if (event.pointerType === 'touch') {
          const { pointerType, screenX, screenY, clientX, clientY } = event
          const touch = { origin: { pointerType, screenX, screenY, clientX, clientY }, held: false }
          touchRef.current = touch
          animateHalo([{ transform: 'scale(1)', opacity: 0 }, { transform: `scale(${HALO_HELD_SCALE})`, opacity: 1 }], HOLD_CONFIRM_MS, 'ease-in')
          cancelHoldRef.current = armHold(() => {
            cancelHoldRef.current = null
            touch.held = true
            animateHalo([{}, { transform: `scale(${HALO_HELD_SCALE * 1.4})`, opacity: 0 }], HALO_PULSE_MS, 'ease-out')
            setIsActive(true)
            setDragging(true)
            applyPointerValue(clientX)
          }, HOLD_CONFIRM_MS)
          return
        }
        setDragging(true)
        applyPointerValue(event.clientX)
      }}
      onPointerMove={(event) => {
        const touch = touchRef.current
        if (touch) {
          // A resting finger wobbles inside the radius. One that left it and
          // is still the slider's is dragging: a swipe has been taken away.
          if (!hasLeftHoldGrace(touch.origin, event)) return
          if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
          touchRef.current = null
          endHold(false)
          setIsActive(true)
          setDragging(true)
        } else if (!draggingRef.current) return
        applyPointerValue(event.clientX, event.pointerType === 'touch')
      }}
      onPointerUp={(event) => {
        endHold(false)
        const touch = touchRef.current
        touchRef.current = null
        if (touch && !touch.held) {
          const rect = event.currentTarget.getBoundingClientRect()
          const onRight = event.clientX >= rect.left + rect.width / 2
          if (onTapHalf) onTapHalf(onRight ? 1 : -1)
          else if (isActive) {
            // The half tapped is the side the thumb steps to.
            const towardsMax = onRight !== reverseScale
            onCommit(steppedByTap(value, towardsMax ? 1 : -1, { step, snap: snapValue, read: readValue }))
          }
          setIsActive(true)
        } else if (!draggingRef.current) return
        flushCommit()
        event.currentTarget.releasePointerCapture(event.pointerId)
        setDragging(false)
      }}
      onPointerCancel={() => {
        endHold(false)
        flushCommit()
        touchRef.current = null
        setDragging(false)
      }}
      data-touch-slider=""
      data-secondary-press="action"
      onContextMenu={(event) => {
        event.preventDefault()
        // A right-click resets; a long press is not one. Android raises
        // `contextmenu` for a long press too, which reset a slider the reader
        // was holding to adjust.
        if (pressPointerTypeRef.current !== 'mouse') return
        if (inert) return
        if (secondaryPress === 'type') {
          setEntry(formatCompactSettingNumber(value, step))
          return
        }
        if (defaultValue !== undefined) onCommit(snapValue(defaultValue))
      }}
    >
      {entry !== null ? (
        <input
          className="utility-setting-scrollbar-entry"
          aria-label={ariaLabel}
          inputMode="decimal"
          spellCheck={false}
          autoFocus
          value={entry}
          onFocus={(event) => event.currentTarget.select()}
          onPointerDown={(event) => event.stopPropagation()}
          onChange={(event) => setEntry(event.target.value.replace(/[^0-9.,-]/g, ''))}
          onKeyDown={(event) => {
            event.stopPropagation()
            if (event.key === 'Enter') {
              event.preventDefault()
              commitEntry(entry)
            } else if (event.key === 'Escape' || event.key === 'Tab') {
              event.preventDefault()
              setEntry(null)
            }
          }}
          onBlur={() => setEntry(null)}
        />
      ) : null}
      <div className="utility-setting-scrollbar-rail" ref={railRef} aria-hidden="true">
        {isActive && !inert ? (
          <span className={valueClass}>
            {/* The mark hangs outside the value, so the value stays where it is as it comes and goes. */}
            <span className="utility-setting-scrollbar-value">
              {side < 0 ? <span className="fa-solid fa-caret-left" /> : null}
              {readValue(value)}
              {side > 0 ? <span className="fa-solid fa-caret-right" /> : null}
            </span>
          </span>
        ) : labelsValue
          ? <span className={valueClass}><span className="utility-setting-scrollbar-value">{trackLabel}</span></span>
          : <span className="utility-setting-scrollbar-track-label">{trackLabel}</span>}
        <div
          className="utility-setting-scrollbar-thumb"
          style={{
            left: `calc((var(--canonical-scroll-handle-gap) - 2px) + (${ratio} * (100% - ((var(--canonical-scroll-handle-gap) - 2px) * 2) - (var(--canonical-scroll-handle-thickness) + 2px))))`,
          }}
        >
          <span className="utility-setting-scrollbar-halo" ref={haloRef} />
        </div>
      </div>
    </div>
  )
}
