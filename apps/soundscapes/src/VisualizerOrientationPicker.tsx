/**
 * The visualizer's orientation, chosen in the Visualizer tab's Modes: four
 * buttons in one 2x1 area of the button grid, exactly one pressed. Left to
 * right, four half-width buttons: upright (arrow up), turned clockwise (arrow
 * right), turned counter-clockwise (arrow left), upside down (arrow down): each
 * arrow points where the visualizer's top is, its flat side against its button's edge, as Joe specified the glyphs. The turn itself is screenFrame.ts's.
 */
import type { FrameTurn } from '@thockdown/interaction/screenFrame'

type ArrowDirection = 'up' | 'right' | 'down' | 'left'

interface Choice {
  turn: FrameTurn
  label: string
  /** Where the arrow points; its flat side lies against the opposite edge. */
  arrow: ArrowDirection
  className: string
}

const CHOICES: readonly Choice[] = [
  { turn: 0, label: 'Visualizer upright', arrow: 'up', className: 'is-upright' },
  { turn: 90, label: 'Visualizer turned clockwise', arrow: 'right', className: 'is-clockwise' },
  { turn: 270, label: 'Visualizer turned counter-clockwise', arrow: 'left', className: 'is-counter-clockwise' },
  { turn: 180, label: 'Visualizer upside down', arrow: 'down', className: 'is-upside-down' },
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
          <SortUpArrow direction={choice.arrow} />
        </button>
      ))}
    </div>
  )
}

/**
 * Font Awesome's sort-up (Free 7, CC BY 4.0) as an SVG cropped to the
 * triangle itself (384 x 224 of the glyph's 640-unit em), turned inside the
 * SVG so the element's own box is the turned triangle's: the font glyph sits
 * in the upper half of its em box and a CSS rotation leaves the layout box
 * unturned, so neither could lie flat against a button's edge.
 */
const ARROW: Record<ArrowDirection, { viewBox: string; transform: string }> = {
  up: { viewBox: '0 0 384 224', transform: 'translate(-128 -64)' },
  down: { viewBox: '0 0 384 224', transform: 'rotate(180 192 112) translate(-128 -64)' },
  right: { viewBox: '0 0 224 384', transform: 'translate(224 0) rotate(90) translate(-128 -64)' },
  left: { viewBox: '0 0 224 384', transform: 'translate(0 384) rotate(-90) translate(-128 -64)' },
}

function SortUpArrow({ direction }: { direction: ArrowDirection }) {
  const { viewBox, transform } = ARROW[direction]
  return (
    <svg className={`visualizer-orientation-arrow is-${direction}`} viewBox={viewBox} aria-hidden="true">
      <path
        transform={transform}
        fill="currentColor"
        d="M160 288C147.1 288 135.4 280.2 130.4 268.2C125.4 256.2 128.2 242.5 137.4 233.4L297.4 73.4C309.9 60.9 330.2 60.9 342.7 73.4L502.7 233.4C511.9 242.6 514.6 256.3 509.6 268.3C504.6 280.3 492.9 288 480 288L160 288z"
      />
    </svg>
  )
}
