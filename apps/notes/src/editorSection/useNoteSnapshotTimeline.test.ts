import { describe, expect, it } from 'vitest'
import { computeSnapshotsToDelete } from './useNoteSnapshotTimeline'

// Newest first, as the rail has them.
const at = (id: number, ratio: number, isFromDisk = false) => ({ id, ratio, ageMs: 0, timestamp: '', isManual: true, isFromDisk })

describe('computeSnapshotsToDelete', () => {
  it('folds a snapshot into the newer one it stands on', () => {
    expect(computeSnapshotsToDelete([at(3, 0.9), at(2, 0.899), at(1, 0.1)], 1000, false)).toEqual([2])
  })

  it('keeps the newest record of the file, also when the file says it is older', () => {
    expect(computeSnapshotsToDelete([at(3, 0.9), at(2, 0.899, true), at(4, 0.898, true)], 1000, false)).toEqual([2])
  })
})
