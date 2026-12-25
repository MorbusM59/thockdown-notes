// The note's curtain: the shared curtain (packages/interaction/scrollCurtain.ts)
// with a tile of spoof text in the note's own typography
// (scrollBridgeTexture.ts), for the edit and render views.

import { drawBridgeTile, sampleDocumentLineRhythm } from './scrollBridgeTexture'
import { registerScrollCurtain } from '@thockdown/interaction/scrollCurtain'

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
  return registerScrollCurtain(scroller, {
    host: surface.host,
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
  })
}
