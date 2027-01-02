/**
 * THE THUMB KEYBOARD'S SETTINGS, the Keyboard tab: the reader's own presets,
 * then what the active one holds: its shape, the keys of its key
 * bar, what its keys sound like (the
 * desktop's Keystroke Sounds, from packages/keystrokes) and what they feel
 * like. Screen Corners is the phone's and no preset's (screenCorners.ts). The keyboard stays below, with a strip to type in (TypingStrip.tsx),
 * to try each change on; the bars are KeyboardPresetBars.tsx's.
 */
import { useEffect, useSyncExternalStore } from 'react'
import { AccordionGroup, AccordionSection } from '@thockdown/interaction/AccordionSection'
import { CompactScrollbarSlider } from '@thockdown/interaction/CompactScrollbarSlider'
import { closeIconPick, readIconPick, subscribeIconPick } from '@thockdown/interaction/iconPicker/iconPick'
import { OptionsSliderRows } from '@thockdown/interaction/OptionsSliderRows'
import { OptionsFixedSection } from '@thockdown/interaction/OptionsFixedSection'
import { PresetIconPicker } from '@thockdown/interaction/PresetListControls'
import { KeystrokeChannelOptions } from '@thockdown/keystrokes/KeystrokeChannelOptions'
import { KeystrokeMixOptions } from '@thockdown/keystrokes/KeystrokeMixOptions'
import type { KeystrokeSoundSettings } from '@thockdown/keystrokes/keystrokeSounds'
import { DEFAULT_HAPTICS, HAPTIC_FEELS, hapticTap, type HapticFeel, type HapticSettings } from '../haptics'
import { editKeyboard, setBarEdit, setKeyboards, setKeyTouchShown, useKeyboard, useNotes } from '../noteStore'
import { KeyBarOptions } from './KeyBarOptions'
import { ScreenCornerOptions } from './ScreenCornerOptions'
import { OwnKeyboards } from './KeyboardPresetBars'
import { KEYBOARD_KIND } from './keyboardPresets'
import { KEYBOARD_MEASURES, type KeyboardShape } from './keyboardShape'
import { TAP_MARK_MEASURES } from './tapMarks'

const percent = (value: number) => `${Math.round(value * 100)}%`
/** Two to a row, never more (Joe, 2027-01-01). */
const SLIDER_ROWS: readonly (readonly { name: keyof KeyboardShape; trackLabel: string; ariaLabel: string; formatValue?: (value: number) => string }[])[] = [
  [
    { name: 'keySize', trackLabel: 'keys', ariaLabel: 'How large the keys are drawn' },
    { name: 'touch', trackLabel: 'touch', ariaLabel: 'How near the middle of a key a touch must be', formatValue: percent },
  ],
  [
    { name: 'letterSize', trackLabel: 'letters', ariaLabel: 'How large the letters are, as a share of their key', formatValue: percent },
    { name: 'radius', trackLabel: 'radius', ariaLabel: 'How round the corners of the keys are, in pixels' },
  ],
  [
    { name: 'pitch', trackLabel: 'gap', ariaLabel: 'Distance between the keys of a line' },
    { name: 'lineGap', trackLabel: 'lines', ariaLabel: 'Distance between the lines' },
  ],
  [
    { name: 'shift', trackLabel: 'shift', ariaLabel: 'How far each line starts beyond the one above it', formatValue: percent },
    { name: 'edgeGap', trackLabel: 'edge', ariaLabel: "Distance from the screen's sides" },
  ],
  [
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

function ShapeSliders({ layoutRadiusPx }: { layoutRadiusPx: number }) {
  const { shape, slantedLetters, tapMarks } = useKeyboard()
  useEffect(() => hideTouch, [])
  const change = (name: keyof KeyboardShape, value: number) => {
    // Set to the layout's own radius, the keys keep to the layout's.
    const next = name === 'radius' && value === layoutRadiusPx ? null : KEYBOARD_MEASURES[name].fit(value)
    editKeyboard((now) => ({ shape: { ...now.shape, [name]: next } }))
  }
  return (
    <>
      {SLIDER_ROWS.map((row) => (
        <div key={row[0].name} className="typography-sliders">
          {row.map(({ name, ...slider }) => {
            const { min, max, step, initial } = KEYBOARD_MEASURES[name]
            return (
              <div key={name} className="typography-slider" {...(name === 'touch' ? { onPointerDown: showTouch, onPointerUp: hideTouch, onPointerCancel: hideTouch } : {})}>
                <CompactScrollbarSlider {...slider} id={`keyboard-${name}`} min={min} max={max} step={step} value={shape[name] ?? layoutRadiusPx} defaultValue={name === 'radius' ? layoutRadiusPx : initial} onCommit={(value) => change(name, value)} />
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
              <CompactScrollbarSlider {...slider} id={`tap-marks-${name}`} min={min} max={max} step={step} value={tapMarks[name]} defaultValue={initial} onCommit={(value) => editKeyboard((now) => ({ tapMarks: { ...now.tapMarks, [name]: fit(value) } }))} />
            </div>
          )
        })}
      </div>
      <div className="options-loadout-grid mobile-named-choices" role="group" aria-label="Letters">
        {([['Slanted letters', 'fa-italic', true], ['Upright letters', 'fa-font', false]] as const).map(([name, icon, slanted]) => (
          <button key={name} type="button" className={`btn-icon options-chip options-loadout-btn${slantedLetters === slanted ? ' is-active' : ''}`} aria-label={name} aria-pressed={slantedLetters === slanted} onClick={() => editKeyboard(() => ({ slantedLetters: slanted }))}>
            <span className={`fa-solid ${icon}`} aria-hidden="true" />
            <span className="mobile-choice-name">{name}</span>
          </button>
        ))}
      </div>
    </>
  )
}

const FEEL_LOOK: Record<HapticFeel, { name: string; icon: string }> = {
  soft: { name: 'Soft', icon: 'fa-feather' },
  tick: { name: 'Tick', icon: 'fa-check' },
  click: { name: 'Click', icon: 'fa-hand-pointer' },
}

function HapticOptions() {
  const { haptics } = useKeyboard()
  // Each change is felt as it is made.
  const change = (to: Partial<HapticSettings>) => {
    // A slider commits with every frame of a drag, most of them on the same step.
    if (to.strength === haptics.strength) return
    const next = { ...haptics, ...to }
    editKeyboard(() => ({ haptics: next }))
    hapticTap(next)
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

const endBarEdit = (isOpen: boolean) => { if (!isOpen) setBarEdit(null) }

/** `layoutRadiusPx`: how round the layout's corners are, which the keys' are until they are set. */
export function KeyboardSettings({ layoutRadiusPx }: { layoutRadiusPx: number }) {
  const { keyboards } = useNotes()
  const { sound } = useKeyboard()
  const picking = useSyncExternalStore(subscribeIconPick, readIconPick) !== null
  useEffect(() => closeIconPick, [])
  const edit = (change: Partial<KeystrokeSoundSettings>) => editKeyboard((now) => ({ sound: { ...now.sound, ...change } }))
  return (
    <>
      <PresetIconPicker kind={KEYBOARD_KIND} list={keyboards} onChange={setKeyboards} pickKind="keystrokeSound" query="" />
      {/* Hidden rather than gone while an icon is picked: what was unfolded stays so. */}
      <div style={{ display: picking ? 'none' : 'contents' }}>
        <OptionsFixedSection heading="Your Keyboards" iconClass="fa-star"><OwnKeyboards /></OptionsFixedSection>
        <AccordionGroup>
          <AccordionSection ariaLabel="Shape" heading="Shape" iconClass="fa-keyboard" defaultOpen><ShapeSliders layoutRadiusPx={layoutRadiusPx} /></AccordionSection>
          <AccordionSection ariaLabel="Key Bar" heading="Key Bar" iconClass="fa-table-columns" onOpenChange={endBarEdit}><KeyBarOptions /></AccordionSection>
          <AccordionSection ariaLabel="Screen Corners" heading="Screen Corners" iconClass="fa-mobile-screen"><ScreenCornerOptions /></AccordionSection>
          <AccordionSection ariaLabel="Channels" heading="Channels" iconClass="fa-layer-group"><KeystrokeChannelOptions settings={sound} onChange={(channels) => edit({ channels })} /></AccordionSection>
          <AccordionSection ariaLabel="Mix" heading="Mix" iconClass="fa-sliders"><KeystrokeMixOptions settings={sound} onChange={edit} /></AccordionSection>
          <AccordionSection ariaLabel="Haptic Feedback" heading="Haptic Feedback" iconClass="fa-hand-pointer"><HapticOptions /></AccordionSection>
        </AccordionGroup>
      </div>
    </>
  )
}
