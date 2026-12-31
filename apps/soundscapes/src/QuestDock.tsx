/**
 * THOCKQUEST'S DOCK: the dashboard's dock (packages/visualizer/soundkeeper/
 * Dashboard.tsx) with the game's controls in its places. Every piece stands
 * where dockGrid.ts puts it and wears the dashboard's own classes, and the
 * same folds replace the same cells, and one of its own (`leadLower`);
 * dockLayout.test.ts holds the two docks to the same boxes. A place the game
 * does not use yet holds a `FreePlace`, so what is still available can be
 * seen. Three places differ from the dashboard's: row 1 has two buttons
 * between its bars, play is as wide as previous, play and next together, and
 * it has no presets behind it.
 *
 *   bar  what the choice would do
 *   1    the FAME bar, the button to where fame is spent, the one to where
 *        stat points are spent, the STAT POINT bar; a button is dimmed while
 *        it has nothing to spend
 *   2-3  GOLD (opens the items it buys), the choice being weighed over where
 *        the run is (a tap returns to the choices), MOTES (opens the traits)
 *   4    ARMOR, HEALTH, TIER. Armor's fold is free; tier's puts the build,
 *        the species and the class in health's place
 *   5-6  CHOOSE (drag away from it to step through the choices, back towards
 *        it to return; a tap takes the one shown), a free place over the STATS
 *        toggle, CONFIRM (it shows the choice it takes; a hold plays on until
 *        it is let go or its limit is reached), a free place over the auto
 *        play LIMIT toggle, help
 */
import { type CSSProperties, type PointerEvent, type ReactNode, useRef, useState } from 'react'
import { CompactScrollbarSlider } from '@thockdown/interaction/CompactScrollbarSlider'
import { HOLD_GRACE_TOUCH_PX } from '@thockdown/interaction/holdTiming'
import { beginStepDrag, type StepDrag, stepDragTo } from '@thockdown/interaction/stepDrag'
import { TapHoldButton } from '@thockdown/interaction/TapHoldButton'
import { DOCK, DOCK_FOLD_SLOTS, foldChoice, TOP_PAIR, widePlay } from '@thockdown/visualizer/soundkeeper/dockGrid'
import { CHIP, ChoiceChip, DockBar, type DockChoice, DockTitle } from '@thockdown/visualizer/soundkeeper/dockPieces'
import { AUTO_ADVANCE_LABELS, AUTO_ADVANCE_SCOPES, type AutoAdvanceScope } from '@thockdown/adventure/model/autoAdvance'
import { STAT_ICONS, STAT_KEYS, STAT_LABELS } from '@thockdown/adventure/model/stats'
import type { EscapeMenuCell, EscapeMenuModeChrome } from '@thockdown/interaction/escapeMenu/escapeMenuContract'
import { NarrationSpans } from '@thockdown/interaction/escapeMenu/NarrationSpans'
import { DETAIL_SEPARATOR, narrationPills } from '@thockdown/interaction/escapeMenu/narrationMarkup'

export type QuestPage = 'adventure' | 'items' | 'traits' | 'character' | 'progress' | 'help'

/** The row of chips under play, as the dashboard's DockFolds. */
export type QuestFold = 'none' | 'stats' | 'limits'

const LIMIT_ICONS: Readonly<Record<AutoAdvanceScope, string>> = {
  nothing: 'tq-icon tq-controls-stop',
  round: 'tq-icon tq-combat-round',
  combat: 'tq-icon tq-combat-versus',
  stage: 'tq-icon tq-journey-press-on',
  level: 'tq-icon tq-journey-tier',
}

/** The three things a character is, in the order creation asks them. */
const VECTORS = [
  { key: 'build', label: 'Build' },
  { key: 'species', label: 'Species' },
  { key: 'class', label: 'Class' },
] as const

/**
 * THE CHOICES UNDER ONE FINGER: a drag away from the button steps through
 * them from the one being weighed, a drag back returns (stepDrag.ts), and
 * lifting leaves the one shown. A tap takes it. A press that wandered
 * further than a tap does without reaching the first step does nothing.
 */
function ChooseButton({ index, count, label, onChoose, onTake }: {
  index: number
  count: number
  label: string
  onChoose: (index: number) => void
  onTake: () => void
}) {
  const pressRef = useRef<{ pointerId: number; x: number; y: number; drag: StepDrag } | null>(null)
  const swallowRef = useRef(false)
  const [dragging, setDragging] = useState(false)
  const follow = (event: PointerEvent<HTMLButtonElement>) => {
    const press = pressRef.current
    if (!press || press.pointerId !== event.pointerId) return
    const distance = Math.hypot(event.clientX - press.x, event.clientY - press.y)
    if (distance > HOLD_GRACE_TOUCH_PX) swallowRef.current = true
    const next = stepDragTo(press.drag, distance, count)
    if (next === press.drag) return
    if (!press.drag.started) setDragging(true)
    if (!press.drag.started || next.index !== press.drag.index) onChoose(next.index)
    press.drag = next
  }
  const end = () => {
    pressRef.current = null
    setDragging(false)
  }
  return (
    <button
      type="button"
      className={`${CHIP} soundkeeper-dock-full${dragging ? ' is-active' : ''}`}
      style={DOCK.leadCorner}
      aria-label={label}
      disabled={count === 0}
      data-touch-handle=""
      onPointerDown={(event) => {
        swallowRef.current = false
        if (event.button !== 0) return
        event.currentTarget.setPointerCapture(event.pointerId)
        pressRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, drag: beginStepDrag(index) }
      }}
      onPointerMove={follow}
      onPointerUp={(event) => { follow(event); end() }}
      onPointerCancel={end}
      onClick={() => {
        if (swallowRef.current) {
          swallowRef.current = false
          return
        }
        onTake()
      }}
    >
      <span className="tq-icon tq-controls-choose" aria-hidden="true" />
    </button>
  )
}

/** A place of the dock with no control yet: the app's sign for a reserved position, inert. */
function FreePlace({ style, full = false }: { style?: CSSProperties; full?: boolean }) {
  return (
    <button type="button" className={`${CHIP} is-dimmed${full ? ' soundkeeper-dock-full' : ''}`} style={style} aria-label="Free" disabled>
      <span className="tq-icon tq-journey-locked" aria-hidden="true" />
    </button>
  )
}

/** An icon and its figure, side by side in a chip or one over the other in a full button. */
function Figure({ icon, value, stacked = false }: { icon: string; value: string | undefined; stacked?: boolean }) {
  return (
    <span className={`quest-dock-figure${stacked ? ' is-stacked' : ''}`} aria-hidden="true">
      <span className={icon} />
      {value === undefined ? null : <span>{value}</span>}
    </span>
  )
}

export function QuestDock({ status, current, page, onPage, fold, onFold, index, count, onChoose, onConfirm, auto, limit, onLimit, health }: {
  status: EscapeMenuModeChrome
  /** The choice being weighed. */
  current: EscapeMenuCell | undefined
  page: QuestPage
  onPage: (page: QuestPage) => void
  fold: QuestFold
  onFold: (fold: QuestFold) => void
  /** The weighed choice's place among `count`, and weighing another. */
  index: number
  count: number
  onChoose: (index: number) => void
  /** Takes the choice being weighed, or returns to the choices from another page. */
  onConfirm: () => void
  /** Auto play: whether it runs, and what a hold of play does. */
  auto: { running: boolean; onHold: () => void }
  limit: AutoAdvanceScope
  onLimit: (limit: AutoAdvanceScope) => void
  /** Null before there is a run. */
  health: { value: number; max: number } | null
}) {
  const [middle, setMiddle] = useState<'health' | 'free' | 'vectors'>('health')
  const toggleMiddle = (next: 'free' | 'vectors') => setMiddle((shown) => (shown === next ? 'health' : next))
  const toggleFold = (next: 'stats' | 'limits') => onFold(fold === next ? 'none' : next)
  const togglePage = (next: QuestPage) => onPage(page === next ? 'adventure' : next)
  const readout = (key: string) => status.readouts.find((entry) => entry.key === key)

  const bar = (key: 'fame' | 'statPoint', trackLabel: string, style: CSSProperties) => {
    const gauge = status.gauges?.find((entry) => entry.key === key)
    return (
      <div className="soundkeeper-dock-slider" style={style}>
        <CompactScrollbarSlider
          id={`quest-dock-${key}`}
          value={(gauge?.ratio ?? 0) * 100}
          min={0}
          max={100}
          step={1}
          trackLabel={gauge?.count ? `${trackLabel} ${gauge.count}` : trackLabel}
          ariaLabel={gauge?.label ?? trackLabel}
          formatValue={() => gauge?.detail?.[0] ?? ''}
          readOnly
          onCommit={() => {}}
        />
      </div>
    )
  }
  const spend = (key: 'fame' | 'statPoint', icon: string, label: string, style: CSSProperties) => {
    const gauge = status.gauges?.find((entry) => entry.key === key)
    return (
      <button
        type="button"
        className={`${CHIP}${gauge?.count ? '' : ' is-dimmed'}`}
        style={style}
        aria-label={gauge?.count ? `${gauge.action?.label ?? label}: ${gauge.count} to spend` : gauge?.action?.label ?? label}
        disabled={!gauge?.action}
        onClick={() => {
          onPage('adventure')
          gauge?.action?.onActivate()
        }}
      >
        <span className={icon} aria-hidden="true" />
      </button>
    )
  }
  const purse = (side: 'leading' | 'trailing', icon: string, opens: 'items' | 'traits', style: CSSProperties) => {
    const meter = status.meters?.[side]
    return (
      <button
        type="button"
        className={`${CHIP} soundkeeper-dock-full${page === opens ? ' is-active' : ''}`}
        style={style}
        aria-pressed={page === opens}
        aria-label={`${meter ? `${meter.label}: ${meter.value}. ` : ''}Show the ${opens}`}
        onClick={() => togglePage(opens)}
      >
        <Figure icon={meter?.icon ?? icon} value={meter?.value} stacked />
      </button>
    )
  }
  const chipFold = (opens: 'free' | 'vectors', key: 'armor' | 'tier', icon: string, label: string, style: CSSProperties) => {
    const entry = readout(key)
    return (
      <button
        type="button"
        className={`${CHIP}${middle === opens ? ' is-active' : ''}`}
        style={style}
        aria-pressed={middle === opens}
        aria-label={entry ? `${entry.label}: ${entry.value}` : label}
        onClick={() => toggleMiddle(opens)}
      >
        <Figure icon={entry?.icon ?? icon} value={entry?.value} />
      </button>
    )
  }
  const bottomToggle = (opens: 'stats' | 'limits', label: string, face: ReactNode, style: CSSProperties) => (
    <button
      type="button"
      className={`${CHIP}${fold === opens ? ' is-active' : ''}`}
      style={style}
      aria-pressed={fold === opens}
      aria-label={label}
      onClick={() => toggleFold(opens)}
    >
      {face}
    </button>
  )

  const stats: DockChoice[] = STAT_KEYS.map((key) => {
    const value = readout(key)?.value
    return {
      id: key,
      label: value === undefined ? STAT_LABELS[key] : `${STAT_LABELS[key]}: ${value}`,
      active: false,
      face: <Figure icon={STAT_ICONS[key]} value={value} stacked />,
      onPick: () => onPage('character'),
    }
  })
  const limits: DockChoice[] = AUTO_ADVANCE_SCOPES.map((scope) => ({
    id: scope,
    label: `Auto play: ${AUTO_ADVANCE_LABELS[scope]}`,
    active: limit === scope,
    face: <span className={LIMIT_ICONS[scope]} aria-hidden="true" />,
    onPick: () => onLimit(scope),
  }))
  const openChoices = fold === 'stats' ? stats : fold === 'limits' ? limits : []
  const openToggle = fold === 'stats' ? 'leadLower' : 'trailLower'

  // The choice in one line: its words, or its pills where it is glyphs alone.
  const detail = current?.detail
  const glance = detail?.lines.length || !detail?.preview ? detail?.lines ?? [] : narrationPills(detail.preview.entry).map(({ line }) => line)

  return (<>
    <DockBar>
      <div className="options-curve-cell options-curve-display soundkeeper-dock-line">
        <span>
          {glance.map((line, at) => (
            <span key={at}>{at > 0 ? DETAIL_SEPARATOR : null}<NarrationSpans line={line} /></span>
          ))}
        </span>
      </div>
    </DockBar>
    <div className="soundkeeper-dashboard-dock quest-dock" role="group" aria-label="ThockQuest">
      {bar('fame', 'fame', TOP_PAIR.leadSlider)}
      {spend('fame', 'tq-icon tq-journey-fame', 'Fame', TOP_PAIR.leadTop)}
      {spend('statPoint', 'tq-icon tq-controls-stat-point', 'Stat points', TOP_PAIR.trailTop)}
      {bar('statPoint', 'stats', TOP_PAIR.trailSlider)}

      {purse('leading', 'tq-icon tq-journey-gold', 'items', DOCK.leadFull)}
      <DockTitle
        title={current?.label ?? status.title}
        detail={[status.identity, current ? `${index + 1}/${count}` : ''].filter(Boolean).join('  ')}
        style={DOCK.title}
        onTap={() => onPage('adventure')}
      />
      {purse('trailing', 'tq-icon tq-journey-motes', 'traits', DOCK.trailFull)}

      {chipFold('free', 'armor', 'tq-icon tq-combat-armor', 'Armor', DOCK.leadChip)}
      {middle === 'health' ? (
        <div className="soundkeeper-dock-slider" style={DOCK.middle}>
          <CompactScrollbarSlider
            id="quest-dock-health"
            value={health?.value ?? 0}
            min={0}
            max={Math.max(1, health?.max ?? 1)}
            step={1}
            trackLabel={health ? `${health.value} / ${health.max}` : ''}
            ariaLabel="Health"
            readOnly
            onCommit={() => {}}
          />
        </div>
      ) : middle === 'free' ? <FreePlace style={DOCK.middle} /> : (
        <div className="soundkeeper-dock-sort" style={DOCK.middle} role="group" aria-label="Character">
          {VECTORS.map(({ key, label }) => {
            const plate = readout(key)
            return (
              <ChoiceChip
                key={key}
                choice={{
                  id: key,
                  label: plate ? `${label}: ${plate.label}` : `${label}: not chosen yet`,
                  active: false,
                  face: <span className={plate?.icon ?? 'tq-icon tq-controls-help'} aria-hidden="true" />,
                  onPick: () => onPage('character'),
                }}
              />
            )
          })}
        </div>
      )}
      {chipFold('vectors', 'tier', 'tq-icon tq-journey-tier', 'Tier', DOCK.trailChip)}

      <ChooseButton
        index={index}
        count={count}
        label={page === 'adventure' ? `Choose: drag away to step through the choices, tap to take ${current?.label ?? 'one'}` : 'Choose: drag away to step through the choices, tap to return to them'}
        onChoose={onChoose}
        onTake={onConfirm}
      />
      <FreePlace style={DOCK.leadUpper} />
      {fold === 'limits' ? null : bottomToggle('stats', 'Stats', <span className="tq-icon tq-controls-character" aria-hidden="true" />, DOCK.leadLower)}
      <TapHoldButton
        hold="confirm"
        className="soundkeeper-dock-transport"
        style={widePlay(fold !== 'none')}
        active={auto.running}
        label={page === 'adventure' ? `Confirm choice: ${current?.label ?? ''}. Hold to play on` : 'Return to the choices'}
        onTap={onConfirm}
        onHold={auto.onHold}
      >
        <span className={page === 'adventure' ? current?.icon ?? 'tq-icon tq-controls-auto-play' : 'tq-icon tq-journey-adventure'} aria-hidden="true" />
      </TapHoldButton>
      <FreePlace style={DOCK.trailUpper} />
      {fold === 'stats' ? null : bottomToggle('limits', `Auto play limit: ${AUTO_ADVANCE_LABELS[limit]}`, <span className={LIMIT_ICONS[limit]} aria-hidden="true" />, DOCK.trailLower)}
      {fold !== 'none' ? Array.from({ length: DOCK_FOLD_SLOTS }, (_, slot) => {
        const choice = openChoices[slot]
        const style = foldChoice(openToggle, slot)
        return choice ? <ChoiceChip key={choice.id} choice={choice} style={style} /> : <FreePlace key={`free-${slot}`} style={style} />
      }) : null}
      <button
        type="button"
        className={`${CHIP} soundkeeper-dock-info${page === 'help' ? ' is-active' : ''}`}
        style={DOCK.trailCorner}
        aria-pressed={page === 'help'}
        aria-label={page === 'help' ? 'Close help' : 'Help'}
        onClick={() => togglePage('help')}
      >
        <span className="tq-icon tq-controls-help" aria-hidden="true" />
      </button>
    </div>
  </>)
}
