import { describe, expect, it } from 'vitest'
import { toggleChecklistItem, type OpenItemSource } from '@thockdown/notes/text/openItemsText'
import { createNoteDocumentStore } from './noteDocumentStore'
import { createOpenItemToggle } from './openItemToggle'

const LIST = '# Open Items\n\n[open-items-group:a]\n- [A](@a)\n  - [ ] Review\n  - [ ] Review'
const FIRST = 4
const SECOND = 5

function createWorld(source: string) {
  const db = new Map([['a', source]])
  const documents = createNoteDocumentStore({
    setTimer: () => 0,
    clearTimer: () => {},
    persist: async (noteId, text) => { db.set(noteId, text) },
  })
  const toggle = createOpenItemToggle(documents, async (item: OpenItemSource) => {
    const toggled = toggleChecklistItem(db.get(item.noteId)!, item)
    if (toggled) db.set(item.noteId, toggled.text)
    return toggled?.index ?? null
  })
  return { db, documents, toggle }
}

describe('ticking an item off in Open Items', () => {
  it('changes a note open in a slot through its document, so its next save keeps both', async () => {
    const { db, documents, toggle } = createWorld('- [ ] Review\n- [ ] Review')
    const events: string[] = []
    documents.bind('slot', documents.beginLoad('a'), db.get('a')!, (event) => events.push(event.kind))
    documents.publish('slot', 'a', '- [ ] Review\n- [ ] Review\nTyped, not saved yet')
    expect(await toggle(LIST, SECOND)).toBe(true)
    expect(events).toContain('change')
    await documents.flushAll()
    expect(db.get('a')).toBe('- [ ] Review\n- [x] Review\nTyped, not saved yet')
  })

  it.each(['open', 'closed'])('ticks and unticks the item clicked among others of its wording, its note %s', async (state) => {
    const source = '- [x] Review\n- [ ] Review\n- [ ] Review\n- [x] Review'
    const { db, documents, toggle } = createWorld(source)
    if (state === 'open') documents.bind('slot', documents.beginLoad('a'), source, () => {})
    const now = () => documents.read('a') ?? db.get('a')
    await toggle(LIST, FIRST)
    expect(now()).toBe('- [x] Review\n- [x] Review\n- [ ] Review\n- [x] Review')
    await toggle(LIST, SECOND)
    expect(now()).toBe('- [x] Review\n- [x] Review\n- [x] Review\n- [x] Review')
    await Promise.all([toggle(LIST, FIRST), toggle(LIST, SECOND)])
    expect(now()).toBe(source)
  })

  it('answers false for a line that is no item, or whose item is gone', async () => {
    const { toggle } = createWorld('nothing to do')
    expect(await toggle(LIST, 0)).toBe(false)
    expect(await toggle(LIST, FIRST)).toBe(false)
  })
})
