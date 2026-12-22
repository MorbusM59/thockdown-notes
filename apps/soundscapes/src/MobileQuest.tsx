import { useEffect, useRef, useState } from 'react'
import { SidebarFrame } from '@thockdown/interaction/SidebarFrame'
import { installTouchScroll } from '@thockdown/interaction/touchScroll'
import { useAdventureEscapeMenu } from '../../notes/src/adventure/useAdventureEscapeMenu'
import { sanitizeGameSave } from '../../notes/src/adventure/save'
import type { GameSave } from '../../notes/src/adventure/model/gameState'
import { AUTO_ADVANCE_SCOPES, AUTO_ADVANCE_LABELS } from '../../notes/src/adventure/model/autoAdvance'
import { narrationText, parseNarration } from '../../notes/src/escapeMenu/narrationMarkup'
import type { EscapeMenuMode } from '../../notes/src/escapeMenu/escapeMenuContract'
import { PageScrollbar } from './PageScrollbar'
import './mobileQuest.css'

const key = 'thockdown:mobile-thockquest'
const tabs = [
  ['Adventure', 'dice-d20'], ['Items', 'suitcase'], ['Traits', 'feather'],
  ['Character', 'user'], ['Progress', 'chart-line'], ['Leave ThockQuest', 'xmark'],
] as const
const chip = 'btn-icon options-chip options-loadout-btn'
const plain = (line: string) => narrationText(parseNarration(line))

function load() {
  try {
    const raw = localStorage.getItem(key)
    if (raw === null) return null
    return sanitizeGameSave(JSON.parse(raw)) ?? false
  } catch {
    return false
  }
}

export default function MobileQuest({ onLeave }: { onLeave: () => void }) {
  const [save, setSave] = useState<GameSave | null | false>(load)
  const [failed, setFailed] = useState(false)
  function commit(next: GameSave) {
    try {
      localStorage.setItem(key, JSON.stringify(next))
      setSave(next)
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }
  const { activeMode } = useAdventureEscapeMenu({
    isAdventureViewActive: save !== false, save: save || null, onCommitSave: commit, onLeave,
  })
  if (!save || !activeMode?.status) return <button onClick={onLeave}>
    {save === false || failed ? 'Cannot access your save. Close ThockQuest' : 'Close ThockQuest'}
  </button>
  return <QuestDashboard mode={activeMode} save={save} commit={commit} failed={failed} onLeave={onLeave} />
}

function QuestDashboard({ mode, save, commit, failed, onLeave }: {
  mode: EscapeMenuMode
  save: GameSave
  commit: (save: GameSave) => void
  failed: boolean
  onLeave: () => void
}) {
  const [page, setPage] = useState(0)
  const [selection, select] = useState({ step: '', index: 0 })
  const scroll = useRef<HTMLDivElement>(null)
  const { cells, stepKey, autoAdvance } = mode
  const index = selection.step === stepKey && cells[selection.index] ? selection.index : 0
  const current = cells[index]
  const status = mode.status!
  const { meters, strip, gauges, readouts } = status
  const holdings = page === 1 ? strip?.leading : strip?.trailing
  const [holding, hold] = useState<string | null>(null)
  const repeated = useRef(false)
  useEffect(() => scroll.current ? installTouchScroll(scroll.current) : undefined, [])
  useEffect(() => { scroll.current?.scrollTo({ top: 0 }) }, [page, stepKey])

  // Only continue within the boundary chosen by the game's auto-play setting.
  useEffect(() => {
    if (!holding) return
    if (holding !== autoAdvance?.boundaryKey || failed || page !== 0 || !cells.length) {
      hold(null)
      return
    }
    const stop = () => hold(null)
    window.addEventListener('blur', stop)
    document.addEventListener('visibilitychange', stop)
    const timer = window.setTimeout(() => {
      repeated.current = true
      void cells[0].onSelect()
    }, repeated.current ? autoAdvance.intervalMs : Math.max(450, autoAdvance.intervalMs))
    return () => {
      clearTimeout(timer)
      window.removeEventListener('blur', stop)
      document.removeEventListener('visibilitychange', stop)
    }
  }, [autoAdvance, holding, cells, page, failed, save])

  function browse(i: number) {
    hold(null)
    setPage(0)
    select({ step: stepKey, index: (i + cells.length) % cells.length })
  }
  const dock = <div className="sidebar-plain-dock">
    <div className="soundkeeper-dashboard-dock quest-dock">
      {gauges?.map((g, i) => <button key={g.key} className={chip} style={{ gridArea: `1 / ${1 + i * 6} / span 1 / span 6` }}
        disabled={!g.action} aria-label={g.action?.label ?? g.label} onClick={() => { setPage(0); g.action?.onActivate() }}>
        <span className={g.icon} /><progress value={g.ratio ?? 0} max={1} />{g.count}
      </button>)}
      {[meters?.leading, meters?.trailing].map((meter, i) => meter && <div key={meter.key} style={{ gridArea: `2 / ${1 + i * 10} / span 2 / span 2` }} aria-label={meter.label}>
        <span className={meter.icon} /> {meter.value}
      </div>)}
      <button className={chip} style={{ gridArea: '2 / 3 / span 2 / span 8' }} onClick={() => setPage(0)}>
        <span>{current?.label}<small>{status.identity || status.title}</small></span>
      </button>
      <div style={{ gridArea: '4 / 1 / span 1 / span 12' }}>
        {readouts.slice(0, 3).map(r => <span key={r.key} aria-label={r.label}><i className={r.icon} /> {r.value}</span>)}
      </div>
      <button className={chip} style={{ gridArea: '5 / 1 / span 1 / span 12' }} onClick={() => setPage(5)}>
        <span>{current?.detail?.lines.map(plain).join(' · ') || (current && `${index + 1} / ${cells.length}`)}</span>
      </button>
      {['Previous choice', 'Next choice'].map((label, i) => <button key={label} aria-label={label} className={chip}
        style={{ gridArea: `6 / ${3 + i * 4} / span 2 / span 2` }} disabled={!cells.length}
        onClick={() => browse(index + (i ? 1 : -1))}><span className={i ? 'fa-solid fa-forward-step' : 'fa-solid fa-backward-step'} /></button>)}
      <button className={chip} aria-label="Confirm choice" style={{ gridArea: '6 / 5 / span 2 / span 2', touchAction: 'none' }}
        disabled={!current} onPointerDown={e => {
          repeated.current = false
          if (e.button === 0 && autoAdvance && page === 0 && index === 0) hold(autoAdvance.boundaryKey)
        }} onPointerCancel={() => hold(null)} onPointerLeave={() => hold(null)} onPointerUp={() => hold(null)}
        onContextMenu={e => e.preventDefault()} onClick={e => {
          if (e.detail && repeated.current) return
          if (page !== 0) setPage(0)
          else void current.onSelect()
        }}><span className="fa-solid fa-play" /></button>
      <button className={chip} style={{ gridArea: '6 / 1 / span 2 / span 2' }} aria-label="Adventure" onClick={() => setPage(0)}><span className="fa-solid fa-dice-d20" /></button>
      <div style={{ gridArea: '6 / 9 / span 2 / span 2' }}>{current && `${index + 1}/${cells.length}`}</div>
      <button className={chip} style={{ gridArea: '6 / 11 / span 2 / span 2' }} aria-label="ThockQuest help" onClick={() => setPage(page === 5 ? 0 : 5)}><span className="fa-solid fa-circle-info" /></button>
    </div>
  </div>
  return <div className="mobile-soundscape-shell notes-sidebar">
    <div className="view-toggle mobile-tab-selector" aria-label="ThockQuest">
      {tabs.map(([label, icon], i) => <button key={label} type="button" aria-label={label}
        className={`toggle-btn notes-mode-button icon-btn btn-glyph${i === page && i !== 5 ? ' is-active' : ''}`}
        onClick={() => i === 5 ? onLeave() : setPage(i)}>
        <span className={`view-toggle-glyph fa-solid fa-${icon}`} />
      </button>)}
    </div>
    <SidebarFrame panelMode contentRef={scroll} dock={dock} scrollbar={<PageScrollbar scrollerRef={scroll} />}>
      <div className="options-content sidebar-options-content mobile-tab-content quest-content">
        {failed && <strong role="alert">Could not save. Your last action was cancelled.</strong>}
        <strong>{page === 5 ? 'ThockQuest help' : page === 0 ? status.identity || status.title : tabs[page][0]}</strong>
        {(page === 0 || page === 5) && current && <section aria-live="polite">
          <b>{current.label}</b>
          {current.detail?.lines.map((line, i) => <div key={i}>{plain(line)}</div>)}
          {current.detail?.more?.map((line, i) => <div key={i}>{plain(line)}</div>)}
        </section>}
        {page === 0 && <>
          {cells.map((c, i) => <button key={c.id} aria-pressed={i === index} onClick={() => browse(i)}>
            <span className={c.icon} /> {c.label}
          </button>)}
          {status.narration.map((line, i) => <section key={i}>{plain(line)}</section>)}
        </>}
        {(page === 1 || page === 2) && (holdings?.length ? holdings.map(p => <section key={p.key}>
          <b>{p.label}</b>
          {p.detail?.map((line, i) => <div key={i}>{plain(line)}</div>)}
          {p.onActivate && <button aria-pressed={p.isActive} onClick={p.onActivate}>{p.isActive ? 'Kept' : 'Keep'}</button>}
        </section>) : <div>None held</div>)}
        {page === 3 && readouts.map(r => <section key={r.key}><b>{r.label} {r.value}</b>
          {r.detail?.map((line, i) => <div key={i}>{plain(line)}</div>)}
        </section>)}
        {page === 4 && <>
          <div>Games started {save.profile.gamesStarted} · Best fame {save.profile.bestFame}</div>
          {gauges?.map(g => <section key={g.key}>{g.label} {g.count}
            {g.detail?.map((line, i) => <div key={i}>{plain(line)}</div>)}
            {g.action && <button onClick={() => { setPage(0); g.action?.onActivate() }}>{g.action.label}</button>}
          </section>)}
        </>}
        {page === 5 && <>
          <p>Tap a choice or use Previous and Next to preview it. Press Play to confirm. The top right button returns to Soundkeeper.</p>
          <p>Hold Play on the first choice to repeat it within the selected limit. Release to stop.</p>
          {AUTO_ADVANCE_SCOPES.map(scope => <button key={scope} aria-pressed={(save.settings.autoAdvanceScope ?? 'nothing') === scope}
            onClick={() => commit({ ...save, settings: { ...save.settings, autoAdvanceScope: scope } })}>{AUTO_ADVANCE_LABELS[scope]}</button>)}
        </>}
      </div>
    </SidebarFrame>
  </div>
}
