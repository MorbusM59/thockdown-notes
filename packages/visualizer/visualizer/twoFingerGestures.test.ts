import { describe, expect, it } from 'vitest'
import { pinchOf, twistDirection } from './twoFingerGestures'

const centre = { x: 200, y: 400 }
// Fingers on a horizontal line below the orb: up is towards smaller y.
const a0 = { x: 100, y: 600 }
const b0 = { x: 300, y: 600 }

describe('twistDirection', () => {
  it('reads left finger up, right finger down as clockwise', () => {
    expect(twistDirection(centre, a0, b0, { x: 100, y: 500 }, { x: 300, y: 700 }, 80)).toBe(1)
  })
  it('reads left finger down, right finger up as counter-clockwise', () => {
    expect(twistDirection(centre, a0, b0, { x: 100, y: 700 }, { x: 300, y: 500 }, 80)).toBe(-1)
  })
  it('does not depend on which finger landed first', () => {
    expect(twistDirection(centre, b0, a0, { x: 300, y: 700 }, { x: 100, y: 500 }, 80)).toBe(1)
  })
  it('ignores travel short of the threshold, or both fingers moving the same way', () => {
    expect(twistDirection(centre, a0, b0, { x: 100, y: 550 }, { x: 300, y: 700 }, 80)).toBe(0)
    expect(twistDirection(centre, a0, b0, { x: 100, y: 500 }, { x: 300, y: 500 }, 80)).toBe(0)
  })
  it('ignores fingers on the same side of the perpendicular', () => {
    expect(twistDirection(centre, { x: 250, y: 600 }, { x: 350, y: 600 }, { x: 250, y: 500 }, { x: 350, y: 700 }, 80)).toBe(0)
  })
  it('holds with the orb on the other side of the fingers', () => {
    // Fingers above the orb: the sense is still the one the fingers turn on the screen.
    const below = { x: 200, y: 900 }
    expect(twistDirection(below, a0, b0, { x: 100, y: 700 }, { x: 300, y: 500 }, 80)).toBe(-1)
    expect(twistDirection(below, a0, b0, { x: 100, y: 500 }, { x: 300, y: 700 }, 80)).toBe(1)
  })
})

describe('pinchOf', () => {
  it('needs a tenth of the screen height in the orb', () => {
    expect(pinchOf(true, 100, 150, 1000)).toBeNull()
    expect(pinchOf(true, 100, 200, 1000)).toEqual({ inOrb: true, ratio: 2 })
    expect(pinchOf(true, 200, 100, 1000)).toEqual({ inOrb: true, ratio: 0.5 })
  })
  it('scales by the gap ratio elsewhere once past the grace', () => {
    expect(pinchOf(false, 200, 201, 1000)).toBeNull()
    expect(pinchOf(false, 200, 300, 1000)).toEqual({ inOrb: false, ratio: 1.5 })
  })
})
