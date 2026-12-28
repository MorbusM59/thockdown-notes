import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { StoredImageSummary } from '@thockdown/notes/images/images'

/** A main process that answers in order, each answer a turn later than the last. */
function slowMain(tags: string[] = []) {
  let queue: Promise<unknown> = Promise.resolve()
  const inTurn = <T,>(work: () => T): Promise<T> => {
    const answer = queue.then(() => new Promise((resolve) => setTimeout(resolve, 5))).then(work)
    queue = answer
    return answer
  }
  return {
    stored: () => tags,
    listImages: () => inTurn(() => [{ id: '&a', tags } as unknown as StoredImageSummary]),
    setImageTags: (_id: string, next: string[]) => inTurn(() => { tags = next; return next }),
  }
}

describe('imageLibraryStore', () => {
  beforeEach(() => { vi.resetModules() })
  afterEach(() => { vi.unstubAllGlobals() })

  it('keeps a tag added before the main process has answered for the one before it', async () => {
    const main = slowMain()
    vi.stubGlobal('window', { thockdownImages: main })
    const store = await import('./imageLibraryStore')
    store.invalidateImageLibrary()
    await vi.waitFor(() => { expect(store.libraryImages()).toHaveLength(1) })

    const add = (tag: string) => store.setImageTags('&a', [...store.libraryImages()[0].tags, tag])
    const seen: number[] = []
    const stop = store.subscribeToImageLibrary(() => { seen.push(store.libraryImages()[0].tags.length) })
    await Promise.all([add('one'), add('two'), add('three')])
    await new Promise((resolve) => setTimeout(resolve, 60))
    stop()

    expect(main.stored()).toEqual(['one', 'two', 'three'])
    expect(store.libraryImages()[0].tags).toEqual(['one', 'two', 'three'])
    // And no answer asked for earlier takes one off the bar again.
    expect(seen).toEqual([...seen].sort((a, b) => a - b))
  })

  it('never shows an image in or out of the trash because of a typed tag', async () => {
    vi.stubGlobal('window', { thockdownImages: slowMain(['deleted', 'one']) })
    const store = await import('./imageLibraryStore')
    store.invalidateImageLibrary()
    await vi.waitFor(() => { expect(store.libraryImages()).toHaveLength(1) })

    const first = store.setImageTags('&a', ['two'])
    expect(store.libraryImages()[0].tags).toEqual(['deleted', 'two'])
    const second = store.setImageTags('&a', ['two', 'archived'])
    expect(store.libraryImages()[0].tags).toEqual(['deleted', 'two'])
    await Promise.all([first, second])
    await new Promise((resolve) => setTimeout(resolve, 60))
  })
})
