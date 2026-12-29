import { CompactScrollbarSlider } from '@thockdown/interaction/CompactScrollbarSlider'
import { OptionsSliderRows } from '@thockdown/interaction/OptionsSliderRows'
import { KEYSTROKE_SOUND_RANGES, NEUTRAL_KEYSTROKE_SOUND, type KEYSTROKE_GLOBAL_KEYS, type KeystrokeSoundSettings } from './keystrokeSounds'

type GlobalKey = (typeof KEYSTROKE_GLOBAL_KEYS)[number]

/** Level and pitch, then the space. */
const SLIDERS: readonly { name: GlobalKey; step: number; ariaLabel: string }[] = [
  { name: 'volume', step: 0.01, ariaLabel: 'Keystroke volume, all channels' },
  { name: 'pitch', step: 1, ariaLabel: 'Pitch of every channel' },
  { name: 'variance', step: 0.005, ariaLabel: 'How far each key is pitched apart from the others, fixed per key' },
  { name: 'reverb', step: 0.01, ariaLabel: 'Reverb strength' },
  { name: 'room', step: 0.01, ariaLabel: 'Reverb space' },
  { name: 'spatial', step: 1, ariaLabel: 'Stereo spatial mode: left of center pans by keyboard key position, right of center pans by caret position on the line' },
]

/** Keystroke Sounds' mix: what every channel goes through together. */
export function KeystrokeMixOptions({ settings, onChange }: { settings: KeystrokeSoundSettings; onChange: (change: Partial<KeystrokeSoundSettings>) => void }) {
  return (
    <OptionsSliderRows rows={[3, 3]}>
      {SLIDERS.map(({ name, step, ariaLabel }) => {
        const [min, max] = KEYSTROKE_SOUND_RANGES[name]
        return (
          <CompactScrollbarSlider
            key={name}
            id={`keystroke-${name}`}
            min={min}
            max={max}
            step={step}
            value={settings[name]}
            trackLabel={name}
            tooltipLabel={name === 'variance' ? 'Variance' : undefined}
            ariaLabel={ariaLabel}
            defaultValue={name === 'spatial' ? 0 : NEUTRAL_KEYSTROKE_SOUND[name]}
            onCommit={(value) => onChange({ [name]: Math.max(min, Math.min(max, value)) })}
          />
        )
      })}
    </OptionsSliderRows>
  )
}
