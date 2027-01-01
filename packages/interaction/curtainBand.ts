// The band a curtain (scrollCurtain.ts) sweeps through its pane: the tile,
// repeated from the band's top to its bottom. Two ways of drawing the same
// picture.
//
// PLAIN: one box as tall as the band, moved by its `top`. The page lays out
// and paints it again on every frame, and it stands still whenever the page's
// own thread is busy.
//
// COMPOSITED: a strip only a tile taller than the pane, on a layer of its own,
// moved by `transform` within one tile's height, which looks the same because
// the tile repeats, and cut to the band's edges. It is painted once, and
// `glide` hands its movement to the browser's compositor, so it goes on
// moving while the page mounts what lies at the journey's end. For a pane that
// has nothing against a composited layer (interaction.css, .scroll-bridge).

export interface CurtainTile {
  url: string
  heightPx: number
}

export interface CurtainBand {
  element: HTMLElement
  /** Puts the band's top edge at `topPx` in the pane, `heightPx` tall. */
  place: (topPx: number, heightPx: number) => void
  /**
   * Lets the band move by itself from `startMs` (a frame's time) on, while it
   * covers the pane whole. `edgeAt` says where the edge its tile hangs from is
   * `aheadMs` later: the top for a journey down the note, the bottom for one
   * up. Ended by the first `place` that no longer covers the pane, and by the
   * band's removal.
   */
  glide?: (startMs: number, durationMs: number, edgeAt: (aheadMs: number) => number) => void
}

export function createPlainBand(tile: CurtainTile): CurtainBand {
  const element = document.createElement('div')
  element.className = 'scroll-bridge-band'
  paint(element, tile)
  return {
    element,
    place: (topPx, heightPx) => {
      element.style.top = `${topPx}px`
      element.style.height = `${heightPx}px`
    },
  }
}

/** How finely a glide's path is cut into straight pieces. */
const GLIDE_STEP_MS = 16

/**
 * `direction` is the journey's: a band's far edge is trimmed while it covers
 * the pane, so what is painted on it hangs from the edge that is not.
 */
export function createCompositedBand(tile: CurtainTile, paneHeightPx: number, direction: -1 | 1): CurtainBand {
  const element = document.createElement('div')
  element.className = 'scroll-bridge-window'
  const strip = document.createElement('div')
  strip.className = 'scroll-bridge-band is-composited'
  strip.style.height = `${paneHeightPx + tile.heightPx}px`
  paint(strip, tile)
  element.appendChild(strip)
  let glide: Animation | null = null

  return {
    element,
    place: (topPx, heightPx) => {
      const bottomPx = topPx + heightPx
      element.style.clipPath = `inset(${Math.max(0, topPx)}px 0px ${Math.max(0, paneHeightPx - bottomPx)}px 0px)`
      if (glide && topPx <= 0 && bottomPx >= paneHeightPx) return
      glide?.cancel()
      glide = null
      strip.style.transform = slideTo(wrapped(direction > 0 ? topPx : bottomPx, tile.heightPx))
    },
    glide: (startMs, durationMs, edgeAt) => {
      if (typeof strip.animate !== 'function' || !(durationMs > 0)) return
      const path = Array.from({ length: Math.ceil(durationMs / GLIDE_STEP_MS) + 1 }, (_, step) => {
        const atMs = Math.min(durationMs, step * GLIDE_STEP_MS)
        return { atMs, px: edgeAt(atMs) }
      })
      glide?.cancel()
      glide = strip.animate(wrapPath(path, tile.heightPx).map(({ atMs, px }) => ({ offset: atMs / durationMs, transform: slideTo(px) })), { duration: durationMs, fill: 'forwards' })
      // On the frame clock the journey itself runs on, so that the two agree.
      glide.startTime = startMs
    },
  }
}

const slideTo = (px: number) => `translate3d(0, ${px}px, 0)`

/** `px` within the tile's height above the pane's top, where the strip shows the same as at `px`. */
function wrapped(px: number, tilePx: number): number {
  const rest = px % tilePx
  return rest > 0 ? rest - tilePx : rest
}

/**
 * A path of the band's edge as one of the strip, which has to stay between a
 * tile's height above the pane's top and the top itself: wherever the path
 * crosses a whole tile, the strip is put back by one, two points at one time.
 */
export function wrapPath(path: ReadonlyArray<{ atMs: number; px: number }>, tilePx: number): Array<{ atMs: number; px: number }> {
  const out: Array<{ atMs: number; px: number }> = []
  for (let i = 0; i < path.length - 1; i += 1) {
    let from = path[i]
    const to = path[i + 1]
    const down = to.px > from.px
    // The tile the strip is on for the piece that starts here, in the direction
    // it goes. Counted on from there, never read back off a crossing: a whole
    // number of tiles divided by the tile's height can come out just short of
    // that number, and the next piece would then start where this one did, for ever.
    let tile = down ? Math.floor(from.px / tilePx) + 1 : Math.ceil(from.px / tilePx)
    for (;;) {
      const base = tile * tilePx
      const edge = down ? base : base - tilePx
      const crosses = down ? to.px > edge : to.px < edge
      const end = crosses
        ? { atMs: from.atMs + (to.atMs - from.atMs) * ((edge - from.px) / (to.px - from.px)), px: edge }
        : to
      out.push({ atMs: from.atMs, px: from.px - base }, { atMs: end.atMs, px: end.px - base })
      if (!crosses) break
      from = end
      tile += down ? 1 : -1
    }
  }
  return out
}

function paint(element: HTMLElement, tile: CurtainTile): void {
  element.style.backgroundImage = `url(${tile.url})`
  element.style.backgroundSize = `100% ${tile.heightPx}px`
}
