// The opt-in beat-pulse trace: what the drum responses and the caret read,
// for a beat that drifts out of step or a hit that shows wrong in a real session.
//
// The Debugging section's Beat trace, in both apps (read live, so it can be
// switched on with the music already playing), then show or copy the log.
// Builds nothing while off.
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

import { createTraceLog } from '@thockdown/interaction/debugLogs'

/** The beat trace, a log of both apps' Debugging sections. */
export const beatTraceLog = createTraceLog({ id: 'beat', label: 'Beat trace', icon: 'fa-wave-square', flag: 'thockdown:debug-beat', consolePrefix: '' })

export const isBeatTraceOn = beatTraceLog.isOn
export const subscribeBeatTrace = beatTraceLog.subscribe
export const appendBeatTrace = beatTraceLog.append
