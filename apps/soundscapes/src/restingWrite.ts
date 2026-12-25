/**
 * WRITES THAT WAIT FOR A DRAG TO REST. A slider or curve commits its value
 * once a frame while it is dragged. What plays follows each of those values;
 * storing the lists and handing them to the native session (every soundscape's
 * configuration, the whole schedule, the whole stage cycle) does not need to,
 * and done at frame rate it made drags choppy.
 *
 * A value that changes while a finger or a button is down is still being
 * chosen, so its write waits for the end of that press, and only the latest is
 * made. A change with nothing pressed is written at once, and so is one that
 * changes `discrete`: what the state is rather than how it is tuned (which
 * soundscape is on, which ones exist), which a hold can change mid-press.
 *
 * A page going out of sight writes what waits, since it may be killed there.
 */
const pressed = new Set<number>()
const waiting = new Set<() => void>()

function writeWaiting(): void {
  pressed.clear()
  const due = [...waiting]
  waiting.clear()
  for (const write of due) write()
}

/** Follows the presses of `page`; called once, by the module that makes the writes. */
export function watchPresses(page: Window): void {
  page.addEventListener('pointerdown', (event) => {
    // A primary pointer goes down only with no other of its kind down: a press still held here is one whose release never arrived.
    if (event.isPrimary) pressed.clear()
    pressed.add(event.pointerId)
  }, true)
  const release = (event: PointerEvent) => {
    if (pressed.delete(event.pointerId) && pressed.size === 0) writeWaiting()
  }
  page.addEventListener('pointerup', release, true)
  page.addEventListener('pointercancel', release, true)
  page.document.addEventListener('visibilitychange', () => {
    if (page.document.visibilityState === 'hidden') writeWaiting()
  })
}

/**
 * One destination's writes. The function returned belongs in an effect on the
 * values written: it writes now or once the press ends, and returns the
 * effect's cleanup, which withdraws a waiting write its successor replaces.
 */
export function createRestingWrite(): (discrete: string, write: () => void) => () => void {
  let lastDiscrete: string | null = null
  return (discrete, write) => {
    const tuned = discrete === lastDiscrete
    lastDiscrete = discrete
    if (tuned && pressed.size > 0) waiting.add(write)
    else write()
    return () => { waiting.delete(write) }
  }
}
