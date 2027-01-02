/**
 * The Screen Corners part of the keyboard's settings (screenCorners.ts). The
 * settings are upright and the setting is not, so while the slider is held
 * a line shows where the bars' corners will be.
 */
import { useState } from 'react'
import { createPortal } from 'react-dom'
import { CompactScrollbarSlider } from '@thockdown/interaction/CompactScrollbarSlider'
import { setScreenCorner, useNotes } from '../noteStore'
import { sanitizeScreenCorner, SCREEN_CORNER } from './screenCorners'

export function ScreenCornerOptions() {
  const { screenCorner, initialCorner } = useNotes()
  const [held, setHeld] = useState(false)
  const letGo = () => setHeld(false)
  const { min, max, step } = SCREEN_CORNER
  return (
    <div className="typography-sliders">
      <div className="typography-slider" onPointerDown={() => setHeld(true)} onPointerUp={letGo} onPointerCancel={letGo}>
        <CompactScrollbarSlider id="screen-corner" min={min} max={max} step={step} value={screenCorner ?? initialCorner} trackLabel="rounding" ariaLabel="How round the corners of the screen are, for a note in landscape" defaultValue={initialCorner} onCommit={(value) => setScreenCorner(sanitizeScreenCorner(value))} />
      </div>
      {held ? createPortal(<div className="mobile-screen-corners" aria-hidden="true" />, document.body) : null}
    </div>
  )
}
