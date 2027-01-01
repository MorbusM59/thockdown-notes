import { describe, expect, it } from 'vitest'
import { OpenFileQueue } from './openFileQueue'

describe('OpenFileQueue', () => {
  it('keeps what arrives before the page listens, and sends what arrives after', () => {
    const queue = new OpenFileQueue()
    const sent: string[] = []
    queue.open(['a.md'])
    queue.open(['b.md', 'a.md'])
    queue.open(['c.md'])
    expect(queue.attach((filePath) => sent.push(filePath))).toEqual(['a.md', 'b.md', 'c.md'])
    queue.open(['d.md'])
    expect(sent).toEqual(['d.md'])
    // Asked again by the same page: everything was handed over already.
    expect(queue.attach((filePath) => sent.push(filePath))).toEqual([])
  })

  it('keeps files again while the page reloads', () => {
    const queue = new OpenFileQueue()
    const sent: string[] = []
    queue.attach((filePath) => sent.push(filePath))
    queue.detach()
    queue.open(['a.md'])
    expect(sent).toEqual([])
    expect(queue.attach(() => {})).toEqual(['a.md'])
  })
})
