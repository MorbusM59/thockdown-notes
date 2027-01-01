import { describe, expect, it } from 'vitest'
import { listNotes, type NoteListInput } from './noteLists'
import type { NoteSummary } from '@thockdown/notes/store/noteLifecycle'
import type { SidebarListSection } from '../shared/sidebarSections'

let time = 0
const note = (id: string, extra: Partial<NoteSummary> = {}): NoteSummary => (
  { id, title: id, fileName: `${id}.md`, tags: [], chapterOnly: false, createdAtMs: 0, updatedAtMs: ++time, sizeBytes: 0, ...extra } as NoteSummary
)
const NOTES = [
  note('banana', { tags: ['fruit'] }),
  note('Apple', { tags: ['fruit'] }),
  note('chapter', { chapterOnly: true, chapterParentId: 'Apple' }),
  note('old', { tags: ['archived', 'fruit'] }),
  note('old chapter', { chapterOnly: true, tags: ['archived'], detachedChapterParentId: 'Apple' }),
  note('gone', { tags: ['deleted'] }),
  note('gone chapter', { chapterOnly: true, tags: ['deleted'] }),
  note('file', { tags: ['EXTERNAL'] }),
  note('contents', { chapterOnly: true, isAutoToc: true, chapterParentId: 'Apple' }),
  note('guide'),
]
const TEXTS: Record<string, string> = { banana: 'yellow', chapter: 'a yellow page', 'old chapter': 'yellow too', guide: 'yellow', contents: 'yellow' }

const list = (section: SidebarListSection, input: Partial<NoteListInput> = {}) => {
  const { notes, groups, archivedChaptersByParentId } = listNotes(section, {
    notes: NOTES, searchQuery: '', matchesDate: null, unlistedNoteIds: new Set(['guide']), readLowerCaseText: (id) => TEXTS[id] ?? '', ...input,
  })
  return {
    notes: notes.map((entry) => entry.id),
    groups: Object.fromEntries(groups.map((group) => [group.name, group.secondary.flatMap((part) => part.items.map((entry) => entry.id))])),
    chapters: Object.fromEntries([...archivedChaptersByParentId].map(([id, chapters]) => [id, chapters.map((entry) => entry.id)])),
  }
}

describe('listNotes', () => {
  it('lists in each section what belongs there, newest first or by tag and title', () => {
    expect(list('date').notes).toEqual(['Apple', 'banana'])
    expect(list('trash').notes).toEqual(['gone chapter', 'gone'])
    expect(list('external').notes).toEqual(['file'])
    expect(list('category').groups).toEqual({ fruit: ['Apple', 'banana'] })
    expect(list('archive')).toEqual({ notes: [], groups: { fruit: ['Apple', 'old'] }, chapters: { Apple: ['old chapter'] } })
  })

  it('finds a chapter by its text in Date, and never the generated contents or an unlisted note', () => {
    expect(list('date', { searchQuery: ' Yellow ' }).notes).toEqual(['chapter', 'banana'])
    expect(list('category', { searchQuery: 'yellow' }).groups).toEqual({ fruit: ['banana'] })
    // A parent is listed for its archived chapters only when it is found itself.
    expect(list('archive', { searchQuery: 'yellow' }).groups).toEqual({})
  })

  it('applies the date filter everywhere but in the Trash', () => {
    const matchesDate = () => false
    expect((['date', 'external', 'trash'] as const).map((section) => list(section, { matchesDate }).notes)).toEqual([[], [], ['gone chapter', 'gone']])
    expect(list('archive', { matchesDate }).groups).toEqual({})
  })

  it('reads the text of no note that something shorter already rules in or out', () => {
    const read: string[] = []
    list('date', { searchQuery: 'banana', readLowerCaseText: (id) => { read.push(id); return '' } })
    expect(read).toEqual(['Apple', 'chapter'])
  })
})
