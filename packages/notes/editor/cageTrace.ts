/**
 * The edit view's caret-cage trace, a log of Options > Debugging: one line per
 * keypress from CM6Editor's cage reconcile. Text movement is scroll movement
 * minus height change; reading the scroll number alone misleads.
 */
import { createTraceLog } from '@thockdown/interaction/debugLogs'

export const cageTraceLog = createTraceLog({ id: 'cage', label: 'Caret cage', icon: 'fa-i-cursor', flag: 'thockdown:debug-cage-state' })
