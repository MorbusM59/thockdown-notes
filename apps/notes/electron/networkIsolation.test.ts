import { beforeEach, describe, expect, it, vi } from 'vitest'

const electron = vi.hoisted(() => ({
  showItemInFolder: vi.fn(),
  openExternal: vi.fn(),
  answer: null as null | ((details: { url: string; resourceType: string }, reply: (answer: { cancel: boolean }) => void) => void),
}))
vi.mock('electron', () => ({
  app: { on: vi.fn(), getAppPath: () => '/opt/app', getPath: () => '/home/reader' },
  shell: electron,
  session: { defaultSession: { webRequest: { onBeforeRequest: (listener: typeof electron.answer) => { electron.answer = listener } } } },
}))
// Read as Windows reads them, on whatever system this runs.
vi.mock('node:url', async (original) => {
  const url = await original<typeof import('node:url')>()
  return { ...url, default: url, fileURLToPath: (address: URL) => url.fileURLToPath(address, { windows: true }) }
})

import { installNetworkIsolation, openExternalIfAllowed, setRemoteImagesAllowed } from './networkIsolation'

const isLoaded = (url: string, resourceType = 'image') => {
  let cancelled: boolean | null = null
  electron.answer?.({ url, resourceType }, ({ cancel }) => { cancelled = cancel })
  return cancelled === false
}

describe('a file on another computer', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setRemoteImagesAllowed(false)
    installNetworkIsolation(undefined)
  })

  it('is looked for only while remote images are on', async () => {
    await openExternalIfAllowed('file://server/share/a.png')
    expect(electron.showItemInFolder).not.toHaveBeenCalled()
    await openExternalIfAllowed('file:///C:/pictures/a.png')
    expect(electron.showItemInFolder).toHaveBeenCalledWith('C:\\pictures\\a.png')
    setRemoteImagesAllowed(true)
    await openExternalIfAllowed('file://server/share/a.png')
    expect(electron.showItemInFolder).toHaveBeenLastCalledWith('\\\\server\\share\\a.png')
  })

  it('is loaded into the page only as an image, and only then', () => {
    expect(isLoaded('file:///opt/app/index.html', 'mainFrame')).toBe(true)
    expect(isLoaded('file://server/share/a.png')).toBe(false)
    setRemoteImagesAllowed(true)
    expect(isLoaded('file://server/share/a.png')).toBe(true)
    expect(isLoaded('file://server/share/a.js', 'script')).toBe(false)
  })
})
