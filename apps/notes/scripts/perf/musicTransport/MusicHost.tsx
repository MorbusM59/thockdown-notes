/** The parent of the real AudioControls, starting and ending a scheduled run's music as App.tsx does. */
import { useEffect, useRef, useState, type ComponentProps } from 'react'
import { FADE_LONG_SEC } from '@thockdown/audio/fades'
import { DEFAULT_SOUNDSCAPE_PREFERENCES } from '@thockdown/soundscape/soundscape'
import { EMPTY_POOL_FILTER, type MusicPoolFilter } from '@thockdown/visualizer/shared/audioPlayer'
import { readNowPlaying } from '@thockdown/visualizer/sound/nowPlaying'
import { AudioControls } from '../../../src/components/AudioControls'
import { controls, playback, type Run, type Setup } from './library'

const nothing = () => {}
const none: never[] = []
const soundscape = { ...DEFAULT_SOUNDSCAPE_PREFERENCES, enabled: false }

export function MusicHost({ setup }: { setup: Setup }) {
  const [slots, setSlots] = useState(setup.slots)
  const [run, setRun] = useState<Run | null>(null)
  const [channel, setChannel] = useState(setup.channel ?? true)
  const [filter, setFilter] = useState<MusicPoolFilter>(EMPTY_POOL_FILTER)
  Object.assign(controls, { slots, setSlots, setRun, setFilter })
  const setId = run?.setId ?? null
  const runKey = run === null ? null : `${run.id}:${setId}`
  const previousRunKey = useRef<string | null>(null)
  // App.tsx's effect on `runKey`.
  useEffect(() => {
    const previous = previousRunKey.current
    previousRunKey.current = runKey
    if (runKey === previous) return
    if (runKey !== null && setId !== null) void readNowPlaying().startMusic()
    else if (previous !== null) readNowPlaying().pauseMusic(runKey !== null ? FADE_LONG_SEC : undefined)
  }, [runKey, setId])
  const props = {
    isVisualizerMode: false, onToggleVisualizer: nothing, volume: 0.5, onVolumeChange: nothing, isMuted: false, onMutedChange: nothing,
    reverbAmount: 0, onReverbAmountChange: nothing, reverbRoom: 0.5, onReverbRoomChange: nothing, isReverbBypassed: false, onReverbBypassedChange: nothing,
    activeSlots: slots, onActiveSlotsChange: setSlots, musicSets: none, onMusicSetsChange: nothing, poolFilter: filter, onPoolFilterChange: setFilter,
    poolTags: none, onPoolTagsChange: nothing, libraryChoice: null, onLibraryChoiceChange: nothing, playMode: setup.mode ?? 'mix', onPlayModeChange: nothing,
    playOrder: 'folder', musicChannel: channel, onMusicChannelChange: setChannel, soundscapePreferences: soundscape, onSoundscapePreferencesChange: nothing,
    soundscapeChannel: false, onSoundscapeChannelChange: nothing, scheduleHeard: run !== null, scheduleEntryId: run?.id ?? null, scheduleSetId: setId,
    onScheduleOff: nothing, onOpenDashboard: nothing, initialSongId: setup.restore?.id, initialPositionSec: setup.restore?.positionSec,
    initialWasPlaying: false, playbackStateRef: playback, onPlaybackStateChange: nothing,
  } as ComponentProps<typeof AudioControls>
  return <AudioControls {...props} />
}
