import { describe, expect, it } from 'vitest'
import type { FolderListing } from './noteFiles'
import { EMPTY_LIBRARY, fileNameFor, findNote, noteBeside, noteGroups, noteNamed, pictureBeside, sanitizeLibrary, scanNotes, SINGLE_FILES, withFiles, withFolder, withFolderOn, withNewNote, withoutSources, withRenamed, type NoteFile } from './noteLibrary'

const AT = 'content://com.android.externalstorage.documents'
const tree = (path: string) => `${AT}/tree/${encodeURIComponent(`primary:${path}`)}`
const single = (path: string) => ({ uri: `${AT}/document/${encodeURIComponent(`primary:${path}`)}`, name: path.split('/').pop()! })
/** A file at `path`, as a scan of the picked folder `root` finds it. */
const found = (root: string, path: string): NoteFile => {
  const parts = path.slice(root.length + 1).split('/')
  return { document: `primary:${path}`, name: parts.pop()!, folder: parts.join('/') }
}
const folder = (root: string, ...paths: string[]) => ({ uri: tree(root), name: root.split('/').pop()!, shelves: ['notes' as const], files: paths.map((path) => found(root, path)) })
const shown = (library: Parameters<typeof noteGroups>[0]) => noteGroups(library, 'notes').map(({ name, notes }) => [name, notes.map(({ title }) => title)])

describe('the phone\'s list of notes', () => {
  it('groups notes by picked folder, then the single files, each sorted by subfolder and name', () => {
    let library = withFiles(EMPTY_LIBRARY, [single('Download/todo.txt')], 'notes')
    library = withFolder(library, folder('Notes', 'Notes/b.md', 'Notes/Trips/a.md', 'Notes/chapter 10.md', 'Notes/chapter 2.md'))
    expect(shown(library)).toEqual([['Notes', ['b', 'chapter 2', 'chapter 10', 'a']], ['Single files', ['todo']]])
  })

  it('shows a file reached twice once, under the first folder that reaches it', () => {
    let library = withFiles(EMPTY_LIBRARY, [single('Notes/Trips/a.md')], 'notes')
    library = withFolder(library, folder('Notes/Trips', 'Notes/Trips/a.md'))
    library = withFolder(library, folder('Notes', 'Notes/Trips/a.md', 'Notes/b.md'))
    expect(shown(library)).toEqual([['Trips', ['a']], ['Notes', ['b']]])
  })

  it('keeps a note\'s id when its file comes and goes, and when another source still holds it', () => {
    let library = withFolder(EMPTY_LIBRARY, folder('Notes', 'Notes/a.md', 'Notes/b.md'))
    const id = noteGroups(library, 'notes')[0].notes[0].id
    library = withFolder(library, folder('Notes', 'Notes/b.md'))
    library = withFolder(library, folder('Notes', 'Notes/a.md', 'Notes/b.md'))
    expect(noteGroups(library, 'notes')[0].notes[0]).toMatchObject({ id, title: 'a' })
    library = withoutSources(withFiles(library, [single('Notes/a.md')], 'notes'), [tree('Notes')], 'notes')
    expect(noteGroups(library, 'notes')).toMatchObject([{ key: SINGLE_FILES, notes: [{ id, title: 'a', document: null }] }])
    expect(Object.values(library.ids)).toEqual([id])
  })

  it('has two lists, on which a file is the same note', () => {
    let library = withFolder(EMPTY_LIBRARY, folder('Notes', 'Notes/a.md'))
    expect(noteGroups(library, 'library')).toEqual([])
    library = withFolderOn(withFiles(library, [single('b.md')], 'library'), tree('Notes'), 'library')
    const [read, alone] = noteGroups(library, 'library')
    expect(read.notes).toEqual(noteGroups(library, 'notes')[0].notes)
    expect(alone.notes.map(({ title }) => title)).toEqual(['b'])
    expect(noteGroups(library, 'notes')).toHaveLength(1)
    library = withoutSources(library, [tree('Notes'), single('b.md').uri], 'library')
    expect(noteGroups(library, 'library')).toEqual([])
    expect(noteGroups(library, 'notes')[0].notes).toEqual(read.notes)
    expect(library.files).toEqual([])
  })

  it('keeps a picked file on its first list when the other gets it too', () => {
    const library = withFiles(withFiles(EMPTY_LIBRARY, [single('a.md')], 'notes'), [single('a.md')], 'library')
    expect(library.files).toEqual([{ ...single('a.md'), shelves: ['notes', 'library'] }])
  })

  it('puts what was picked before there was a Library on both lists', () => {
    const { shelves: _, ...before } = folder('Notes', 'Notes/a.md')
    expect(sanitizeLibrary({ folders: [before], files: [single('b.md')] })).toMatchObject({ folders: [{ shelves: ['notes', 'library'] }], files: [{ shelves: ['notes', 'library'] }] })
  })

  it('never gives an id out twice', () => {
    let library = withFolder(EMPTY_LIBRARY, folder('Notes', 'Notes/a.md'))
    library = withoutSources(library, [tree('Notes')], 'notes')
    library = withFolder(library, folder('Notes', 'Notes/a.md'))
    expect(noteGroups(library, 'notes')[0].notes[0].id).toBe('n2')
  })

  it('names the notes before and after one within its group', () => {
    const groups = noteGroups(withFolder(EMPTY_LIBRARY, folder('Notes', 'Notes/a.md', 'Notes/b.md', 'Notes/c.md')), 'notes')
    const [a, b, c] = groups[0].notes
    expect(findNote(groups, b.id)).toMatchObject({ previous: a, next: c })
    expect(findNote(groups, a.id)?.previous).toBeNull()
    expect(findNote(groups, 'n99')).toBeNull()
  })

  it('comes back from storage as it was, and drops what is not sound', () => {
    const library = withFiles(withFolder(EMPTY_LIBRARY, folder('Notes', 'Notes/a.md')), [single('b.txt')], 'notes')
    expect(sanitizeLibrary(JSON.parse(JSON.stringify(library)))).toEqual(library)
    expect(sanitizeLibrary('no')).toEqual(EMPTY_LIBRARY)
    const damaged = sanitizeLibrary({ ...library, folders: [{ uri: 5 }, ...library.folders], nextId: 1 })
    expect(damaged.folders).toEqual(library.folders)
    expect(damaged.nextId).toBe(3)
  })
})

describe('what lies beside a note', () => {
  const library = withFiles(withFolder(EMPTY_LIBRARY, folder('Notes', 'Notes/index.md', 'Notes/Travel/Oslo.md', 'Notes/Travel/Bergen.md')), [single('Alone.md')], 'notes')
  const groups = noteGroups(library, 'notes')
  const note = (title: string) => groups.flatMap(({ notes }) => notes).find((entry) => entry.title === title)!
  const beside = (from: string, path: string) => noteBeside(groups, library, note(from), path)?.title

  it('finds a linked note from the folder of the note it is in', () => {
    expect(beside('Oslo', 'Bergen.md')).toBe('Bergen')
    expect(beside('Oslo', '../index.md')).toBe('index')
    expect(beside('index', './Travel/oslo.MD')).toBe('Oslo')
  })

  it('finds nothing outside the picked folder, or beside a file picked by itself', () => {
    expect(beside('index', '../index.md')).toBeUndefined()
    expect(beside('index', 'Oslo.md')).toBeUndefined()
    expect(beside('Alone', 'index.md')).toBeUndefined()
  })

  it('walks to a picture through the folders on the way', async () => {
    const listings: Record<string, FolderListing> = {
      '': { folders: [{ id: 'travel', name: 'Travel' }, { id: 'images', name: 'Images' }], files: [] },
      images: { folders: [], files: [{ id: 'plan', name: 'Plan.PNG' }] },
    }
    const list = async (id: string | null) => listings[id ?? '']
    expect(await pictureBeside(note('Oslo'), '../images/plan.png', list)).toBe('plan')
    expect(await pictureBeside(note('Oslo'), '../images/other.png', list)).toBeNull()
    expect(await pictureBeside(note('Oslo'), '../missing/plan.png', list)).toBeNull()
    expect(await pictureBeside(note('Alone'), 'images/plan.png', list)).toBeNull()
  })
})

describe('reading a picked folder', () => {
  const listing = (folders: string[], files: string[]): FolderListing =>
    ({ folders: folders.map((name) => ({ id: name, name })), files: files.map((name) => ({ id: name, name })) })

  it('finds .md and .txt files at any depth and passes hidden folders over', async () => {
    const tree: Record<string, FolderListing> = {
      '': listing(['Trips', '.git'], ['a.md', 'photo.jpg', 'B.TXT']),
      Trips: listing(['Norway'], ['c.md']),
      Norway: listing([], ['d.md']),
    }
    const files = await scanNotes(async (folders) => (folders.length ? folders : ['']).map((id) => {
      if (!tree[id]) throw new Error(`listed ${id}`)
      return tree[id]
    }))
    expect(files.map((file) => [file.folder, file.name])).toEqual([['', 'a.md'], ['', 'B.TXT'], ['Trips', 'c.md'], ['Trips/Norway', 'd.md']])
  })

  it('fails as a whole when a folder cannot be read, rather than showing fewer notes', async () => {
    await expect(scanNotes(async (folders) => {
      if (folders.length > 0) throw new Error('gone')
      return [listing(['Trips'], ['a.md'])]
    })).rejects.toThrow('gone')
  })
})

describe('making and renaming', () => {
  const only = (library: Parameters<typeof noteGroups>[0], title: string) => noteGroups(library, 'notes').flatMap(({ notes }) => notes).find((note) => note.title === title)

  it('adds a new note at the top of its folder, once', () => {
    let library = withNewNote(withFolder(EMPTY_LIBRARY, folder('Notes', 'Notes/a.md')), tree('Notes'), { id: 'primary:Notes/New note.md', name: 'New note.md' })
    const note = only(library, 'New note')
    expect(note).toMatchObject({ folder: '', source: tree('Notes') })
    library = withFolder(library, folder('Notes', 'Notes/a.md', 'Notes/New note.md'))
    expect(only(library, 'New note')?.id).toBe(note?.id)
  })

  it('keeps the note under its new name, in every folder that reaches it', () => {
    let library = withFolder(EMPTY_LIBRARY, folder('Notes', 'Notes/Trips/a.md', 'Notes/b.md'))
    library = withFolder(library, folder('Notes/Trips', 'Notes/Trips/a.md'))
    library = withFiles(library, [single('Notes/Trips/a.md')], 'notes')
    const { id } = only(library, 'a')!
    const renamed = withRenamed(library, tree('Notes'), 'primary:Notes/Trips/a.md', { id: 'primary:Notes/Trips/c.md', name: 'c.md' })
    expect(only(renamed, 'c')).toMatchObject({ id, folder: 'Trips' })
    expect(shown(renamed)).toEqual([['Notes', ['b', 'c']], ['Trips', []]])
    expect(renamed.folders[1].files).toEqual([found('Notes/Trips', 'Notes/Trips/c.md')])
    expect(renamed.files).toEqual([])
  })

  it('keeps it when a scan met the new name first, and when the address stays', () => {
    const library = withFolder(EMPTY_LIBRARY, folder('Notes', 'Notes/a.md'))
    const { id } = only(library, 'a')!
    const met = withRenamed(withFolder(library, folder('Notes', 'Notes/c.md')), tree('Notes'), 'primary:Notes/a.md', { id: 'primary:Notes/c.md', name: 'c.md' })
    expect(only(met, 'c')?.id).toBe(id)
    const same = withRenamed(library, tree('Notes'), 'primary:Notes/a.md', { id: 'primary:Notes/a.md', name: 'c.md' })
    expect(only(same, 'c')?.id).toBe(id)
  })

  it('knows a name taken in the same folder, whatever its capitals', () => {
    const groups = noteGroups(withFolder(EMPTY_LIBRARY, folder('Notes', 'Notes/a.md', 'Notes/b.txt', 'Notes/Trips/c.md')), 'notes')
    const [a] = groups[0].notes
    expect(fileNameFor(a, 'b')).toBe('b.md')
    expect(noteNamed(groups, a, 'B.TXT')?.title).toBe('b')
    expect(noteNamed(groups, a, 'b.md')).toBeUndefined()
    expect(noteNamed(groups, a, 'c.md')).toBeUndefined()
    expect(noteNamed(groups, a, 'A.md')).toBeUndefined()
  })
})
