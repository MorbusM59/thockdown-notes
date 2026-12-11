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
          className={`btn-icon options-chip options-loadout-btn ${choice.className}${value === choice.turn ? ' is-active' : ''}`}
          aria-label={choice.label}
          aria-checked={value === choice.turn}
          onClick={() => onChange(choice.turn)}
        >
          <SortUpArrow rotated={choice.arrow === 180} />
        </button>
      ))}
    </div>
  )
}

/**
 * Font Awesome's sort-up (Free 7, CC BY 4.0) as an SVG cropped to the
 * triangle itself. The font glyph sits in the upper half of its em box, so it
 * cannot be laid with its flat side against the button's edge; the cropped
 * box can (mobile.css aligns it to the bottom, or the top when rotated).
 * Same size as the glyph: the triangle is 224 of the em's 640 units tall.
 */
function SortUpArrow({ rotated }: { rotated: boolean }) {
  return (
    <svg className={`visualizer-orientation-arrow${rotated ? ' is-rotated' : ''}`} viewBox="128 64 384 224" aria-hidden="true">
      <path
        fill="currentColor"
        d="M160 288C147.1 288 135.4 280.2 130.4 268.2C125.4 256.2 128.2 242.5 137.4 233.4L297.4 73.4C309.9 60.9 330.2 60.9 342.7 73.4L502.7 233.4C511.9 242.6 514.6 256.3 509.6 268.3C504.6 280.3 492.9 288 480 288L160 288z"
      />
    </svg>
  )
}
