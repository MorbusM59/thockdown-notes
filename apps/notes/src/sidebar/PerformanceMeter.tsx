import { useEffect, useState } from 'react'

/** How long the slowest frame and the dropped frames are remembered. */
const WINDOW_MS = 10_000
/** How often the figures are redrawn: often enough to follow, slow enough to read. */
const REDRAW_MS = 500

interface Figures {
  fps: number
  slowestMs: number
  dropped: number
}

/**
 * The Performance section's headless dashboard: frames per second over the
 * last second, the slowest frame and the frames dropped over the last ten
 * seconds. One requestAnimationFrame loop measures the gaps between frames,
 * and it runs only while this is mounted (the Performance section on
 * screen), so the meter costs nothing otherwise; its own redraw is a text
 * change twice a second.
 *
 * A frame is DROPPED when a gap holds more than one refresh: a gap of n
 * refreshes drops n - 1. The refresh is the shortest gap seen while the meter
 * runs, which is the display's own interval as soon as one frame comes on
 * time (a page that never makes a frame on time reads its slowest refresh as
 * the display's, and so undercounts; there is no API that reports the rate).
 */
export function PerformanceMeter() {
  const [figures, setFigures] = useState<Figures | null>(null)

  useEffect(() => {
    // Frame timestamps and gaps of the last WINDOW_MS, oldest first.
    const times: number[] = []
    const gaps: number[] = []
    let refreshMs = Infinity
    let lastRedraw = 0
    let frame = 0
    const onFrame = (now: number) => {
      const previous = times.length > 0 ? times[times.length - 1] : undefined
      times.push(now)
      if (previous !== undefined) {
        const gap = now - previous
        gaps.push(gap)
        // Below 4ms is two callbacks in one refresh, not a 250 Hz display.
        if (gap >= 4 && gap < refreshMs) refreshMs = gap
      }
      while (times.length > 1 && now - times[0] > WINDOW_MS) {
        times.shift()
        gaps.shift()
      }
      if (now - lastRedraw >= REDRAW_MS && gaps.length > 0) {
        lastRedraw = now
        let inLastSecond = 0
        for (let i = times.length - 1; i >= 0 && now - times[i] <= 1000; i--) inLastSecond++
        let slowestMs = 0
        let dropped = 0
        for (const gap of gaps) {
          if (gap > slowestMs) slowestMs = gap
          // Half a refresh of tolerance, so timing jitter is not a drop.
          if (Number.isFinite(refreshMs)) dropped += Math.max(0, Math.round(gap / refreshMs) - 1)
        }
        setFigures({ fps: inLastSecond, slowestMs, dropped })
      }
      frame = requestAnimationFrame(onFrame)
    }
    frame = requestAnimationFrame(onFrame)
    return () => cancelAnimationFrame(frame)
  }, [])

  const show = (value: number | undefined) => (value === undefined ? '-' : String(Math.round(value)))
  return (
    <div className="options-curve-rows" role="group" aria-label="Frame rate">
      <div className="options-curve-row options-performance-meter-row">
        <span className="options-curve-cell options-curve-display" data-tooltip="Frames per second, over the last second">{show(figures?.fps)}</span>
        <span className="options-curve-cell options-curve-display" data-tooltip="Slowest frame of the last 10 seconds, in ms">{show(figures?.slowestMs)}</span>
        <span className="options-curve-cell options-curve-display" data-tooltip="Frames dropped in the last 10 seconds">{show(figures?.dropped)}</span>
      </div>
    </div>
  )
}
