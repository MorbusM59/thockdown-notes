import { useEffect, useState } from 'react'
import { MusicPlayerService } from '@thockdown/visualizer/sound/MusicPlayerService'
import { musicLibraryReads } from '@thockdown/visualizer/shared/musicLibraryReads'
import { queueOrder, type PlayMode } from '@thockdown/visualizer/shared/musicPool'
import type { SoundstageSettings } from '@thockdown/visualizer/shared/soundstages'
import type { ScheduleEntry } from '@thockdown/visualizer/schedule/schedule'

/** A private cursor over the entry's set. Never writes the regular queue or history. */
export function useSchedulePreview(entry: ScheduleEntry | null, stage: SoundstageSettings, mode: PlayMode) {
  const [player] = useState(() => new MusicPlayerService())
  const volume = entry?.mix.music
  const setId = entry?.setId ?? null
  useEffect(() => {
    if (volume === undefined) return
    player.setConfig({ volume, reverbAmount: stage.reverb, reverbRoom: stage.size, reverbFoliage: stage.room, stereoWidth: stage.width })
    player.setEqCurve(stage.eq)
  }, [player, stage, volume])

  // Slider and soundstage edits must not restart the song.
  useEffect(() => {
    const library = musicLibraryReads()
    if (setId === null || !library) return
    let closed = false
    const start = async () => {
      const songs = queueOrder(await library.getPlaylist(setId), mode)
      if (closed || !songs.length) return
      let index = 0
      const next = async () => {
        // Skip missing files, stopping after one pass through a broken set.
        for (let tried = 0; !closed && tried < songs.length; tried++) {
          const song = songs[index]
          index = (index + 1) % songs.length
          try {
            await player.play(song.filePath)
            return
          } catch {
            // The preview never removes files from the listener's library.
          }
        }
      }
      player.onEnded(() => { void next() })
      await next()
    }
    void start().catch(error => console.warn('Cannot preview schedule music', error))
    return () => {
      closed = true
      player.clearPreview()
    }
  }, [player, setId, mode])
}
