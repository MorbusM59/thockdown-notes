// @vitest-environment jsdom
/**
 * The session's own loop, timed on a simulated clock: what a reader actually
 * gets per minute, against the figure shown, with the frame jitter and the
 * ease in the real loop runs through. The pure pace (`speedReadingPace.ts`)
 * is tested on its own; this tests that the loop spends it faithfully.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { startSpeedReadingSession } from './speedReadingSession'
import { getSpeedReadingDisplay, onSpeedReadingSettingsCommit, setSpeedReadingSettings } from './speedReadingStore'
import { DEFAULT_SPEED_READING_SETTINGS } from './speedReadingSettings'
import { syntheticNote } from './speedReadingTestNote'

let now = 0
let queued: FrameRequestCallback | null = null
let seed = 3
/** Frames of 8-40ms, with an occasional dropped frame, as a busy window delivers them. */
function nextFrameMs(): number {
  seed = (seed * 1103515245 + 12345) % 2147483648
  const r = seed / 2147483648
  return r < 0.02 ? 70 : 8 + r * 32
}
function runFor(ms: number, onFrame?: () => void) {
  const end = now + ms
  while (now < end && queued) {
    now += nextFrameMs()
    const cb = queued
    queued = null
    cb(now)
    onFrame?.()
  }
}

beforeEach(() => {
  now = 0
  queued = null
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { queued = cb; return 1 })
  vi.stubGlobal('cancelAnimationFrame', () => { queued = null })
  vi.spyOn(performance, 'now').mockImplementation(() => now)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('edit view session', () => {
  it.each([250, 300, 450])('held, it reads at the figure shown: %i wpm', (wpm) => {
    setSpeedReadingSettings({ ...DEFAULT_SPEED_READING_SETTINGS, editWpm: wpm })
    const text = syntheticNote(200)
    const session = startSpeedReadingSession({ view: 'edit', text, from: 0 }, { onLeave: () => {} })!
    session.hold()
    runFor(5000) // past the ease in
    const startLeft = getSpeedReadingDisplay()!.secondsLeft
    let words = 0
    let lastRow = getSpeedReadingDisplay()!.row!.text
    const t0 = now
    runFor(240_000, () => {
      const row = getSpeedReadingDisplay()!.row!.text
      if (row !== lastRow) {
        words += lastRow.split(/\s+/).filter(Boolean).length
        lastRow = row
      }
    })
    const measured = (words / ((now - t0) / 1000)) * 60
    const endLeft = getSpeedReadingDisplay()!.secondsLeft
    session.release()
    session.end()
    // Frames over the loop's 100ms stall clamp are not counted, by design; none occur here.
    expect(measured / wpm).toBeGreaterThan(0.98)
    expect(measured / wpm).toBeLessThan(1.02)
    // The time left went down by the time spent reading.
    expect((startLeft - endLeft) / ((now - t0) / 1000)).toBeGreaterThan(0.98)
    expect((startLeft - endLeft) / ((now - t0) / 1000)).toBeLessThan(1.02)
  })
})

describe('render view session', () => {
  /**
   * A pane of fake blocks with known words and heights and margins between
   * them; jsdom has no layout, so the geometry is supplied. True words per
   * minute is the words crossing the pane's top edge, gaps holding none.
   */
  function fakePane(blockCount: number) {
    const scroller = document.createElement('div')
    document.body.appendChild(scroller)
    const content = document.createElement('div')
    scroller.appendChild(content)
    const layout: Array<{ el: HTMLElement; top: number; height: number; words: number }> = []
    let y = 0
    for (let i = 0; i < blockCount; i += 1) {
      const kind = i % 5
      const el = document.createElement(kind === 3 ? 'ul' : 'p')
      el.setAttribute('data-index', String(i))
      let words: number
      let height: number
      if (kind === 3) {
        // A list: items with no whitespace between them, which textContent would merge.
        const items = 4
        for (let k = 0; k < items; k += 1) {
          const li = document.createElement('li')
          li.textContent = 'one two three four five six'
          el.appendChild(li)
        }
        words = items * 6
        height = items * 24
      } else if (kind === 4) {
        el.innerHTML = 'a <strong>bo</strong>ld heading here'
        words = 4
        height = 36
      } else {
        words = 40 + kind * 25
        el.textContent = Array.from({ length: words }, () => 'word').join(' ')
        height = Math.ceil(words / 12) * 24
      }
      content.appendChild(el)
      layout.push({ el, top: y, height, words })
      y += height + 16 // the margin
    }
    const scrollHeight = y
    const viewport = 600
    let scrollTop = 0
    Object.defineProperty(scroller, 'scrollTop', { get: () => scrollTop, set: (v: number) => { scrollTop = Math.max(0, Math.min(scrollHeight - viewport, Math.round(v))) } })
    Object.defineProperty(scroller, 'clientHeight', { get: () => viewport })
    Object.defineProperty(scroller, 'clientWidth', { get: () => 700 })
    Object.defineProperty(scroller, 'scrollHeight', { get: () => scrollHeight })
    scroller.getBoundingClientRect = () => ({ top: 0, left: 0, width: 700, height: viewport, bottom: viewport, right: 700, x: 0, y: 0, toJSON() {} })
    for (const b of layout) {
      b.el.getBoundingClientRect = () => ({ top: b.top - scrollTop, bottom: b.top + b.height - scrollTop, height: b.height, left: 0, right: 700, width: 700, x: 0, y: b.top - scrollTop, toJSON() {} })
    }
    document.elementFromPoint = (_x: number, py: number) => {
      const doc = py + scrollTop
      return layout.find((b) => doc >= b.top && doc < b.top + b.height)?.el ?? content
    }
    const wordsAbove = (top: number) => {
      let n = 0
      for (const b of layout) {
        if (b.top + b.height <= top) n += b.words
        else if (b.top < top) n += b.words * ((top - b.top) / b.height)
      }
      return n
    }
    const totalWords = layout.reduce((a, b) => a + b.words, 0)
    return { scroller, wordsAbove, totalWords, viewport, scroll: () => scrollTop }
  }

  it.each([150, 250, 600])('scrolls at the figure shown: %i wpm', (wpm) => {
    setSpeedReadingSettings({ ...DEFAULT_SPEED_READING_SETTINGS, renderWpm: wpm })
    const pane = fakePane(600)
    const session = startSpeedReadingSession({
      view: 'render',
      scroller: pane.scroller,
      readWordsBelow: () => pane.totalWords - pane.wordsAbove(pane.scroll() + pane.viewport),
    }, { onLeave: () => {} })!
    runFor(5000)
    const t0 = now
    const w0 = pane.wordsAbove(pane.scroll())
    const left0 = getSpeedReadingDisplay()!.secondsLeft
    runFor(120_000)
    const measured = ((pane.wordsAbove(pane.scroll()) - w0) / ((now - t0) / 1000)) * 60
    const left1 = getSpeedReadingDisplay()!.secondsLeft
    session.end()
    expect(measured / wpm).toBeGreaterThan(0.97)
    expect(measured / wpm).toBeLessThan(1.03)
    expect((left0 - left1) / ((now - t0) / 1000)).toBeGreaterThan(0.96)
    expect((left0 - left1) / ((now - t0) / 1000)).toBeLessThan(1.04)
  })

  it('held, comes to a stop, follows what then moves the page, and goes on from there', () => {
    setSpeedReadingSettings({ ...DEFAULT_SPEED_READING_SETTINGS, renderWpm: 600 })
    const pane = fakePane(600)
    const session = startSpeedReadingSession({ view: 'render', scroller: pane.scroller, readWordsBelow: () => null }, { onLeave: () => {} })!
    runFor(4000)
    session.hold()
    runFor(2000)
    const stopped = pane.scroll()
    expect(stopped).toBeGreaterThan(0)
    runFor(3000)
    expect(pane.scroll()).toBe(stopped)
    // A finger moves the page while it is held, by more and by less than the loop would notice.
    pane.scroller.scrollTop = 40
    runFor(500)
    pane.scroller.scrollTop = 41
    runFor(500)
    expect(pane.scroll()).toBe(41)
    session.release()
    runFor(3000)
    expect(pane.scroll()).toBeGreaterThan(41)
    expect(pane.scroll()).toBeLessThan(41 + stopped)
    session.end()
  })
})

it('keeps a changed pace as the change ends', () => {
  const kept: number[] = []
  const stop = onSpeedReadingSettingsCommit(({ editWpm }) => { kept.push(editWpm) })
  setSpeedReadingSettings({ ...DEFAULT_SPEED_READING_SETTINGS, editWpm: 300 })
  const session = startSpeedReadingSession({ view: 'edit', text: 'one two three', from: 0 }, { onLeave: () => {} })!
  session.startPaceChange(1)
  expect(getSpeedReadingDisplay()!.wpm).toBe(305)
  session.endPaceChange()
  session.startPaceChange(-1)
  runFor(1500)
  expect(getSpeedReadingDisplay()!.wpm).toBeLessThan(290)
  expect(kept).toEqual([305])
  session.end()
  expect(kept).toHaveLength(2)
  expect(kept[1]).toBeLessThan(290)
  stop()
})

describe('the row given another width', () => {
  it('cuts the words anew from the same first word, no wider than there is room for', () => {
    const text = syntheticNote(200)
    setSpeedReadingSettings({ ...DEFAULT_SPEED_READING_SETTINGS, rowWidth: 40 })
    const session = startSpeedReadingSession({ view: 'edit', text, from: 0 }, { onLeave: () => {} })!
    session.hold()
    session.release()
    const before = getSpeedReadingDisplay()!.row!
    session.refit(12)
    const narrow = getSpeedReadingDisplay()!.row!
    expect(narrow.widthBoxes).toBe(12)
    expect(narrow.text.length).toBeLessThanOrEqual(12)
    expect(before.text.startsWith(narrow.text.split(' ')[0])).toBe(true)
    session.refit(100)
    expect(getSpeedReadingDisplay()!.row).toEqual(before)
    session.end()
  })
})

describe('played and taken back', () => {
  const rows = (ms: number) => {
    const seen = [getSpeedReadingDisplay()!.row!.text]
    runFor(ms, () => {
      const row = getSpeedReadingDisplay()!.row!.text
      if (row !== seen.at(-1)) seen.push(row)
    })
    return seen
  }

  it('stands until it is played, and stops at the note\'s end', () => {
    setSpeedReadingSettings({ ...DEFAULT_SPEED_READING_SETTINGS, editWpm: 300, rowWidth: 12 })
    const session = startSpeedReadingSession({ view: 'edit', text: 'one two, three four, five six.', from: 0 }, { onLeave: () => {} })!
    expect(rows(3000)).toEqual(['one two,'])
    session.play(true)
    expect(getSpeedReadingDisplay()!.playing).toBe(true)
    expect(rows(10_000)).toEqual(['one two,', 'three four,', 'five six.'])
    expect(getSpeedReadingDisplay()!.playing).toBe(false)
    session.end()
  })

  it('goes back past where it began, a row at once and on while held, and forward again by the same rows', () => {
    setSpeedReadingSettings({ ...DEFAULT_SPEED_READING_SETTINGS, editWpm: 300, rowWidth: 12 })
    const text = '# Title\n\none two, three four, five six.\n\nseven eight'
    const session = startSpeedReadingSession({ view: 'edit', text, from: text.indexOf('seven') }, { onLeave: () => {} })!
    session.play(true)
    session.startBack()
    session.endBack()
    expect(getSpeedReadingDisplay()!.playing).toBe(false)
    // The pause between the lines is passed over by the tap.
    expect(rows(3000)).toEqual(['five six.'])
    session.startBack()
    expect(rows(10_000)).toEqual(['three four,', 'one two,', '', 'Title'])
    session.endBack()
    session.play(true)
    expect(rows(20_000)).toEqual(['Title', '', 'one two,', 'three four,', 'five six.', '', 'seven eight'])
    session.end()
  })

  it('goes on without a word twice from a row it began inside of', () => {
    setSpeedReadingSettings({ ...DEFAULT_SPEED_READING_SETTINGS, editWpm: 300, rowWidth: 12 })
    const text = 'aaa bbb ccc ddd eee fff'
    const session = startSpeedReadingSession({ view: 'edit', text, from: text.indexOf('bbb') }, { onLeave: () => {} })!
    session.startBack()
    session.endBack()
    session.play(true)
    expect(rows(10_000).join(' ')).toBe(text)
    session.end()
  })
})
