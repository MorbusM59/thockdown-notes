/**
 * THE DESKTOP'S DEBUGGING LOGS, registered with the shared Debugging section
 * (`@thockdown/interaction/debugLogs`, drawn in Options > Debugging by
 * `DebugLogPanel`). Each is a trace that builds nothing while off; its switch
 * is a `localStorage` flag, so a log left on stays on across a restart.
 */
import { registerDebugLogs } from '@thockdown/interaction/debugLogs'
import { failuresDebugLog } from '@thockdown/interaction/failuresDebugLog'
import { scrollTraceLog } from '@thockdown/interaction/scrollTrace'
import { beatTraceLog } from '@thockdown/visualizer/sound/beatTrace'
import { poolTraceLog } from '@thockdown/visualizer/sound/poolTrace'
import { cageTraceLog } from '@thockdown/notes/editor/cageTrace'
import { inputLagLog } from '@thockdown/notes/text/inputLagTrace'
import { backgroundWorkTraceLog } from '@thockdown/interaction/backgroundWork'
import { wheelTraceLog } from '@thockdown/interaction/wheelTrace'
import { settleTraceLog } from '@thockdown/notes/reader/previewSettleTrace'
import { frameCostTraceLog } from '@thockdown/notes/reader/previewFrameCostTrace'
import { findMarkingTraceLog } from '../editorSection/findMarkingTrace'
import { focusTraceLog } from './focusDiagnostics'
import { mediaKeyTraceLog } from './mediaKeyTrace'
import { cursorTraceLog } from './cursorTrace'

export function installDebugLogs(): void {
  registerDebugLogs([
    failuresDebugLog,
    poolTraceLog,
    inputLagLog,
    cageTraceLog,
    wheelTraceLog,
    scrollTraceLog,
    settleTraceLog,
    frameCostTraceLog,
    findMarkingTraceLog,
    focusTraceLog,
    backgroundWorkTraceLog,
    mediaKeyTraceLog,
    cursorTraceLog,
    beatTraceLog,
  ])
}
