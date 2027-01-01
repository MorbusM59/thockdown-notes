/**
 * THOCKQUEST ON THE PHONE, in the Soundkeeper's own frame: the tab selector,
 * the page, the scrollbar (the level's progress, QuestTrack.tsx) and the dock
 * (QuestDock.tsx). The game itself is the desktop's, unchanged
 * (packages/adventure, reached through useAdventureEscapeMenu.ts): this
 * file draws the mode the desktop's ring draws.
 */
import { type MutableRefObject, type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { OptionsFixedSection } from '@thockdown/interaction/OptionsFixedSection'
import { SidebarFrame } from '@thockdown/interaction/SidebarFrame'
import { installTouchScroll } from '@thockdown/interaction/touchScroll'
import { THOCKQUEST } from '@thockdown/adventure/content'
import { levelTrack } from '@thockdown/adventure/levelTrack'
import { activeGame, profileOf, withTuning, type GameSave } from '@thockdown/adventure/model/gameState'
import { sanitizeGameSave } from '@thockdown/adventure/save'
import { useAdventureEscapeMenu } from '@thockdown/adventure/useAdventureEscapeMenu'
import type { EscapeMenuMode } from '@thockdown/interaction/escapeMenu/escapeMenuContract'
import { narrationPills, narrationText, parseNarration } from '@thockdown/interaction/escapeMenu/narrationMarkup'
import { NarrationSpans } from '@thockdown/interaction/escapeMenu/NarrationSpans'
import { CHIP } from '@thockdown/visualizer/soundkeeper/dockPieces'
import { DividerEntry } from './DividerEntry'
import { QuestDock, type QuestFold, type QuestPage } from './QuestDock'
import { QuestTrack } from './QuestTrack'
import './mobileQuest.css'

const SAVE_KEY = 'thockdown:mobile-thockquest'

const TABS: readonly { page: QuestPage; label: string; icon: string }[] = [
  { page: 'adventure', label: 'Adventure', icon: 'tq-icon tq-journey-adventure' },
  { page: 'items', label: 'Items', icon: 'tq-icon tq-journey-items' },
  { page: 'traits', label: 'Traits', icon: 'tq-icon tq-journey-traits' },
  { page: 'character', label: 'Character', icon: 'tq-icon tq-controls-character' },
  { page: 'progress', label: 'Progress', icon: 'tq-icon tq-controls-progress' },
]

/** The dock's icon for each gauge. */
const GAUGE_ICONS: Readonly<Record<string, string>> = { fame: 'tq-icon tq-journey-fame', statPoint: 'tq-icon tq-controls-stat-point' }

const HELP: readonly (readonly [icon: string, title: string, lines: readonly string[]])[] = [
  ['tq-icon tq-controls-choose', 'Choose', ['**Drag away:** Steps through the choices. Drag back towards the button to return, all the way to the first.', '**Tap:** Takes the choice shown.']],
  ['tq-icon tq-controls-auto-play', 'Play', ['It shows the icon of the choice.', '**Tap:** Takes the choice shown.', '**Hold:** Plays on until you let go or the limit is reached.']],
  ['tq-icon tq-controls-stop', 'Auto play limit', ['**Tap:** Shows how far a hold of play may carry.']],
  ['tq-icon tq-journey-fame', 'Fame and stat points', ['The crown and the star open where they are spent. They are dimmed while there is nothing to spend.']],
  ['tq-icon tq-actors-boss', 'The level', ['The bar on the right, climbed from the bottom: the road, the outpost and ten encounters, with mini bosses at five and nine and the boss at the top. The handle marks where you are.']],
]

/**
 * What was saved, or null where there is nothing this build can read, which
 * is a fresh start as on the desktop (adventure/save.ts): a save of another
 * version or a damaged one must not keep the player out of the game.
 */
function load(): GameSave | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY)
    return raw === null ? null : sanitizeGameSave(JSON.parse(raw))
  } catch {
    return null
  }
}

/** One step back inside the game (a fold, then a page); false when there is none and Back leaves it. */
export type QuestBack = MutableRefObject<(() => boolean) | null>

export default function MobileQuest({ onLeave, backRef }: { onLeave: () => void; backRef: QuestBack }) {
  const [save, setSave] = useState<GameSave | null>(load)
  const [failed, setFailed] = useState(false)
  // Stable, as `onLeave` must be: the mode is rebuilt when either changes,
  // and auto play times its next press from the mode it was handed.
  const commit = useCallback((next: GameSave) => {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(next))
      setSave(next)
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }, [])
  const { activeMode } = useAdventureEscapeMenu({ isAdventureViewActive: true, save, onCommitSave: commit, onLeave })
  if (!save || !activeMode?.status) {
    // One frame, while the first save is written; it stays only where the
    // device refuses to store one.
    return failed ? <button type="button" className="text-button" onClick={onLeave}>Could not save. Close</button> : null
  }
  return <QuestDashboard mode={activeMode} save={save} commit={commit} failed={failed} onLeave={onLeave} backRef={backRef} />
}

function QuestDashboard({ mode, save, commit, failed, onLeave, backRef }: {
  mode: EscapeMenuMode
  save: GameSave
  commit: (save: GameSave) => void
  failed: boolean
  onLeave: () => void
  backRef: QuestBack
}) {
  const [page, setPage] = useState<QuestPage>('adventure')
  const [fold, setFold] = useState<QuestFold>('none')
  const [selection, select] = useState({ step: '', index: 0 })
  const scroll = useRef<HTMLDivElement>(null)
  const { cells, stepKey, autoAdvance } = mode
  const index = selection.step === stepKey && cells[selection.index] ? selection.index : 0
  const current = cells[index]
  const status = mode.status!
  const { strip, gauges, readouts } = status
  const tab = TABS.find((candidate) => candidate.page === page)
  // The game tells it newest first, for a bar read from its head; a page read down to the choices tells it in order.
  const story = status.narration.map(narrationPills).reverse()
  const holdings = page === 'items' ? strip?.leading : strip?.trailing
  useEffect(() => scroll.current ? installTouchScroll(scroll.current) : undefined, [])
  // The adventure is read from its end, where the choices are; every other
  // page from its top. A choice further up than one pane is brought into it.
  useLayoutEffect(() => {
    const pane = scroll.current
    if (!pane) return
    pane.scrollTop = page === 'adventure' ? pane.scrollHeight : 0
    if (page === 'adventure') pane.querySelector('.quest-choices > .is-active')?.scrollIntoView({ block: 'nearest' })
  }, [page, stepKey, index])

  const track = useMemo(() => levelTrack(save), [save])
  const health = useMemo(() => {
    const game = activeGame(save)
    return game ? { value: game.hitPoints, max: profileOf(save, game, THOCKQUEST).derived.maxHitPoints } : null
  }, [save])

  useEffect(() => {
    backRef.current = () => {
      if (fold !== 'none') setFold('none')
      else if (page !== 'adventure') setPage('adventure')
      else return false
      return true
    }
    return () => { backRef.current = null }
  }, [backRef, fold, page])

  /**
   * AUTO PLAY: while it runs, the boundary key it started under
   * (adventure/model/autoAdvance.ts), and it runs until that key changes or
   * the finger lifts. It takes the choice being weighed, as the desktop's
   * ring takes the cell it is on; a new screen starts on its first.
   */
  const [autoFrom, setAutoFrom] = useState<string | null>(null)
  const boundaryKey = autoAdvance?.boundaryKey ?? null
  const intervalMs = autoAdvance?.intervalMs ?? 0
  const autoRunning = autoFrom !== null && autoFrom === boundaryKey && !failed && page === 'adventure' && current !== undefined
  useEffect(() => {
    if (autoFrom === null) return undefined
    if (!autoRunning) {
      setAutoFrom(null)
      return undefined
    }
    const timer = window.setInterval(() => { void current.onSelect() }, intervalMs)
    return () => window.clearInterval(timer)
  }, [autoFrom, autoRunning, current, intervalMs])
  // The release is the window's: the button is redrawn under the finger on every press.
  const autoHeld = autoFrom !== null
  useEffect(() => {
    if (!autoHeld) return undefined
    const stop = () => setAutoFrom(null)
    window.addEventListener('pointerup', stop, true)
    window.addEventListener('pointercancel', stop, true)
    window.addEventListener('blur', stop)
    document.addEventListener('visibilitychange', stop)
    return () => {
      window.removeEventListener('pointerup', stop, true)
      window.removeEventListener('pointercancel', stop, true)
      window.removeEventListener('blur', stop)
      document.removeEventListener('visibilitychange', stop)
    }
  }, [autoHeld])

  const choose = (next: number) => {
    setPage('adventure')
    select({ step: stepKey, index: next })
  }

  const dock = (
    <div className="sidebar-plain-dock">
      <QuestDock
        status={status}
        current={current}
        page={page}
        onPage={setPage}
        fold={fold}
        onFold={setFold}
        index={index}
        count={cells.length}
        onChoose={choose}
        onConfirm={() => {
          if (page !== 'adventure') setPage('adventure')
          else void current?.onSelect()
        }}
        auto={{
          running: autoRunning,
          onHold: () => {
            // A run that is over has nothing to play on to, whatever the limit: the hold is one press.
            if (boundaryKey === null && current && activeGame(save)?.status !== 'active') {
              setPage('adventure')
              void current.onSelect()
              return
            }
            // The limit lets nothing play on from here: show the limits.
            if (boundaryKey === null || !current) {
              setFold('limits')
              return
            }
            setPage('adventure')
            setAutoFrom(boundaryKey)
            void current.onSelect()
          },
        }}
        limit={save.settings.autoAdvanceScope}
        onLimit={(autoAdvanceScope) => commit(withTuning(save, { autoAdvanceScope }))}
        health={health}
      />
    </div>
  )
  return <div className="mobile-soundscape-shell notes-sidebar">
    <div className="view-toggle mobile-tab-selector" role="tablist" aria-label="ThockQuest">
      {TABS.map((tab) => <button key={tab.page} type="button" role="tab" aria-selected={tab.page === page} aria-label={tab.label}
        className={`toggle-btn notes-mode-button icon-btn btn-glyph${tab.page === page ? ' is-active' : ''}`}
        onClick={() => setPage(tab.page)}>
        <span className={`view-toggle-glyph ${tab.icon}`} aria-hidden="true" />
      </button>)}
      <button type="button" aria-label="Leave ThockQuest" className="toggle-btn notes-mode-button icon-btn btn-glyph" onClick={onLeave}>
        <span className="view-toggle-glyph tq-icon tq-controls-leave-game" aria-hidden="true" />
      </button>
    </div>
    <SidebarFrame panelMode contentRef={scroll} dock={dock} scrollbar={<QuestTrack track={track} />}>
      <div className="options-content sidebar-options-content mobile-tab-content quest-content">
        {failed && <strong role="alert">Could not save. Your last action was cancelled.</strong>}
        {page === 'adventure' && <>
          {story.length > 0 && <OptionsFixedSection className="quest-story" heading={status.identity || status.title} iconClass="tq-icon tq-journey-adventure">
            {story.length === 1 && story[0].length === 1 && story[0][0].detail.length === 0 ? <Lines lines={[story[0][0].line]} />
              : story.map((pills, i) => <DividerEntry key={i} title={<Pills pills={pills} />}><Working pills={pills} /></DividerEntry>)}
          </OptionsFixedSection>}
          {current && <OptionsFixedSection heading="Choices" iconClass="tq-icon tq-controls-choose">
            <div aria-live="polite">
              <DividerEntry icon={current.icon} title={current.label}>
                {current.detail?.preview && <Pills pills={narrationPills(current.detail.preview.entry)} mirrored={current.detail.preview.mirrored} />}
                <Lines lines={[...(current.detail?.lines ?? []), ...(current.detail?.more ?? [])]} />
              </DividerEntry>
            </div>
            <div className="quest-choices" role="group" aria-label="Choices">
              {cells.map((cell, i) => <TextButton key={cell.id} pressed={i === index} onPress={() => choose(i)}>
                <span className={cell.icon} aria-hidden="true" />{cell.label}
              </TextButton>)}
            </div>
          </OptionsFixedSection>}
        </>}
        {(page === 'items' || page === 'traits') && <OptionsFixedSection heading={tab!.label} iconClass={tab!.icon}>
          {holdings?.length ? holdings.map((pill) => <DividerEntry key={pill.key} icon={pill.icon} title={pill.label}>
            <Lines lines={pill.detail} />
            {pill.onActivate && <TextButton pressed={pill.isActive === true} onPress={pill.onActivate}>
              <span className="tq-icon tq-controls-keep" aria-hidden="true" />{pill.isActive ? 'Kept' : 'Keep'}
            </TextButton>}
          </DividerEntry>) : <div className="quest-lines">None held</div>}
        </OptionsFixedSection>}
        {page === 'character' && <OptionsFixedSection heading={tab!.label} iconClass={tab!.icon}>
          {readouts.map((readout) => <DividerEntry key={readout.key} icon={readout.icon} title={[readout.label, readout.value].filter(Boolean).join(' ')}>
            <Lines lines={readout.detail} />
          </DividerEntry>)}
        </OptionsFixedSection>}
        {page === 'progress' && <OptionsFixedSection heading={tab!.label} iconClass={tab!.icon}>
          {gauges?.map((gauge) => <DividerEntry key={gauge.key} icon={GAUGE_ICONS[gauge.key] ?? 'tq-icon tq-controls-progress'} title={[gauge.label, gauge.count].filter(Boolean).join(' ')}>
            <Lines lines={gauge.detail} />
            {gauge.action && <TextButton pressed={false} onPress={() => { setPage('adventure'); gauge.action?.onActivate() }}>
              <span className="tq-icon tq-controls-spend" aria-hidden="true" />{gauge.action.label}
            </TextButton>}
          </DividerEntry>)}
          <DividerEntry icon="tq-icon tq-journey-record" title="All games">
            <Lines lines={[`Games started ${save.profile.gamesStarted}`, `Best fame ${save.profile.bestFame}`]} />
          </DividerEntry>
        </OptionsFixedSection>}
        {page === 'help' && <OptionsFixedSection heading="ThockQuest" iconClass="tq-icon tq-controls-help">
          {HELP.map(([icon, title, lines]) => <DividerEntry key={title} icon={icon} title={title}>
            <Lines lines={lines} />
          </DividerEntry>)}
        </OptionsFixedSection>}
      </div>
    </SidebarFrame>
  </div>
}

/** The lines under an entry's divider; none leaves the divider alone. */
function Lines({ lines }: { lines: readonly string[] | undefined }) {
  return lines?.length ? <div className="quest-lines">{lines.map((line, i) => <Line key={i} line={line} />)}</div> : null
}

type Pill = ReturnType<typeof narrationPills>[number]

/** One entry of the story: a line of prose as it is, an action as who acted and each thing that came of it. */
function Pills({ pills, mirrored }: { pills: readonly Pill[]; mirrored?: boolean }) {
  if (pills.length === 1) return <Line line={pills[0].line} />
  return <div className={`quest-pills${mirrored ? ' escape-menu-mirrored' : ''}`}>{pills.map(({ line }, i) => <div key={i} className="quest-pill"><Line line={line} /></div>)}</div>
}

/** The arithmetic behind an entry. Several pills with some are told apart by the pill each belongs to. */
function Working({ pills }: { pills: readonly Pill[] }) {
  const worked = pills.filter(({ detail }) => detail.length > 0)
  if (!worked.length) return null
  return <div className="quest-lines quest-working">
    {worked.map(({ line, detail }, i) => <div key={i} className="quest-working-pill">
      {worked.length > 1 && <Line line={line} />}
      <div>{detail.map((row, at) => <div key={at}>{row}</div>)}</div>
    </div>)}
  </div>
}

/** A button that says what it does: the app's own chip, as wide as its text needs. */
function TextButton({ pressed, onPress, children }: { pressed: boolean; onPress: () => void; children: ReactNode }) {
  return <button type="button" className={`${CHIP} quest-text-button${pressed ? ' is-active' : ''}`} aria-pressed={pressed} onClick={onPress}>{children}</button>
}

/** One line of the game's text, its icons drawn and, for a screen reader, spelled out. */
function Line({ line }: { line: string }) {
  return <div role="text" aria-label={narrationText(parseNarration(line))}><NarrationSpans line={line} hidden /></div>
}
