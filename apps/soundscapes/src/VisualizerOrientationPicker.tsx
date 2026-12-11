/**
 * The visualizer's orientation, chosen in the Visualizer tab's Modes: four
 * buttons in one 2x1 area of the button grid, exactly one pressed. Left to
 * right: upright (a half-width button), turned counter-clockwise over turned
 * clockwise (two half-height buttons stacked), upside down (a half-width
 * button). Each shows an arrow pointing where the visualizer's top is, as Joe
 * specified the glyphs. The turn itself is screenFrame.ts's.
 */
import type { FrameTurn } from '@thockdown/interaction/screenFrame'

interface Choice {
  turn: FrameTurn
  label: string
  /** The arrow's rotation, in degrees. */
  arrow: 0 | 180
  className: string
}

const CHOICES: readonly Choice[] = [
  { turn: 0, label: 'Visualizer upright', arrow: 0, className: 'is-upright' },
  { turn: 270, label: 'Visualizer turned counter-clockwise', arrow: 0, className: 'is-counter-clockwise' },
  { turn: 90, label: 'Visualizer turned clockwise', arrow: 180, className: 'is-clockwise' },
  { turn: 180, label: 'Visualizer upside down', arrow: 180, className: 'is-upside-down' },
]

export function VisualizerOrientationPicker({ value, onChange }: { value: FrameTurn; onChange: (turn: FrameTurn) => void }) {
  return (
    <div className="visualizer-orientation-picker" role="radiogroup" aria-label="Visualizer orientation">
      {CHOICES.map((choice) => (
        <button
          key={choice.turn}
          type="button"
          role="radio"
          className={`btn-icon options-color-swatch options-loadout-btn ${choice.className}${value === choice.turn ? ' is-active' : ''}`}
          aria-label={choice.label}
          aria-checked={value === choice.turn}
          onClick={() => onChange(choice.turn)}
        >
          <span className={`fa-solid fa-sort-up${choice.arrow === 180 ? ' fa-rotate-180' : ''}`} aria-hidden="true" />
        </button>
      ))}
    </div>
  )
}
