/**
 * THE DEBUGGING SECTION'S LOGS, drawn the same in both apps: ONE SPLIT BUTTON
 * PER REGISTERED LOG (debugLogs.ts). The top half's tap switches the log on or
 * off and its hold (or a right click) clears it; the bottom half's tap shows
 * the log below and its hold (or a right click) copies it. A bottom half's
 * icon is dimmed (TapHoldButton's `dimmed`) unless the log holds lines
 * written since it was last shown. Nothing polls: a log is read when it is shown,
 * copied, or tells us (its `subscribe`) that a line was added while shown.
 *
 * `build` heads every copied log, so a pasted log says which build wrote it;
 * `copyText` is the platform's clipboard (the phone's is native).
 */
import { useEffect, useState, useSyncExternalStore } from 'react'
import { useAccordionSectionOpen } from './accordionSectionOpen'
import { TapHoldButton } from './TapHoldButton'
import { clearDebugLog, debugLogsRevision, debugLogSwitched, hasUnseenLines, registeredDebugLogs, setShownDebugLog, subscribeDebugLogs, type DebugLog } from './debugLogs'

/** A log's text, or why it could not be read. */
async function readLog(log: DebugLog): Promise<string> {
  try {
    return await log.read()
  } catch (error) {
    return `Could not be read: ${error instanceof Error ? error.message : String(error)}`
  }
}

export function DebugLogPanel({ build, copyText }: { build: string; copyText: (text: string) => void }) {
  const open = useAccordionSectionOpen()
  const revision = useSyncExternalStore(subscribeDebugLogs, debugLogsRevision)
  const [shown, setShown] = useState<string | null>(null)
  const [shownText, setShownText] = useState('')
  const logs = registeredDebugLogs()
  // The shown log, read when shown and again on each change the logs report (`revision`), only while the section is open.
  const shownLog = open ? logs.find((log) => log.id === shown) ?? null : null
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
  return (<>
    <div className="options-loadout-grid debug-log-grid" role="group" aria-label="Logs">
      {logs.map((log) => {
        const on = log.isOn()
        return (
          <div key={log.id} className="debug-log-split">
            <TapHoldButton
              hold="confirm"
              label={`${log.label}: ${on === null ? 'always kept' : on ? 'on' : 'off'}; hold to clear`}
              active={on !== false}
              className="debug-log-top"
              onTap={() => { if (on !== null) { log.setOn(!on); debugLogSwitched() } }}
              onHold={() => { clearDebugLog(log); if (shown === log.id) setShownText('') }}
            >
              <span className={`fa-solid ${log.icon}`} aria-hidden="true" />
            </TapHoldButton>
            <TapHoldButton
              hold="confirm"
              label={`${log.label}: show; hold to copy`}
              active={shown === log.id}
              dimmed={!hasUnseenLines(log.id)}
              className="debug-log-bottom"
              onTap={() => { setShownText(''); setShown(shown === log.id ? null : log.id) }}
              onHold={() => { void readLog(log).then((text) => copyText(`${build}\n${log.label}\n${text}`)) }}
            >
              <span className="fa-solid fa-align-left" aria-hidden="true" />
            </TapHoldButton>
          </div>
        )
      })}
    </div>
    {shownLog ? <pre className="debug-log-text">{`${shownLog.label}\n${shownText || 'Empty'}`}</pre> : null}
  </>)
}
