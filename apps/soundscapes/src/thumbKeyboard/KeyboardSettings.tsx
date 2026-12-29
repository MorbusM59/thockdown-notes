/**
 * THE THUMB KEYBOARD'S SETTINGS, folded out above it: its shape, what its keys
 * sound like (the desktop's Keystroke Sounds, from packages/keystrokes) and
 * what they feel like. The keyboard stays below to try each change on.
 */
import { useEffect, useRef, useSyncExternalStore } from 'react'
import { AccordionGroup, AccordionSection } from '@thockdown/interaction/AccordionSection'
import { CompactScrollbarSlider } from '@thockdown/interaction/CompactScrollbarSlider'
import { closeIconPick, readIconPick, subscribeIconPick } from '@thockdown/interaction/iconPicker/iconPick'
import { OptionsSliderRows } from '@thockdown/interaction/OptionsSliderRows'
import { activePreset, editActivePreset } from '@thockdown/interaction/presetList'
import { PresetDock, PresetGrid, PresetIconPicker } from '@thockdown/interaction/PresetListControls'
import { installTouchScroll } from '@thockdown/interaction/touchScroll'
import { KeystrokeChannelOptions } from '@thockdown/keystrokes/KeystrokeChannelOptions'
import { KeystrokeMixOptions } from '@thockdown/keystrokes/KeystrokeMixOptions'
import { KEYSTROKE_SOUND_KIND, NEUTRAL_KEYSTROKE_SOUND, type KeystrokeSoundPreferences, type KeystrokeSoundSettings } from '@thockdown/keystrokes/keystrokeSounds'
import { DEFAULT_HAPTICS, HAPTIC_FEELS, hapticTap, type HapticFeel, type HapticSettings } from '../haptics'
import { setHaptics, setKeyboardShape, setKeystrokesMuted, setKeystrokeSounds, useNotes } from '../noteStore'
import { useKeySoundsHeldBack } from './keyFeedback'
import { KEYBOARD_MEASURES, type KeyboardShape } from './keyboardShape'

const percent = (value: number) => `${Math.round(value * 100)}%`
const SLIDER_ROWS: readonly (readonly { name: keyof KeyboardShape; trackLabel: string; ariaLabel: string; formatValue?: (value: number) => string }[])[] = [
  [
    { name: 'pitch', trackLabel: 'keys', ariaLabel: 'Distance between the keys of a line' },
    { name: 'lineGap', trackLabel: 'lines', ariaLabel: 'Distance between the lines' },
    { name: 'edgeGap', trackLabel: 'edge', ariaLabel: "Distance from the screen's sides" },
  ],
  [
    { name: 'bend', trackLabel: 'bend', ariaLabel: 'Bend of the lines', formatValue: percent },
    { name: 'angle', trackLabel: 'slope', ariaLabel: 'Slope of the lines in degrees' },
  ],
]

function ShapeSliders() {
  const { keyboardShape } = useNotes()
  return (
    <>
      {SLIDER_ROWS.map((row) => (
        <div key={row[0].name} className="typography-sliders">
          {row.map(({ name, ...slider }) => {
            const { min, max, step, initial, fit } = KEYBOARD_MEASURES[name]
            return (
              <div key={name} className="typography-slider">
                <CompactScrollbarSlider {...slider} id={`keyboard-${name}`} min={min} max={max} step={step} value={keyboardShape[name]} defaultValue={initial} onCommit={(value) => setKeyboardShape({ [name]: fit(value) })} />
              </div>
            )
          })}
        </div>
      ))}
    </>
  )
}


function SoundPresets() {
  const { keystrokeSounds, keystrokesMuted } = useNotes()
  const heldBack = useKeySoundsHeldBack()
  const picking = useSyncExternalStore(subscribeIconPick, readIconPick)?.target.kind === 'keystrokeSound'
  useEffect(() => closeIconPick, [])
  // Choosing a sound is asking to hear it.
  const choose = (list: KeystrokeSoundPreferences) => {
    setKeystrokeSounds(list)
    setKeystrokesMuted(false)
  }
  return (
    <>
      {heldBack ? <p className="mobile-keyboard-note">Silent while a wireless or HDMI output is connected</p> : null}
      <PresetDock kind={KEYSTROKE_SOUND_KIND} list={keystrokeSounds} onChange={setKeystrokeSounds} pickKind="keystrokeSound" resetTo={NEUTRAL_KEYSTROKE_SOUND} trailing={(
        <button type="button" className={`options-curve-cell options-curve-button${keystrokesMuted ? ' is-active' : ''}`} aria-label="Mute keystroke sounds" aria-pressed={keystrokesMuted} onClick={() => setKeystrokesMuted(true)}>
          <span className="fa-solid fa-ban" aria-hidden="true" />
        </button>
      )} />
      {picking ? (
        <PresetIconPicker kind={KEYSTROKE_SOUND_KIND} list={keystrokeSounds} onChange={setKeystrokeSounds} pickKind="keystrokeSound" query="" />
      ) : (
        <PresetGrid
          kind={KEYSTROKE_SOUND_KIND}
          list={keystrokeSounds}
          onChange={choose}
          idPrefix="keys"
          label="Keystroke sounds"
          plural="a keystroke sound"
          showsActive={!keystrokesMuted}
        />
      )}
    </>
  )
}

const FEEL_LOOK: Record<HapticFeel, { name: string; icon: string }> = {
  soft: { name: 'Soft', icon: 'fa-feather' },
  tick: { name: 'Tick', icon: 'fa-check' },
  click: { name: 'Click', icon: 'fa-hand-pointer' },
}

function HapticOptions() {
  const { haptics } = useNotes()
  // Each change is felt as it is made.
  const change = (to: Partial<HapticSettings>) => {
    // A slider commits with every frame of a drag, most of them on the same step.
    if (to.strength === haptics.strength) return
    setHaptics(to)
    hapticTap({ ...haptics, ...to })
  }
  return (
    <>
      <div className="options-loadout-grid" role="group" aria-label="Haptic feedback">
        {HAPTIC_FEELS.map((feel) => (
          <button key={feel} type="button" className={`btn-icon options-chip options-loadout-btn${haptics.feel === feel ? ' is-active' : ''}`} aria-label={FEEL_LOOK[feel].name} aria-pressed={haptics.feel === feel} onClick={() => change({ feel })}>
            <span className={`fa-solid ${FEEL_LOOK[feel].icon}`} aria-hidden="true" />
          </button>
        ))}
      </div>
      <OptionsSliderRows rows={[1]}>
        <CompactScrollbarSlider id="haptic-strength" min={0} max={1} step={0.05} value={haptics.strength} trackLabel="strength" ariaLabel="Strength of the haptic feedback, off at 0" formatValue={percent} defaultValue={DEFAULT_HAPTICS.strength} onCommit={(strength) => change({ strength })} />
      </OptionsSliderRows>
    </>
  )
}

export function KeyboardSettings() {
  const { keystrokeSounds } = useNotes()
  const sound = activePreset(KEYSTROKE_SOUND_KIND, keystrokeSounds).settings
  const foldRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => (foldRef.current ? installTouchScroll(foldRef.current) : undefined), [])
  const edit = (change: Partial<KeystrokeSoundSettings>) => setKeystrokeSounds(editActivePreset(KEYSTROKE_SOUND_KIND, keystrokeSounds, { ...sound, ...change }))
  return (
    <div ref={foldRef} className="mobile-keyboard-settings">
      <AccordionGroup>
        <AccordionSection ariaLabel="Shape" heading="Shape" iconClass="fa-keyboard" defaultOpen><ShapeSliders /></AccordionSection>
        <AccordionSection ariaLabel="Keystroke Sounds" heading="Keystroke Sounds" iconClass="fa-volume-high" onOpenChange={(open) => { if (!open) closeIconPick() }}><SoundPresets /></AccordionSection>
        <AccordionSection ariaLabel="Channels" heading="Channels" iconClass="fa-layer-group"><KeystrokeChannelOptions settings={sound} onChange={(channels) => edit({ channels })} /></AccordionSection>
        <AccordionSection ariaLabel="Mix" heading="Mix" iconClass="fa-sliders"><KeystrokeMixOptions settings={sound} onChange={edit} /></AccordionSection>
        <AccordionSection ariaLabel="Haptic Feedback" heading="Haptic Feedback" iconClass="fa-hand-pointer"><HapticOptions /></AccordionSection>
      </AccordionGroup>
    </div>
  )
}
