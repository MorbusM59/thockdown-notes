import { useCallback, useEffect, useRef, useState } from 'react'
import { volumeGain } from '@thockdown/audio/volumeLaw'
import type { ListedSong } from '@thockdown/visualizer/shared/audioPlayer'
import type { NativeSoundscapePlugin } from './backgroundAudioHost'

/** A song tapped in the song sets, as the audition plays it: `take` counts the taps, `gain` is the music volume at the tap. */
export interface PreviewedSong { id: number; take: number; gain: number }

/**
 * THE SONG PREVIEW ON THE PHONE (docs/soundkeeper-session.md, N2): which song
 * is previewed, for the audition to play natively (SongPreview.java). It ends
 * when the song sets are left (`open`), or when the native side says it is over.
 */
export function useNativeSongPreview(plugin: Pick<NativeSoundscapePlugin, 'addListener'> | null, open: boolean, volume: () => number) {
  const [song, setSong] = useState<PreviewedSong | null>(null)
  const takes = useRef(0)
  const volumeRef = useRef(volume)
  volumeRef.current = volume
  useEffect(() => {
    if (!open) setSong(null)
  }, [open])
  useEffect(() => {
    if (!plugin) return undefined
    const handle = plugin.addListener('previewOver', ({ take }) => setSong((current) => (current?.take === take ? null : current)))
    return () => { void handle.then((listener) => listener.remove()) }
  }, [plugin])
  const previewSong = useCallback((tapped: ListedSong) => {
    takes.current += 1
    setSong({ id: tapped.id, take: takes.current, gain: volumeGain(volumeRef.current()) })
  }, [])
  // Not shown any more: over at once, not a render later.
  return { previewSong, song: open ? song : null }
}
