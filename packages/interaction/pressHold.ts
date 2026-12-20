import { armHold, HOLD_CONFIRM_MS } from './holdTiming'

/**
 * A HOLD on a control whose TAP is its own click handler (a song's card: a
 * tap plays it, a hold opens its tags). Armed from the control's
 * `pointerdown` with the primary button; abandoned on release, on a cancel
 * (a finger the browser took for a pan) and by `armHold` itself once the
 * press travels past the hold grace (a swipe). A hold that completes
 * swallows the click its release would produce, so the tap's action does
 * not follow it; the swallow is dropped at the next press, so a release that
 * produced no click cannot take a later one.
 *
 * A right press does the hold's action at once (`holdOnSecondaryPress`), as
 * TapHoldButton's does, so a mouse need not wait it out.
 */
export function armPressHold(event: PointerEvent, onHold: () => void): void {
  if (event.button !== 0) return
  const pointerId = event.pointerId
  const cancel = armHold(() => {
    swallowNextClick()
    onHold()
  }, HOLD_CONFIRM_MS)
  const end = (release: PointerEvent) => {
    if (release.pointerId !== pointerId) return
    window.removeEventListener('pointerup', end, true)
    window.removeEventListener('pointercancel', end, true)
    cancel()
  }
  window.addEventListener('pointerup', end, true)
  window.addEventListener('pointercancel', end, true)
}

/** A right press on the control: the hold's action, without the browser's menu. */
export function holdOnSecondaryPress(event: { preventDefault: () => void; stopPropagation: () => void }, onHold: () => void): void {
  event.preventDefault()
  event.stopPropagation()
  onHold()
}

let dropSwallow: (() => void) | null = null

function swallowNextClick(): void {
  dropSwallow?.()
  const onClick = (click: MouseEvent) => {
    click.stopPropagation()
    click.preventDefault()
    drop()
  }
  // A new press: its release must click as usual.
  const onPress = () => drop()
  const drop = () => {
    window.removeEventListener('click', onClick, true)
    window.removeEventListener('pointerdown', onPress, true)
    if (dropSwallow === drop) dropSwallow = null
  }
  window.addEventListener('click', onClick, true)
  window.addEventListener('pointerdown', onPress, true)
  dropSwallow = drop
}
