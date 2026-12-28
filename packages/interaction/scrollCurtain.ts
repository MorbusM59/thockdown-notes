// The curtain that covers the cut in a long journey, for any pane: a note's
// edit and render views (packages/notes/reader/scrollBridge.ts draws their tile
// from the note's typography) and the song lists
// (packages/visualizer/library/songListCurtain.ts draws theirs from the
// list's own rows).
//
// ## What it is
//
// A band of spoof content (the pane's own tile) that sweeps through the pane
// at the journey's own speed. Its top edge enters from the far side, it covers
// the viewport for a moment, and its trailing edge leaves the way it came. The
// real scroller does its jump underneath while the viewport is fully covered,
// so the substitution is never seen -- the reader sees text scroll away, text
// scroll past, and text scroll in.
//
// The seams are the whole trick. A curtain that simply appeared would be a cut
// with extra steps; one whose edges sweep at the same speed as everything else
// is just more travel.
//
// ## Why it moves the way it does
//
// By `top`, not by `transform`. A transform promotes the element onto its own
// compositing layer, and this repository has two commits fixing a BLACK EDIT
// PANE caused by exactly that -- a composited layer underneath the edge-fade
// mask, at some border radii. `top` on a single childless element is a layout
// of one box and a clipped repaint, which is cheap, and it keeps the pane out
// of the compositor entirely.
//
// The band is clipped by a viewport-sized host rather than being laid out at
// its full height, so a bridge that is eighteen thousand pixels long costs the
// same as one that is two thousand.

import { createCompositedBand, createPlainBand, type CurtainBand } from './curtainBand'
import { traceScroll } from './scrollTrace'
import { provideScrollBridge, type ScrollBridge } from './scrollBridgeRegistry'
import { activeSmoothScroll } from './smoothScrollRegistry'
import { scrollBridgeThresholdPx } from './scrollJourney'

/**
 * One tile of a curtain, as drawn: the canvas the band repeats, and its height
 * in CSS pixels. The curtain encodes it (scrollCurtain.ts, `tileFor`): off the
 * main thread when it is drawn ahead, on it only when a journey finds no tile
 * drawn yet.
 */
export interface CurtainTile {
  canvas: HTMLCanvasElement
  heightPx: number
}

/**
 * What a curtain is drawn from, read fresh each journey. `key` names
 * everything the tile depends on, so a tile is drawn again only when one of
 * those changed; `draw` draws it. The text bridge derives one from the
 * pane's typography (readStyle); another pane draws its own rows
 * (packages/visualizer/library/songListCurtain.ts).
 */
export interface CurtainSource {
  key: string
  draw: () => CurtainTile | null
  rowGrid?: { heightPx: number; phasePx: number }
}

/**
 * A pane that can raise a curtain: the non-scrolling box to draw into, the
 * layer clipped away where the band covers it (both as on ScrollBridgeSurface),
 * and the tile, for the pane's width.
 */
export interface CurtainSurface {
  host: HTMLElement
  /** Read when a journey begins, for a pane whose content layer can remount. */
  readTextLayer: () => HTMLElement | null
  readTile: (widthPx: number) => CurtainSource | null
  /**
   * The owner asks for a prewarm whenever ANYTHING its tile depends on
   * changes, so a journey need not read the source to know that the cached
   * tile is still right. Left out, every journey reads it.
   */
  isPrewarmedOnChange?: boolean
  /** The pane takes a composited layer, so the band is painted once and keeps moving while the page is busy (curtainBand.ts). */
  isComposited?: boolean
}

/** Attaches a curtain of any kind to a scroller. Returns a function that detaches it. */
export function registerScrollCurtain(scroller: HTMLElement, surface: CurtainSurface): () => void {
  return provideScrollBridge(scroller, () => openScrollBridge(surface))
}

interface TileCache {
  key: string
  /** The host width the tile was drawn for. */
  widthPx: number
  /** The encoded tile: a data URI when encoded on the spot, an object URL when encoded ahead. */
  url: string
  heightPx: number
  /**
   * The tile decoded, held so the decoded image stays cached. Decoding is
   * started the moment a tile is encoded, not left to the band's first paint:
   * a large PNG decoded on that frame is a dropped frame in the middle of
   * the journey.
   */
  image: HTMLImageElement
}

const tiles = new WeakMap<HTMLElement, TileCache>()

/**
 * Hosts with a prewarm requested and not yet run: something the tile depends
 * on may have changed, so a journey reads the source again. Every other
 * journey on a surface that is `isPrewarmedOnChange` uses the cached tile
 * without measuring anything, because reading a song list's source (a style
 * and layout walk over its rows) on a journey's first frame is a dropped
 * frame even when the key turns out unchanged.
 */
const stale = new WeakSet<HTMLElement>()

/** A journey's tile, and the row grid read with it (which moves with the scroll, so it is never cached). */
type TileOutcome = { tile: TileCache; rowGrid?: CurtainSource['rowGrid'] } | 'no-tile' | 'not-drawn'

function cacheTile(host: HTMLElement, key: string, widthPx: number, url: string, heightPx: number): TileCache {
  const image = new Image()
  image.src = url
  void image.decode().catch(() => undefined)
  const previous = tiles.get(host)
  const tile = { key, widthPx, url, heightPx, image }
  tiles.set(host, tile)
  // An object URL is released once nothing can still be painting it: a band
  // opened on the old tile lasts a journey, well under this.
  if (previous?.url.startsWith('blob:')) setTimeout(() => URL.revokeObjectURL(previous.url), 10_000)
  return tile
}

/**
 * The tile for `surface` at `widthPx`, from the cache when nothing it depends
 * on changed. A journey that finds none draws and encodes it on the spot,
 * which costs its first frame tens of milliseconds -- the case
 * `prewarmScrollCurtain` exists to make rare.
 */
function tileFor(surface: CurtainSurface, widthPx: number): TileOutcome {
  const trusted = surface.isPrewarmedOnChange ? tiles.get(surface.host) : undefined
  if (trusted && trusted.widthPx === widthPx && !stale.has(surface.host)) return { tile: trusted }
  const source = surface.readTile(widthPx)
  if (!source) return 'no-tile'
  const key = `${widthPx}|${source.key}`
  const cached = tiles.get(surface.host)
  if (cached && cached.key === key) return { tile: cached, rowGrid: source.rowGrid }
  const drawn = source.draw()
  if (!drawn) return 'not-drawn'
  traceScroll(() => 'bridge tile drawn and encoded on the journey\'s first frame (not prewarmed)')
  const url = drawn.canvas.toDataURL('image/png')
  releaseCanvas(drawn.canvas)
  stale.delete(surface.host)
  return { tile: cacheTile(surface.host, key, widthPx, url, drawn.heightPx), rowGrid: source.rowGrid }
}

/** Frees a drawn canvas's backing store now rather than at garbage collection: a tile is megabytes. */
function releaseCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0
  canvas.height = 0
}

/**
 * Draws the curtain's tile ahead of time, when the browser is idle, and
 * encodes and decodes it off the main thread (`toBlob`), so a journey's first
 * frame neither draws, encodes nor decodes anything. Nothing is drawn while a
 * journey or a wheel's travel is moving `scroller`, or when the cached tile
 * is still the right one. Returns a function that cancels a prewarm still
 * waiting.
 */
export function prewarmScrollCurtain(scroller: HTMLElement, surface: CurtainSurface): () => void {
  let cancelled = false
  let handle: number | null = null
  stale.add(surface.host)
  const schedule = () => {
    handle = typeof requestIdleCallback === 'function'
      ? requestIdleCallback(run, { timeout: 2000 })
      : window.setTimeout(run, 200)
  }
  const run = () => {
    handle = null
    if (cancelled) return
    if (activeSmoothScroll(scroller)) {
      schedule()
      return
    }
    const widthPx = surface.host.clientWidth
    if (!(widthPx > 0)) return
    // A pane too short for any journey to be bridged never raises a curtain:
    // draw nothing (the journey path still draws one should it ever need it).
    // Left stale, so a journey there reads the source rather than trusting
    // an older tile.
    const thresholdPx = scrollBridgeThresholdPx()
    if (thresholdPx !== null && scroller.scrollHeight - scroller.clientHeight <= thresholdPx) return
    const source = surface.readTile(widthPx)
    if (!source) return
    const key = `${widthPx}|${source.key}`
    if (tiles.get(surface.host)?.key === key) {
      stale.delete(surface.host)
      return
    }
    const drawn = source.draw()
    if (!drawn) return
    drawn.canvas.toBlob((blob) => {
      releaseCanvas(drawn.canvas)
      // A journey that began meanwhile may have drawn the same tile itself.
      if (cancelled || !blob) return
      stale.delete(surface.host)
      if (tiles.get(surface.host)?.key === key) return
      cacheTile(surface.host, key, widthPx, URL.createObjectURL(blob), drawn.heightPx)
    }, 'image/png')
  }
  schedule()
  return () => {
    cancelled = true
    if (handle === null) return
    if (typeof cancelIdleCallback === 'function') cancelIdleCallback(handle)
    else clearTimeout(handle)
  }
}

/**
 * How much longer than the viewport the sweep must be.
 *
 * The band is `sweep - viewport` tall and has to cover a whole viewport, so
 * the sweep needs two viewports at the very least; a third gives the cover a
 * few frames of margin at either end rather than existing for one instant.
 */
const MINIMUM_SWEEP_VIEWPORTS = 3

/** Opens a bridge over `surface`. */
function openScrollBridge(surface: CurtainSurface): ScrollBridge | null {

  let root: HTMLElement | null = null
  let band: CurtainBand | null = null
  let bandHeightPx = 0
  let viewportHeightPx = 0
  let sweepDistancePx = 0
  let direction: -1 | 1 = 1
  let rowGrid: { heightPx: number; phasePx: number } | null = null
  // Trace-only bookkeeping; costs two assignments per frame when the flag is
  // off, which is cheaper than the branch that would avoid them.
  let lastTravelledPx: number | null = null
  let wasCovering = false
  let tileHeightForTrace = 1
  let textLayer: HTMLElement | null = null

  /**
   * Where the band may actually sit.
   *
   * On a row grid the curtain moves the way the text under it does -- a row at
   * a time, on the reader's own rows. Off one it moves continuously, as that
   * pane's text does.
   *
   * `round` is what a sweep wants: the nearest row to where the motion says it
   * should be. The parked start needs `out` instead -- the row on the far side
   * of where it was asked to sit, so a band waiting out the ramp-up cannot
   * round a pixel INTO the pane and show a hairline of spoof over real text
   * with no clip yet applied to hide it.
   */
  const placeBandTopPx = (topPx: number, mode: 'round' | 'out' = 'round'): number => {
    if (!rowGrid) return topPx
    const { heightPx, phasePx } = rowGrid
    const rows = (topPx - phasePx) / heightPx
    const snappedRows = mode === 'round'
      ? Math.round(rows)
      : (direction > 0 ? Math.ceil(rows) : Math.floor(rows))
    return phasePx + (snappedRows * heightPx)
  }

  const teardown = () => {
    if (root) {
      traceScroll(() => `bridge end     last traveled=${lastTravelledPx === null ? 'never advanced' : Math.round(lastTravelledPx)}`
        + ` of sweep=${Math.round(sweepDistancePx)}`
        + (lastTravelledPx === null ? ' <-- curtain was raised but NEVER MOVED' : ''))
    }
    lastTravelledPx = null
    wasCovering = false
    root?.remove()
    root = null
    band = null
    // Whatever happened, the reader gets their whole document back.
    if (textLayer) textLayer.style.clipPath = ''
  }

  return {
    begin: (requestedDistancePx, nextDirection) => {
      const host = surface.host
      viewportHeightPx = host.clientHeight
      const widthPx = host.clientWidth
      if (!(viewportHeightPx > 0) || !(widthPx > 0)) {
        traceScroll(() => `bridge DECLINED host has no box (${widthPx}x${viewportHeightPx})`)
        return null
      }

      const nextTextLayer = surface.readTextLayer()
      if (!nextTextLayer) {
        traceScroll(() => 'bridge DECLINED no text layer to clip')
        return null
      }
      const outcome = tileFor(surface, widthPx)
      if (outcome === 'no-tile') {
        traceScroll(() => 'bridge DECLINED readTile() returned null')
        return null
      }
      if (outcome === 'not-drawn') {
        traceScroll(() => 'bridge DECLINED the tile could not be drawn')
        return null
      }
      const { tile } = outcome
      tileHeightForTrace = Math.max(1, tile.heightPx)

      rowGrid = outcome.rowGrid && outcome.rowGrid.heightPx > 0 ? outcome.rowGrid : null
      direction = nextDirection
      sweepDistancePx = Math.max(requestedDistancePx, viewportHeightPx * MINIMUM_SWEEP_VIEWPORTS)
      bandHeightPx = sweepDistancePx - viewportHeightPx

      teardown()
      textLayer = nextTextLayer
      root = document.createElement('div')
      root.className = 'scroll-bridge'
      root.setAttribute('aria-hidden', 'true')
      band = surface.isComposited ? createCompositedBand(tile, viewportHeightPx, direction) : createPlainBand(tile)

      // Glyphs on transparency, and nothing else. The band paints no
      // background of its own -- the real one, texture and all, shows straight
      // through it, because the real TEXT is clipped away wherever the band
      // is (see advance below). That is the only way to be certain the paper
      // matches: nothing is reproduced, so nothing can fail to match.
      root.appendChild(band.element)
      host.appendChild(root)

      // Place it before the first frame, so it never paints at a default
      // position first.
      const startTop = placeBandTopPx(direction > 0 ? viewportHeightPx : -bandHeightPx, 'out')
      band.place(startTop, bandHeightPx)

      // The three numbers that decide whether the curtain can read as text at
      // all. It sweeps at the journey's peak speed, so at 60fps it advances
      // `sweep/duration/60` per frame; when that is more than a viewport the
      // reader sees disjoint slices rather than motion, and when it is near a
      // half-multiple of the tile period the slices alternate between two
      // phases and it reads as a flicker -- the wagon-wheel case
      // BRIDGE_TILE_LINES was chosen to avoid. `requested` vs `sweep` also
      // shows when MINIMUM_SWEEP_VIEWPORTS had to stretch a short bridge.
      traceScroll(() => {
        const tileHeightPx = tile ? tile.heightPx : 0
        return `bridge begin   requested=${Math.round(requestedDistancePx)}`
          + ` sweep=${Math.round(sweepDistancePx)} band=${Math.round(bandHeightPx)}`
          + ` viewport=${Math.round(viewportHeightPx)} tile=${Math.round(tileHeightPx)}`
          + ` dir=${direction} grid=${rowGrid ? 'rows' : 'free'}`
      })
      return sweepDistancePx
    },

    resizeSweep: (nextSweepPx) => {
      if (!band) return sweepDistancePx
      const nextSweep = Math.max(nextSweepPx, viewportHeightPx * MINIMUM_SWEEP_VIEWPORTS)
      if (Math.abs(nextSweep - sweepDistancePx) < 1) return sweepDistancePx
      sweepDistancePx = nextSweep
      bandHeightPx = sweepDistancePx - viewportHeightPx
      // Its far edge moves; the next advance places it.
      traceScroll(() => `bridge resize  sweep=${Math.round(sweepDistancePx)} band=${Math.round(bandHeightPx)}`)
      return sweepDistancePx
    },

    advance: (travelledPx) => {
      if (!band) return
      const travelled = Math.max(0, Math.min(sweepDistancePx, travelledPx))
      // Per-frame advance, measured rather than assumed: this is the number
      // that says whether the spoof could be seen. Logged on the first
      // advance and then only when cover starts or ends, so a bridge costs a
      // handful of lines rather than one per frame.
      if (lastTravelledPx === null) {
        traceScroll(() => `bridge advance first traveled=${Math.round(travelled)}`)
      } else if (travelled !== lastTravelledPx) {
        const stepPx = travelled - lastTravelledPx
        const covering = travelled >= viewportHeightPx && travelled <= bandHeightPx
        if (covering !== wasCovering) {
          wasCovering = covering
          traceScroll(() => `bridge ${covering ? 'COVERS ' : 'uncover'} traveled=${Math.round(travelled)}`
            + ` step=${Math.round(stepPx)}px/frame`
            + ` =${(stepPx / Math.max(1, viewportHeightPx)).toFixed(2)} viewports`
            + `, ${(stepPx / Math.max(1, tileHeightForTrace)).toFixed(3)} tiles`
            + (Math.abs((stepPx / Math.max(1, tileHeightForTrace)) % 1 - 0.5) < 0.12
              ? ' <-- near half a tile per frame: reads as a two-state flicker'
              : ''))
        }
      }
      lastTravelledPx = travelled
      // Downward journeys move content up the screen, so the band comes up
      // from below; upward journeys are the mirror.
      const topPx = placeBandTopPx(direction > 0
        ? viewportHeightPx - travelled
        : -bandHeightPx + travelled)
      band.place(topPx, bandHeightPx)

      // Hide the real text exactly where the band is. The band always covers a
      // strip running to one edge of the pane -- it enters from one side and
      // leaves by the other -- so what remains visible is always a single
      // rectangle, and an inset clip can say it. Written from the band's own
      // edges rather than per direction, so a journey up the document and one
      // down it are the same arithmetic.
      const bottomPx = topPx + bandHeightPx
      if (textLayer) textLayer.style.clipPath = topPx > 0
        ? `inset(0px 0px ${Math.max(0, viewportHeightPx - topPx)}px 0px)`
        : `inset(${Math.max(0, bottomPx)}px 0px 0px 0px)`
    },

    glide: (startMs, durationMs, travelledAt) => {
      band?.glide?.(startMs, durationMs, (aheadMs) => {
        const travelled = travelledAt(aheadMs)
        // The edge the tile hangs from (curtainBand.ts): the top going down, the bottom going up.
        return direction > 0 ? viewportHeightPx - travelled : travelled
      })
      return Boolean(band?.glide)
    },

    isCovering: (travelledPx) => (
      bandHeightPx > 0
      && travelledPx >= viewportHeightPx
      && travelledPx <= bandHeightPx
    ),

    end: teardown,
  }
}
