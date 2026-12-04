/**
 * The Dashboard's Debugging section, for a phone that has no console: the
 * build and the visualizer's frame rate on its last visit, then ONE SPLIT
 * BUTTON PER LOG (debugLogs.ts). The top half's tap switches the log on or
 * off and its hold clears it; the bottom half's tap shows the log below and
 * its hold copies it. A bottom half carries the dashed mark (`is-heard`)
 * while the log holds lines written since it was last shown. The logs are
 * read every READ_MS only while the section is open.
 */
import { useEffect, useRef, useState } from 'react'
import { useAccordionSectionOpen } from '@thockdown/interaction/accordionSectionOpen'
import { TapHoldButton } from './Dashboard'
import { nativeMusic } from './nativeMusic'
import { DEBUG_LOGS, type DebugLog } from './debugLogs'
import { lastVisualizerFrameRate, readVisualizerFrameRate } from './visualizerFrameRate'

const READ_MS = 500

/** What each log held when it was last shown: more than that is new. Kept for the run, across the section's folds. */
const seenText = new Map<string, string>()

export function MusicDiagnostics() {
  const open = useAccordionSectionOpen()
  const [texts, setTexts] = useState<Record<string, string>>({})
  const [shown, setShown] = useState<string | null>(null)
  const [, setRevision] = useState(0)
  const shownRef = useRef(shown)
  shownRef.current = shown
  useEffect(() => (open ? readVisualizerFrameRate() : undefined), [open])
  useEffect(() => {
    if (!open) return undefined
    let live = true
    const read = () => {
      // Each log read on its own: one that fails shows why, and never blanks the others.
      void Promise.all(DEBUG_LOGS.map(async (log) => {
        try {
          return [log.id, await log.read()] as const
        } catch (error) {
          return [log.id, `Could not be read: ${error instanceof Error ? error.message : String(error)}`] as const
        }
      })).then((entries) => {
        if (!live) return
        const next = Object.fromEntries(entries)
        if (shownRef.current) seenText.set(shownRef.current, next[shownRef.current] ?? '')
        setTexts(next)
      })
    }
    read()
    const timer = window.setInterval(read, READ_MS)
    return () => { live = false; window.clearInterval(timer) }
  }, [open])
  const rate = lastVisualizerFrameRate()
  const refresh = () => setRevision((value) => value + 1)
  const show = (log: DebugLog) => {
    const next = shown === log.id ? null : log.id
    if (next) seenText.set(next, texts[next] ?? '')
    setShown(next)
  }
  const clear = (log: DebugLog) => {
    log.clear()
    seenText.set(log.id, '')
    setTexts((current) => ({ ...current, [log.id]: '' }))
  }
  const shownLog = DEBUG_LOGS.find((log) => log.id === shown) ?? null
  return (<>
    <p className="mobile-tab-placeholder">{__BUILD_MARK__}</p>
    <p className="mobile-tab-placeholder">{rate
      ? `Visualizer, last visit: ${rate.averageFps.toFixed(1)} fps on average, ${rate.slowestSecondFps.toFixed(0)} in its slowest second, over ${Math.round(rate.seconds)} s`
      : 'Visualizer: not opened yet'}</p>
    <div className="options-loadout-grid debug-log-grid" role="group" aria-label="Logs">
      {DEBUG_LOGS.map((log) => {
        const on = log.isOn()
        const text = texts[log.id] ?? ''
        const unseen = text !== '' && text !== (seenText.get(log.id) ?? '')
        return (
          <div key={log.id} className="debug-log-split">
            <TapHoldButton
              label={`${log.label}: ${on === null ? 'always kept' : on ? 'on' : 'off'}; hold to clear`}
              active={on !== false}
              className="debug-log-top"
              onTap={() => { if (on !== null) { log.setOn(!on); refresh() } }}
              onHold={() => clear(log)}
            >
              <span className={`fa-solid ${log.icon}`} aria-hidden="true" />
            </TapHoldButton>
            <TapHoldButton
              label={`${log.label}: show; hold to copy`}
              active={shown === log.id}
              heard={unseen}
              className="debug-log-bottom"
              onTap={() => show(log)}
              onHold={() => { void nativeMusic?.copyText({ text: `${__BUILD_MARK__}\n${log.label}\n${text}` }) }}
            >
              <span className="fa-solid fa-align-left" aria-hidden="true" />
            </TapHoldButton>
          </div>
        )
      })}
    </div>
    {shownLog ? <pre className="mobile-beat-trace">{`${shownLog.label}\n${texts[shownLog.id] || 'Empty'}`}</pre> : null}
  </>)
}
