// The opt-in beat-pulse trace: what the drum responses and the caret read,
// for a beat that drifts out of step or a hit that shows wrong in a real session.
//
// `localStorage['thockdown:debug-beat'] = '1'` (read live, so it can be set
// from the console with the music already playing), then
// `copy(window.__beatTrace.join('\n'))`. Attaches nothing when unset.
//
// The lines, all stamped with media time:
// - `score sec`: once a second, how far ahead the drum score is written and
//   how many instances of each channel it holds.
// - `score thump` / `score pierce` / `score tick`: every instance a tracker
//   took, with its strength and the response it gave.
// - `caret`: once a second, the caret's beat (`musicBeat.ts`'s `traceCaret`).
// - `soundscape recv`: once a second while the trackers run, the soundscape's
//   signals received by kind and what its hits came to (`musicBeat.ts`'s
//   `traceSoundscape`); with the soundscape alone, the only line they write.
// - `soundscape visuals`: once a second on the phone, the native renderer's
//   deliveries, whether or not the trackers run (`nativeSoundscapeVisuals.ts`).
// - `beat RESYNC`: the analysis started over at the listener (a seek, a new
//   track, a tracker newly read), decoding the window around it afresh.

const BEAT_TRACE_FLAG = 'thockdown:debug-beat'
const BEAT_TRACE_LIMIT = 400

interface BeatTraceHost {
  __beatTrace?: string[]
}

export function isBeatTraceOn(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return window.localStorage.getItem(BEAT_TRACE_FLAG) === '1'
  } catch {
    return false
  }
}

const beatTraceListeners = new Set<() => void>()

/** Told on every line appended (the phone's Debugging section marks the log as holding new lines). */
export function subscribeBeatTrace(listener: () => void): () => void {
  beatTraceListeners.add(listener)
  return () => beatTraceListeners.delete(listener)
}

export function appendBeatTrace(line: string): void {
  if (typeof window === 'undefined') return
  const host = window as unknown as BeatTraceHost
  if (!host.__beatTrace) host.__beatTrace = []
  host.__beatTrace.push(line)
  if (host.__beatTrace.length > BEAT_TRACE_LIMIT) host.__beatTrace.splice(0, host.__beatTrace.length - BEAT_TRACE_LIMIT)
  console.log(line)
  for (const listener of beatTraceListeners) listener()
}
