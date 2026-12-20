// verify: reads-repository
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { EMPTY_CATALOG, poolOf, type CatalogSong, type MusicCatalog } from './musicLibrary'

/**
 * THE SHARED POOL CASES. Which songs a catalog's pool admits (sets, Android
 * Auto's artist or folder choice, tag filters, the text filter) is decided
 * here, by musicLibrary.ts's membersOf. Android Auto's tag menus decide
 * which tags to offer from a Java copy of the same rule (CarTags.members),
 * because the browse tree is answered by the native service without the
 * JavaScript sandbox. Both run this file (PoolConformanceTest.java), so a
 * change to either side that the other does not make fails one of them.
 * A new pool rule is a new case here first.
 */
interface PoolCase { name: string; catalog: Partial<MusicCatalog>; members: number[] }
const { songs, cases } = JSON.parse(readFileSync(new URL('./poolCases.json', import.meta.url), 'utf8')) as {
  songs: Array<Omit<CatalogSong, 'likes' | 'durationSec'>>
  cases: PoolCase[]
}

describe('pool cases (shared with PoolConformanceTest.java)', () => {
  for (const poolCase of cases) {
    it(poolCase.name, () => {
      // Folder order keeps every member: one-entry-per-recording happens after membership and is not part of it.
      const catalog: MusicCatalog = {
        ...EMPTY_CATALOG,
        songs: songs.map((song) => ({ likes: 0, durationSec: 0, ...song }) as CatalogSong),
        ...poolCase.catalog,
        playMode: 'folder',
      }
      expect(poolOf(catalog, []).map((song) => song.id).sort((a, b) => a - b)).toEqual(poolCase.members)
    })
  }
})
