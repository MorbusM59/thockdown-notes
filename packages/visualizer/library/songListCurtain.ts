// The curtain over a long journey through a song list, for every song list:
// the Music Library's set list and the pool's list, on the desktop and the
// phone alike.
//
// A track press far down a list of thousands of songs plans a journey whose
// middle is cut (NonQuantizedSmoothScroll.ts) under a curtain
// (@thockdown/interaction/scrollCurtain.ts); a pane without one arrives
// instantly. This module draws the curtain's TILE: rows that look like the
// list's own, so what sweeps past is the list it stands in for.
//
// Nothing about a row's look is restated here. Each list names a TEMPLATE for
// each kind of row it draws (a closed heading, an open one, a song card, a
// container's top...) -- a real element in the DOM and the vertical span it
// occupies, gap included -- and a SEQUENCE of kinds in the list's own
// proportions. The template is measured off the DOM: every box it and its
// ancestors paint (an ancestor's box clipped to the row, so a container's
// frame comes out as a slice of itself and the slices join up), every icon
// glyph and every run of text, with its font and colour. The tile is the
// sequence painted from those measurements, with the text replaced: names by
// words of the Universal Declaration of Human Rights (as the note's curtain
// carries), figures by other figures. A change to a row's CSS reaches the
// curtain without anyone editing this.

import { DECLARATION_NAME_WORDS } from '@thockdown/interaction/declarationText'
import type { CurtainSource, CurtainTile } from '@thockdown/interaction/scrollCurtain'

/** One kind of row: an element the list draws, and the span it occupies in the viewport, gap included. */
export interface CurtainRowTemplate {
  element: HTMLElement
  topPx: number
  heightPx: number
}

/** What a list hands the curtain: a template per kind, and the kinds in order down one tile. */
export interface SongListCurtainRows {
  templates: ReadonlyMap<string, CurtainRowTemplate>
  /**
   * The tile's rows, top to bottom, every one a key of `templates`. The tile
   * repeats, so the sequence must join its own start: it begins where a
   * container begins and ends where one ends.
   */
  sequence: readonly string[]
  /**
   * The ancestor whose boxes are not the row's any more (the list's own
   * root): ancestors of a template are painted up to it, not including it.
   */
  root: HTMLElement
}

interface PaintedBox {
  leftPx: number
  topPx: number
  widthPx: number
  heightPx: number
  background: string | null
  /** Per side: top, right, bottom, left. */
  borders: Array<{ widthPx: number; color: string }>
  /** Per corner: top-left, top-right, bottom-right, bottom-left. */
  radiiPx: [number, number, number, number]
}

interface PaintedText {
  /** Where the text is anchored: its left edge, or (`anchor: 'right'`) its right edge. */
  anchor: 'left' | 'right'
  xPx: number
  centreYPx: number
  /** The width the real text took, and the width it may take before its box clips it. */
  widthPx: number
  roomPx: number
  font: string
  color: string
  /** The element's `text-transform`, applied to the words that replace its text. */
  transform: string
  /** Glyphs are drawn as they are (an icon); words are replaced by words; figures by figures. */
  kind: 'glyph' | 'words' | 'figures'
  text: string
}

/** One kind of row, measured: relative to the row's top and the host's left edge. */
interface RowPicture {
  heightPx: number
  boxes: PaintedBox[]
  texts: PaintedText[]
}

/**
 * Every measured length, to a quarter pixel. The same row measured at two
 * scroll positions differs by a few thousandths of a pixel (the layout snaps
 * to device pixels where it lies); unrounded, every journey would read a "new"
 * tile and draw it again. A quarter pixel is below anything the tile shows.
 */
const quarter = (px: number) => Math.round(px * 4) / 4

const isTransparent = (color: string) => color === 'transparent' || /,\s*0\)$/.test(color)

function fontOf(style: CSSStyleDeclaration): string {
  return `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
}

function boxOf(rect: DOMRect, style: CSSStyleDeclaration, originLeft: number, originTop: number): PaintedBox | null {
  const background = isTransparent(style.backgroundColor) ? null : style.backgroundColor
  const sides = ['Top', 'Right', 'Bottom', 'Left'] as const
  const borders = sides.map((side) => {
    const widthPx = style.getPropertyValue(`border-${side.toLowerCase()}-style`) === 'none'
      ? 0
      : parseFloat(style.getPropertyValue(`border-${side.toLowerCase()}-width`)) || 0
    const color = style.getPropertyValue(`border-${side.toLowerCase()}-color`)
    return { widthPx: widthPx > 0 && !isTransparent(color) ? widthPx : 0, color }
  })
  if (!background && borders.every((border) => border.widthPx === 0)) return null
  const radius = (corner: string) => parseFloat(style.getPropertyValue(`border-${corner}-radius`)) || 0
  return {
    leftPx: quarter(rect.left - originLeft),
    topPx: quarter(rect.top - originTop),
    widthPx: quarter(rect.width),
    heightPx: quarter(rect.height),
    background,
    borders,
    radiiPx: [radius('top-left'), radius('top-right'), radius('bottom-right'), radius('bottom-left')],
  }
}

/**
 * An icon font's glyph, read off the element's `::before`: the first quoted
 * string, since Font Awesome's content may carry an alternative text after it
 * (`"\f07b" / ""`).
 */
function glyphOf(element: Element): { glyph: string; style: CSSStyleDeclaration } | null {
  const style = getComputedStyle(element, '::before')
  const glyph = /^["']([^"']*)["']/.exec(style.content)?.[1] ?? ''
  return glyph ? { glyph, style } : null
}

/** Measures one kind of row: its own boxes, its ancestors' (to `root`), its icons and its text. */
function measureRow(template: CurtainRowTemplate, root: HTMLElement, hostLeftPx: number): RowPicture {
  const originTop = template.topPx
  const boxes: PaintedBox[] = []
  const texts: PaintedText[] = []

  // Ancestors outermost first, so a container's fill lies under what it holds.
  const ancestors: HTMLElement[] = []
  for (let node = template.element.parentElement; node && node !== root; node = node.parentElement) ancestors.unshift(node)
  for (const ancestor of ancestors) {
    const box = boxOf(ancestor.getBoundingClientRect(), getComputedStyle(ancestor), hostLeftPx, originTop)
    if (box) boxes.push(box)
  }

  // An element hidden by its own visibility, while the row is not, is a part
  // the row does not show (a hover action); the row itself may be hidden as a
  // whole (the pool list's measuring probes), which says nothing about its parts.
  const rowVisibility = getComputedStyle(template.element).visibility
  const walk = (element: HTMLElement) => {
    const style = getComputedStyle(element)
    if (style.display === 'none' || parseFloat(style.opacity) === 0) return
    if (style.visibility !== rowVisibility && style.visibility !== 'visible') return
    const rect = element.getBoundingClientRect()
    if (rect.width === 0 && rect.height === 0) return
    const box = boxOf(rect, style, hostLeftPx, originTop)
    if (box) boxes.push(box)
    const icon = glyphOf(element)
    if (icon) {
      texts.push({
        anchor: 'left',
        xPx: quarter(rect.left - hostLeftPx),
        centreYPx: quarter(rect.top - originTop + (rect.height / 2)),
        widthPx: quarter(rect.width),
        roomPx: quarter(rect.width),
        font: fontOf(icon.style),
        color: icon.style.color,
        transform: 'none',
        kind: 'glyph',
        text: icon.glyph,
      })
    }
    for (const child of element.childNodes) {
      if (child instanceof HTMLElement) {
        walk(child)
      } else if (child.nodeType === Node.TEXT_NODE && child.textContent?.trim()) {
        const range = document.createRange()
        range.selectNodeContents(child)
        const textRect = range.getBoundingClientRect()
        if (textRect.width === 0) continue
        const text = child.textContent.trim()
        const kind = /\p{L}/u.test(text) ? 'words' : 'figures'
        // The box the text sits in: the nearest one wider than the text
        // itself (a span hugging its words says nothing about where they
        // stand). Text placed towards the right of it (a count, an album
        // label pushed to the end of its row) grows leftwards, as it would.
        let containerElement: HTMLElement = element
        while (containerElement !== template.element && containerElement.parentElement
          && containerElement.getBoundingClientRect().width <= textRect.width + 1) containerElement = containerElement.parentElement
        const container = containerElement.getBoundingClientRect()
        const anchor = container.right - textRect.right < textRect.left - container.left ? 'right' : 'left'
        texts.push({
          anchor,
          xPx: quarter((anchor === 'right' ? textRect.right : textRect.left) - hostLeftPx),
          centreYPx: quarter(textRect.top - originTop + (textRect.height / 2)),
          widthPx: quarter(textRect.width),
          // From its anchor to the box's far edge, for now: `limitRooms`
          // takes off what the row's other texts stand in.
          roomPx: quarter(Math.max(textRect.width, anchor === 'right' ? textRect.right - container.left : container.right - textRect.left)),
          font: fontOf(style),
          color: style.color,
          transform: style.textTransform,
          kind,
          // Only the SHAPE is kept, so the tile (and its cache key) do not
          // change with which song happened to be measured: words are
          // replaced whole, and figures by figures.
          text: kind === 'words' ? '' : text.replace(/\d/g, '0'),
        })
      }
    }
  }
  walk(template.element)
  limitRooms(texts)

  return { heightPx: quarter(template.heightPx), boxes, texts }
}

/** The space kept between a replaced text and the next thing on its line. */
const TEXT_GAP_PX = 6

/**
 * Takes off each text's room what another text on the same line stands in:
 * a name may grow up to the count beside it, not under it.
 */
function limitRooms(texts: PaintedText[]): void {
  const extent = (text: PaintedText) => text.anchor === 'left'
    ? { left: text.xPx, right: text.xPx + text.widthPx }
    : { left: text.xPx - text.widthPx, right: text.xPx }
  for (const text of texts) {
    if (text.kind !== 'words') continue
    const own = extent(text)
    for (const other of texts) {
      if (other === text || Math.abs(other.centreYPx - text.centreYPx) > 4) continue
      const theirs = extent(other)
      if (text.anchor === 'left' && theirs.left >= own.right - 1) {
        text.roomPx = Math.max(text.widthPx, Math.min(text.roomPx, theirs.left - TEXT_GAP_PX - own.left))
      } else if (text.anchor === 'right' && theirs.right <= own.left + 1) {
        text.roomPx = Math.max(text.widthPx, Math.min(text.roomPx, own.right - theirs.right - TEXT_GAP_PX))
      }
    }
  }
}

/** A small seeded generator, so a tile is the same tile every time it is drawn. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const capitalise = (word: string) => word.charAt(0).toUpperCase() + word.slice(1)

function transformed(text: string, transform: string): string {
  if (transform === 'uppercase') return text.toUpperCase()
  if (transform === 'lowercase') return text.toLowerCase()
  return text
}

/**
 * Words of the Declaration until they fill about `targetPx`, never more than
 * `roomPx`: a first word too long for the room is drawn shorter, cut, as the
 * real text's box would clip it.
 */
function spoofWords(context: CanvasRenderingContext2D, random: () => number, targetPx: number, roomPx: number, transform: string): string {
  let text = ''
  for (let guard = 0; guard < 12; guard += 1) {
    const word = transformed(capitalise(DECLARATION_NAME_WORDS[Math.floor(random() * DECLARATION_NAME_WORDS.length)] ?? 'Article'), transform)
    const next = text ? `${text} ${word}` : word
    if (context.measureText(next).width > roomPx) {
      if (text) break
      let cut = word
      while (cut.length > 1 && context.measureText(cut).width > roomPx) cut = cut.slice(0, -1)
      return cut
    }
    text = next
    if (context.measureText(text).width >= targetPx) break
  }
  return text
}

/** The same text with every figure another figure: "(12)" stays the shape of a count, "3:45" of a duration. */
function spoofFigures(text: string, random: () => number): string {
  return text.replace(/\d/g, () => String(Math.floor(random() * 10)))
}

function boxPath(context: CanvasRenderingContext2D, box: PaintedBox, insetPx: number): void {
  context.beginPath()
  context.roundRect(
    box.leftPx + insetPx, box.topPx + insetPx,
    box.widthPx - (2 * insetPx), box.heightPx - (2 * insetPx),
    box.radiiPx.map((radius) => Math.max(0, radius - insetPx)),
  )
}

function paintBox(context: CanvasRenderingContext2D, box: PaintedBox): void {
  if (box.background) {
    boxPath(context, box, 0)
    context.fillStyle = box.background
    context.fill()
  }
  const [top] = box.borders
  const uniform = box.borders.every((border) => border.widthPx === top.widthPx && border.color === top.color)
  if (uniform && top.widthPx > 0) {
    boxPath(context, box, top.widthPx / 2)
    context.lineWidth = top.widthPx
    context.strokeStyle = top.color
    context.stroke()
    return
  }
  // Sides that differ: each as the strip it is. A frame drawn in slices
  // (a container's sides between its cap and its foot) has no corners to round.
  const [, right, bottom, left] = box.borders
  const strips: Array<[number, number, number, number, string]> = [
    [box.leftPx, box.topPx, box.widthPx, top.widthPx, top.color],
    [box.leftPx + box.widthPx - right.widthPx, box.topPx, right.widthPx, box.heightPx, right.color],
    [box.leftPx, box.topPx + box.heightPx - bottom.widthPx, box.widthPx, bottom.widthPx, bottom.color],
    [box.leftPx, box.topPx, left.widthPx, box.heightPx, left.color],
  ]
  for (const [x, y, width, height, color] of strips) {
    if (!(width > 0 && height > 0)) continue
    context.fillStyle = color
    context.fillRect(x, y, width, height)
  }
}

function paintRow(context: CanvasRenderingContext2D, row: RowPicture, widthPx: number, random: () => number): void {
  context.save()
  // Only the row's own span: a container's box reaches above and below it,
  // and those parts are the neighbouring rows' to draw.
  context.beginPath()
  context.rect(0, 0, widthPx, row.heightPx)
  context.clip()
  for (const box of row.boxes) paintBox(context, box)
  context.textBaseline = 'middle'
  for (const text of row.texts) {
    context.font = text.font
    context.fillStyle = text.color
    context.textAlign = text.anchor
    const shown = text.kind === 'glyph'
      ? text.text
      : text.kind === 'figures'
        ? spoofFigures(text.text, random)
        // A name as long as names run: around the real one's width, inside its room.
        : spoofWords(context, random, Math.min(text.roomPx, text.widthPx * (0.5 + random())), text.roomPx, text.transform)
    context.fillText(shown, text.xPx, text.centreYPx)
  }
  context.restore()
}

/**
 * The tallest tile drawn, in device pixels; the sequence is cut at a row
 * boundary below it. The canvas and its decoded copy are each width x height
 * x 4 bytes, held for as long as the list is open: at 16k on a phone at three
 * device pixels per CSS pixel that was ~77MB apiece. 8k is still dozens of
 * rows at that density, more than a sweep shows before it repeats.
 */
const MAX_TILE_DEVICE_PX = 8192

function drawTile(pictures: ReadonlyMap<string, RowPicture>, sequence: readonly string[], widthPx: number): CurtainTile | null {
  const scale = Math.max(1, window.devicePixelRatio || 1)
  const rows: RowPicture[] = []
  let heightPx = 0
  for (const kind of sequence) {
    const row = pictures.get(kind)
    if (!row) continue
    if ((heightPx + row.heightPx) * scale > MAX_TILE_DEVICE_PX) break
    rows.push(row)
    heightPx += row.heightPx
  }
  if (!(heightPx > 0)) return null
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(widthPx * scale))
  canvas.height = Math.max(1, Math.round(heightPx * scale))
  const context = canvas.getContext('2d')
  if (!context) return null
  context.scale(scale, scale)
  const random = seededRandom(0x5eed)
  let topPx = 0
  for (const row of rows) {
    context.save()
    context.translate(0, topPx)
    paintRow(context, row, widthPx, random)
    context.restore()
    topPx += row.heightPx
  }
  return { canvas, heightPx }
}

/**
 * The curtain source for a song list's rows, measured now, against the host
 * the curtain is drawn in. Null when the list names no rows (a list that short
 * needs no curtain).
 */
export function songListCurtainSource(rows: SongListCurtainRows, host: HTMLElement, widthPx: number): CurtainSource | null {
  if (rows.templates.size === 0 || rows.sequence.length === 0) return null
  const hostLeftPx = host.getBoundingClientRect().left
  const pictures = new Map<string, RowPicture>()
  for (const [kind, template] of rows.templates) {
    if (template.heightPx > 0) pictures.set(kind, measureRow(template, rows.root, hostLeftPx))
  }
  if (pictures.size === 0) return null
  return {
    // Everything measured, and the order: any change to either is a new tile.
    key: JSON.stringify([[...pictures], rows.sequence]),
    draw: () => drawTile(pictures, rows.sequence, widthPx),
  }
}
