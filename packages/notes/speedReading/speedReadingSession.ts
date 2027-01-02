/**
 * One speed reading session: the mode running in one view over one note, in
 * either app. Whoever starts it ends it, when the mode, the view or the note
 * changes; nothing the reader does inside it does.
 *
 * ## Two views, one set of controls
 * - **Render view** scrolls the page by itself at the reader's words per
 *   minute. While the session is HELD the scroll eases to a stop, and let go
 *   it eases back up -- the speed curve, `speedEnvelope.ts`.
 * - **Edit view** shows the note a chunk at a time in one row
 *   (`../text/speedReadingChunks.ts`). A press shows the next chunk at once;
 *   holding it carries on at the reader's words per minute, eased in on the
 *   same curve -- the way a held page key steps once and then travels.
 *   `back` goes back a chunk. It can also PLAY (`play`, the phone's, which is
 *   read with the hands off it): eased in, it goes on by itself, and holding
 *   it eases it to a stop as it does the page. `startBack` goes back a chunk
 *   and, until `endBack`, on backwards at the same pace.
 * - **The pace** goes up and down in steps of five: a tap is one step, a hold
 *   accelerates on the same press-and-hold curve the music player's volume
 *   uses (`packages/interaction/holdToAdjust.ts`).
 *
 * What presses these: a keyboard's keys in either app (`speedReadingKeys.ts`),
 * and fingers on the phone (`apps/soundscapes/src/MobileReader.tsx` and
 * `MobileEditor.tsx`).
 *
 * One `requestAnimationFrame` loop drives everything that moves, and it runs
 * only while something does: always in the render view, and in the edit view
 * only while it plays, is held or goes back, or the pace is changing.
 */
import { buildHoldRampPlan, holdFullTravelSec, quantizeHoldTravel, sampleHoldTravel, type HoldRampPlan } from '@thockdown/interaction/holdToAdjust'
import { borrowAutoScrollBehavior } from '@thockdown/interaction/scrollBehaviorLock'
import { writeScrollTop } from '@thockdown/interaction/scrollWrites'
import { cancelSmoothScroll, isSmoothScrollActive } from '@thockdown/interaction/smoothScrollRegistry'
import { RESTING, stepSpeedEnvelope, type SpeedCurve, type SpeedEnvelopeState } from './speedEnvelope'
import { chunkStartsBefore, nextChunk, wordStartAt } from '../text/speedReadingChunks'
import { EditPacer } from './speedReadingPace'
import {
  clampWpm,
  SPEED_READING_LETTERS_PER_WORD,
  SPEED_READING_ROW_WIDTH_MIN,
  SPEED_READING_WPM_MAX,
  SPEED_READING_WPM_MIN,
  SPEED_READING_WPM_STEP,
} from './speedReadingSettings'
import { commitSpeedReadingSettings, getSpeedReadingSettings, setSpeedReadingDisplay } from './speedReadingStore'

export type SpeedReadingSessionTarget =
  | { view: 'edit'; text: string; from: number }
  | {
    view: 'render'
    scroller: HTMLElement
    /** Words of the note below the pane's bottom edge (`ReaderPane.readWordsBelowView`), or null before it can say. */
    readWordsBelow: () => number | null
  }

export interface SpeedReadingSession {
  /** Pressed: the render view eases to a stop; the edit view shows the next chunk and reads on. */
  hold: () => void
  /** Let go: the render view moves on; the edit view stays on its chunk. */
  release: () => void
  /** The edit view's chunk before this one. */
  back: () => void
  /** Has the edit view's row go on by itself, or stand. */
  play: (on: boolean) => void
  /** To the words before at once, also those before where the session began, and on backwards until `endBack`. What plays stops. */
  startBack: () => void
  endBack: () => void
  /** The edit view's row has room for `roomInRow` letters now, or the reader's row width has changed: the words on show are cut to it from the same first word. */
  refit: (roomInRow: number) => void
  /** One step slower (-1) or faster (1) at once, and on from there until `endPaceChange`. */
  startPaceChange: (direction: -1 | 1) => void
  endPaceChange: () => void
  /** Hands the edit view's position over through `onLeave`, before something else takes its place. */
  leave: () => void
  /** Stops the session; the mode, the view or the note changed. */
  end: () => void
}

export interface SpeedReadingSessionHandlers {
  /**
   * Where the edit view's reading has got to, as a source offset: the end of
   * the chunk on show, or the start of a line break's empty one.
   */
  onLeave: (readOffset: number) => void
}

/** The longest frame the loop integrates over: a stall resumes rather than lurches. */
const MAX_FRAME_SEC = 0.1

/**
 * The render view's pace is words per minute over the page's words per pixel,
 * and the page says what that is: the blocks on screen are counted, so the
 * font, its size, letter spacing, line height and the pane's width all enter
 * by being what the text is laid out with. Re-counted after every quarter of
 * a screen travelled, and approached over this many seconds rather than
 * jumped to, so a heading or a short paragraph does not jolt the pace.
 */
const DENSITY_SAMPLE_SPAN = 0.25
const DENSITY_SETTLE_SEC = 1
const DENSITY_PROBES = 7
/**
 * A block with almost no words (an image, a rule) is passed at no more than
 * this many times the pace of plain text, so it is seen rather than skipped.
 */
const MAX_PACE_OVER_TEXT = 4
/** An average letter's width, as a share of the font size. */
const LETTER_WIDTH_EM = 0.5

/** Elements that sit inside a line of text rather than starting one. */
const INLINE_TAGS = new Set(['A', 'ABBR', 'B', 'CODE', 'DEL', 'EM', 'I', 'INS', 'KBD', 'MARK', 'Q', 'S', 'SMALL', 'SPAN', 'STRONG', 'SUB', 'SUP', 'U'])

/**
 * Words in a rendered block, as a reader sees them. `textContent` would join
 * two list items or two table cells into one word, since the markup puts no
 * space between them, so the text nodes are walked and a word ends wherever a
 * new line of text starts -- a different block-level parent, or a line break
 * or image between two runs. A word split by emphasis (`**bo**ld`) stays one.
 */
function countRenderedWords(root: Element): number {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let count = 0
  let inWord = false
  let lastLine: Element | null = null
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    let line = node.parentElement
    while (line && line !== root && INLINE_TAGS.has(line.tagName)) line = line.parentElement
    const before = node.previousSibling
    if (line !== lastLine || (before instanceof Element && !INLINE_TAGS.has(before.tagName))) inWord = false
    lastLine = line
    const text = node.nodeValue ?? ''
    for (let i = 0; i < text.length; i += 1) {
      const code = text.charCodeAt(i)
      const space = code === 32 || code === 10 || code === 9 || code === 13 || code === 160
      if (!space && !inWord) count += 1
      inWord = !space
    }
  }
  return count
}

/** Words per pixel of plain paragraph text in this pane, from its font metrics. */
function plainTextDensity(scroller: HTMLElement): number {
  const style = getComputedStyle(scroller)
  const fontSize = parseFloat(style.fontSize) || 16
  const lineHeight = parseFloat(style.lineHeight) || fontSize * 1.5
  const letterSpacing = parseFloat(style.letterSpacing) || 0
  const letter = fontSize * LETTER_WIDTH_EM + letterSpacing
  const wordsPerLine = Math.max(1, scroller.clientWidth / (letter * SPEED_READING_LETTERS_PER_WORD))
  return wordsPerLine / lineHeight
}

const BLOCK_SELECTOR = '[data-index], [data-tail-index]'

/**
 * Words per pixel of what is on screen now, or null where nothing could be
 * counted. Measured over the CONTIGUOUS run of blocks from the first one on
 * screen to the last, gaps included: the scroll travels the margins between
 * blocks too, and summing block heights alone left them out and read slow.
 */
function measuredDensity(scroller: HTMLElement): number | null {
  const rect = scroller.getBoundingClientRect()
  const x = rect.left + rect.width / 2
  const found: Element[] = []
  for (let i = 0; i < DENSITY_PROBES; i += 1) {
    const y = rect.top + (rect.height * (i + 0.5)) / DENSITY_PROBES
    const block = document.elementFromPoint(x, y)?.closest(BLOCK_SELECTOR)
    if (block && scroller.contains(block) && !found.includes(block)) found.push(block)
  }
  if (found.length === 0) return null
  const first = found[0]
  const last = found[found.length - 1]
  // The run between the first and last probe hit, so a block no probe landed on
  // is counted as well; probes in another container fall back to their own blocks.
  const run: Element[] = []
  for (let el: Element | null = first; el; el = el.nextElementSibling) {
    if (el.matches(BLOCK_SELECTOR)) run.push(el)
    if (el === last) break
  }
  const blocks = run[run.length - 1] === last ? run : found
  let words = 0
  for (const block of blocks) words += countRenderedWords(block)
  // To the NEXT block's top where there is one, so the run carries one gap per
  // block, as the page does, rather than one fewer.
  const after = blocks[blocks.length - 1].nextElementSibling
  const end = after?.matches(BLOCK_SELECTOR)
    ? after.getBoundingClientRect().top
    : blocks[blocks.length - 1].getBoundingClientRect().bottom
  const height = end - blocks[0].getBoundingClientRect().top
  return height > 0 ? words / height : null
}

export function startSpeedReadingSession(
  target: SpeedReadingSessionTarget,
  handlers: SpeedReadingSessionHandlers,
  /** The most letters the edit view's row has room for, where that may be fewer than the reader asked for. */
  roomInRow = Number.POSITIVE_INFINITY,
): SpeedReadingSession | null {
  const startSettings = getSpeedReadingSettings()
  const wpmKey = target.view === 'edit' ? 'editWpm' : 'renderWpm'
  let wpm = startSettings[wpmKey]
  const rowWidth = (room: number) => Math.max(SPEED_READING_ROW_WIDTH_MIN, Math.min(getSpeedReadingSettings().rowWidth, room))
  let widthBoxes = rowWidth(roomInRow)
  const curve = (): SpeedCurve => {
    const s = getSpeedReadingSettings()
    return { ramp: s.curveRamp, shape: s.curveShape, speedSec: s.curveSpeedSec }
  }

  // Edit view: the chunk on show and the pace ahead of it, and where each
  // earlier chunk began.
  let pacer: EditPacer | null = null
  const history: number[] = []
  let timeCredit = 0
  if (target.view === 'edit') {
    let first = nextChunk(target.text, wordStartAt(target.text, target.from), widthBoxes)
      ?? nextChunk(target.text, 0, widthBoxes)
    // A session opens on words: a line break the caret happens to sit before
    // is a pause between lines, and there is no line before the first one.
    while (first && first.words === 0) first = nextChunk(target.text, first.end, widthBoxes)
    if (!first) return null
    pacer = new EditPacer(target.text, first, widthBoxes)
  }

  // Render view: the scroll position kept in floating point (scrollTop rounds),
  // what was last written, and the page's measured words per pixel.
  const scroller = target.view === 'render' ? target.scroller : null
  const readWordsBelow = target.view === 'render' ? target.readWordsBelow : null
  // The render pane scrolls smoothly in CSS, which would animate every one of
  // this loop's writes and so retarget itself each frame without moving; any
  // journey already under way is the reader's past, not where they read from.
  if (scroller) cancelSmoothScroll(scroller)
  const releaseScrollBehavior = scroller ? borrowAutoScrollBehavior(scroller) : null
  let position = scroller?.scrollTop ?? 0
  let written = position
  // scrollTop lands on whole device pixels, so a slow page would move in
  // visible one-pixel steps. The whole pixels go to scrollTop and the fraction
  // is drawn as a `translate` on the pane's content and its texture (the
  // texture lies behind the page and follows scrollTop through its mask), composited
  // for the session's length so the shift costs no repaint. `translate`, not
  // `transform`, so whatever transform those elements carry is left alone.
  const shifted: HTMLElement[] = scroller
    ? [...scroller.children, scroller.closest('.render-container')?.querySelector('.markdown-preview-texture')].filter(
      (el): el is HTMLElement => el instanceof HTMLElement,
    )
    : []
  for (const el of shifted) el.style.willChange = 'translate'
  let shownFraction = 0
  const showFraction = (fraction: number) => {
    if (fraction === shownFraction) return
    shownFraction = fraction
    const value = fraction === 0 ? '' : `0 ${-fraction}px`
    for (const el of shifted) el.style.translate = value
  }
  const minimumDensity = scroller ? plainTextDensity(scroller) / MAX_PACE_OVER_TEXT : 0
  let densityTarget = scroller ? Math.max(minimumDensity, measuredDensity(scroller) ?? plainTextDensity(scroller)) : 0
  let density = densityTarget
  let densitySampledAt = position

  let envelope: SpeedEnvelopeState = RESTING
  let held = false
  /** Reading goes on unless it is held, rather than only while it is: the page always, the row once it is played. */
  let playing = target.view === 'render'
  let goingBack = false
  let wpmHold: { direction: -1 | 1; from: number; plan: HoldRampPlan | null; startMs: number } | null = null
  let rafId: number | null = null
  let lastFrameMs: number | null = null
  let ended = false

  // The render view's time left, kept from the last frame: the distance to
  // the end of the page at the pace the page is scrolling at.
  let renderSecondsLeft = 0
  const publish = () => {
    const secondsLeft = pacer ? pacer.timeLeftSec(wpm, getSpeedReadingSettings().fixationMs) : renderSecondsLeft
    setSpeedReadingDisplay({
      wpm,
      secondsLeft: Math.round(secondsLeft),
      playing,
      row: pacer ? { text: pacer.current.text, widthBoxes } : null,
    })
  }

  const advance = (): boolean => {
    if (!pacer) return false
    const start = pacer.current.start
    if (!pacer.advance()) return false
    history.push(start)
    publish()
    return true
  }

  /** To the chunk before; `beyondStart`, also to those before the one the session began with. */
  const stepBack = (beyondStart: boolean): boolean => {
    if (!pacer || target.view !== 'edit') return false
    if (history.length === 0 && beyondStart) history.push(...chunkStartsBefore(target.text, pacer.current.start, widthBoxes))
    const start = history.pop()
    if (start === undefined) return false
    const chunk = nextChunk(target.text, start, widthBoxes)
    // A session may begin inside what is a chunk from the line's start on: reading on from that one, the chunks are its own.
    if (chunk && chunk.end > pacer.current.start) pacer = new EditPacer(target.text, chunk, widthBoxes)
    else pacer.back(start)
    publish()
    return true
  }

  const play = (on: boolean) => {
    if (ended || !pacer || playing === on) return
    playing = on
    goingBack = false
    envelope = RESTING
    timeCredit = 0
    publish()
    ensureFrames()
  }

  const back = () => {
    play(false)
    stepBack(false)
  }

  const startBack = () => {
    if (ended || !pacer) return
    play(false)
    // A tap is to show words, and not the pause between two lines.
    while (stepBack(true) && pacer.current.words === 0) { /* one further */ }
    goingBack = true
    envelope = RESTING
    timeCredit = 0
    ensureFrames()
  }

  const endBack = () => {
    if (!goingBack) return
    goingBack = false
    envelope = RESTING
    timeCredit = 0
  }

  const refit = (room: number) => {
    const width = rowWidth(room)
    if (ended || !pacer || target.view !== 'edit' || width === widthBoxes) return
    const here = nextChunk(target.text, pacer.current.start, width)
    if (!here) return
    widthBoxes = width
    pacer = new EditPacer(target.text, here, width)
    publish()
  }

  const needsFrames = () => playing || held || goingBack || wpmHold !== null

  const frame = (nowMs: number) => {
    rafId = null
    if (ended) return
    const dtSec = lastFrameMs === null ? 0 : Math.min(MAX_FRAME_SEC, (nowMs - lastFrameMs) / 1000)
    lastFrameMs = nowMs

    if (wpmHold) {
      const travel = wpmHold.plan
        ? quantizeHoldTravel(sampleHoldTravel(wpmHold.plan, (nowMs - wpmHold.startMs) / 1000), SPEED_READING_WPM_STEP)
        : 0
      const next = clampWpm(wpmHold.from + wpmHold.direction * Math.max(SPEED_READING_WPM_STEP, travel))
      if (next !== wpm) {
        wpm = next
        publish()
      }
    }

    if (target.view === 'edit' && (playing || held || goingBack)) {
      const step = stepSpeedEnvelope(curve(), envelope, goingBack || playing !== held ? 1 : 0, dtSec)
      envelope = step.state
      timeCredit += step.fullPaceSec
      const { fixationMs } = getSpeedReadingSettings()
      while (pacer) {
        const duration = pacer.durationSec(wpm, fixationMs)
        if (timeCredit < duration) break
        timeCredit -= duration
        if (!(goingBack ? stepBack(true) : advance())) {
          timeCredit = 0
          // At the note's end it no longer plays.
          play(false)
          break
        }
      }
    }

    if (scroller) {
      const step = stepSpeedEnvelope(curve(), envelope, held ? 0 : 1, dtSec)
      envelope = step.state
      // Anything else that moved the page -- the wheel, a finger, the preview
      // window re-anchoring above the reader -- is where reading now is. A
      // page moved while it is held is in the reader's hand, and stands still
      // but for that; one on a journey or a coast is left to it.
      const actual = scroller.scrollTop
      const travelling = isSmoothScrollActive(scroller)
      const moved = Math.abs(actual - written) > 2
      if (moved || travelling) {
        position = actual
        written = actual
        showFraction(0)
        if (moved && held) envelope = RESTING
      }
      const readSec = travelling || (moved && held) ? 0 : step.fullPaceSec
      const viewport = scroller.clientHeight
      if (Math.abs(position - densitySampledAt) >= viewport * DENSITY_SAMPLE_SPAN) {
        densitySampledAt = position
        const measured = measuredDensity(scroller)
        if (measured !== null) densityTarget = Math.max(minimumDensity, measured)
      }
      density += (densityTarget - density) * Math.min(1, dtSec / DENSITY_SETTLE_SEC)
      const pxPerSec = (wpm / 60) / Math.max(minimumDensity, density)
      const max = Math.max(0, scroller.scrollHeight - viewport)
      if (readSec > 0) {
        position = Math.min(max, position + pxPerSec * readSec)
        writeScrollTop(scroller, Math.floor(position))
        written = scroller.scrollTop
        showFraction(Math.max(0, Math.min(0.999, position - written)))
      }
      // Until the last line has scrolled into view: the words still below the
      // pane, at the words per minute. The page's pixels cannot say this,
      // because a long note's pane holds only a window of its blocks.
      const below = readWordsBelow?.() ?? null
      const secondsLeft = below === null ? (max - position) / pxPerSec : (below * 60) / wpm
      if (Math.round(secondsLeft) !== Math.round(renderSecondsLeft)) {
        renderSecondsLeft = secondsLeft
        publish()
      }
      renderSecondsLeft = secondsLeft
      // At the end of the page it simply stops moving and waits for a key: a
      // page still being laid out, or one shorter than the pane, would
      // otherwise end the session before it had begun.
    }

    if (needsFrames()) rafId = requestAnimationFrame(frame)
    else lastFrameMs = null
  }

  const ensureFrames = () => {
    if (rafId === null && !ended && needsFrames()) rafId = requestAnimationFrame(frame)
  }

  const leave = () => {
    if (pacer) handlers.onLeave(pacer.current.words > 0 ? pacer.current.end : pacer.current.start)
  }

  const hold = () => {
    if (held || ended) return
    held = true
    if (!playing) {
      envelope = RESTING
      timeCredit = 0
      advance()
    }
    ensureFrames()
  }

  const release = () => {
    held = false
    if (!playing) timeCredit = 0
  }

  const startPaceChange = (direction: -1 | 1) => {
    if (ended) return
    const range = SPEED_READING_WPM_MAX - SPEED_READING_WPM_MIN
    // The volume's feel per STEP: it crosses a hundred steps in one full
    // travel, so a range of more steps takes proportionally longer.
    const steps = range / SPEED_READING_WPM_STEP
    wpmHold = { direction, from: wpm, plan: buildHoldRampPlan(range, holdFullTravelSec() * (steps / 100)), startMs: performance.now() }
    const next = clampWpm(wpm + direction * SPEED_READING_WPM_STEP)
    if (next !== wpm) {
      wpm = next
      publish()
    }
    ensureFrames()
  }

  // The pace is kept as each change of it ends, so a sweep is one write and
  // an app closed in the middle of reading has it.
  const endPaceChange = () => {
    if (!wpmHold) return
    wpmHold = null
    const settings = getSpeedReadingSettings()
    if (wpm !== settings[wpmKey]) commitSpeedReadingSettings({ ...settings, [wpmKey]: wpm })
  }

  const end = () => {
    if (ended) return
    endPaceChange()
    ended = true
    if (rafId !== null) cancelAnimationFrame(rafId)
    rafId = null
    showFraction(0)
    for (const el of shifted) el.style.willChange = ''
    releaseScrollBehavior?.()
    setSpeedReadingDisplay(null)
  }

  publish()
  ensureFrames()
  return { hold, release, play, back, startBack, endBack, startPaceChange, endPaceChange, refit, leave, end }
}
