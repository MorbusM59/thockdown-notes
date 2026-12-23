import { describe, expect, it } from 'vitest'
import { beginStepDrag, stepDragTo } from './stepDrag'

/** The entry shown after each distance the finger passes. */
const walk = (start: number, count: number, distances: number[]) => {
  let drag = beginStepDrag(start)
  return distances.map((distance) => (drag = stepDragTo(drag, distance, count)).index)
}

describe('stepping through a list by dragging', () => {
  it('starts on the chosen entry: nothing for 25px, then one every 15px', () => {
    expect(walk(0, 6, [0, 24, 25, 39, 40, 55])).toEqual([0, 0, 1, 1, 2, 3])
    expect(walk(2, 6, [24, 25, 40])).toEqual([2, 3, 4])
    expect(beginStepDrag(2).started).toBe(false)
    expect(stepDragTo(beginStepDrag(2), 24, 6).started).toBe(false)
    expect(stepDragTo(beginStepDrag(2), 25, 6).started).toBe(true)
  })

  it('goes back as the finger comes closer', () => {
    expect(walk(0, 6, [55, 41, 40, 25, 10])).toEqual([3, 3, 2, 1, 0])
  })

  it('does not bank the travel past either end', () => {
    expect(walk(0, 3, [200, 186, 185, 170])).toEqual([2, 2, 1, 0])
    expect(walk(0, 6, [40, 0, 14, 15])).toEqual([2, 0, 0, 1])
  })

  it('reaches the first entry on the way back from anywhere in a list as long as a screen may be', () => {
    for (let start = 0; start < 12; start += 1) {
      for (const out of [100, 200]) {
        const back = Array.from({ length: out + 1 }, (_, step) => out - step)
        expect(walk(start, 12, back).at(-1)).toBe(0)
      }
    }
  })

  it('stands still on a list of one', () => {
    expect(walk(0, 1, [25, 80, 0])).toEqual([0, 0, 0])
  })
})
