// The opt-in wheel trace, shared by every pane that scrolls under a wheel.
//
// Options > Debugging, Wheel: switch on, reproduce, then show or copy the
// log. Builds nothing while off.
//
// One buffer for both panes on purpose. The questions this trace answers --
// what is the device actually sending, did a spin start, why did a coast
// end -- are asked about a gesture, and in split view a gesture can cross
// from one pane to the other. Two buffers would mean reading the halves of
// one story side by side and reconstructing the order by eye. Every line
// therefore names its pane (`wheel`/`edit`, `preview`), so a single-pane
// read is still a filter away.

import { createTraceLog } from '@thockdown/interaction/debugLogs'

/** The wheel trace, a log of Options > Debugging. Its switch is read live, so it can be turned on with the defect in front of you. */
export const wheelTraceLog = createTraceLog({ id: 'wheel', label: 'Wheel', icon: 'fa-computer-mouse', flag: 'thockdown:debug-wheel', consolePrefix: '' })

export const isWheelTraceOn = wheelTraceLog.isOn
export const appendWheelTrace = wheelTraceLog.append
