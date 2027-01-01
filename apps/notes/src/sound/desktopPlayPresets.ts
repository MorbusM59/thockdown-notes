/**
 * The desktop's PLAY PRESETS port (packages/visualizer/soundkeeper/playPresets.ts):
 * six slots kept in the app state (`soundkeeperPlayPresets`), by the rules
 * the phone's ListeningPresets.java keeps them by (playPresetSlots.ts, both
 * held to playPresetCases.json). The desktop has no car, so nothing but the
 * dock reads or writes them.
 *
 * The port asks the app for what it holds rather than holding any of it: the
 * slots, the current settings as a snapshot, and how to apply a preset, so
 * the list in force and the settings it is matched against are always the
 * app's own.
 */
import { playPresetListOf, type PlayPresetList, type PlayPresetsPort } from '@thockdown/visualizer/soundkeeper/playPresets'
import { matchSlot, writeSlot, type PlayPresetSettings, type PlayPresetSlot } from '@thockdown/visualizer/soundkeeper/playPresetSlots'

export interface DesktopPlayPresetHost {
  readSlots(): readonly (PlayPresetSlot | null)[]
  writeSlots(slots: (PlayPresetSlot | null)[]): void
  /** The current settings, as a preset would hold them (playPresetSlots.ts's snapshotOf). */
  current(): PlayPresetSettings
  /** Applies a preset's settings as one change: what plays changes, nothing starts. */
  apply(settings: PlayPresetSettings): void
  newId(): string
}

function listOf(slots: readonly (PlayPresetSlot | null)[], current: PlayPresetSettings): PlayPresetList {
  return playPresetListOf({ presets: [...slots], active: matchSlot(slots, current) })
}

export function desktopPlayPresets(host: DesktopPlayPresetHost): PlayPresetsPort {
  return {
    read: async () => listOf(host.readSlots(), host.current()),
    recall: (id) => {
      const slot = host.readSlots().find((entry) => entry?.id === id)
      if (slot) host.apply(slot.settings)
    },
    write: async (index) => {
      const current = host.current()
      const next = writeSlot(host.readSlots(), index, current, host.newId())
      host.writeSlots(next)
      return listOf(next, current)
    },
  }
}
