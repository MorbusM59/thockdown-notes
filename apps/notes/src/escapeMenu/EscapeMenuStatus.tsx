import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createWheelNotchState, resolveWheelEventUnits } from '@thockdown/interaction/wheelNotch'
import { usePillStripScroll } from '../shared/usePillStripScroll'
import { typingSoundManager } from '@thockdown/keystrokes/TypingSoundManager'
import { TAB_KEY_VOICE } from '@thockdown/keystrokes/keyVoices'
import { chapterBarRowsFor, nextChapterBarFit, type ChapterBarFit } from './chapterBarRows'
import { NarrationSpans } from '@thockdown/interaction/escapeMenu/NarrationSpans'
import { DETAIL_SEPARATOR, narrationPills, narrationText, parseNarration } from '@thockdown/interaction/escapeMenu/narrationMarkup'
import type { EscapeMenuCellDetail, EscapeMenuChromeMeter, EscapeMenuChromePill,
  EscapeMenuChromeToggle, EscapeMenuModeChrome, EscapeMenuReadout } from '@thockdown/interaction/escapeMenu/escapeMenuContract'

/**
 * A mode's two output channels, and WHICH BAR each one lands on.
 *
 * The split is a design rule, not a layout convenience (see the adventure's
 * design document): the tab bar above the editor carries STATE -- what you
 * are and what you have -- and the chapter bar below it carries NARRATION --
 * what just happened, and the frame for what is being asked. A reader's eye
 * goes up for "how am I doing" and down for "what is going on", the same way
 * it does for a note's tabs and its chapters.
 *
 * Both are built out of the elements the bar they land on already uses,
 * rather than a look of their own, so each sits at exactly that bar's height
 * and inset with no parallel geometry to keep in sync (pillbars.css's whole
 * reason for existing) -- and so a mode reads as something this app is
 * showing you rather than a guest with its own furniture.
 *
 */

/** One markup line as the words a reader would say. */
function narrationOf(line: string): string {
  return narrationText(parseNarration(line))
}

/** Everything a readout has to say under its name: its figure, then its detail. */
function readoutLines(readout: EscapeMenuReadout): string[] {
  return [...(readout.value === undefined ? [] : [readout.value]), ...(readout.detail ?? [])]
}

function tooltipOf(label: string, detail?: string[]): string {
  // Each detail line read as WORDS: a description may name a stat by its
  // glyph in narration markup, and a tooltip is where the word is spelled
  // out. A line with no markup comes back exactly as it was.
  return detail && detail.length > 0 ? [label, ...detail.map(narrationOf)].join('\n') : label
}

/**
 * State, on the TAB BAR, in the strip a note's tabs would occupy.
 *
 * Each readout is an ICON and a number. The words were on the pills first
 * (`HP 60/95  MGT 3  AGI 2 ...`) and a full status line of them filled the
 * bar with abbreviations -- a code to learn rather than a line to read, and
 * one that pushed the last readouts out of the strip. The name lives in the
 * tooltip, where it costs nothing and is unabbreviated.
 */
export function EscapeMenuReadouts({ status }: { status: EscapeMenuModeChrome }) {
  return <ReadoutGroup entries={status.readouts} label={`${status.title} state`} />
}

function ReadoutGroup({ entries, label, side }: { entries: EscapeMenuReadout[]; label: string; side?: string }) {
  if (!entries.length && side !== 'trailing') return null
  return (
    <div
      className={side ? `escape-menu-readouts chapter-tab-mode-shell escape-menu-vitals is-${side}` : 'escape-menu-readouts'}
      role="status"
      aria-live="polite"
      aria-label={label}
    >
      {entries.map((readout) => (
        // A readout with NO VALUE names something instead of measuring it
        // (escapeMenuContract.ts): it draws square, on its icon alone, and
        // its whole content is the tooltip. The value span is omitted rather
        // than rendered empty, so the square is the absence of a thing and
        // not a thing of zero width that has to be styled away.
        <div
          key={readout.key}
          className={`tag-pill escape-menu-readout${readout.value === undefined ? ' is-nameplate' : ''}`}
          // A readout says at most three things and the value is simply the
          // first of them, so both kinds compose one list rather than
          // branching twice on whether there is a figure.
          data-tooltip={tooltipOf(readout.label, readoutLines(readout))}
          aria-label={readoutLines(readout).length > 0
            ? `${readout.label}: ${readoutLines(readout).map(narrationOf).join(DETAIL_SEPARATOR)}`
            : readout.label}
        >
          <span className={readout.icon} aria-hidden="true" />
          {readout.value === undefined ? null : <span className="escape-menu-readout-value">{readout.value}</span>}
        </div>
      ))}
    </div>
  )
}

/**
 * ONE pill of a narration entry, with the line's markup rendered inside it.
 *
 * `is-inert` is the one difference from a chapter pill: a chapter pill is
 * something you press, and every gesture a mode has is in the ring.
 */
function EscapeMenuNarrationPill({ line, detail, isPreview }: { line: string; detail: readonly string[]; isPreview: boolean }) {
  // The pill shows the LINE; anything behind it is the arithmetic, and lands
  // in the tooltip under the words (narrationMarkup.ts's `narrationPills`).
  const words = narrationOf(line)
  return (
    // The words, on the pill itself: the spans below are glyphs and figures,
    // and a pill reading "8" to a screen reader is a pill saying nothing.
    //
    // The SAME words are the tooltip, which is the whole of what makes a bar
    // of glyphs readable at all: every icon in the vocabulary already carries
    // the word it stands for (narrationMarkup.ts), so hovering a pill spells
    // it out with nothing to keep in step. It is also the only place a pill
    // that stands for several things -- the charm pill, which is one glyph
    // and a count -- can say which ones.
    <span
      className={`tag-pill escape-menu-narration is-inert${isPreview ? ' is-preview' : ''}`}
      aria-label={words}
      data-tooltip={[words, ...detail].join('\n')}
    >
      <NarrationSpans line={line} hidden />
    </span>
  )
}

/** The highlighted choice in words, below the ring. One with a `preview` is shown on the bar instead (EscapeMenuChromeBarRow). */
export function EscapeMenuChoicePreview({ detail }: { detail: EscapeMenuCellDetail }) {
  if (detail.preview) return null
  const lines = detail.lines.filter(line => line.trim())
  if (!lines.length) return null
  return (
    <div className="escape-menu-choice-preview">
      <div
        className="tag-pill escape-menu-choice-detail is-inert"
        role="status"
        data-tooltip={tooltipOf(detail.title, [...lines, ...(detail.more ?? [])])}
        aria-label={`${detail.title}: ${lines.map(narrationOf).join(DETAIL_SEPARATOR)}`}
      >
        {lines.map((line, index) => <NarrationSpans key={index} line={line} />)}
      </div>
    </div>
  )
}

/**
 * The narration on top, the player's and the enemy's vitals under it.
 *
 * The narration pages through whole actions, newest first, and the
 * highlighted choice's preview, where it has one, is the page before them.
 * Horizontal scrolling remains available for a page wider than the bar.
 */
export function EscapeMenuChromeBarRow({ status, comparison, preview }: {
  status: EscapeMenuModeChrome
  comparison?: EscapeMenuReadout[]
  preview?: EscapeMenuCellDetail['preview']
}) {
  const { history, chapterReadouts } = status
  const trailing = comparison ?? chapterReadouts?.trailing ?? []
  const previewEntry = preview?.entry
  const [cursor, setCursor] = useState({ history, previewEntry, index: 0 })
  const index = cursor.history === history && cursor.previewEntry === previewEntry ? cursor.index : 0
  const pages = [...(previewEntry ? [[previewEntry]] : []), status.narration, ...(history ?? [])]
  const entries = pages[index] ?? status.narration
  const isPreview = previewEntry !== undefined && index === 0
  const panels = isPreview ? preview?.panels : undefined
  const row = useRef<HTMLDivElement>(null)
  const ruler = useRef<HTMLDivElement>(null)
  const fit = useRef<ChapterBarFit | null>(null)
  // Measure only the intrinsic icon and value widths. Observing the stretched
  // pills themselves would prevent both panels from shrinking again.
  //
  // The same pass decides how many rows the bar takes (chapterBarRows.ts) and
  // writes it as `data-rows`, which editor.css lays out and reserves height
  // for. It reads the ruler rather than the row: the ruler has no height, so
  // the rows changing never re-triggers the observer that chose them. Both
  // the layout effect and the observer run before the frame is painted.
  const playerCount = status.chapterReadouts?.leading.length
  const enemyCount = trailing.length
  useLayoutEffect(() => {
    const node = row.current
    const width = ruler.current
    if (!node || !width || !playerCount) return
    const pills = Array.from(node.querySelectorAll<HTMLElement>('.escape-menu-vitals .escape-menu-readout'))
    const measure = () => {
      node.style.setProperty('--vital-count', String(panels
        ? Math.max(1, panels.leading.length, panels.trailing.length)
        : Math.max(playerCount, enemyCount)))
      const widths = pills.map(pill =>
        Array.from(pill.children).reduce((sum, child) => sum + child.getBoundingClientRect().width, 0),
      )
      node.style.setProperty('--vital-content-width', `${Math.max(0, ...widths)}px`)
      const available = width.getBoundingClientRect().width
      const vitals = width.firstElementChild?.getBoundingClientRect().width ?? 0
      const gap = parseFloat(getComputedStyle(node).columnGap) || 0
      const iconSize = pills[0]?.firstElementChild ? getComputedStyle(pills[0].firstElementChild).fontSize : ''
      fit.current = nextChapterBarFit(fit.current, `${available}|${gap}|${iconSize}`, chapterBarRowsFor(available, vitals, gap))
      node.dataset.rows = String(fit.current.rows)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(width)
    for (const pill of pills) {
      for (const child of pill.children) observer.observe(child)
    }
    return () => {
      observer.disconnect()
      delete node.dataset.rows
    }
  }, [playerCount, enemyCount, panels])
  const oldest = pages.length - 1
  const strip = usePillStripScroll(JSON.stringify(entries))
  useEffect(() => {
    const node = row.current
    if (!node || !history) return
    const wheel = createWheelNotchState()
    // Capture before the ordinary pill strip translates vertical wheel to horizontal.
    function browse(event: WheelEvent) {
      if (!(event.target instanceof Element) || !event.target.closest('.chapter-narration-well')) return
      if (event.ctrlKey || event.shiftKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return
      event.preventDefault()
      event.stopPropagation()
      const step = -resolveWheelEventUnits(event, wheel, event.timeStamp)
      if (!step) return
      setCursor(previous => {
        const current = previous.history === history && previous.previewEntry === previewEntry ? previous.index : 0
        return { history, previewEntry, index: Math.max(0, Math.min(oldest, current + step)) }
      })
    }
    node.addEventListener('wheel', browse, { capture: true, passive: false })
    return () => node.removeEventListener('wheel', browse, true)
  }, [history, previewEntry, oldest])
  useEffect(() => {
    const display = row.current?.querySelector('.chapter-bar-display')
    if (display) display.scrollLeft = 0
  }, [history, previewEntry, index])
  return (
    <div className="chapter-bar-row" ref={row}>
      <div className="escape-menu-vitals-ruler" ref={ruler} aria-hidden="true"><div /></div>
      <div className="chapter-tab-mode-shell chapter-narration-well">
        <div className={`chapter-bar-scroll-shell${strip.fadeClassName}`}>
          <div
            className={`chapter-bar-display${isPreview && preview?.mirrored ? ' escape-menu-mirrored' : ''}`}
            role="status"
            aria-live="polite"
            aria-label={`${status.title} narration`}
            ref={strip.ref}
            onScroll={strip.onScroll}
          >
            {entries.flatMap(narrationPills).map(({ line, detail }, index) => (
              <EscapeMenuNarrationPill key={`${index}:${line}`} line={line} detail={detail} isPreview={isPreview} />
            ))}
          </div>
        </div>
      </div>
      {panels ? (['leading', 'trailing'] as const).map(side => (
        <div key={side} className={`chapter-tab-mode-shell escape-menu-vitals is-exchange is-${side}`}
          role="group" aria-label={side === 'leading' ? 'Gained effects' : 'Dropped effects'}>
          {panels[side].map((line, i) => (
            <span className="tag-pill escape-menu-readout" key={i} aria-label={narrationOf(line)} data-tooltip={narrationOf(line)}>
              <NarrationSpans line={line} hidden />
            </span>
          ))}
        </div>
      )) : <>
        {chapterReadouts && <ReadoutGroup side="leading" entries={chapterReadouts.leading} label="Player" />}
        {chapterReadouts?.leading.length ? <ReadoutGroup side="trailing" entries={trailing} label="Enemy" /> : null}
      </>}
    </div>
  )
}

export function EscapeMenuChromeButton({ control }: { control: EscapeMenuChromeToggle }) {
  if (!control.onActivate) return null
  return (
    <button
      type="button"
      className={`chapter-toggle-button btn-icon${control.isActive ? ' is-active' : ''}`}
      aria-label={control.label}
      aria-pressed={control.isActive}
      data-tooltip={control.label}
      onClick={control.onActivate}
    >
      {control.icon ? <span className={control.icon} aria-hidden="true" /> : null}
    </button>
  )
}

/**
 * The pills a mode is accumulating, across the width the snapshot timeline
 * occupies for a note. Two groups reading inward from each end, because the
 * two things a run accumulates are different in kind and a single run of
 * pills would make them look like one list.
 *
 * The detail lives in the TOOLTIP rather than on the pill. A pill is an icon
 * and a name; what an item actually does is computed live from the same
 * declaration the resolver applies (model/modifiers.ts), so it is prose of
 * unpredictable length and would burst the strip.
 */
function EscapeMenuChromeStrip({ status }: { status: EscapeMenuModeChrome }) {
  const strip = status.strip
  if (!strip || (!strip.leading.length && !strip.center?.length && !strip.trailing.length)) return null

  const group = (pills: EscapeMenuChromePill[], className: string) => (
    <div className={className}>
      {pills.map((pill) => {
        // The line-number toggle's own box, not a tag pill: these sit in the
        // timeline's lane, which is a mirror of the scrollbar and has no room
        // for a pill's height. Reusing the button geometry keeps the lane at
        // the height every margin around it was set against, and keeps one
        // visual language in the chrome instead of two.
        const boxClassName = strip.label
          ? 'ui-btn escape-menu-chrome-pill'
          : `ui-btn btn-icon chapter-toggle-button escape-menu-chrome-pill${pill.isActive ? ' is-active' : ''}`
        const label = pill.value === undefined ? pill.label : `${pill.label} · ${pill.value}`
        const tooltip = tooltipOf(label, pill.detail)
        // A real BUTTON only where there is something to press. A span that
        // listens for clicks is a button that keyboards and screen readers
        // cannot reach, and most pills here genuinely are readouts.
        if (!pill.onActivate) {
          return (
            <span key={pill.key} className={boxClassName} data-tooltip={tooltip} aria-label={label} role="listitem">
              <span className={pill.icon} aria-hidden="true" />{pill.value}
            </span>
          )
        }
        return (
          <button
            key={pill.key}
            type="button"
            className={boxClassName}
            data-tooltip={tooltip}
            aria-label={pill.label}
            aria-pressed={pill.isActive === true}
            role="listitem"
            // Nothing is behind these but an empty editor, and a right press
            // here does nothing -- declared rather than left undecided, per
            // packages/interaction/pressTracking.ts.
            data-secondary-press="none"
            onClick={pill.onActivate}
          >
            <span className={pill.icon} aria-hidden="true" />
          </button>
        )
      })}
    </div>
  )

  return (
    <div className={`escape-menu-chrome-strip${strip.label ? ' is-comparison' : ''}`} role="list" aria-label={strip.label ?? `${status.title} holdings`}>
      {group(strip.leading, 'escape-menu-chrome-strip-group is-leading')}
      {group(strip.center ?? [], 'escape-menu-chrome-strip-group is-center')}
      {group(strip.trailing, 'escape-menu-chrome-strip-group is-trailing')}
    </div>
  )
}

/**
 * One meter: a bare icon label and the row's small bordered box, in that
 * order at the head of the row and reversed at its foot, so both icons face
 * outward and the two values sit nearest the strip they pay for.
 *
 * The label is the strip pill's own box with no glyph of its own to press --
 * the row already has exactly one vocabulary for "a small square carrying an
 * icon", and a second would read as a control of a different kind.
 */
function EscapeMenuChromeMeterBox({ meter, side }: { meter: EscapeMenuChromeMeter; side: 'leading' | 'trailing' }) {
  const tooltip = tooltipOf(meter.label, [meter.value])
  const icon = (
    <span
      className="ui-btn btn-icon chapter-toggle-button escape-menu-chrome-pill escape-menu-meter-icon"
      data-tooltip={tooltip}
      aria-hidden="true"
    >
      <span className={meter.icon} aria-hidden="true" />
    </span>
  )
  const value = (
    <div className="wordcount-panel escape-menu-meter-value" data-tooltip={tooltip} aria-label={`${meter.label}: ${meter.value}`}>
      <span>{meter.value}</span>
    </div>
  )
  return side === 'leading' ? <>{icon}{value}</> : <>{value}{icon}</>
}

export function EscapeMenuChromeStatsRow({ status }: { status: EscapeMenuModeChrome }) {
  return (
    <>
      {status.toggle?.onActivate && <EscapeMenuChromeButton control={status.toggle} />}
      {status.meters?.leading ? <EscapeMenuChromeMeterBox meter={status.meters.leading} side="leading" /> : null}
      <div className="timeline-panel">
        <EscapeMenuChromeStrip status={status} />
      </div>
      {status.meters?.trailing ? <EscapeMenuChromeMeterBox meter={status.meters.trailing} side="trailing" /> : null}
      {status.action?.onActivate && <EscapeMenuChromeButton control={status.action} />}
    </>
  )
}

/**
 * The scrollbar rail, divided one track per gauge.
 *
 * Each track carries its icon at the foot INSIDE it, and fills upward from
 * the bottom, so the icon reads as the thing being measured and the bar as
 * how far along it is. The fill passes behind the icon rather than stopping
 * short of it: the icon is what the track is for, so it stays legible at
 * every value instead of the track owing it a reserved strip it only needs
 * when full. Styled as a scroll thumb rather than as a progress bar of its
 * own -- it is standing in the scrollbar's place, and a second visual
 * language in that column would read as a second control.
 *
 * A gauge with NO ratio draws its track and its icon and no fill: the
 * quantity is named and its curve is not written yet. See the contract.
 *
 * A gauge WITH an action is a real `<button>` and one without is a `<div>`,
 * the same rule the strip's pills follow. The `progressbar` role moves down
 * onto the TRACK when that happens rather than sitting on the button: a
 * button that is also a progressbar is neither to assistive tech, and the
 * track is the thing that is actually a bar.
 */
export function EscapeMenuChromeGauges({ status }: { status: EscapeMenuModeChrome }) {
  const gauges = status.gauges
  if (!gauges || gauges.length === 0) return null
  return (
    <div className="escape-menu-chrome-gauges">
      {gauges.map((gauge) => {
        const filled = gauge.ratio === undefined ? null : Math.max(0, Math.min(1, gauge.ratio))
        const action = gauge.action
        const bar = (
            <div
              className="thockdown-scroll-track escape-menu-chrome-gauge-track"
              // The bar's floor is raised by whatever sits under it. Declared
              // here rather than as a second class, so the count's presence
              // and the floor it creates cannot disagree.
              data-has-count={gauge.count === undefined ? undefined : 'true'}
              role="progressbar"
              aria-label={gauge.label}
              aria-valuemin={0}
              aria-valuemax={100}
              // Absent rather than zero, so assistive tech reads it as
              // indeterminate instead of as "none of it".
              aria-valuenow={filled === null ? undefined : Math.round(filled * 100)}
            >
              {filled === null ? null : (
                <div
                  className="thockdown-scroll-thumb escape-menu-chrome-gauge-fill"
                  // FULL is marked rather than inferred: CSS cannot compare a
                  // custom property against 1, and the strain animation needs
                  // to know. An attribute rather than a class for the reason
                  // packages/interaction/pressTracking.ts gives -- React rewrites className
                  // on re-render, and this element is re-rendered on every
                  // choice the player makes.
                  data-full={filled >= 1 ? 'true' : undefined}
                  // The RATIO, not a height: the bar's floor sits above the
                  // icon, so how tall it should be is a fraction of what is
                  // left over -- an arithmetic the stylesheet owns, because
                  // it owns the icon's size and the gap.
                  style={{ ['--gauge-ratio' as string]: filled }}
                />
              )}
              {/* The FA class carries its own WIDTH (1.25em). On a
                  positioned element that width beats `right: 0` and `left`
                  beats `right`, so the icon pinned to the track's left edge
                  instead of centring -- `text-align` then centred it inside
                  its own 1.25em box, which was the wrong box. The positioned
                  element and the glyph are separate now: this one owns the
                  placement, the inner one owns nothing but the glyph. */}
              <span className="escape-menu-chrome-gauge-icon" aria-hidden="true">
                <span className={gauge.icon} aria-hidden="true" />
              </span>
              {/* Under the icon, at the very foot: what has been SPENT of
                  what this gauge measures, where the bar above is progress
                  toward the next one. Clamped to two digits -- this column is
                  a scrollbar's width, and the true figure is in the tooltip
                  the whole gauge already carries. */}
              {gauge.count === undefined ? null : (
                <span className="escape-menu-chrome-gauge-count" aria-hidden="true">
                  {Math.min(99, Math.max(0, Math.floor(gauge.count)))}
                </span>
              )}
            </div>
        )
        const tooltip = tooltipOf(action ? action.label : gauge.label, gauge.detail)
        if (!action) {
          return (
            <div key={gauge.key} className="escape-menu-chrome-gauge" data-tooltip={tooltip}>
              {bar}
            </div>
          )
        }
        return (
          <button
            key={gauge.key}
            type="button"
            className="escape-menu-chrome-gauge"
            data-tooltip={tooltip}
            // The VERB, not the noun the bar measures: this is what the press
            // does. See EscapeMenuChromeGaugeAction.
            aria-label={action.label}
            // Nothing is behind these but an empty editor, and a right press
            // here does nothing -- declared rather than left undecided, per
            // packages/interaction/pressTracking.ts.
            data-secondary-press="none"
            onClick={() => {
              // TAB: a screen brought up from OUTSIDE the ring.
              //
              // The one place in this feature where the sound says HOW
              // something happened rather than what. Every other menu sound
              // is a key the reader effectively pressed on the dial; this
              // one is a screen arriving because they pressed something on
              // the chrome instead, and Tab is the key that means "somewhere
              // else now has the keyboard".
              //
              // Played HERE rather than announced by the stage that opens:
              // the gauge press is what knows this arrival came from outside,
              // and a mode would otherwise have to carry a flag saying how
              // its own screen was reached -- a fact about the gesture stored
              // on the destination.
              void typingSoundManager.playRandomClick(TAB_KEY_VOICE)
              action.onActivate()
            }}
          >
            {bar}
          </button>
        )
      })}
    </div>
  )
}
