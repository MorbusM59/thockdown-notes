// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { volumeGain } from '@thockdown/audio/volumeLaw'
import type { ListedSong } from '@thockdown/visualizer/shared/audioPlayer'
import type { NativeSoundscapePlugin } from './backgroundAudioHost'
import { useNativeSongPreview } from './nativeSongPreview'

describe('a song previewed on the phone', () => {
  let over: (data: { take: number }) => void = () => {}
  const plugin = {
    addListener: (_event: string, listener: typeof over) => {
      over = listener
      return Promise.resolve({ remove: () => Promise.resolve() })
    },
  } as unknown as NativeSoundscapePlugin
  let preview: ReturnType<typeof useNativeSongPreview>
  let root: Root
  function Host({ open }: { open: boolean }) {
    preview = useNativeSongPreview(plugin, open, () => 0.5)
    return null
  }
  const show = (open: boolean) => act(() => root.render(<Host open={open} />))
  const tap = (id: number) => act(() => preview.previewSong({ id } as ListedSong))

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    root = createRoot(document.createElement('div'))
    show(true)
  })
  afterEach(() => act(() => root.unmount()))

  it('plays the song tapped, each tap a take of its own, the same song again included', () => {
    tap(4)
    expect(preview.song).toEqual({ id: 4, take: 1, gain: volumeGain(0.5) })
    tap(4)
    expect(preview.song?.take).toBe(2)
  })

  it('ends when the song sets are left, and does not come back with them', () => {
    tap(4)
    show(false)
    expect(preview.song).toBeNull()
    show(true)
    expect(preview.song).toBeNull()
  })

  it('ends with its song, but not with one it has replaced', () => {
    tap(4)
    tap(5)
    act(() => over({ take: 1 }))
    expect(preview.song?.id).toBe(5)
    act(() => over({ take: 2 }))
    expect(preview.song).toBeNull()
  })
})
