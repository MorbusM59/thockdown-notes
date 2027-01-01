import { keepScreenAwake } from './display'
import { notePlace } from './noteStore'

/** How often the place is remembered while speed reading, which never rests. */
const PLACE_MS = 1000
/** How many of those the place may stand still, held or at the note's end, before the screen may go dark as usual. */
const AWAKE_STILL_PLACES = 120

/**
 * Runs beside a session of speed reading in the note `id`: remembers its place
 * as it goes and keeps the screen on while it moves. Returns what ends it.
 */
export function watchSpeedReading(id: string, rememberPlace: () => void): () => void {
  void keepScreenAwake(true)
  let stoodAt = notePlace(id)
  let still = 0
  const timer = window.setInterval(() => {
    rememberPlace()
    still = notePlace(id) === stoodAt ? still + 1 : 0
    stoodAt = notePlace(id)
    if (still === AWAKE_STILL_PLACES) void keepScreenAwake(false)
    else if (still === 0) void keepScreenAwake(true)
  }, PLACE_MS)
  return () => {
    window.clearInterval(timer)
    void keepScreenAwake(false)
  }
}
