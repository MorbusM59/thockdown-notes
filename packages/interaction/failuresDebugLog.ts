/**
 * The health log (`@thockdown/audio/healthLog`) as a Debugging log: always
 * kept, so its switch reads "always kept" and does nothing. Both apps list it.
 */
import { clearHealthLog, healthLogText, subscribeHealthLog } from '@thockdown/audio/healthLog'
import type { DebugLog } from './debugLogs'

export const failuresDebugLog: DebugLog = {
  id: 'failures',
  label: 'Failures',
  icon: 'fa-triangle-exclamation',
  isOn: () => null,
  setOn: () => {},
  read: async () => healthLogText(),
  clear: clearHealthLog,
  subscribe: subscribeHealthLog,
}
