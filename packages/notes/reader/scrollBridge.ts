// The note's curtain: the shared curtain (packages/interaction/scrollCurtain.ts)
// with a tile of spoof text in the note's own typography
// (scrollBridgeTexture.ts), for the edit and render views.

import { drawBridgeTile, measureAverageCharWidthPx, sampleDocumentLineRhythm } from './scrollBridgeTexture'
import { prewarmScrollCurtain, registerScrollCurtain, type CurtainSurface } from '@thockdown/interaction/scrollCurtain'

export interface ScrollBridgeStyle {
  /** The document's own text, for its line rhythm. */
  text: string
  charsPerLine: number
  lineHeightPx: number
  fontPx: number
  fontFamily: string
  color: string
  paddingLeftPx: number
  paddingRightPx: number
  /** Set only by a pane with a character-cell grid -- see the texture module. */
  cellWidthPx?: number
  /**
   * The row grid the curtain must land on, where the pane has one.
   *
   * Edit view only, and not the same thing as drawing the tile on a grid --
   * that got the glyphs right within the band while the band itself slid
   * continuously underneath them, so the spoof sat at a different sub-row
   * offset every frame and matched the real rows only by luck. Measured
   * across a journey: the document's own phase was 0 on all 34 frames, the
   * curtain's ran through 1, 5, 7, 9, 15, 19, 21, 23, 25.
   *
   * `phasePx` is where the document's rows actually sit within the host, so
   * the curtain snaps to the reader's grid rather than to a grid of its own.
   */
  rowGrid?: { heightPx: number; phasePx: number }
}

export interface ScrollBridgeSurface {
  /**
   * The non-scrolling box to draw into.
   *
   * NOT the scroller: an element inside it would scroll with the content and
   * extend its scrollable height, which on a bridge this tall would be
   * catastrophic rather than merely wrong.
   */
  host: HTMLElement
  /**
   * The layer holding the real text, which is clipped away wherever the band
   * covers it.
   *
   * This is how the bridge gets the pane's background exactly right: it does
   * not paint one. Reconstructing it was tried and is not reliably possible --
   * the backdrop is a gradient and a tint on ancestors rather than a flat
   * colour anywhere, so reading a background-color up the tree returns white
   * and the bridge showed a visibly different paper for its duration. Clipping
   * the text instead leaves the real background and the real texture showing
   * through, and nothing has to be reproduced to match.
   */
  textLayer: HTMLElement
  /** As on `CurtainSurface`. */
  isComposited?: boolean
  /** Read fresh each journey, so typography changes need no invalidation. */
  readStyle: () => ScrollBridgeStyle | null
}

/**
 * Attaches a bridge surface to a scroller. Returns a function that detaches it.
 *
 * The smooth-scroll engines live in `@thockdown/interaction` and know only the
 * `ScrollBridge` interface; this registers the text-texture implementation of
 * it with that package's registry, so the engines never import editor code.
 */
export function registerScrollBridge(scroller: HTMLElement, surface: ScrollBridgeSurface): () => void {
  return registerScrollCurtain(scroller, curtainOf(surface))
}

/**
 * Draws the bridge's tile ahead, when the browser is idle, so that the first
 * frame of a long journey does not have to. Asked for whenever the text or
 * its setting changed; a change nobody asked for costs that one frame, never
 * a wrong tile, since every journey checks the tile it has. Returns a
 * function that cancels one still waiting.
 */
export function prewarmScrollBridge(scroller: HTMLElement, surface: ScrollBridgeSurface): () => void {
  return prewarmScrollCurtain(scroller, curtainOf(surface))
}

function curtainOf(surface: ScrollBridgeSurface): CurtainSurface {
  return {
    host: surface.host,
    isComposited: surface.isComposited,
    readTextLayer: () => surface.textLayer,
    readTile: (widthPx) => {
      const style = surface.readStyle()
      if (!style) return null
      const rhythm = sampleDocumentLineRhythm({ text: style.text, charsPerLine: style.charsPerLine })
      return {
        key: [
          widthPx, style.lineHeightPx, style.fontPx, style.fontFamily,
          style.color, style.paddingLeftPx, style.paddingRightPx, style.charsPerLine,
          style.cellWidthPx,
          // A face still arriving is drawn in its fallback, so its arrival is another tile.
          document.fonts?.check(`${style.fontPx}px ${style.fontFamily}`),
          // What the tile shows of the text, so an edit that leaves it alone draws nothing again.
          rhythm.join(','),
        ].join('|'),
        draw: () => drawBridgeTile({
          rhythm,
          widthPx,
          lineHeightPx: style.lineHeightPx,
          fontPx: style.fontPx,
          fontFamily: style.fontFamily,
          color: style.color,
          paddingLeftPx: style.paddingLeftPx,
          paddingRightPx: style.paddingRightPx,
          cellWidthPx: style.cellWidthPx,
          devicePixelRatio: typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1,
        }),
        rowGrid: style.rowGrid,
      }
    },
  }
}

/** The Reader's `readStyle`, for either app: how the text of the pane `scroller` is set now. Null while it cannot be measured. */
export function readReaderBridgeStyle(scroller: HTMLElement, text: string): ScrollBridgeStyle | null {
  // Measured from a rendered paragraph, not from the scroller. The scroller
  // carries the reader's font-size setting, but the markdown styles size
  // actual body text off it -- measured at 16px/25.6px on the scroller
  // against 12.8px/20.48px on a real paragraph, which drew a bridge a quarter
  // too big and immediately obvious against the document either side of it.
  const paragraph = scroller.querySelector('p')
  const style = window.getComputedStyle(paragraph ?? scroller)
  const scrollerStyle = window.getComputedStyle(scroller)
  const fontPx = parseFloat(style.fontSize)
  const lineHeightPx = parseFloat(style.lineHeight)
  if (!(fontPx > 0) || !(lineHeightPx > 0)) return null

  // Padding stays the scroller's: it is what insets the text from the pane's
  // edge, and a paragraph has none of its own.
  const paddingLeftPx = parseFloat(scrollerStyle.paddingLeft) || 0
  const paddingRightPx = parseFloat(scrollerStyle.paddingRight) || 0
  const averageCharWidthPx = measureAverageCharWidthPx(fontPx, style.fontFamily)
  if (!averageCharWidthPx) return null

  const usableWidthPx = Math.max(1, scroller.clientWidth - paddingLeftPx - paddingRightPx)
  return {
    text,
    charsPerLine: Math.max(1, Math.round(usableWidthPx / averageCharWidthPx)),
    lineHeightPx,
    fontPx,
    fontFamily: style.fontFamily,
    color: style.color,
    paddingLeftPx,
    paddingRightPx,
  }
}
