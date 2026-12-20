/**
 * The phone's PLAY PRESETS port (packages/visualizer/soundkeeper/playPresets.ts):
 * the car's listening presets, kept natively (ListeningPresets.java) and
 * reached through the music plugin. In a plain browser there are none to
 * reach, and a development list is read from localStorage instead
 * (`thockdown:dev-play-presets`, the native answer's shape), so the dock's
 * row can be looked at there; writing to it is a no-op.
 */
import { playPresetListOf, type PlayPresetList, type PlayPresetsPort } from '@thockdown/visualizer/soundkeeper/playPresets'
import { nativeMusic } from './nativeMusic'

const DEV_KEY = 'thockdown:dev-play-presets'

function devList(): PlayPresetList {
  try {
    return playPresetListOf(JSON.parse(localStorage.getItem(DEV_KEY) ?? '{}') as { presets?: unknown; active?: unknown })
  } catch {
    return { presets: [], active: -1 }
  }
}

export const phonePlayPresets: PlayPresetsPort = nativeMusic
  ? {
    read: async () => playPresetListOf(await nativeMusic!.listeningPresets()),
    recall: (id) => { void nativeMusic!.recallListeningPreset({ id }) },
    write: async (index) => playPresetListOf(await nativeMusic!.writeListeningPreset({ index })),
  }
  : {
    read: async () => devList(),
    recall: () => {},
    write: async () => devList(),
  }
