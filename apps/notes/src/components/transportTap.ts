import { toggleMix } from '@thockdown/visualizer/sound/mixTransport'
import { traceMediaKey } from '../dev/mediaKeyTrace'

export interface TransportTapState {
  scheduleHeard: boolean
  heard: boolean
  musicChannel: boolean
  soundscapeChannel: boolean
  hasActiveSets: boolean
  soundscapeEnabled: boolean
}

export interface TransportTapActions {
  scheduleOff(): void
  openMusicLibrary(): void
  setSoundscapeMode(mode: 'playing' | 'paused'): void
  pauseSoundscape(): void
}

/**
 * The transport's tap: the music bar's play button and the OS media keys
 * alike. The trace only REPORTS what was done; the action is never inside a
 * trace callback, which runs only while the trace is on.
 */
export function tapTransport(state: TransportTapState, actions: TransportTapActions, toggle = toggleMix): void {
  if (state.scheduleHeard) {
    traceMediaKey(() => 'tap: schedule off')
    actions.scheduleOff()
  } else if (!state.heard && state.musicChannel && !state.hasActiveSets && !state.soundscapeChannel) {
    // Nothing to play from: show the Songs section, where sets are filled and chosen.
    traceMediaKey(() => 'tap: no sets, opens the library')
    actions.openMusicLibrary()
  } else {
    traceMediaKey(() => `tap: toggleMix (heard ${state.heard}, music channel ${state.musicChannel}, soundscape channel ${state.soundscapeChannel}, soundscape ${state.soundscapeEnabled})`)
    const did = toggle(state.heard, actions.setSoundscapeMode, actions.pauseSoundscape)
    traceMediaKey(() => `tap: did ${did}`)
  }
}
