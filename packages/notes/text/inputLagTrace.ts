/**
 * The input-lag trace, a log of Options > Debugging: keystroke-to-commit and
 * -to-paint timings, note activation steps, the reader's block-map cache and
 * mode-switch scroll sync. Read at mount where a site latches it.
 */
import { createTraceLog } from '@thockdown/interaction/debugLogs'

export const inputLagLog = createTraceLog({ id: 'input-lag', label: 'Input lag', icon: 'fa-keyboard', flag: 'thockdown:debug-input-lag', consolePrefix: '' })

/** One line, `details` appended as JSON. Callers check `inputLagLog.isOn()` first where building the line costs anything. */
export function traceInputLag(label: string, details?: Record<string, unknown>): void {
  inputLagLog.append(details ? `${label} ${JSON.stringify(details)}` : label)
}
