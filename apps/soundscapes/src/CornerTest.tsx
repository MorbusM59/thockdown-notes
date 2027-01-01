/**
 * TEMPORARY: finds the radius of the glass's corners by eye, because the one
 * Android reports can be smaller than the real one. A line runs along the
 * screen's edge at the chosen radius, with red outside it, and the bars
 * (mobile.css's `--screen-corner`) follow. Goes again once the radius is known.
 */
import { useState } from 'react'
import { createPortal } from 'react-dom'

const KEY = 'corner-test'
const button = { width: 64, height: 56, fontSize: 28, border: '2px solid #000', borderRadius: 10, background: '#fff', color: '#000' }

export function CornerTest() {
  const [radius, setRadius] = useState(() => Number(localStorage.getItem(KEY)) || 20)
  const step = (by: number) => {
    const next = Math.min(80, Math.max(0, radius + by))
    localStorage.setItem(KEY, String(next))
    setRadius(next)
  }
  return createPortal(<>
    <style>{`.mobile-soundscape-shell { --screen-corner: ${radius}px; }`}</style>
    <div style={{ position: 'fixed', inset: 0, zIndex: 99999, overflow: 'hidden', pointerEvents: 'none' }}>
      <div style={{ position: 'absolute', inset: 0, boxSizing: 'border-box', border: '2px solid #000', borderRadius: radius, boxShadow: '0 0 0 80px #f00' }} />
    </div>
    <div style={{ position: 'fixed', left: '50%', top: '50%', transform: 'translate(-50%, -50%)', zIndex: 99999, display: 'flex', alignItems: 'center', gap: 12, padding: 12, borderRadius: 14, background: '#fff', color: '#000', fontSize: 32 }}>
      <button type="button" style={button} aria-label="Smaller corner" onClick={() => step(-1)}>–</button>
      <span style={{ minWidth: 48, textAlign: 'center' }}>{radius}</span>
      <button type="button" style={button} aria-label="Larger corner" onClick={() => step(1)}>+</button>
    </div>
  </>, document.body)
}
