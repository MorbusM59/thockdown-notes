import { useCallback, useEffect, useRef, useState } from 'react'
import { connectToOutput, holdOutputAlone, outputContext } from '@thockdown/soundscape/audioOutputBus'
import { volumeGain } from '@thockdown/audio/volumeLaw'
import type { ListedSong } from '../shared/audioPlayer'

/** One library file played by the page (the phone app plays its own natively, nativeSongPreview.ts), with no queue, auto-advance or saved playback state. `volume` is asked when a preview starts, so a volume step changes nothing here. */
export function useSongPreview(open: boolean, url: (path: string) => string, volume: () => number) {
  const current = useRef<(() => void) | null>(null)
  const [active, setActive] = useState(false)
  const volumeRef = useRef(volume)
  volumeRef.current = volume
  useEffect(() => {
    if (!open) return
    return () => current.current?.()
  }, [open])

  const previewSong = useCallback((song: ListedSong) => {
    if (!open) return
    current.current?.()
    const ctx = outputContext()
    const audio = new Audio()
    audio.crossOrigin = 'anonymous'
    const source = ctx.createMediaElementSource(audio)
    const gain = ctx.createGain()
    gain.gain.value = volumeGain(volumeRef.current())
    source.connect(gain)
    connectToOutput(gain, true)
    const release = holdOutputAlone()
    const finish = () => {
      // A late error from a replaced file cannot end the next preview.
      if (current.current !== finish) return
      current.current = null
      audio.onended = audio.onerror = null
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
      source.disconnect()
      gain.disconnect()
      release()
      setActive(false)
    }
    current.current = finish
    audio.onended = audio.onerror = finish
    audio.src = url(song.filePath)
    setActive(true)
    void Promise.all([ctx.resume(), audio.play()]).catch(finish)
  }, [open, url])

  return { previewSong, previewing: open && active }
}
