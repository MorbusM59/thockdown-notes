import { memo, useRef } from 'react'
import gearSvgSource from '@fortawesome/fontawesome-free/svgs/solid/gear.svg?raw'
import { useWorkIndicatorSpin } from '../shared/useWorkIndicatorSpin'

interface WorkIndicatorGlyphProps {
  /** Whether the wheel is on screen: off it, nothing is drawn. */
  isShown: boolean
  speedX: number
  ramp: number
  skew: number
}

/**
 * The sidebar's options cogwheel, which turns while the app is working.
 *
 * ## Why the glyph and not the button
 *
 * The button carries `is-active` and the app-wide `data-pressed` look
 * (packages/interaction/pressTracking.ts). Rotating the button would rotate those with it
 * and put a transform on an element whose styling is already doing work.
 * The glyph is the moving part, so the glyph is what moves.
 *
 * What the rotation MEANS is in shared/workIndicatorSpin.ts: the wheel's
 * artwork repeats every 60° (six teeth), so it turns in 60° increments and can only ever
 * come to rest looking like itself.
 */
/**
 * The gear's outline, taken from Font Awesome's own SVG of the icon the font
 * draws, so it is the same artwork.
 */
const GEAR_PATH = /\sd="([^"]+)"/.exec(gearSvgSource)?.[1] ?? ''

export const WorkIndicatorGlyph = memo(function WorkIndicatorGlyph({ isShown, speedX, ramp, skew }: WorkIndicatorGlyphProps) {
  const wheelRef = useRef<SVGSVGElement | null>(null)
  useWorkIndicatorSpin(wheelRef, isShown, speedX, ramp, skew)
  // AN SVG, NOT THE FONT GLYPH. Rotating text rotated a glyph Chromium
  // places on the pixel grid (baseline and glyph origin snapped) inside a box
  // whose centre -- the rotation's pivot -- sits at a fractional position, and
  // the two disagreed by a different amount at every angle: the centre hole
  // moved by up to a CSS pixel as the wheel turned, measured by overlaying
  // frames. A vector path is not snapped, and this viewBox puts the artwork's
  // centre (256, 256) exactly at the box's centre, which is where
  // `transform` pivots. The box keeps the font icon's footprint, 1.25em by
  // 1em, so nothing around it moves.
  // The frame carries the UI text shadow as a filter: an SVG takes no
  // text-shadow, and a filter on the rotating element itself would rotate
  // its shadow with it. On the frame, which does not turn, the light stays
  // where every other glyph's comes from.
  return (
    <span className="view-toggle-options-glyph-frame">
    <svg
      ref={wheelRef}
      className="view-toggle-options-glyph"
      viewBox="-64 0 640 512"
      width="1.25em"
      height="1em"
      aria-hidden="true"
      focusable="false"
    >
      <path fill="currentColor" d={GEAR_PATH} />
    </svg>
    </span>
  )
})
