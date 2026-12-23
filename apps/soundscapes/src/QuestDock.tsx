/**
 * THOCKQUEST'S DOCK: the dashboard's dock (packages/visualizer/soundkeeper/
 * Dashboard.tsx) with the game's controls in its places. Every piece stands
 * where dockGrid.ts puts it and wears the dashboard's own classes, and the
 * same three folds replace the same cells; dockLayout.test.ts holds every
 * state of the two docks to the same boxes. A place the game does not use
 * yet holds a `FreePlace`, so what is still available can be seen.
 *
 *   1    the FAME bar, the button to where fame is spent, the one to where
 *        stat points are spent, the STAT POINT bar; a button is dimmed while
 *        it has nothing to spend
 *   2-3  GOLD (opens the items it buys), the choice being weighed over where
 *        the run is (a tap returns to the choices), MOTES (opens the traits)
 *   4    ARMOR, HEALTH, TIER. Armor's fold is free; tier's puts the build,
 *        the species and the class in health's place
 *   5    what the choice would do
 *   6-7  AUTO PLAY (a hold plays on until it is let go or its limit is
 *        reached), a free place over the STATS toggle, previous, CONFIRM (it
 *        shows the choice it takes; its hold opens six free places), next, a
 *        free place over the auto play LIMIT toggle, help
 */
import { type CSSProperties, type ReactNode, useState } from 'react'
import { CompactScrollbarSlider } from '@thockdown/interaction/CompactScrollbarSlider'
import { TapHoldButton } from '@thockdown/interaction/TapHoldButton'
import { DOCK, DOCK_FOLD_SLOTS, foldChoice, holdChoice, stepsAndPlay } from '@thockdown/visualizer/soundkeeper/dockGrid'
import { CHIP, ChoiceChip, type DockChoice, DockHoldRow, DockTitle } from '@thockdown/visualizer/soundkeeper/dockPieces'
import { AUTO_ADVANCE_LABELS, AUTO_ADVANCE_SCOPES, type AutoAdvanceScope } from '@thockdown/adventure/model/autoAdvance'
import { STAT_ICONS, STAT_KEYS, STAT_LABELS } from '@thockdown/adventure/model/stats'
import type { EscapeMenuCell, EscapeMenuModeChrome } from '@thockdown/interaction/escapeMenu/escapeMenuContract'
import { NarrationSpans } from '@thockdown/interaction/escapeMenu/NarrationSpans'
import { DETAIL_SEPARATOR } from '@thockdown/interaction/escapeMenu/narrationMarkup'

export type QuestPage = 'adventure' | 'items' | 'traits' | 'character' | 'progress' | 'help'

/** What the dock's bottom rows hold (the dashboard's DockFolds): a row of chips under play, or six full buttons in place of both rows. */
export type QuestFold = 'none' | 'stats' | 'limits' | 'held'

const LIMIT_ICONS: Readonly<Record<AutoAdvanceScope, string>> = {
  nothing: 'fa-hand',
  round: 'fa-rotate',
  combat: 'fa-khanda',
  stage: 'fa-door-open',
  level: 'fa-flag-checkered',
}

/** The three things a character is, in the order creation asks them. */
const VECTORS = [
  { key: 'build', label: 'Build' },
  { key: 'species', label: 'Species' },
  { key: 'class', label: 'Class' },
] as const

/** A place of the dock with no control yet: the app's sign for a reserved position, inert. */
function FreePlace({ style, full = false }: { style?: CSSProperties; full?: boolean }) {
  return (
    <button type="button" className={`${CHIP} is-dimmed${full ? ' soundkeeper-dock-full' : ''}`} style={style} aria-label="Free" disabled>
      <span className="fa-solid fa-ban" aria-hidden="true" />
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

export function QuestDock({ status, current, position, page, onPage, fold, onFold, onStep, onConfirm, auto, limit, onLimit, health }: {
  status: EscapeMenuModeChrome
  /** The choice being weighed, and its place among the choices ("2/6"). */
  current: EscapeMenuCell | undefined
  position: string
  page: QuestPage
  onPage: (page: QuestPage) => void
  fold: QuestFold
  onFold: (fold: QuestFold) => void
  onStep: (direction: -1 | 1) => void
  onConfirm: () => void
  /** Auto play: whether its limit lets it start here, whether it runs, and what a hold does. */
  auto: { ready: boolean; running: boolean; onHold: () => void }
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
  const steps = stepsAndPlay(fold === 'stats' || fold === 'limits')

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
        <span className={`fa-solid ${icon}`} aria-hidden="true" />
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
        <Figure icon={meter?.icon ?? `fa-solid ${icon}`} value={meter?.value} stacked />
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
        <Figure icon={entry?.icon ?? `fa-solid ${icon}`} value={entry?.value} />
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
    face: <span className={`fa-solid ${LIMIT_ICONS[scope]}`} aria-hidden="true" />,
    onPick: () => onLimit(scope),
  }))
  const openChoices = fold === 'stats' ? stats : fold === 'limits' ? limits : []
  const openToggle = fold === 'stats' ? 'leadLower' : 'trailLower'

  return (
    <div className="soundkeeper-dashboard-dock quest-dock" role="group" aria-label="ThockQuest">
      {bar('fame', 'fame', DOCK.leadSlider)}
      {spend('fame', 'fa-crown', 'Fame', DOCK.leadTop)}
      {spend('statPoint', 'fa-star', 'Stat points', DOCK.trailTop)}
      {bar('statPoint', 'stats', DOCK.trailSlider)}

      {purse('leading', 'fa-coins', 'items', DOCK.leadFull)}
      <DockTitle
        title={current?.label ?? status.title}
        detail={[status.identity, position].filter(Boolean).join('  ')}
        style={DOCK.title}
        onTap={() => onPage('adventure')}
      />
      {purse('trailing', 'fa-book', 'traits', DOCK.trailFull)}

      {chipFold('free', 'armor', 'fa-shield-halved', 'Armor', DOCK.leadChip)}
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
                  face: <span className={plate?.icon ?? 'fa-solid fa-question'} aria-hidden="true" />,
                  onPick: () => onPage('character'),
                }}
              />
            )
          })}
        </div>
      )}
      {chipFold('vectors', 'tier', 'fa-arrow-up-right-dots', 'Tier', DOCK.trailChip)}

      <div className="options-curve-cell options-curve-display soundkeeper-dock-sources" style={DOCK.line}>
        <span>
          {current?.detail?.lines.map((line, index) => (
            <span key={index}>{index > 0 ? DETAIL_SEPARATOR : null}<NarrationSpans line={line} /></span>
          ))}
        </span>
      </div>

      {fold === 'held' ? (
        <DockHoldRow label="Free places" onClose={() => onFold('none')}>
          {Array.from({ length: DOCK_FOLD_SLOTS }, (_, index) => <FreePlace key={index} style={holdChoice(index)} full />)}
        </DockHoldRow>
      ) : (<>
        <TapHoldButton
          hold="confirm"
          className="soundkeeper-dock-full"
          style={DOCK.leadCorner}
          active={auto.running}
          dimmed={!auto.ready}
          label={`Auto play, ${AUTO_ADVANCE_LABELS[limit]}: hold to play on, tap to choose how far`}
          onTap={() => toggleFold('limits')}
          onHold={auto.onHold}
        >
          <span className="fa-solid fa-forward" aria-hidden="true" />
        </TapHoldButton>
        <FreePlace style={DOCK.leadUpper} />
        {fold === 'limits' ? null : bottomToggle('stats', 'Stats', <span className="fa-solid fa-chart-simple" aria-hidden="true" />, DOCK.leadLower)}
        <button type="button" className={CHIP} style={steps.previous} aria-label="Previous choice" disabled={!current} onClick={() => onStep(-1)}>
          <span className="fa-solid fa-backward-step" aria-hidden="true" />
        </button>
        <TapHoldButton
          hold="confirm"
          className="soundkeeper-dock-transport"
          style={steps.play}
          active={false}
          label={page === 'adventure' ? `Confirm choice: ${current?.label ?? ''}` : 'Return to the choices'}
          onTap={onConfirm}
          onHold={() => onFold('held')}
        >
          <span className={page === 'adventure' ? current?.icon ?? 'fa-solid fa-play' : 'fa-solid fa-dice-d20'} aria-hidden="true" />
        </TapHoldButton>
        <button type="button" className={CHIP} style={steps.next} aria-label="Next choice" disabled={!current} onClick={() => onStep(1)}>
          <span className="fa-solid fa-forward-step" aria-hidden="true" />
        </button>
        <FreePlace style={DOCK.trailUpper} />
        {fold === 'stats' ? null : bottomToggle('limits', `Auto play limit: ${AUTO_ADVANCE_LABELS[limit]}`, <span className={`fa-solid ${LIMIT_ICONS[limit]}`} aria-hidden="true" />, DOCK.trailLower)}
        {fold === 'stats' || fold === 'limits' ? Array.from({ length: DOCK_FOLD_SLOTS }, (_, index) => {
          const choice = openChoices[index]
          const style = foldChoice(openToggle, index)
          return choice ? <ChoiceChip key={choice.id} choice={choice} style={style} /> : <FreePlace key={`free-${index}`} style={style} />
        }) : null}
        <button
          type="button"
          className={`${CHIP} soundkeeper-dock-info${page === 'help' ? ' is-active' : ''}`}
          style={DOCK.trailCorner}
          aria-pressed={page === 'help'}
          aria-label={page === 'help' ? 'Close help' : 'Help'}
          onClick={() => togglePage('help')}
        >
          <span className="fa-solid fa-circle-info" aria-hidden="true" />
        </button>
      </>)}
    </div>
  )
}
