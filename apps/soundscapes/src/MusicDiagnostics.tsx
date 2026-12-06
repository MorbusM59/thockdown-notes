/**
 * The Dashboard's Debugging section, for a phone that has no console: the
 * build and the visualizer's frame rate on its last visit, then ONE SPLIT
 * BUTTON PER LOG (debugLogs.ts). The top half's tap switches the log on or
 * off and its hold clears it; the bottom half's tap shows the log below and
 * its hold copies it. A bottom half carries the dashed mark (`is-heard`)
 * while the log holds lines written since it was last shown. Nothing polls:
 * a log is read when it is shown, copied, or tells us (its `subscribe`) that
 * a line was added while it is shown.
 */
import { useEffect, useState, useSyncExternalStore } from 'react'
import { useAccordionSectionOpen } from '@thockdown/interaction/accordionSectionOpen'
import { TapHoldButton } from '@thockdown/visualizer/soundkeeper/Dashboard'
import { nativeMusic } from './nativeMusic'
import { clearDebugLog, DEBUG_LOGS, debugLogsRevision, hasUnseenLines, setShownDebugLog, subscribeDebugLogs, type DebugLog } from './debugLogs'
import { lastVisualizerFrameRate, readVisualizerFrameRate } from './visualizerFrameRate'

/** A log's text, or why it could not be read. */
async function readLog(log: DebugLog): Promise<string> {
  try {
    return await log.read()
  } catch (error) {
    return `Could not be read: ${error instanceof Error ? error.message : String(error)}`
  }
}

export function MusicDiagnostics() {
  const open = useAccordionSectionOpen()
  const revision = useSyncExternalStore(subscribeDebugLogs, debugLogsRevision)
  const [shown, setShown] = useState<string | null>(null)
  const [shownText, setShownText] = useState('')
  const [, setToggles] = useState(0)
  useEffect(() => (open ? readVisualizerFrameRate() : undefined), [open])
  // The shown log, read when shown and again on each change the logs report (`revision`), only while the section is open.
  const shownLog = open ? DEBUG_LOGS.find((log) => log.id === shown) ?? null : null
  useEffect(() => {
    if (!shownLog) return undefined
    let live = true
    void readLog(shownLog).then((text) => { if (live) setShownText(text) })
    return () => { live = false }
  }, [shownLog, revision])
  // Folding the section away stops showing its log, so new lines mark it again.
  useEffect(() => {
    setShownDebugLog(open ? shown : null)
  }, [open, shown])
  const rate = lastVisualizerFrameRate()
  return (<>
    <p className="mobile-tab-placeholder">{__BUILD_MARK__}</p>
    <p className="mobile-tab-placeholder">{rate
      ? `Visualizer, last visit: ${rate.averageFps.toFixed(1)} fps on average, ${rate.slowestSecondFps.toFixed(0)} in its slowest second, over ${Math.round(rate.seconds)} s`
      : 'Visualizer: not opened yet'}</p>
    <div className="options-loadout-grid debug-log-grid" role="group" aria-label="Logs">
      {DEBUG_LOGS.map((log) => {
        const on = log.isOn()
        return (
          <div key={log.id} className="debug-log-split">
            <TapHoldButton
              label={`${log.label}: ${on === null ? 'always kept' : on ? 'on' : 'off'}; hold to clear`}
              active={on !== false}
              className="debug-log-top"
              onTap={() => { if (on !== null) { log.setOn(!on); setToggles((value) => value + 1) } }}
              onHold={() => { clearDebugLog(log); if (shown === log.id) setShownText('') }}
            >
              <span className={`fa-solid ${log.icon}`} aria-hidden="true" />
            </TapHoldButton>
            <TapHoldButton
              label={`${log.label}: show; hold to copy`}
              active={shown === log.id}
              heard={hasUnseenLines(log.id)}
              className="debug-log-bottom"
              onTap={() => { setShownText(''); setShown(shown === log.id ? null : log.id) }}
              onHold={() => { void readLog(log).then((text) => nativeMusic?.copyText({ text: `${__BUILD_MARK__}\n${log.label}\n${text}` })) }}
            >
              <span className="fa-solid fa-align-left" aria-hidden="true" />
            </TapHoldButton>
          </div>
        )
      })}
    </div>
    {shownLog ? <pre className="mobile-beat-trace">{`${shownLog.label}\n${shownText || 'Empty'}`}</pre> : null}
  </>)
}
