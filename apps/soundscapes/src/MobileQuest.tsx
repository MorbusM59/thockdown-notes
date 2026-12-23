/**
 * THOCKQUEST ON THE PHONE, in the Soundkeeper's own frame: the tab selector,
 * the page, the scrollbar (the level's progress, QuestTrack.tsx) and the dock
 * (QuestDock.tsx). The game itself is the desktop's, unchanged
 * (apps/notes/src/adventure, reached through useAdventureEscapeMenu.ts): this
 * file draws the mode the desktop's ring draws.
 */
import { type MutableRefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { SidebarFrame } from '@thockdown/interaction/SidebarFrame'
import { installTouchScroll } from '@thockdown/interaction/touchScroll'
import { THOCKQUEST } from '../../notes/src/adventure/content'
import { levelTrack } from '../../notes/src/adventure/levelTrack'
import { activeGame, profileOf, withTuning, type GameSave } from '../../notes/src/adventure/model/gameState'
import { sanitizeGameSave } from '../../notes/src/adventure/save'
import { useAdventureEscapeMenu } from '../../notes/src/adventure/useAdventureEscapeMenu'
import type { EscapeMenuMode } from '../../notes/src/escapeMenu/escapeMenuContract'
import { narrationText, parseNarration, splitNarration } from '../../notes/src/escapeMenu/narrationMarkup'
import { NarrationSpans } from '../../notes/src/escapeMenu/NarrationSpans'
import { QuestDock, type QuestFold, type QuestPage } from './QuestDock'
import { QuestTrack } from './QuestTrack'
import './mobileQuest.css'

const SAVE_KEY = 'thockdown:mobile-thockquest'

const TABS: readonly { page: QuestPage; label: string; icon: string }[] = [
  { page: 'adventure', label: 'Adventure', icon: 'dice-d20' },
  { page: 'items', label: 'Items', icon: 'suitcase' },
  { page: 'traits', label: 'Traits', icon: 'feather' },
  { page: 'character', label: 'Character', icon: 'user' },
  { page: 'progress', label: 'Progress', icon: 'chart-line' },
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
  const holdings = page === 'items' ? strip?.leading : strip?.trailing
  useEffect(() => scroll.current ? installTouchScroll(scroll.current) : undefined, [])
  useEffect(() => { scroll.current?.scrollTo({ top: 0 }) }, [page, stepKey])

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

  const browse = (next: number) => {
    setPage('adventure')
    if (cells.length > 0) select({ step: stepKey, index: (next + cells.length) % cells.length })
  }

  const dock = (
    <div className="sidebar-plain-dock">
      <QuestDock
        status={status}
        current={current}
        position={current ? `${index + 1}/${cells.length}` : ''}
        page={page}
        onPage={setPage}
        fold={fold}
        onFold={setFold}
        onStep={(direction) => browse(index + direction)}
        onConfirm={() => {
          if (page !== 'adventure') setPage('adventure')
          else void current?.onSelect()
        }}
        auto={{
          ready: boundaryKey !== null,
          running: autoRunning,
          onHold: () => {
            if (boundaryKey === null || !current) return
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
        <span className={`view-toggle-glyph fa-solid fa-${tab.icon}`} aria-hidden="true" />
      </button>)}
      <button type="button" aria-label="Leave ThockQuest" className="toggle-btn notes-mode-button icon-btn btn-glyph" onClick={onLeave}>
        <span className="view-toggle-glyph fa-solid fa-xmark" aria-hidden="true" />
      </button>
    </div>
    <SidebarFrame panelMode contentRef={scroll} dock={dock} scrollbar={<QuestTrack track={track} />}>
      <div className="options-content sidebar-options-content mobile-tab-content quest-content">
        {failed && <strong role="alert">Could not save. Your last action was cancelled.</strong>}
        <strong>{page === 'help' ? 'ThockQuest help' : page === 'adventure' ? status.identity || status.title : TABS.find((tab) => tab.page === page)?.label}</strong>
        {page === 'adventure' && <>
          {current && <section aria-live="polite">
            <b>{current.label}</b>
            {[...(current.detail?.lines ?? []), ...(current.detail?.more ?? [])].map((line, i) => <Line key={i} line={line} />)}
          </section>}
          {cells.map((cell, i) => <button key={cell.id} type="button" aria-pressed={i === index} onClick={() => browse(i)}>
            <span className={cell.icon} aria-hidden="true" /> {cell.label}
          </button>)}
          {status.narration.map((entry, i) => {
            const { line, detail } = splitNarration(entry)
            return <section key={i}>
              <Line line={line} />
              {detail.map((row, at) => <div key={at} className="quest-working">{row}</div>)}
            </section>
          })}
        </>}
        {(page === 'items' || page === 'traits') && (holdings?.length ? holdings.map((pill) => <section key={pill.key}>
          <b><span className={pill.icon} aria-hidden="true" /> {pill.label}</b>
          {pill.detail?.map((line, i) => <Line key={i} line={line} />)}
          {pill.onActivate && <button type="button" aria-pressed={pill.isActive} onClick={pill.onActivate}>{pill.isActive ? 'Kept' : 'Keep'}</button>}
        </section>) : <div>None held</div>)}
        {page === 'character' && readouts.map((readout) => <section key={readout.key}>
          <b><span className={readout.icon} aria-hidden="true" /> {readout.label} {readout.value}</b>
          {readout.detail?.map((line, i) => <Line key={i} line={line} />)}
        </section>)}
        {page === 'progress' && <>
          <div>Games started {save.profile.gamesStarted} · Best fame {save.profile.bestFame}</div>
          {gauges?.map((gauge) => <section key={gauge.key}>{gauge.label} {gauge.count}
            {gauge.detail?.map((line, i) => <Line key={i} line={line} />)}
            {gauge.action && <button type="button" onClick={() => { setPage('adventure'); gauge.action?.onActivate() }}>{gauge.action.label}</button>}
          </section>)}
        </>}
        {page === 'help' && <>
          <section>Tap a choice, or step through them with previous and next. The large button between them takes the one shown.</section>
          <section>The bar on the right is the level: the road, the outpost and ten encounters, with mini bosses at five and nine and the boss at ten. The handle marks where you are.</section>
          <section>Hold the fast forward button to play on. Tap it to choose how far a hold carries.</section>
          <section>The crown and the star open where fame and stat points are spent. They are dimmed while there is nothing to spend.</section>
        </>}
      </div>
    </SidebarFrame>
  </div>
}

/** One line of the game's text, its icons drawn and, for a screen reader, spelled out. */
function Line({ line }: { line: string }) {
  return <div role="text" aria-label={narrationText(parseNarration(line))}><NarrationSpans line={line} hidden /></div>
}
