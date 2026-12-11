/**
 * Why a find hit's card is, or is not, marked as visible on screen.
 *
 * Opt-in via Options > Debugging, Find marking, read LIVE
 * rather than latched, so it can be switched on with the symptom already on
 * screen -- this defect is intermittent and a reload loses it.
 *
 * It exists because the marking failed for two days against a hypothesis
 * that was reasoned out of the code and never checked against the running
 * app. Every decision point is logged INCLUDING the silent returns: the
 * question "which of the five ways this can answer nothing did it take" is
 * unanswerable from outside, and each one needs a different fix.
 *
 * Buffered as that log (last 200), because the answer is usually one line
 * inside a burst.
 */

import { createTraceLog } from '@thockdown/interaction/debugLogs'

/** The find-marking trace, a log of Options > Debugging. */
export const findMarkingTraceLog = createTraceLog({ id: 'find-marking', label: 'Find marking', icon: 'fa-magnifying-glass', flag: 'thockdown:debug-find-marking', limit: 200 })

/**
 * The same line, over and over, is one fact -- not a thousand.
 *
 * This trace's first outing produced ~1000 lines a second on an idle app,
 * which both hid the one line that mattered and misrepresented one condition
 * as thousands of distinct events. CONSECUTIVE repeats are collapsed and
 * counted, so a storm still shows as a storm -- the count is the evidence --
 * without burying anything.
 *
 * Consecutive is the whole guarantee, and it is why each decision here emits
 * exactly ONE line: two lines per event alternate, and alternating lines are
 * never consecutive repeats, so nothing would collapse at all.
 */
let lastLine = ''
let repeatCount = 0

export function traceFindMarking(line: () => string): void {
  if (!findMarkingTraceLog.isOn()) return
  const text = `[find-mark] ${line()}`

  if (text === lastLine) {
    repeatCount += 1
    const collapsed = `${text}  (x${repeatCount + 1})`
    findMarkingTraceLog.replaceLast(collapsed)
    // Logged to the console only at each power of ten, so a storm reads as a few lines there too.
    if (Number.isInteger(Math.log10(repeatCount))) console.log(collapsed)
    return
  }

  lastLine = text
  repeatCount = 0
  findMarkingTraceLog.append(text)
  console.log(text)
}
