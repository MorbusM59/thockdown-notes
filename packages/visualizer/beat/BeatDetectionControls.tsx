import { Fragment } from 'react'
import { CompactScrollbarSlider } from '@thockdown/interaction/CompactScrollbarSlider'
import { OptionsSliderRows } from '@thockdown/interaction/OptionsSliderRows'
import { OptionsSubsectionLabel } from '@thockdown/interaction/OptionsSubsectionLabel'
import {
  BEAT_CONTRAST_MAX,
  BEAT_RESPONSE_MAX_DB,
  BEAT_RESPONSE_MIN_DB,
  DEFAULT_VISUALIZER,
  DEFAULT_VISUALIZER_TRACKERS,
  THUMPER_DAMPING_MAX,
  THUMPER_DAMPING_MIN,
  THUMPER_MAX_MAX,
  THUMPER_MAX_MIN,
  THUMPER_REST_MAX,
  THUMPER_REST_MIN,
  THUMPER_SPRING_MAX,
  THUMPER_SPRING_MIN,
  type VisualizerSettings,
  type VisualizerTrackerName,
} from '@thockdown/look/visualizer'
import {
  BEAT_DELAY_MAX_MS,
  BEAT_DELAY_MIN_MS,
  type BeatSettings,
} from '../shared/beatSettings'

const TRACKERS: ReadonlyArray<[VisualizerTrackerName, string, string]> = [
  ['thump', 'Thump', 'The low end jumping: a kick, a bass stab, what you feel in the chest'],
  ['pierce', 'Pierce', 'A sharp sound cutting through the mix: a snare, a clap, a rim shot'],
  ['tick', 'Tick', 'The busy, rhythmic top: hats and shakers'],
]

/**
 * Beat detection's settings, shared by the desktop (Options > Beat
 * Detection) and the phone (the Visualizer tab's Delay and Signal sections):
 * the DELAY, the pulse's offset for this output device, set against the
 * calibration loop above it; and the SIGNAL, the level that still gives a
 * full response and the three TRACKERS' tuning. The desktop draws both in one
 * section, the signal under its divider; the phone gives each a section.
 */
export function BeatDetectionControls({ beatSettings, outputDevice, onBeatSettings, visualizer, setVisualizer }: {
  beatSettings: BeatSettings
  /** The output device the delay is kept for ('' when the platform has one). */
  outputDevice: string
  onBeatSettings: (update: (prev: BeatSettings) => BeatSettings) => void
  visualizer: VisualizerSettings
  setVisualizer: (update: (prev: VisualizerSettings) => VisualizerSettings) => void
}) {
  return (
    <>
      <BeatDelayControl beatSettings={beatSettings} outputDevice={outputDevice} onBeatSettings={onBeatSettings} />
      <OptionsSubsectionLabel>Signal</OptionsSubsectionLabel>
      <BeatSignalControls visualizer={visualizer} setVisualizer={setVisualizer} />
      <OptionsSubsectionLabel>Thumper</OptionsSubsectionLabel>
      <ThumperControls visualizer={visualizer} setVisualizer={setVisualizer} />
    </>
  )
}

/** The delay for `outputDevice`, kept per device and global rather than in a preset. */
export function BeatDelayControl({ beatSettings, outputDevice, onBeatSettings }: {
  beatSettings: BeatSettings
  /** The output device the delay is kept for ('' when the platform has one). */
  outputDevice: string
  onBeatSettings: (update: (prev: BeatSettings) => BeatSettings) => void
}) {
  return (
    <div className="utility-setting-slider-stack" aria-label="Beat delay">
      <OptionsSliderRows rows={[1]}>
        <CompactScrollbarSlider
          id="beat-delay"
          min={BEAT_DELAY_MIN_MS}
          max={BEAT_DELAY_MAX_MS}
          step={5}
          value={beatSettings.delayMsByDevice[outputDevice] ?? 0}
          trackLabel="delay"
          tooltipLabel={`Additional ms to draw the pulse later than its built-in timing offset, for ${outputDevice || 'this output device'}: kept per device and picked up again when you switch back. Raise it if the pulse leads the music, as a wireless headset often makes it`}
          description="Raise it if the picture is ahead of the music. Each output keeps its own."
          ariaLabel="Beat pulse: additional visual delay in milliseconds for this output device"
          defaultValue={0}
          formatValue={(value) => Math.round(value).toString()}
          onCommit={(value) => onBeatSettings((prev) => ({ ...prev, delayMsByDevice: { ...prev.delayMsByDevice, [outputDevice]: Math.round(value) } }))}
        />
      </OptionsSliderRows>
    </div>
  )
}

/** The signal: the full-response level, then the three trackers' tuning, each under its own divider. */
export function BeatSignalControls({ visualizer, setVisualizer }: {
  visualizer: VisualizerSettings
  setVisualizer: (update: (prev: VisualizerSettings) => VisualizerSettings) => void
}) {
  const { trackers } = visualizer
  const setTracker = (key: VisualizerTrackerName, field: 'contrast' | 'pattern', value: number) => setVisualizer((prev) => ({ ...prev, trackers: { ...prev.trackers, [key]: { ...prev.trackers[key], [field]: value } } }))
  return (
    <>
      <div className="utility-setting-slider-stack" aria-label="Beat response">
        <OptionsSliderRows rows={[1]}>
          <CompactScrollbarSlider
            id="beat-response"
            min={BEAT_RESPONSE_MIN_DB}
            max={BEAT_RESPONSE_MAX_DB}
            step={1}
            value={visualizer.responseDb}
            trackLabel="response"
            tooltipLabel="Headroom: how far below a loud master the music may be and still pulse in full. Quieter dims by half per 10 dB"
            description="How many dB quieter music may be and still move the picture in full."
            ariaLabel="Beat pulse headroom: dB below a loud master that still pulses in full"
            defaultValue={DEFAULT_VISUALIZER.responseDb}
            formatValue={(value) => Math.round(value).toString()}
            onCommit={(value) => setVisualizer((prev) => ({ ...prev, responseDb: Math.round(value) }))}
          />
        </OptionsSliderRows>
      </div>
      {TRACKERS.map(([key, label, what]) => (
        <Fragment key={key}>
          <div className="utility-setting-button-row" role="group" aria-label={`${label} controls`}>
            <OptionsSubsectionLabel tooltip={what}>{label}</OptionsSubsectionLabel>
          </div>
          <div className="utility-setting-slider-stack" aria-label={`${label} settings`}>
            <OptionsSliderRows rows={[2]}>
              {[
                <CompactScrollbarSlider
                  key="contrast"
                  id={`beat-tracker-${key}-contrast`}
                  min={0}
                  max={BEAT_CONTRAST_MAX}
                  step={0.01}
                  value={trackers[key].contrast}
                  trackLabel="contrast"
                  tooltipLabel="Hit threshold"
                  description="How strong a beat must be to show."
                  ariaLabel={`${label}: contrast`}
                  defaultValue={DEFAULT_VISUALIZER_TRACKERS[key].contrast}
                  onCommit={(value) => setTracker(key, 'contrast', value)}
                />,
                <CompactScrollbarSlider
                  key="pattern"
                  id={`beat-tracker-${key}-pattern`}
                  min={0}
                  max={1}
                  step={0.01}
                  value={trackers[key].pattern}
                  trackLabel="pattern"
                  tooltipLabel="How far hits follow the bar's pattern rather than only what is heard: at 0 the signal alone, higher lifts a weak hit toward the same place in the bars around it and fills in expected hits that barely sound"
                  description="Lifts a weak hit the bars around it have in the same place."
                  ariaLabel={`${label}: pattern`}
                  defaultValue={DEFAULT_VISUALIZER_TRACKERS[key].pattern}
                  formatValue={(value) => Math.round(value * 100).toString()}
                  onCommit={(value) => setTracker(key, 'pattern', value)}
                />,
              ]}
            </OptionsSliderRows>
          </div>
        </Fragment>
      ))}
    </>
  )
}

/** The THUMPER: the centre solid's resting size and the size a full thump grows it to (`VisualizerImmersive.thumperRest`, `thumperMax`). */
export function ThumperControls({ visualizer, setVisualizer }: {
  visualizer: VisualizerSettings
  setVisualizer: (update: (prev: VisualizerSettings) => VisualizerSettings) => void
}) {
  const percent = (value: number) => Math.round(value * 100).toString()
  return (
    <div className="utility-setting-slider-stack" aria-label="Thumper settings">
      <OptionsSliderRows rows={[2, 2]}>
        {[
          <CompactScrollbarSlider
            key="rest"
            id="thumper-rest"
            min={THUMPER_REST_MIN}
            max={THUMPER_REST_MAX}
            step={0.01}
            value={visualizer.immersive.thumperRest}
            trackLabel="rest"
            tooltipLabel="Solid's resting size (%)"
            ariaLabel="Thumper: resting size of the center solid, percent"
            defaultValue={DEFAULT_VISUALIZER.immersive.thumperRest}
            formatValue={percent}
            onCommit={(value) => setVisualizer((prev) => ({ ...prev, immersive: { ...prev.immersive, thumperRest: value } }))}
          />,
          <CompactScrollbarSlider
            key="max"
            id="thumper-max"
            min={THUMPER_MAX_MIN}
            max={THUMPER_MAX_MAX}
            step={0.01}
            value={visualizer.immersive.thumperMax}
            trackLabel="max"
            tooltipLabel="Size a full thump grows the solid to (% of rest)"
            ariaLabel="Thumper: size of the center solid at a full thump, percent of its resting size"
            defaultValue={DEFAULT_VISUALIZER.immersive.thumperMax}
            formatValue={percent}
            onCommit={(value) => setVisualizer((prev) => ({ ...prev, immersive: { ...prev.immersive, thumperMax: value } }))}
          />,
          <CompactScrollbarSlider
            key="spring"
            id="thumper-spring"
            min={THUMPER_SPRING_MIN}
            max={THUMPER_SPRING_MAX}
            step={0.1}
            value={visualizer.immersive.thumperSpringHz}
            trackLabel="spring"
            tooltipLabel="Swings a second back to rest, at 100% size (a larger solid is heavier and swings slower)"
            description="Swings a second. A larger solid swings slower."
            ariaLabel="Thumper: spring, swings per second at full size"
            defaultValue={DEFAULT_VISUALIZER.immersive.thumperSpringHz}
            formatValue={(value) => value.toFixed(1)}
            onCommit={(value) => setVisualizer((prev) => ({ ...prev, immersive: { ...prev.immersive, thumperSpringHz: Math.round(value * 10) / 10 } }))}
          />,
          <CompactScrollbarSlider
            key="damping"
            id="thumper-damping"
            min={THUMPER_DAMPING_MIN}
            max={THUMPER_DAMPING_MAX}
            step={0.01}
            value={visualizer.immersive.thumperDamping}
            trackLabel="damping"
            tooltipLabel="Damping (%): 100 returns without overshooting, lower rings, higher creeps back"
            description="100: straight back to rest. Lower: it rings."
            ariaLabel="Thumper: spring damping, percent of critical"
            defaultValue={DEFAULT_VISUALIZER.immersive.thumperDamping}
            formatValue={percent}
            onCommit={(value) => setVisualizer((prev) => ({ ...prev, immersive: { ...prev.immersive, thumperDamping: value } }))}
          />,
        ]}
      </OptionsSliderRows>
    </div>
  )
}
