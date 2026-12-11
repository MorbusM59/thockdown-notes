/**
 * The Dashboard's Debugging section, for a phone that has no console: the
 * build and the visualizer's frame rate on its last visit, then the shared
 * log panel (`@thockdown/interaction/DebugLogPanel`) over the phone's logs
 * (debugLogs.ts).
 */
import { useEffect } from 'react'
import { useAccordionSectionOpen } from '@thockdown/interaction/accordionSectionOpen'
import { DebugLogPanel } from '@thockdown/interaction/DebugLogPanel'
import { nativeMusic } from './nativeMusic'
import { lastVisualizerFrameRate, readVisualizerFrameRate } from './visualizerFrameRate'

export function MusicDiagnostics() {
  const open = useAccordionSectionOpen()
  useEffect(() => (open ? readVisualizerFrameRate() : undefined), [open])
  const rate = lastVisualizerFrameRate()
  return (<>
    <p className="mobile-tab-placeholder">{__BUILD_MARK__}</p>
    <p className="mobile-tab-placeholder">{rate
      ? `Visualizer, last visit: ${rate.averageFps.toFixed(1)} fps on average, ${rate.slowestSecondFps.toFixed(0)} in its slowest second, over ${Math.round(rate.seconds)} s`
      : 'Visualizer: not opened yet'}</p>
    <DebugLogPanel build={__BUILD_MARK__} copyText={(text) => { void nativeMusic?.copyText({ text }) }} />
  </>)
}
