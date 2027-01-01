import { useSyncExternalStore } from 'react'
import { isOtherComputerPath, localImagePath, localImageSrc } from './localImages'

// WHETHER A NOTE MAY LOAD IMAGES FROM THE WEB. Off by default, because the
// app is otherwise local-only: a remote image is fetched from its server
// every time the note renders, and that server sees the request.
//
// The setting is persisted as `PersistedMenuState.allowRemoteImages`, and
// the main process enforces it independently (electron/networkIsolation.ts
// cancels every web request except, while this is on, image requests, and
// main.ts serves no file of another computer's), so the renderer's copy
// decides only what the preview DRAWS.
//
// A module store rather than a prop: the preview's `img` component sits at
// the bottom of the markdown renderer, and the export renders the same
// component outside React's tree.

let allowed = false
const listeners = new Set<() => void>()

export function getRemoteImagesAllowed(): boolean {
  return allowed
}

export function setRemoteImagesAllowed(next: boolean): void {
  if (next === allowed) return
  allowed = next
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function useRemoteImagesAllowed(): boolean {
  return useSyncExternalStore(subscribe, getRemoteImagesAllowed, getRemoteImagesAllowed)
}

// What stands in an image's place while the setting is off: an app that has
// no such setting (the phone's, which has no network permission) says its own.
let refusal = 'Remote images disabled in options'

export function setRemoteImageRefusal(text: string): void {
  refusal = text
}

export const remoteImageRefusal = (): string => refusal

/** Whether `src` is an image the setting governs: one fetched over the web, or from another computer (`isOtherComputerPath`). */
export function isRemoteImageSrc(src: string | undefined): boolean {
  if (!src) return false
  const path = localImagePath(src)
  if (path !== null) return isOtherComputerPath(path)
  try {
    const { protocol } = new URL(src)
    return protocol === 'http:' || protocol === 'https:'
  } catch {
    return false
  }
}

/** The address the page loads an image from by its path or web address, or null when it may not or cannot. */
export function externalImageSrc(src: string | undefined, remoteAllowed: boolean): string | null {
  const remote = isRemoteImageSrc(src)
  if (remote && !remoteAllowed) return null
  return localImageSrc(src) ?? (remote ? src! : null)
}
