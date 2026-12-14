// verify: reads-repository (scripts/verify.mjs, "what a module reads from disk")
/**
 * Writes the factory soundscapes, as the session entries the web page would
 * publish for a listener with no soundscapes of their own, into the Android
 * app's assets (factory-soundscapes.json). SoundscapeSession reads it when
 * nothing has been published yet -- a fresh install or an update opened from
 * Android Auto before the app has run -- so the car's list is never empty.
 * The entries come from sessionEntries, the function the page publishes
 * with, so the two cannot disagree. Generated; not committed
 * (android/.gitignore).
 *
 * Beside it, the default soundstage as the native processing takes it
 * (factory-music-stage.json): MusicSession plays with it when no soundstage
 * was ever stored, so music started from the car or the widget before the
 * page has run is not refused.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { DEFAULT_FACTORY_SOUNDSTAGE, FACTORY_SOUNDSTAGES } from '@thockdown/visualizer/shared/soundstages'
import { soundscapeCycle, DEFAULT_SOUNDSCAPE_PREFERENCES } from '@thockdown/soundscape/soundscape'
import { DURATIONS_SEC } from '@thockdown/visualizer/schedule/timer'
import { timerEndFadeSec } from '@thockdown/audio/fades'
import { volumeGain } from '@thockdown/audio/volumeLaw'
import { musicStageOf } from '../src/nativeMusic'
import { sessionEntries } from '../src/sessionEntries'

const assets = path.resolve(__dirname, '../android/app/src/main/assets')
const target = path.resolve(__dirname, '../android/app/src/main/assets/factory-soundscapes.json')
mkdirSync(path.dirname(target), { recursive: true })
writeFileSync(target, JSON.stringify({ entries: sessionEntries(soundscapeCycle(DEFAULT_SOUNDSCAPE_PREFERENCES)) }))

const stage = FACTORY_SOUNDSTAGES.find((entry) => entry.id === DEFAULT_FACTORY_SOUNDSTAGE)!
writeFileSync(path.join(assets, 'factory-music-stage.json'), JSON.stringify(musicStageOf(stage.settings)))

// Native controls must agree with the phone even before the first WebView opens.
writeFileSync(path.join(assets, 'playback-options.json'), JSON.stringify({
  stages: FACTORY_SOUNDSTAGES.map(({ id, name, settings }) => ({ id, name, stage: musicStageOf(settings) })),
  scenes: soundscapeCycle(DEFAULT_SOUNDSCAPE_PREFERENCES).map(({ id, name }) => ({ id, name })),
  timers: [...DURATIONS_SEC].sort((a, b) => a - b).map(seconds => ({ seconds, fade: timerEndFadeSec(seconds) })),
  gains: Array.from({ length: 101 }, (_, percent) => volumeGain(percent / 100)),
}))
