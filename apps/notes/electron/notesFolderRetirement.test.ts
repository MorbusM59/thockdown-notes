// verify: reads-temp (scripts/verify.mjs, "what a test reads from disk")
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import Sqlite from 'better-sqlite3'
import { DatabaseService } from './databaseService'
import { NoteLifecycleService } from '@thockdown/notes/store/noteLifecycleService'

// The database is the only store of a note's text. Every case here restarts
// the way the app does (a fresh DatabaseService over the same data folder,
// initialize, then retireNotesFolder), because what is being tested is what
// survives a restart, not what one instance's cache says.

describe('the notes folder is retired', () => {
  let dataRoot: string
  let db: DatabaseService
  let lifecycle: NoteLifecycleService

  const launch = async () => {
    db = new DatabaseService(dataRoot)
    await db.initialize()
    await db.retireNotesFolder()
    lifecycle = new NoteLifecycleService(db)
  }
  const restart = async () => {
    db.close()
    await launch()
  }
  const notesDir = () => path.join(dataRoot, 'notes')
  const writeFolderFile = (id: string, text: string) => {
    mkdirSync(notesDir(), { recursive: true })
    writeFileSync(path.join(notesDir(), `${id}.md`), text, 'utf8')
  }

  // A database from before the folder was retired: it has no record that
  // the folder was read for the last time.
  const forgetRetirement = () => {
    const handle = new Sqlite(path.join(dataRoot, 'thockdown-notes.db'))
    handle.prepare("DELETE FROM app_meta WHERE key = 'notesFolderRetiredAt'").run()
    handle.close()
  }

  beforeEach(async () => {
    dataRoot = mkdtempSync(path.join(tmpdir(), 'thockdown-retire-folder-test-'))
    await launch()
  })

  afterEach(() => {
    db.close()
    rmSync(dataRoot, { recursive: true, force: true })
  })

  it('creates, saves and reloads notes with no folder at all', async () => {
    const note = await lifecycle.createNote({ initialText: '# Kept\n\nFirst.' })
    await lifecycle.saveNote({ id: note.id, text: '# Kept\n\nSecond.' })
    await restart()

    expect((await lifecycle.loadNote({ id: note.id })).text).toBe('# Kept\n\nSecond.')
    expect((await lifecycle.listNotes()).notes.find((summary) => summary.id === note.id)?.contentText).toBe('# Kept\n\nSecond.')
    expect(existsSync(notesDir())).toBe(false)
  })

  it('reads the folder once: a file edited outside the app wins, and the stored text becomes a snapshot', async () => {
    const note = await lifecycle.createNote({ initialText: '# Doc\n\nIn the app.' })
    db.close()
    forgetRetirement()
    writeFolderFile(note.id, '# Doc\n\nEdited outside.')
    await launch()

    expect((await lifecycle.loadNote({ id: note.id })).text).toBe('# Doc\n\nEdited outside.')
    const snapshots = db.listNoteSnapshots(note.id)
    expect(snapshots.some((snapshot) => db.getSnapshotById(snapshot.id)?.content === '# Doc\n\nIn the app.' && snapshot.isManual)).toBe(true)

    // Never again: a later outside edit is not read.
    writeFolderFile(note.id, '# Doc\n\nEdited again.')
    await restart()
    expect((await lifecycle.loadNote({ id: note.id })).text).toBe('# Doc\n\nEdited outside.')
  })

  it('adopts a folder file that has no note, and leaves a frozen note alone', async () => {
    const frozen = await lifecycle.createNote({ initialText: '# Frozen\n\nAs frozen.' })
    db.freezeNoteFamily(frozen.id)
    db.close()
    forgetRetirement()
    writeFolderFile('26-01-01_00-00_ORPHAN', '# Orphan\n\nOnly on disk.')
    writeFolderFile(frozen.id, '# Frozen\n\nChanged on disk.')
    await launch()

    expect((await lifecycle.loadNote({ id: '26-01-01_00-00_ORPHAN' })).text).toBe('# Orphan\n\nOnly on disk.')
    expect((await lifecycle.loadNote({ id: frozen.id })).text).toBe('# Frozen\n\nAs frozen.')
  })

  const backups = () => readdirSync(path.join(dataRoot, 'backups')).filter((name) => name.endsWith('.db')).sort()
  const noteCountIn = (backup: string) => {
    const handle = new Sqlite(path.join(dataRoot, 'backups', backup), { readonly: true })
    const row = handle.prepare('SELECT COUNT(*) AS n FROM note_content').get() as { n: number }
    handle.close()
    return row.n
  }
  // As the first launch after an update finds it.
  const openedByAnotherBuild = () => {
    const handle = new Sqlite(path.join(dataRoot, 'thockdown-notes.db'))
    handle.prepare("UPDATE app_meta SET value = 'another build' WHERE key = 'openedByBuild'").run()
    handle.close()
  }

  it('keeps a backup of the last three launches that found something changed', async () => {
    for (let i = 0; i < 4; i += 1) {
      await lifecycle.createNote({ initialText: `# Note ${i}` })
      await restart()
      await db.backUpAfterLaunch()
    }
    expect(backups()).toEqual(['launch-1.db', 'launch-2.db', 'launch-3.db'])
    const counts = backups().map(noteCountIn)
    // A note and its table of contents.
    expect(counts).toEqual([counts[0], counts[0] - 2, counts[0] - 4])

    await restart()
    await db.backUpAfterLaunch()
    await restart()
    await db.backUpAfterLaunch()
    expect(backups().map(noteCountIn)).toEqual(counts)
  })

  it('takes the backup before another build opens the database, and only that one', async () => {
    await lifecycle.createNote({ initialText: '# Before the update' })
    db.close()
    openedByAnotherBuild()
    await launch()
    const handle = new Sqlite(path.join(dataRoot, 'backups', 'launch-1.db'), { readonly: true })
    expect(handle.prepare("SELECT value FROM app_meta WHERE key = 'openedByBuild'").get()).toEqual({ value: 'another build' })
    handle.close()
    await db.backUpAfterLaunch()
    expect(backups()).toEqual(['launch-1.db'])
  })

  it('backs up a consistent database while notes are being written, and none that was closed on the way', async () => {
    await lifecycle.createNote({ initialText: 'x'.repeat(3_000_000) })
    await restart()
    const backingUp = db.backUpAfterLaunch()
    for (let i = 0; i < 20; i += 1) await lifecycle.createNote({ initialText: 'y'.repeat(400_000) })
    await backingUp
    const handle = new Sqlite(path.join(dataRoot, 'backups', 'launch-1.db'), { readonly: true })
    expect(handle.pragma('integrity_check')).toEqual([{ integrity_check: 'ok' }])
    handle.close()

    await restart()
    const interrupted = db.backUpAfterLaunch()
    db.close()
    await interrupted
    expect(backups().filter((name) => name !== 'launch-pending.db')).toEqual(['launch-1.db'])
    await launch()
  })

  it('keeps the backups of a database that opened when it no longer does, however often it is launched', async () => {
    const note = await lifecycle.createNote({ initialText: '# Safe' })
    await restart()
    await db.backUpAfterLaunch()
    db.close()
    writeFileSync(path.join(dataRoot, 'thockdown-notes.db'), 'not a database '.repeat(1000))
    for (let i = 0; i < 4; i += 1) {
      const broken = new DatabaseService(dataRoot)
      await expect(broken.initialize()).rejects.toThrow()
      broken.close()
    }
    const handle = new Sqlite(path.join(dataRoot, 'backups', 'launch-1.db'), { readonly: true })
    const row = handle.prepare('SELECT content FROM note_content WHERE noteId = ?').get(note.id) as { content: string }
    handle.close()
    expect(row.content).toBe('# Safe')
    // afterEach closes the last instance that opened.
    rmSync(path.join(dataRoot, 'thockdown-notes.db'))
    await launch()
  })

  it('starts without a backup when none can be made', async () => {
    const note = await lifecycle.createNote({ initialText: '# Still here' })
    db.close()
    rmSync(path.join(dataRoot, 'backups'), { recursive: true, force: true })
    writeFileSync(path.join(dataRoot, 'backups'), 'a file where the folder should be')
    const reported = vi.spyOn(console, 'error').mockImplementation(() => {})
    openedByAnotherBuild()
    await launch()
    await db.backUpAfterLaunch()
    expect(reported).toHaveBeenCalled()
    reported.mockRestore()
    expect((await lifecycle.loadNote({ id: note.id })).text).toBe('# Still here')
  })

  it('backs up on demand to a file that opens as a database holding the notes', async () => {
    const note = await lifecycle.createNote({ initialText: '# Backed up' })
    const backupPath = await db.backupNow()
    const handle = new Sqlite(backupPath, { readonly: true })
    const row = handle.prepare('SELECT content FROM note_content WHERE noteId = ?').get(note.id) as { content: string }
    handle.close()
    expect(row.content).toBe('# Backed up')
  })

  it.each(['music', 'texture', 'both'] as const)('backs up and resets incompatible %s tables without touching notes or images', async (kind) => {
    const note = await lifecycle.createNote({ initialText: '# Kept\n\n![image](&1)' })
    const image = Uint8Array.from([...'GIF89a'].map((c) => c.charCodeAt(0)).concat([3, 0, 2, 0, 0, 0, 0]))
    expect(db.importImage({ bytes: image, origin: null })).toEqual({ ok: true, id: '&1' })
    if (kind === 'texture') {
      db.addMusicSongs(3, [{ filePath: '/music/existing.mp3', title: '', artist: '', album: '', durationSec: 0 }])
    }
    db.close()
    const raw = new Sqlite(path.join(dataRoot, 'thockdown-notes.db'))
    if (kind !== 'texture') {
      raw.exec(`
        DROP TABLE music_set_songs;
        DROP TABLE music_songs;
        CREATE TABLE music_songs (
          id INTEGER PRIMARY KEY, filePath TEXT NOT NULL UNIQUE,
          playlistSlot INTEGER NOT NULL, priority INTEGER NOT NULL DEFAULT 1,
          favorability INTEGER NOT NULL DEFAULT 1, title TEXT NOT NULL DEFAULT '',
          artist TEXT NOT NULL DEFAULT '', durationSec REAL NOT NULL DEFAULT 0
        );
        INSERT INTO music_songs (id, filePath, playlistSlot) VALUES (19, '/music/old.mp3', 3);
      `)
    }
    if (kind !== 'music') {
      raw.exec(`
        DROP TABLE texture_pattern_cache;
        CREATE TABLE texture_pattern_cache (
          surface TEXT NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL,
          seed INTEGER NOT NULL, granularity REAL NOT NULL, vSteps INTEGER NOT NULL,
          algorithmVersion INTEGER NOT NULL, data BLOB NOT NULL, mimeType TEXT NOT NULL,
          createdAt INTEGER NOT NULL,
          PRIMARY KEY (surface, width, height, seed, granularity, vSteps, algorithmVersion)
        );
      `)
    }
    raw.close()
    await launch()

    expect((await lifecycle.loadNote({ id: note.id })).text).toBe('# Kept\n\n![image](&1)')
    expect(db.resolveImages(['&1'])['&1']).not.toBeNull()
    const texture = { surface: 'appGrid', width: 8, height: 8, seed: 1, textureStrength: 1, granularity: 1, vSteps: 1, algorithmVersion: 1 } as const
    db.saveTextureCache(texture, { data: new Uint8Array([1]), mimeType: 'image/webp' })
    expect(db.getTextureCache(texture)?.mimeType).toBe('image/webp')
    db.addMusicSongs(3, [{ filePath: '/music/new.mp3', title: '', artist: '', album: '', durationSec: 0 }])

    const backups = readdirSync(path.join(dataRoot, 'backups')).filter((name) => name.startsWith('before-schema-reset-'))
    expect(backups).toHaveLength(1)
    const backup = new Sqlite(path.join(dataRoot, 'backups', backups[0]), { readonly: true })
    expect((backup.prepare('SELECT content FROM note_content WHERE noteId = ?').get(note.id) as { content: string }).content)
      .toBe('# Kept\n\n![image](&1)')
    if (kind !== 'texture') {
      expect(backup.prepare('SELECT filePath FROM music_songs WHERE id = 19').get()).toEqual({ filePath: '/music/old.mp3' })
    }
    backup.close()
    await restart()
    expect(db.getMusicPlaylist(3).map((song) => song.filePath)).toEqual(
      kind === 'texture' ? ['/music/existing.mp3', '/music/new.mp3'] : ['/music/new.mp3'],
    )
    expect(readdirSync(path.join(dataRoot, 'backups')).filter((name) => name.startsWith('before-schema-reset-') && name.endsWith('.db'))).toHaveLength(1)
  })

  it('rolls back the reset if the current schema cannot be created', async () => {
    db.close()
    const raw = new Sqlite(path.join(dataRoot, 'thockdown-notes.db'))
    raw.exec(`
      DROP TABLE music_set_songs;
      DROP TABLE music_songs;
      CREATE TABLE music_songs (id INTEGER PRIMARY KEY, filePath TEXT NOT NULL, playlistSlot INTEGER NOT NULL);
      INSERT INTO music_songs VALUES (19, '/music/old.mp3', 3);
      DROP INDEX idx_chapters_parent_position;
      ALTER TABLE chapters RENAME COLUMN position TO oldPosition;
    `)
    raw.close()
    db = new DatabaseService(dataRoot)
    await expect(db.initialize()).rejects.toThrow()
    db.close()
    const unchanged = new Sqlite(path.join(dataRoot, 'thockdown-notes.db'), { readonly: true })
    expect(unchanged.prepare('SELECT filePath, playlistSlot FROM music_songs WHERE id = 19').get())
      .toEqual({ filePath: '/music/old.mp3', playlistSlot: 3 })
    unchanged.close()
  })

  it('resets duplicate old music set names without losing notes or images', async () => {
    const note = await lifecycle.createNote({ initialText: '# Kept' })
    const image = Uint8Array.from([...'GIF89a'].map((c) => c.charCodeAt(0)).concat([3, 0, 2, 0, 0, 0, 0]))
    db.importImage({ bytes: image, origin: null })
    db.addMusicSongs(3, [{ filePath: '/music/old.mp3', title: '', artist: '', album: '', durationSec: 0 }])
    db.close()
    const raw = new Sqlite(path.join(dataRoot, 'thockdown-notes.db'))
    raw.exec(`
      DROP INDEX idx_music_sets_name;
      UPDATE music_sets SET name = (SELECT name FROM music_sets WHERE id = 2) WHERE id = 3;
    `)
    raw.close()
    await launch()
    expect((await lifecycle.loadNote({ id: note.id })).text).toBe('# Kept')
    expect(db.resolveImages(['&1'])['&1']).not.toBeNull()
    expect(db.getMusicPlaylist(3)).toEqual([])
    db.addMusicSongs(3, [{ filePath: '/music/new.mp3', title: '', artist: '', album: '', durationSec: 0 }])
    expect(db.getMusicPlaylist(3)).toHaveLength(1)
    const backupName = readdirSync(path.join(dataRoot, 'backups')).find((name) => name.startsWith('before-schema-reset-') && name.endsWith('.db'))
    expect(backupName).toBeDefined()
    const backup = new Sqlite(path.join(dataRoot, 'backups', backupName!), { readonly: true })
    expect(backup.prepare('SELECT filePath FROM music_songs').all()).toEqual([{ filePath: '/music/old.mp3' }])
    backup.close()
    await restart()
    expect(db.getMusicPlaylist(3)).toHaveLength(1)
  })
})
