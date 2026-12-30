/**
 * THE THUMB KEYBOARD'S SETTINGS, a page in the note's place: its shape, what its keys
 * sound like (the desktop's Keystroke Sounds, from packages/keystrokes) and
 * what they feel like. The keyboard stays below, with a strip to type in
 * (TypingStrip.tsx), to try each change on.
 */
import { useEffect, useSyncExternalStore } from 'react'
import { AccordionGroup, AccordionSection } from '@thockdown/interaction/AccordionSection'
import { CompactScrollbarSlider } from '@thockdown/interaction/CompactScrollbarSlider'
import { closeIconPick, readIconPick, subscribeIconPick } from '@thockdown/interaction/iconPicker/iconPick'
import { OptionsSliderRows } from '@thockdown/interaction/OptionsSliderRows'
import { activePreset, editActivePreset } from '@thockdown/interaction/presetList'
import { PresetDock, PresetGrid, PresetIconPicker } from '@thockdown/interaction/PresetListControls'
import { KeystrokeChannelOptions } from '@thockdown/keystrokes/KeystrokeChannelOptions'
import { KeystrokeMixOptions } from '@thockdown/keystrokes/KeystrokeMixOptions'
import { KEYSTROKE_SOUND_KIND, NEUTRAL_KEYSTROKE_SOUND, type KeystrokeSoundPreferences, type KeystrokeSoundSettings } from '@thockdown/keystrokes/keystrokeSounds'
import { DEFAULT_HAPTICS, HAPTIC_FEELS, hapticTap, type HapticFeel, type HapticSettings } from '../haptics'
import { setHaptics, setKeyboardShape, setKeyTouchShown, setKeystrokesMuted, setKeystrokeSounds, setSlantedLetters, setTapMarks, useNotes } from '../noteStore'
import { KEYBOARD_MEASURES, type KeyboardShape } from './keyboardShape'
import { TAP_MARK_MEASURES } from './tapMarks'

const percent = (value: number) => `${Math.round(value * 100)}%`
const SLIDER_ROWS: readonly (readonly { name: keyof KeyboardShape; trackLabel: string; ariaLabel: string; formatValue?: (value: number) => string }[])[] = [
  [
    { name: 'keySize', trackLabel: 'keys', ariaLabel: 'How large the keys are drawn' },
    { name: 'touch', trackLabel: 'touch', ariaLabel: 'How near the middle of a key a touch must be', formatValue: percent },
  ],
  [
    { name: 'pitch', trackLabel: 'gap', ariaLabel: 'Distance between the keys of a line' },
    { name: 'lineGap', trackLabel: 'lines', ariaLabel: 'Distance between the lines' },
    { name: 'shift', trackLabel: 'shift', ariaLabel: 'How far each line starts beyond the one above it', formatValue: percent },
  ],
  [
    { name: 'edgeGap', trackLabel: 'edge', ariaLabel: "Distance from the screen's sides" },
    { name: 'bend', trackLabel: 'bend', ariaLabel: 'Bend of the lines', formatValue: percent },
    { name: 'angle', trackLabel: 'slope', ariaLabel: 'Slope of the lines in degrees' },
  ],
]

const MARK_SLIDERS = [
  { name: 'strength', trackLabel: 'marks', ariaLabel: 'Strength of the marks where a thumb landed, off at 0', formatValue: percent },
  { name: 'fadeSec', trackLabel: 'fade', ariaLabel: 'Seconds the marks take to fade', formatValue: (value: number) => `${value.toFixed(1)}s` },
] as const

const showTouch = () => setKeyTouchShown(true)
const hideTouch = () => setKeyTouchShown(false)

function ShapeSliders() {
  const { keyboardShape, slantedLetters, tapMarks } = useNotes()
  useEffect(() => hideTouch, [])
  return (
    <>
      {SLIDER_ROWS.map((row) => (
        <div key={row[0].name} className="typography-sliders">
          {row.map(({ name, ...slider }) => {
            const { min, max, step, initial, fit } = KEYBOARD_MEASURES[name]
            return (
              <div key={name} className="typography-slider" {...(name === 'touch' ? { onPointerDown: showTouch, onPointerUp: hideTouch, onPointerCancel: hideTouch } : {})}>
                <CompactScrollbarSlider {...slider} id={`keyboard-${name}`} min={min} max={max} step={step} value={keyboardShape[name]} defaultValue={initial} onCommit={(value) => setKeyboardShape({ [name]: fit(value) })} />
              </div>
            )
          })}
        </div>
      ))}
      <div className="typography-sliders">
        {MARK_SLIDERS.map(({ name, ...slider }) => {
          const { min, max, step, initial, fit } = TAP_MARK_MEASURES[name]
          return (
            <div key={name} className="typography-slider">
              <CompactScrollbarSlider {...slider} id={`tap-marks-${name}`} min={min} max={max} step={step} value={tapMarks[name]} defaultValue={initial} onCommit={(value) => setTapMarks({ [name]: fit(value) })} />
            </div>
          )
        })}
      </div>
      <div className="options-loadout-grid mobile-named-choices" role="group" aria-label="Letters">
        {([['Slanted letters', 'fa-italic', true], ['Upright letters', 'fa-font', false]] as const).map(([name, icon, slanted]) => (
          <button key={name} type="button" className={`btn-icon options-chip options-loadout-btn${slantedLetters === slanted ? ' is-active' : ''}`} aria-label={name} aria-pressed={slantedLetters === slanted} onClick={() => setSlantedLetters(slanted)}>
            <span className={`fa-solid ${icon}`} aria-hidden="true" />
            <span className="mobile-choice-name">{name}</span>
          </button>
        ))}
      </div>
    </>
  )
}

function SoundPresets() {
  const { keystrokeSounds, keystrokesMuted } = useNotes()
  const picking = useSyncExternalStore(subscribeIconPick, readIconPick)?.target.kind === 'keystrokeSound'
  useEffect(() => closeIconPick, [])
  // Choosing a sound is asking to hear it.
  const choose = (list: KeystrokeSoundPreferences) => {
    setKeystrokeSounds(list)
    setKeystrokesMuted(false)
  }
  return (
    <>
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
      <div className="options-loadout-grid mobile-named-choices" role="group" aria-label="Haptic feedback">
        {HAPTIC_FEELS.map((feel) => (
          <button key={feel} type="button" className={`btn-icon options-chip options-loadout-btn${haptics.feel === feel ? ' is-active' : ''}`} aria-label={FEEL_LOOK[feel].name} aria-pressed={haptics.feel === feel} onClick={() => change({ feel })}>
            <span className={`fa-solid ${FEEL_LOOK[feel].icon}`} aria-hidden="true" />
            <span className="mobile-choice-name">{FEEL_LOOK[feel].name}</span>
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
  const edit = (change: Partial<KeystrokeSoundSettings>) => setKeystrokeSounds(editActivePreset(KEYSTROKE_SOUND_KIND, keystrokeSounds, { ...sound, ...change }))
  return (
    <AccordionGroup>
      <AccordionSection ariaLabel="Shape" heading="Shape" iconClass="fa-keyboard" defaultOpen><ShapeSliders /></AccordionSection>
      <AccordionSection ariaLabel="Keystroke Sounds" heading="Keystroke Sounds" iconClass="fa-volume-high" onOpenChange={(open) => { if (!open) closeIconPick() }}><SoundPresets /></AccordionSection>
      <AccordionSection ariaLabel="Channels" heading="Channels" iconClass="fa-layer-group"><KeystrokeChannelOptions settings={sound} onChange={(channels) => edit({ channels })} /></AccordionSection>
      <AccordionSection ariaLabel="Mix" heading="Mix" iconClass="fa-sliders"><KeystrokeMixOptions settings={sound} onChange={edit} /></AccordionSection>
      <AccordionSection ariaLabel="Haptic Feedback" heading="Haptic Feedback" iconClass="fa-hand-pointer"><HapticOptions /></AccordionSection>
    </AccordionGroup>
  )
}
