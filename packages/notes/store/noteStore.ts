// THE NOTES IN THE DATABASE: every table a note, its tags, chapters, history
// and pictures are in, and the only code that reads or writes them. Both apps'
// (the desktop's DatabaseService adds its music, layouts and window tables to
// the same file). What a change to a note MEANS is noteLifecycleService.ts's.
import type { CanonicalText } from '@thockdown/visualizer/shared/textSanitization';
import { autoImageNumber, buildNextAutoImageId, IMAGE_REFERENCE_SCANNER_VERSION, normalizeImageId, imageReferencesIn, MAX_STORED_IMAGE_BYTES, type ImageImportRequest, type ImageImportResult, type ImageRenameResult, type StoredImageSummary, renameImageReferences } from '../images/images';
import { sniffImage } from '../images/imageSniff';
import type { ReviewFlagEntry, ReviewFlagWrite, ReviewFlagRemap } from '../editor/reviewFlags';
import { buildNextAutoAssignedId, buildNextAutoChapterId, isAutoAssignedChapterId, isAutoAssignedId, isValidUserAssignedId, normalizeAssignedIdInput } from './assignedIds';
import type { ChapterEntry } from './chapters';
import type { NoteSnapshotEntry } from './noteLifecycle';
import type { NotePlatform } from './notePlatform';
import { normalizeText } from './noteText';
import { snapshotTextFacts } from './snapshotFacts';
import type { SqlDatabase } from './sqlDatabase';
import type { StoredUndoSteps, UndoStepsChange } from './undoSteps';

interface StoredImageRow {
  hash: string;
  mime: string;
  width: number;
  height: number;
  origin: string | null;
  trashed: number;
}

const IMAGE_REFS_SCANNER_KEY = 'imageRefsScannerVersion';
// The highest `&n` a deleted image had, so its number is never given again.
const LAST_RETIRED_IMAGE_NUMBER_KEY = 'lastRetiredImageNumber';

// How many notes use the image in the enclosing query's `images` row, by its
// name or by any name it used to have: a frozen note keeps an old name for
// good, and an open note a rename could not reach until it is next edited.
// Both still show the image (through its alias), so both still use it.
const IMAGE_USE_COUNT = `
  SELECT COUNT(DISTINCT image_refs.noteId) FROM image_refs
  WHERE image_refs.imageId = images.id
     OR image_refs.imageId IN (SELECT oldId FROM image_aliases WHERE image_aliases.imageId = images.id)
`;
// An image is in the trash when it carries the protected 'deleted' tag: the
// same rule as a note, so the trash is one tag everywhere.
const IMAGE_TRASHED = `
  EXISTS (SELECT 1 FROM image_tags JOIN tags ON tags.id = image_tags.tagId
          WHERE image_tags.imageId = images.id AND tags.name = 'deleted')
`;

export const EXTERNAL_TAG = 'EXTERNAL';
export const PROTECTED_TAGS = ['deleted', 'archived', EXTERNAL_TAG] as const;

type NoteRecordRow = {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  contentChecksum: string | null;
  isTemp: number;
  externalPath: string | null;
  hasUnsavedChanges: number;
  syncMode: number;
  assignedId: string | null;
  chapterOnly: number;
  isAutoToc: number;
  isAutoOpenItems: number;
  isTimeless: number;
  chapterParentId: string | null;
  chapterId: string | null;
  detachedChapterParentId: string | null;
};

export type NoteRecord = {
  id: string;
  title: string;
  createdAtMs: number;
  updatedAtMs: number;
  contentChecksum: string | null;
  isTemp: boolean;
  externalPath: string | null;
  hasUnsavedChanges: boolean;
  syncMode: boolean;
  assignedId: string | null;
  chapterOnly: boolean;
  /** True for the one chapter (if any) that's the auto-generated table of contents for its parent's whole chapter family -- see the `isAutoToc` column doc comment in ensureNoteSchema(). */
  isAutoToc: boolean;
  /** True for the one chapter (if any) that's the auto-generated Open Items chapter for its parent's whole chapter family -- see the `isAutoOpenItems` column doc comment in ensureNoteSchema(). */
  isAutoOpenItems: boolean;
  /** True once this note has been frozen in time -- see freezeNoteFamily/the `isTimeless` column doc comment in ensureNoteSchema(). Stamped on every member of a chapter family together (root, every real chapter, the auto-TOC chapter), not cascade-derived from a parent lookup. */
  isTimeless: boolean;
  /** The single note this note is a chapter of, or null when it isn't (any) chapter. DB-derived (see getChapterParent), not navigation state. */
  chapterParentId: string | null;
  /** This chapter's own user-assignable id (the `chapters.chapterId` column -- distinct from `assignedId`/`notes.assignedId`, which is a different, note-level `$id` field a chapterOnly note's own tag bar never exposes a way to set). Null when unset (or when this note isn't a chapter at all). See tabLabels.ts's resolveIdentityLabel for how this resolves to a display label alongside a derived-from-content fallback. */
  chapterId: string | null;
  /** See detachChapter's own doc comment: where a detached chapter was detached FROM, while it's sitting outside the `chapters` table (Trash or an Archive fold-out). `chapterParentId` above is null for a detached chapter (it has no `chapters` row any more), so this is the only way to recover its parent while it's there. Null except during that detached window. */
  detachedChapterParentId: string | null;
};

export function normalizeTagName(rawTag: string): string {
  const normalized = rawTag.trim().toLowerCase().replace(/\s+/g, '-');
  if (normalized === 'external') {
    return EXTERNAL_TAG;
  }
  return normalized;
}

function uniqueNormalizedTags(tags: string[]): string[] {
  return Array.from(new Set(tags.map(normalizeTagName).filter((tag) => tag.length > 0)));
}

function ensureProtectedTagConstraints(tags: string[]): string[] {
  const normalized = uniqueNormalizedTags(tags);
  const archived = normalized.includes('archived');
  const deleted = normalized.includes('deleted');

  if (archived && deleted) {
    return normalized.filter((tag) => tag !== 'archived');
  }

  return normalized;
}

export function withProtectedTagsFirst(tags: string[]): string[] {
  const normalized = ensureProtectedTagConstraints(tags);
  const protectedTags = normalized.filter((tag) => PROTECTED_TAGS.includes(tag as typeof PROTECTED_TAGS[number]));
  const regularTags = normalized.filter((tag) => !PROTECTED_TAGS.includes(tag as typeof PROTECTED_TAGS[number]));
  return [...protectedTags, ...regularTags];
}

function hasExternalTag(tags: string[]): boolean {
  return tags.includes(EXTERNAL_TAG);
}

type NoteContentWrite = {
  id: string;
  title: string;
  text: CanonicalText;
  createdAtMs: number;
  updatedAtMs: number;
  isTemp?: boolean;
  externalPath?: string | null;
  hasUnsavedChanges?: boolean;
  syncMode?: boolean;
  // Piggybacked onto this same write (no extra query) whenever the caller
  // already has a fresh cursor/scroll position on hand -- e.g. the
  // debounced note-text save queue, which already fires ~350ms after
  // typing pauses regardless. Optional and left null by every other
  // caller (createNote, external sync, snapshot branching, ...), which
  // must NOT clobber whatever position is already persisted -- the
  // ON CONFLICT clause below COALESCEs against the existing row for
  // exactly that reason. See docs/cm6-parity-hardening-plan.md's
  // "Cursor/scroll persistence redesign" section. Scroll position itself
  // (anchorBlockIndex) is NOT piggybacked here -- per the scroll-sync
  // rewrite's policy, it's written only at explicit leave-editor
  // checkpoints (saveNoteUiState), never on every debounced text save.
  cursorPos?: number | null;
  // Persisted preview-block cache piggybacked onto the same text write.
  // Stored as a JSON blob keyed by the note text's contentChecksum; the
  // renderer validates the checksum/hash before trusting the cache.
  previewBlockCache?: string | null;
};

const SELECT_NOTE_RECORD = `
  SELECT n.id, n.title, n.createdAt, n.updatedAt, n.contentChecksum, n.isTemp, n.externalPath, n.hasUnsavedChanges, n.syncMode,
    n.assignedId, n.chapterOnly, n.isAutoToc, n.isAutoOpenItems, n.isTimeless, n.detachedChapterParentId,
    c.parentNoteId AS chapterParentId, c.chapterId
  FROM notes n
  LEFT JOIN chapters c ON c.chapterNoteId = n.id`;

/** The newest of a note's undo steps, where they lead to its text as it is. */
const SELECT_LAST_UNDO_STEP = `(
    SELECT step FROM note_undo_steps
    WHERE noteId = n.id AND isUndone = 0 AND n.undoChecksum = n.contentChecksum
    ORDER BY place DESC LIMIT 1
  )`;

function noteRecordOf(row: NoteRecordRow): NoteRecord {
  return {
    id: row.id,
    title: row.title,
    createdAtMs: parseIsoToMs(row.createdAt),
    updatedAtMs: parseIsoToMs(row.updatedAt),
    contentChecksum: row.contentChecksum,
    isTemp: Boolean(row.isTemp),
    externalPath: row.externalPath,
    hasUnsavedChanges: Boolean(row.hasUnsavedChanges),
    syncMode: Boolean(row.syncMode),
    assignedId: row.assignedId,
    chapterOnly: Boolean(row.chapterOnly),
    isAutoToc: Boolean(row.isAutoToc),
    isAutoOpenItems: Boolean(row.isAutoOpenItems),
    isTimeless: Boolean(row.isTimeless),
    chapterParentId: row.chapterParentId,
    chapterId: row.chapterId,
    detachedChapterParentId: row.detachedChapterParentId,
  };
}

function refuseTimeless({ id, isTimeless }: NoteRecord): void {
  if (isTimeless) throw new Error(`Note ${id} is timeless and cannot be altered until it's unfrozen`);
}

function parseIsoToMs(value: string): number {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : Date.now();
}


export class NoteStore<Database extends SqlDatabase = SqlDatabase> {
  /** The revision this run's record of note changes starts from (trackNoteChanges). */
  private firstNoteRevision = 0;
  /** Null until the app has opened it, and once it is closed. */
  protected db: Database | null = null;

  constructor(readonly platform: NotePlatform) {}

  /** Generic app-level key/value read -- see app_meta's own schema comment. Null when the key has never been set. */
  getAppMeta(key: string): string | null {
    const db = this.requireDb();
    const row = db.prepare('SELECT value FROM app_meta WHERE key = ?').get(key) as { value: string } | undefined;
    return row?.value ?? null;
  }

  /** Generic app-level key/value write -- see app_meta's own schema comment. Upsert (INSERT..ON CONFLICT UPDATE), so safe to call whether or not the key already exists. */
  setAppMeta(key: string, value: string): void {
    const db = this.requireDb();
    db.prepare('INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
  }

  /**
   * Replaces note ids that the link grammar cannot express with provisional
   * ones.
   *
   * Two kinds exist in older databases: ids beginning with a digit (the old
   * title-derivation could produce them from a title like "2024 Budget"), and
   * the previous auto format. Both are unreachable now -- a link starting
   * `$2024...` reads as an auto id and finds nothing -- so leaving them alone
   * means silently broken links rather than a tidy migration.
   *
   * The name is lost in the digit-leading case, which is why this is limited
   * to ids that genuinely cannot be linked to: anything the grammar can still
   * express is left exactly as the user left it.
   */
  private repairUnlinkableNoteAssignedIds(): number {
    const db = this.requireDb();
    const rows = db.prepare('SELECT id, assignedId FROM notes WHERE assignedId IS NOT NULL')
      .all() as Array<{ id: string; assignedId: string }>;
    const broken = rows.filter((row) => {
      const value = row.assignedId.trim();
      if (value.length === 0) return true;
      if (isAutoAssignedId(value)) return false;
      return !isValidUserAssignedId(value);
    });
    if (broken.length === 0) return 0;

    const taken = this.listUsedAssignedIds();
    for (const row of broken) taken.delete(row.assignedId.trim());
    const update = db.prepare('UPDATE notes SET assignedId = ? WHERE id = ?');
    const tx = db.transaction(() => {
      for (const row of broken) {
        const replacement = buildNextAutoAssignedId(taken);
        update.run(replacement, row.id);
        taken.add(replacement);
        console.warn('[db] replaced a note id the link grammar cannot express', { noteId: row.id, was: row.assignedId, now: replacement });
      }
    });
    tx();
    return broken.length;
  }

  /**
   * Gives every chapter that still has no id a provisional one, numbered per
   * parent.
   *
   * Same reason as the note-side counterpart: ids are assigned at birth now,
   * so only chapters created BEFORE that shipped are id-less. Until they are
   * backfilled, chapter pills and the auto-TOC still fall back to a
   * content-derived snippet for them -- the last path that renders an unnamed
   * thing in italics for a reason unrelated to being provisional.
   *
   * A frozen (timeless) family is skipped rather than repaired: writing to one
   * is rejected outright (assertNotTimeless), and the sealed User Guide sets
   * its own chapter ids explicitly anyway.
   */
  private backfillMissingChapterIds(): number {
    const db = this.requireDb();
    const rows = db.prepare([
      'SELECT c.parentNoteId AS parentNoteId, c.chapterNoteId AS chapterNoteId',
      '  FROM chapters c',
      '  JOIN notes n ON n.id = c.parentNoteId',
      '  JOIN notes cn ON cn.id = c.chapterNoteId',
      ' WHERE c.chapterId IS NULL',
      '   AND COALESCE(n.isTimeless, 0) = 0',
      // The auto-TOC and Open Items chapters never get a number -- see
      // addChapter. Backfilling them would take §1 from the first real chapter
      // on every existing note, which is the same bug one launch later.
      '   AND COALESCE(cn.isAutoToc, 0) = 0',
      '   AND COALESCE(cn.isAutoOpenItems, 0) = 0',
      ' ORDER BY c.parentNoteId ASC, c.position ASC',
    ].join('\n')).all() as Array<{ parentNoteId: string; chapterNoteId: string }>;
    if (rows.length === 0) return 0;

    const takenByParent = new Map<string, Set<string>>();
    const update = db.prepare('UPDATE chapters SET chapterId = ? WHERE parentNoteId = ? AND chapterNoteId = ?');
    const tx = db.transaction(() => {
      for (const row of rows) {
        let taken = takenByParent.get(row.parentNoteId);
        if (!taken) {
          // Read once per parent, then fed forward: the ids written in this
          // loop are not in the snapshot the query above returned.
          taken = this.listUsedChapterIds(row.parentNoteId);
          takenByParent.set(row.parentNoteId, taken);
        }
        const provisional = buildNextAutoChapterId(taken);
        update.run(provisional, row.parentNoteId, row.chapterNoteId);
        taken.add(provisional);
      }
    });
    tx();
    return rows.length;
  }

  /**
   * Gives every real note that still has no id a provisional `NOTE-#n`.
   *
   * Notes created before ids were assigned at birth have `assignedId: NULL`,
   * and the UI used to paper over that by displaying a live-derived snippet of
   * the note's first line in italics. That fallback now collides visually with
   * the provisional-id styling (both italic, for different reasons), and more
   * importantly it means the invariant "no note is without some form of id"
   * would only hold for notes created after the feature shipped.
   *
   * Lives in sanitizeNotes rather than a one-shot migration so it also
   * repairs databases that arrive from anywhere else (a restore, a copy from
   * an older install, a file synced in) instead of only the local upgrade
   * path. Idempotent: once every note has an id it selects nothing.
   *
   * Chapter-only notes are excluded -- a chapter has no tab identity of its
   * own and must not consume NOTE-#n numbers (see NoteLifecycleService's
   * newChapter).
   */
  private backfillMissingNoteAssignedIds(): number {
    const db = this.requireDb();
    const rows = db.prepare(`
      SELECT id FROM notes
      WHERE assignedId IS NULL
        AND COALESCE(chapterOnly, 0) = 0
      ORDER BY createdAt ASC
    `).all() as Array<{ id: string }>;
    if (rows.length === 0) return 0;

    const taken = this.listUsedAssignedIds();
    const update = db.prepare('UPDATE notes SET assignedId = ? WHERE id = ?');
    const tx = db.transaction(() => {
      for (const row of rows) {
        const provisional = buildNextAutoAssignedId(taken);
        update.run(provisional, row.id);
        // Feed each new id straight back in, so the next iteration sees it --
        // listUsedAssignedIds was read once, before any of these writes.
        taken.add(provisional);
      }
    });
    tx();
    return rows.length;
  }

  /** Repairs what an older build, or a restored copy, left wrong. Nothing here can lose a note's text. */
  protected sanitizeNotes(): { orphanedContentRows: number; backfilledNoteIds: number; backfilledChapterIds: number; repairedNoteIds: number } {
    const repairedNoteIds = this.repairUnlinkableNoteAssignedIds();
    const backfilledNoteIds = this.backfillMissingNoteAssignedIds();
    const backfilledChapterIds = this.backfillMissingChapterIds();
    // Every deletion takes the stored text with it (removeStoredContent).
    const orphanedContentRows = this.requireDb().prepare('DELETE FROM note_content WHERE noteId NOT IN (SELECT id FROM notes)').run().changes;
    return { orphanedContentRows, backfilledNoteIds, backfilledChapterIds, repairedNoteIds };
  }

  runSanityChecks(): {
    normalizedTagOrderCount: number;
    orphanedTagRows: number;
  } {
    const db = this.requireDb();

    const orphanedTagRows = Number((db.prepare(`
      SELECT COUNT(*) AS c
      FROM note_tags nt
      LEFT JOIN notes n ON n.id = nt.noteId
      LEFT JOIN tags t ON t.id = nt.tagId
      WHERE n.id IS NULL OR t.id IS NULL
    `).get() as { c: number }).c);

    const normalizedTagOrderCount = this.normalizeAllTagPositions();

    return {
      normalizedTagOrderCount,
      orphanedTagRows,
    };
  }

  /**
   * Throws if `noteId` is currently timeless -- the single guard called at
   * the top of every method that alters an existing note's content, tags,
   * chapters, id, or snapshots (see the `isTimeless` column doc comment
   * above). `freezeNoteFamily`/`unfreezeNoteFamily` themselves are the one
   * exempt path; clearing the flag is the only permitted alteration while
   * timeless. Real database-layer protection, not just a renderer-side
   * disabled affordance -- a bypassed or forgotten UI guard still can't get
   * a mutation through.
   */
  private assertNotTimeless(noteId: string): void {
    const record = this.getNoteRecord(noteId);
    if (record) refuseTimeless(record);
  }

  /** Creates or updates a note, putting its text in canonical form first. */
  upsertNoteContent(input: Omit<NoteContentWrite, 'text'> & { text: string }): void {
    this.writeNoteContent({ ...input, text: normalizeText(input.text) });
  }

  /** Creates or updates a note whose text is already canonical. */
  writeNoteContent(input: NoteContentWrite): void {
    this.assertNotTimeless(input.id);
    // The row carries the text's checksum and dates: both or neither.
    this.transact(() => this.putNoteContent(input));
  }

  /** Stores notes there were none of before, all or none. Asks the database nothing per note. */
  addNotes(notes: readonly NoteContentWrite[]): void {
    this.transact(() => { for (const note of notes) this.putNoteContent(note); });
  }

  /** `writeNoteContent`'s writes, in a transaction of the caller's, who knows that the note may be changed. */
  private putNoteContent(input: NoteContentWrite): void {
    const db = this.requireDb();
    const createdAtIso = new Date(input.createdAtMs).toISOString();
    const updatedAtIso = new Date(input.updatedAtMs).toISOString();
    const contentChecksum = this.platform.sha256(input.text);
    const isTemp = input.isTemp ? 1 : 0;
    const hasUnsavedChanges = input.hasUnsavedChanges ? 1 : 0;
    const syncMode = input.syncMode ? 1 : 0;
    const cursorPos = Number.isFinite(input.cursorPos) ? Math.max(0, Math.round(input.cursorPos as number)) : null;

    db.prepare(`
      INSERT INTO notes (
        id,
        title,
        createdAt,
        updatedAt,
        lastEdited,
        contentChecksum,
        isTemp,
        externalPath,
        hasUnsavedChanges,
        syncMode,
        cursorPos
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        title = excluded.title,
        createdAt = excluded.createdAt,
        updatedAt = excluded.updatedAt,
        lastEdited = excluded.lastEdited,
        contentChecksum = excluded.contentChecksum,
        isTemp = excluded.isTemp,
        externalPath = excluded.externalPath,
        hasUnsavedChanges = excluded.hasUnsavedChanges,
        syncMode = excluded.syncMode,
        cursorPos = COALESCE(excluded.cursorPos, notes.cursorPos)
    `).run(
      input.id,
      input.title,
      createdAtIso,
      updatedAtIso,
      updatedAtIso,
      contentChecksum,
      isTemp,
      input.externalPath ?? null,
      hasUnsavedChanges,
      syncMode,
      cursorPos,
    );
    if (input.previewBlockCache) this.writeBlockMap(input.id, input.previewBlockCache);

    this.writeStoredContent(input.id, input.title, input.text);
  }

  /**
   * Stores a note's text and, with it, what that changed in the note's undo
   * steps. They count for that text alone (`undoChecksum`): a text stored
   * without its steps leaves the older ones behind, which are then neither
   * read nor added to. Here, without a `change`, that holds even when the text
   * is the one they were stored for: the caller's own steps have gone on, and
   * what it says next has changed is said of those.
   */
  saveNoteWithUndoSteps({ id, title, text }: Pick<NoteContentWrite, 'id' | 'title' | 'text'>, change: UndoStepsChange | null): void {
    const record = this.getNoteRecord(id);
    if (!record) throw new Error(`Note ${id} does not exist`);
    refuseTimeless(record);
    const db = this.requireDb();
    this.transact(() => {
      db.prepare(`
        DELETE FROM note_undo_steps
        WHERE noteId = ? AND NOT EXISTS (SELECT 1 FROM notes WHERE id = noteId AND undoChecksum = contentChecksum)
      `).run(id);
      this.putNoteContent({ id, title, text, createdAtMs: record.createdAtMs, updatedAtMs: Date.now() });
      if (!change) {
        db.prepare('UPDATE notes SET undoChecksum = NULL WHERE id = ?').run(id);
        return;
      }
      for (const [isUndone, stack] of [[0, change.done], [1, change.undone]] as const) {
        if (!stack) continue;
        db.prepare('DELETE FROM note_undo_steps WHERE noteId = ? AND isUndone = ? AND (place < ? OR place >= ?)').run(id, isUndone, stack.from, stack.keptTo);
        const insert = db.prepare('INSERT INTO note_undo_steps (noteId, isUndone, place, step) VALUES (?, ?, ?, ?)');
        stack.steps.forEach((step, index) => insert.run(id, isUndone, stack.keptTo + index, step));
      }
      db.prepare('UPDATE notes SET undoChecksum = contentChecksum WHERE id = ?').run(id);
    });
  }

  /** A note's text with the undo steps that lead to it, or null when there is no such note. */
  readNoteWithUndoSteps(noteId: string): { text: string; steps: StoredUndoSteps } | null {
    const db = this.requireDb();
    const note = db.prepare('SELECT content FROM notes LEFT JOIN note_content ON noteId = id WHERE id = ?').get(noteId) as { content: string | null } | undefined;
    if (!note) return null;
    const rows = db.prepare(`
      SELECT isUndone, place, step FROM note_undo_steps
      WHERE noteId = ? AND EXISTS (SELECT 1 FROM notes WHERE id = noteId AND undoChecksum = contentChecksum)
      ORDER BY isUndone, place
    `).all(noteId) as Array<{ isUndone: number; place: number; step: string }>;
    const stackOf = (isUndone: number) => {
      const steps = rows.filter((row) => row.isUndone === isUndone);
      return { from: steps[0]?.place ?? 0, steps: steps.map(({ step }) => step) };
    };
    return { text: note.content ?? '', steps: { done: stackOf(0), undone: stackOf(1) } };
  }

  listNoteRecords(): NoteRecord[] {
    const rows = this.requireDb().prepare(`${SELECT_NOTE_RECORD} ORDER BY n.updatedAt DESC`).all() as NoteRecordRow[];
    return rows.map(noteRecordOf);
  }

  hasNotesOtherThan(noteIds: ReadonlySet<string>): boolean {
    return this.requireDb().prepare('SELECT 1 FROM notes WHERE id NOT IN (SELECT value FROM json_each(?)) LIMIT 1').get(JSON.stringify([...noteIds])) !== undefined;
  }

  /**
   * What the notes list shows of every note, or, given the revision an
   * earlier listing ended with, of the notes changed since then and the ids
   * of the ones gone. See `trackNoteChanges` for how a change is noticed.
   */
  readNoteListing(since?: number): {
    revision: number;
    isWhole: boolean;
    notes: Array<{ record: NoteRecord; text: string; tags: string[]; lastUndoStep: string | null }>;
    deletedIds: string[];
  } {
    const db = this.requireDb();
    return db.transaction(() => {
      const revision = (db.prepare("SELECT seq FROM temp.sqlite_sequence WHERE name = 'note_changes'").get() as { seq: number }).seq;
      // A revision from before this database was opened says nothing about what changed since.
      const isWhole = since === undefined || since < this.firstNoteRevision || since > revision;
      const changed = isWhole ? '' : 'IN (SELECT noteId FROM note_changes WHERE revision > @since)';
      const args = isWhole ? {} : { since };

      const rows = db.prepare(`
        ${SELECT_NOTE_RECORD.replace('SELECT ', `SELECT nc.content, ${SELECT_LAST_UNDO_STEP} AS lastUndoStep, `).replace('FROM notes n', 'FROM notes n LEFT JOIN note_content nc ON nc.noteId = n.id')}
        ${isWhole ? '' : `WHERE n.id ${changed}`}
        ORDER BY n.updatedAt DESC
      `).all(args) as Array<NoteRecordRow & { content: string | null; lastUndoStep: string | null }>;
      const tagsById = new Map<string, string[]>();
      const tagRows = db.prepare(`
        SELECT nt.noteId, t.name FROM note_tags nt JOIN tags t ON t.id = nt.tagId
        ${isWhole ? '' : `WHERE nt.noteId ${changed}`}
        ORDER BY nt.noteId, nt.position
      `).all(args) as Array<{ noteId: string; name: string }>;
      for (const { noteId, name } of tagRows) {
        const tags = tagsById.get(noteId);
        if (tags) tags.push(name);
        else tagsById.set(noteId, [name]);
      }
      return {
        revision,
        isWhole,
        notes: rows.map((row) => ({
          record: noteRecordOf(row),
          text: row.content ?? this.readStoredNoteContent(row.id) ?? '',
          tags: tagsById.get(row.id) ?? [],
          lastUndoStep: row.lastUndoStep,
        })),
        deletedIds: isWhole ? [] : (db.prepare('SELECT noteId FROM note_changes WHERE revision > @since AND noteId NOT IN (SELECT id FROM notes)')
          .all(args) as Array<{ noteId: string }>).map((row) => row.noteId),
      };
    })();
  }

  /**
   * Notices every change to what the notes list shows of a note, whichever
   * statement makes it: triggers write the note's id to a table of this
   * connection's own, under a revision that only goes up. So a listing can
   * ask for what changed instead of reading the library, and no code that
   * changes a note has to know about it. Not saved with the database; the
   * revisions start from the clock, so one from an earlier run is recognized.
   *
   * Each trigger deletes before it inserts rather than replacing: an OR
   * IGNORE on the statement that fired it would override an OR REPLACE.
   */
  protected trackNoteChanges(): void {
    const db = this.requireDb();
    this.firstNoteRevision = Date.now() * 1000;
    const shown = 'title, createdAt, updatedAt, isTemp, externalPath, hasUnsavedChanges, syncMode, assignedId, chapterOnly, isAutoToc, isAutoOpenItems, isTimeless, detachedChapterParentId';
    const triggers = ([
      ['notes', 'id', shown],
      ['note_content', 'noteId', null],
      ['note_tags', 'noteId', null],
      ['chapters', 'chapterNoteId', 'parentNoteId, chapterNoteId, chapterId'],
    ] as const).flatMap(([table, idColumn, columns]) => (['INSERT', 'UPDATE', 'DELETE'] as const).map((event) => {
      const id = `${event === 'DELETE' ? 'OLD' : 'NEW'}.${idColumn}`;
      return `
        CREATE TEMP TRIGGER note_changed_${table}_${event} AFTER ${event}${event === 'UPDATE' && columns ? ` OF ${columns}` : ''} ON main.${table} BEGIN
          DELETE FROM note_changes WHERE noteId = ${id};
          INSERT INTO note_changes (noteId) VALUES (${id});
        END;
      `;
    }));
    db.exec(`
      CREATE TEMP TABLE note_changes (
        revision INTEGER PRIMARY KEY AUTOINCREMENT,
        noteId TEXT NOT NULL UNIQUE
      );
      INSERT INTO temp.sqlite_sequence (name, seq) VALUES ('note_changes', ${this.firstNoteRevision});
      ${triggers.join('')}
      CREATE TEMP TRIGGER note_changed_tag_name AFTER UPDATE OF name ON main.tags BEGIN
        DELETE FROM note_changes WHERE noteId IN (SELECT noteId FROM note_tags WHERE tagId = NEW.id);
        INSERT INTO note_changes (noteId) SELECT noteId FROM note_tags WHERE tagId = NEW.id;
      END;
    `);
  }

  getNoteRecord(noteId: string): NoteRecord | null {
    const row = this.requireDb().prepare(`${SELECT_NOTE_RECORD} WHERE n.id = ?`).get(noteId) as NoteRecordRow | undefined;
    return row ? noteRecordOf(row) : null;
  }

  /** Marks (or unmarks) a note as existing only to be shown as a chapter -- see the `chapterOnly` column doc comment in ensureNoteSchema(). */
  setNoteChapterOnly(noteId: string, value: boolean): void {
    const db = this.requireDb();
    db.prepare('UPDATE notes SET chapterOnly = ? WHERE id = ?').run(value ? 1 : 0, noteId);
  }

  /** Marks (or unmarks) a note as the auto-generated table-of-contents chapter -- see the `isAutoToc` column doc comment in ensureNoteSchema(). */
  setNoteAutoToc(noteId: string, value: boolean): void {
    const db = this.requireDb();
    db.prepare('UPDATE notes SET isAutoToc = ? WHERE id = ?').run(value ? 1 : 0, noteId);
  }

  /** The parent's current auto-TOC chapter, if it has one, or null. Scans its own chapters rather than a global lookup -- isAutoToc is only ever meaningful in the context of one parent's family. */
  getAutoTocChapterNoteId(parentNoteId: string): string | null {
    const db = this.requireDb();
    const row = db.prepare(`
      SELECT c.chapterNoteId AS chapterNoteId
      FROM chapters c
      JOIN notes n ON n.id = c.chapterNoteId
      WHERE c.parentNoteId = ? AND n.isAutoToc = 1
      LIMIT 1
    `).get(parentNoteId) as { chapterNoteId: string } | undefined;
    return row?.chapterNoteId ?? null;
  }

  /** Marks (or unmarks) a note as the auto-generated Open Items chapter -- see the `isAutoOpenItems` column doc comment in ensureNoteSchema(). */
  setNoteAutoOpenItems(noteId: string, value: boolean): void {
    const db = this.requireDb();
    db.prepare('UPDATE notes SET isAutoOpenItems = ? WHERE id = ?').run(value ? 1 : 0, noteId);
  }

  /** The parent's current auto-Open-Items chapter, if it has one, or null. Mirrors getAutoTocChapterNoteId. */
  getAutoOpenItemsChapterNoteId(parentNoteId: string): string | null {
    const db = this.requireDb();
    const row = db.prepare(`
      SELECT c.chapterNoteId AS chapterNoteId
      FROM chapters c
      JOIN notes n ON n.id = c.chapterNoteId
      WHERE c.parentNoteId = ? AND n.isAutoOpenItems = 1
      LIMIT 1
    `).get(parentNoteId) as { chapterNoteId: string } | undefined;
    return row?.chapterNoteId ?? null;
  }

  /**
   * Freezes `rootNoteId` and its whole chapter family (every row
   * `listChaptersForNote` currently returns, which already includes the
   * auto-TOC/auto-Open-Items chapters if present -- they're ordinary
   * `chapters` rows like any other) in one transaction: stamps `isTimeless`
   * on each member and permanently clears each member's own snapshot
   * history. Deliberately re-reads membership fresh each call rather than
   * caching it anywhere -- a chapter detached before freezing was never a
   * live chapter at freeze time, so it's correctly left out (and left
   * mutable) by this same "current state" read.
   */
  freezeNoteFamily(rootNoteId: string): void {
    const db = this.requireDb();
    const memberIds = [rootNoteId, ...this.listChaptersForNote(rootNoteId).map((chapter) => chapter.chapterNoteId)];
    const tx = db.transaction(() => {
      for (const memberId of memberIds) {
        db.prepare('UPDATE notes SET isTimeless = 1 WHERE id = ?').run(memberId);
        db.prepare('DELETE FROM note_snapshots WHERE noteId = ?').run(memberId);
      }
    });
    tx();
  }

  /**
   * The other half of freezeNoteFamily: clears `isTimeless` on `rootNoteId`
   * and every one of its current chapters. History stays gone -- freezing
   * already deleted it, and there's nothing to restore.
   */
  unfreezeNoteFamily(rootNoteId: string): void {
    const db = this.requireDb();
    const memberIds = [rootNoteId, ...this.listChaptersForNote(rootNoteId).map((chapter) => chapter.chapterNoteId)];
    const tx = db.transaction(() => {
      for (const memberId of memberIds) {
        db.prepare('UPDATE notes SET isTimeless = 0 WHERE id = ?').run(memberId);
      }
    });
    tx();
  }

  // ── Note internal IDs (tab-bar labels) ──────────────────────────────────

  /**
   * All internal IDs currently in use, optionally excluding one note (so a
   * note can keep its own current ID without colliding with itself when
   * re-resolving uniqueness).
   */
  private listUsedAssignedIds(excludeNoteId?: string): Set<string> {
    const db = this.requireDb();
    const rows = excludeNoteId
      ? db.prepare('SELECT assignedId FROM notes WHERE assignedId IS NOT NULL AND id != ?').all(excludeNoteId) as Array<{ assignedId: string }>
      : db.prepare('SELECT assignedId FROM notes WHERE assignedId IS NOT NULL').all() as Array<{ assignedId: string }>;
    return new Set(rows.map((row) => row.assignedId));
  }

  /**
   * Resolves `requestedBase` to a value that isn't already taken by another
   * note. Collisions get an incremental "-2", "-3", ... suffix appended.
   */
  private resolveUniqueAssignedId(requestedBase: string, excludeNoteId?: string): string {
    const used = this.listUsedAssignedIds(excludeNoteId);
    if (!used.has(requestedBase)) return requestedBase;

    let attempt = 2;
    while (used.has(`${requestedBase}-${attempt}`)) {
      attempt += 1;
    }
    return `${requestedBase}-${attempt}`;
  }

  /**
   * Explicitly assigns an internal ID to a note (the `$id` entry path).
   * Always overwrites any existing value. Returns the final, collision-
   * resolved ID that was actually stored.
   */
  /**
   * Gives a note the lowest free provisional id (`NOTE-#n`, see
   * assignedIds.ts). Every note gets one at creation so the tab bar and
   * tag bar always have something concrete to show, and so "has the user
   * committed to an id?" stays a question about the id's SHAPE rather than
   * about its presence -- no separate flag to keep in sync.
   */
  assignProvisionalNoteId(noteId: string): string {
    const db = this.requireDb();
    const provisional = buildNextAutoAssignedId(this.listUsedAssignedIds(noteId));
    db.prepare('UPDATE notes SET assignedId = ? WHERE id = ?').run(provisional, noteId);
    return provisional;
  }

  setNoteAssignedId(noteId: string, requestedRaw: string): string {
    this.assertNotTimeless(noteId);
    const db = this.requireDb();
    const normalized = normalizeAssignedIdInput(requestedRaw);
    // A user-chosen id may not begin with a digit or either sigil -- that is
    // what keeps `$12` from having two readings (see isValidUserAssignedId).
    // An auto-shaped request is allowed through deliberately: typing it is how
    // a user hands a note back to provisional state, and it still goes through
    // the collision resolution below like anything else.
    if (normalized.length > 0 && !isValidUserAssignedId(normalized) && !isAutoAssignedId(normalized)) {
      return this.getNoteRecord(noteId)?.assignedId ?? this.assignProvisionalNoteId(noteId);
    }
    // An empty request used to fall back to an id derived from the note's
    // TITLE -- the last living piece of the pre-provisional-id system, and a
    // silent third source of ids nobody asked for (a note cleared its id and
    // got named after its own first line). Every caller now sends either a
    // real id or a provisional one; an empty request means "hand it back", so
    // it resolves to the next free NOTE-#n instead.
    const base = normalized.length > 0 ? normalized : buildNextAutoAssignedId(this.listUsedAssignedIds(noteId));
    const resolved = this.resolveUniqueAssignedId(base, noteId);
    db.prepare('UPDATE notes SET assignedId = ? WHERE id = ?').run(resolved, noteId);
    return resolved;
  }

  // ── Chapters (a note's ordered sub-notes) ────────────────────────────────

  /** This parent note's chapters, in order. Deliberately no UNIQUE(parentNoteId, position) constraint -- see reorderChapters's doc comment, same reasoning as note_tabs above. */
  listChaptersForNote(parentNoteId: string): ChapterEntry[] {
    const db = this.requireDb();
    const rows = db.prepare('SELECT parentNoteId, position, chapterNoteId, chapterId FROM chapters WHERE parentNoteId = ? ORDER BY position ASC').all(parentNoteId) as ChapterEntry[];
    return rows;
  }

  /** Every note's chapters, each note's in order. */
  listAllChapters(): ChapterEntry[] {
    return this.requireDb()
      .prepare('SELECT parentNoteId, position, chapterNoteId, chapterId FROM chapters ORDER BY parentNoteId, position ASC')
      .all() as ChapterEntry[];
  }

  /** The single note this chapter belongs to, or null if `chapterNoteId` isn't currently anyone's chapter. */
  getChapterParent(chapterNoteId: string): string | null {
    const db = this.requireDb();
    const row = db.prepare('SELECT parentNoteId FROM chapters WHERE chapterNoteId = ?').get(chapterNoteId) as { parentNoteId: string } | undefined;
    return row?.parentNoteId ?? null;
  }

  /** Appends `chapterNoteId` as the new last chapter of `parentNoteId`. Used both for a brand-new empty chapter note (createChapterNote) and for a note cloned from a dragged-in note (cloneNoteAsChapter) -- either way this is the sole place a `chapters` row is inserted. Throws if `chapterNoteId` already belongs to a (any) parent -- see idx_chapters_chapterNoteId_unique. */
  addChapter(parentNoteId: string, chapterNoteId: string): ChapterEntry[] {
    this.assertNotTimeless(parentNoteId);
    const db = this.requireDb();
    const { maxPosition } = db.prepare('SELECT MAX(position) AS maxPosition FROM chapters WHERE parentNoteId = ?').get(parentNoteId) as { maxPosition: number | null };
    const nextPosition = maxPosition === null ? 0 : maxPosition + 1;
    // The auto-generated Table of Contents and Open Items chapters are not
    // chapters the reader wrote -- they have their own buttons rather than
    // pills in the strip, and they must not consume a number. Without this
    // the auto-TOC silently took §1 and the first REAL chapter came out as
    // §2, which is what the user sees.
    const chapterRecord = this.getNoteRecord(chapterNoteId);
    if (chapterRecord?.isAutoToc || chapterRecord?.isAutoOpenItems) {
      db.prepare('INSERT INTO chapters (parentNoteId, position, chapterNoteId) VALUES (?, ?, ?)').run(parentNoteId, nextPosition, chapterNoteId);
      return this.listChaptersForNote(parentNoteId);
    }

    // Chapters get a provisional id at birth for the same reason notes do:
    // every pill shows something concrete, and "has the user named this?"
    // stays a question about the id's SHAPE rather than about its presence.
    // Numbered per parent, so each note's chapters start again at §1.
    //
    // This does NOT change what the auto-TOC prints for a chapter that has a
    // `##` heading on its first line: that heading always wins there, and the
    // id is only the fallback for a chapter without one (see
    // buildAutoTocText's rootLabel).
    const provisionalChapterId = buildNextAutoChapterId(this.listUsedChapterIds(parentNoteId));
    db.prepare('INSERT INTO chapters (parentNoteId, position, chapterNoteId, chapterId) VALUES (?, ?, ?, ?)')
      .run(parentNoteId, nextPosition, chapterNoteId, provisionalChapterId);
    return this.listChaptersForNote(parentNoteId);
  }

  /**
   * All chapterIds currently in use among `parentNoteId`'s own chapters,
   * optionally excluding one chapter (so it can keep its current id without
   * colliding with itself when re-resolving uniqueness). Scoped per parent,
   * unlike notes.assignedId's global uniqueness -- the same chapterId text
   * can be reused across different parents' chapter lists.
   */
  private listUsedChapterIds(parentNoteId: string, excludeChapterNoteId?: string): Set<string> {
    const db = this.requireDb();
    const rows = excludeChapterNoteId
      ? db.prepare('SELECT chapterId FROM chapters WHERE parentNoteId = ? AND chapterId IS NOT NULL AND chapterNoteId != ?').all(parentNoteId, excludeChapterNoteId) as Array<{ chapterId: string }>
      : db.prepare('SELECT chapterId FROM chapters WHERE parentNoteId = ? AND chapterId IS NOT NULL').all(parentNoteId) as Array<{ chapterId: string }>;
    return new Set(rows.map((row) => row.chapterId));
  }

  /** Resolves `requestedBase` to a value not already taken by another of `parentNoteId`'s chapters. Collisions get an incremental "-2", "-3", ... suffix, same as resolveUniqueAssignedId. */
  private resolveUniqueChapterId(parentNoteId: string, requestedBase: string, excludeChapterNoteId?: string): string {
    const used = this.listUsedChapterIds(parentNoteId, excludeChapterNoteId);
    if (!used.has(requestedBase)) return requestedBase;

    let attempt = 2;
    while (used.has(`${requestedBase}-${attempt}`)) {
      attempt += 1;
    }
    return `${requestedBase}-${attempt}`;
  }

  /**
   * Explicitly assigns a chapterId to one of `parentNoteId`'s chapters (the
   * chapter bar's right-click-to-assign path). Same normalization as a note's
   * `$id` (normalizeAssignedIdInput), but uniqueness is resolved only against
   * this parent's own other chapters, not globally. An empty/whitespace-only
   * `requestedRaw` clears it back to unassigned (the chapter bar's "···"
   * placeholder) rather than falling back to a derived default -- unlike
   * notes.assignedId, a chapter has no title-derived default to fall back to
   * (its label is otherwise just "§<position>"). Returns the final,
   * collision-resolved id that was actually stored, or null if cleared.
   */
  setChapterId(parentNoteId: string, chapterNoteId: string, requestedRaw: string): string | null {
    this.assertNotTimeless(parentNoteId);
    const db = this.requireDb();
    const normalized = normalizeAssignedIdInput(requestedRaw);
    // Same rule as notes -- see setNoteAssignedId.
    if (normalized.length > 0 && !isValidUserAssignedId(normalized) && !isAutoAssignedChapterId(normalized)) {
      return db.prepare('SELECT chapterId FROM chapters WHERE parentNoteId = ? AND chapterNoteId = ?')
        .get(parentNoteId, chapterNoteId) as { chapterId: string | null } | undefined
        ? (db.prepare('SELECT chapterId FROM chapters WHERE parentNoteId = ? AND chapterNoteId = ?')
            .get(parentNoteId, chapterNoteId) as { chapterId: string | null }).chapterId
        : null;
    }
    // Clearing hands the chapter back a provisional §n rather than leaving it
    // id-less -- the same rule notes follow (setNoteAssignedId). A chapter
    // always has some id; whether the USER chose it is read from its shape.
    const resolved = normalized.length > 0
      ? this.resolveUniqueChapterId(parentNoteId, normalized, chapterNoteId)
      : buildNextAutoChapterId(this.listUsedChapterIds(parentNoteId, chapterNoteId));
    db.prepare('UPDATE chapters SET chapterId = ? WHERE parentNoteId = ? AND chapterNoteId = ?').run(resolved, parentNoteId, chapterNoteId);
    return resolved;
  }

  /** Removes a chapter and closes the gap so every later chapter's position shifts forward by one. */
  removeChapter(parentNoteId: string, chapterNoteId: string): ChapterEntry[] {
    this.assertNotTimeless(parentNoteId);
    const db = this.requireDb();
    const tx = db.transaction(() => {
      const removed = db.prepare('SELECT position FROM chapters WHERE parentNoteId = ? AND chapterNoteId = ?').get(parentNoteId, chapterNoteId) as { position: number } | undefined;
      if (!removed) return;
      db.prepare('DELETE FROM chapters WHERE parentNoteId = ? AND chapterNoteId = ?').run(parentNoteId, chapterNoteId);
      db.prepare('UPDATE chapters SET position = position - 1 WHERE parentNoteId = ? AND position > ?').run(parentNoteId, removed.position);
    });
    tx();
    return this.listChaptersForNote(parentNoteId);
  }

  /**
   * Detaches a chapter from its parent's chapter list -- closing the gap
   * exactly like removeChapter -- but, unlike removeChapter, doesn't touch
   * the note itself: records the parent, position, and chapterId being
   * left behind (detachedChapterParentId/Position/ChapterId, on the note
   * row) so restoreDetachedChapter can put it back exactly where it was,
   * assigned id and all. Tag-agnostic and shared by both of chapters' own
   * protected-tag mechanics: delete (the note keeps existing, tagged
   * 'deleted', reachable through trash) and archive (tagged 'archived',
   * reachable through its parent's fold-out row in the Archive tree, or
   * merged back into the chapter bar view-only when the parent itself is
   * archived -- see App.tsx's useNoteChapters.ts chapter-list assembly) --
   * never used for a genuinely permanent removal
   * (handleCollapseChapterIntoPrevious and friends still call plain
   * removeChapter, immediately followed by deleteNote). A no-op, returning
   * the unchanged chapter list, if `chapterNoteId` isn't currently attached
   * to `parentNoteId`. `rememberedId` is the id to remember instead of the one
   * it has: a backup's archived chapter may share its id with a live chapter,
   * which a chapter still in the list cannot.
   */
  detachChapter(parentNoteId: string, chapterNoteId: string, rememberedId?: string): ChapterEntry[] {
    this.assertNotTimeless(parentNoteId);
    const db = this.requireDb();
    const tx = db.transaction(() => {
      const removed = db.prepare('SELECT position, chapterId FROM chapters WHERE parentNoteId = ? AND chapterNoteId = ?').get(parentNoteId, chapterNoteId) as { position: number; chapterId: string | null } | undefined;
      if (!removed) return;
      db.prepare('DELETE FROM chapters WHERE parentNoteId = ? AND chapterNoteId = ?').run(parentNoteId, chapterNoteId);
      db.prepare('UPDATE chapters SET position = position - 1 WHERE parentNoteId = ? AND position > ?').run(parentNoteId, removed.position);
      // The sequence number is a single global counter (across every
      // parent, not per-parent) -- all that matters is that it strictly
      // increases with each detach, so listChaptersIncludingArchived can
      // sort a parent's own archived chapters back into chronological
      // (most-recently-detached-first) order for its reverse-replay merge.
      const { nextSequence } = db.prepare('SELECT COALESCE(MAX(detachedChapterSequence), 0) + 1 AS nextSequence FROM notes').get() as { nextSequence: number };
      db.prepare('UPDATE notes SET detachedChapterParentId = ?, detachedChapterPosition = ?, detachedChapterChapterId = ?, detachedChapterSequence = ? WHERE id = ?').run(parentNoteId, removed.position, rememberedId ?? removed.chapterId, nextSequence, chapterNoteId);
    });
    tx();
    return this.listChaptersForNote(parentNoteId);
  }

  /**
   * The other half of detachChapter: reattaches a chapter at its remembered
   * position (with its remembered chapterId, if it had one), shifting
   * every chapter at/after that position back by one to make room (same
   * "insert with shift" shape as pinChapterToFront/pinChapterAfterAutoToc,
   * just at an arbitrary position instead of a hardcoded one). The
   * remembered position is clamped to the parent's *current* chapter count
   * first, in case other chapters were added or removed while this one sat
   * detached -- otherwise a stale position past the current end would
   * leave a gap instead of cleanly appending. Tag-agnostic, same as
   * detachChapter -- the caller decides which protected tag (if any) to
   * clear alongside calling this.
   *
   * Returns null (a no-op) if this note has no recorded detachment, or if
   * its remembered parent no longer exists -- in the latter case the
   * dangling pointer is cleared but the note is left detached (still
   * `chapterOnly`, no `chapters` row); it's genuinely unreachable as a
   * chapter at that point, same as any other orphaned chapter
   * (purgeParentlessChapters cleans those up on the next boot).
   */
  restoreDetachedChapter(chapterNoteId: string): { parentNoteId: string; chapters: ChapterEntry[] } | null {
    const db = this.requireDb();
    const note = db.prepare('SELECT detachedChapterParentId, detachedChapterPosition, detachedChapterChapterId FROM notes WHERE id = ?').get(chapterNoteId) as { detachedChapterParentId: string | null; detachedChapterPosition: number | null; detachedChapterChapterId: string | null } | undefined;
    if (!note?.detachedChapterParentId || note.detachedChapterPosition === null) return null;

    const parentNoteId = note.detachedChapterParentId;
    this.assertNotTimeless(parentNoteId);
    const parentExists = db.prepare('SELECT 1 FROM notes WHERE id = ?').get(parentNoteId);
    if (!parentExists) {
      db.prepare('UPDATE notes SET detachedChapterParentId = NULL, detachedChapterPosition = NULL, detachedChapterChapterId = NULL, detachedChapterSequence = NULL WHERE id = ?').run(chapterNoteId);
      return null;
    }

    const chapters = db.transaction(() => {
      const { maxPosition } = db.prepare('SELECT MAX(position) AS maxPosition FROM chapters WHERE parentNoteId = ?').get(parentNoteId) as { maxPosition: number | null };
      const insertPosition = Math.min(note.detachedChapterPosition!, (maxPosition ?? -1) + 1);

      // Its id may have been given to another chapter while it was away. A
      // provisional one is then the next free one, as at birth; one the
      // reader chose is told apart as any other collision is.
      const remembered = note.detachedChapterChapterId;
      const used = this.listUsedChapterIds(parentNoteId);
      const chapterId = remembered !== null && used.has(remembered)
        ? (isAutoAssignedChapterId(remembered) ? buildNextAutoChapterId(used) : this.resolveUniqueChapterId(parentNoteId, remembered))
        : remembered;

      db.prepare('UPDATE chapters SET position = position + 1 WHERE parentNoteId = ? AND position >= ?').run(parentNoteId, insertPosition);
      db.prepare('INSERT INTO chapters (parentNoteId, position, chapterNoteId, chapterId) VALUES (?, ?, ?, ?)').run(parentNoteId, insertPosition, chapterNoteId, chapterId);
      db.prepare('UPDATE notes SET detachedChapterParentId = NULL, detachedChapterPosition = NULL, detachedChapterChapterId = NULL, detachedChapterSequence = NULL WHERE id = ?').run(chapterNoteId);

      return this.listChaptersForNote(parentNoteId);
    })();

    return { parentNoteId, chapters };
  }

  /**
   * The read-only "virtual merge" that lets an *archived* parent's own
   * chapter bar show every chapter, live or archived-and-detached, without
   * writing anything back to the `chapters` table (see detachChapter's own
   * doc comment for why a detached chapter has no row there at all). Takes
   * the parent's live chapters and splices its own archived-and-detached
   * ones back in, one at a time, at each one's own remembered position --
   * but processed in DESCENDING detachedChapterSequence order (the most
   * recently detached one first). That order matters: undoing a sequence
   * of removals in the exact reverse of the order they happened always
   * reconstructs the original list exactly, since each step's clamped
   * insert exactly reverses that step's own removal against the state that
   * existed at that moment -- unlike sorting by remembered position alone,
   * which only happens to be correct when there's just one archived
   * chapter to restore. Purely a rendering-time concern; nothing here
   * writes anything back, so leaving this view (or archiving/restoring
   * another chapter elsewhere) never has to undo it. Only meaningfully
   * different from listChaptersForNote when the parent itself is archived
   * (a non-archived parent's own archived chapters belong in the Archive
   * tree's fold-out instead, built client-side from NoteSummary fields --
   * see App.tsx -- since that ordering is cosmetic, not a reconstruction).
   */
  listChaptersIncludingArchived(parentNoteId: string): ChapterEntry[] {
    const db = this.requireDb();
    const live = this.listChaptersForNote(parentNoteId).sort((a, b) => a.position - b.position);

    const archivedRows = db.prepare(`
      SELECT n.id AS chapterNoteId, n.detachedChapterPosition AS position, n.detachedChapterChapterId AS chapterId
      FROM notes n
      WHERE n.chapterOnly = 1
        AND n.detachedChapterParentId = ?
        AND n.id IN (
          SELECT nt.noteId FROM note_tags nt
          JOIN tags t ON nt.tagId = t.id
          WHERE t.name = 'archived'
        )
      ORDER BY n.detachedChapterSequence DESC
    `).all(parentNoteId) as Array<{ chapterNoteId: string; position: number; chapterId: string | null }>;

    let merged = live;
    for (const row of archivedRows) {
      const insertAt = Math.min(row.position, merged.length);
      merged = [
        ...merged.slice(0, insertAt),
        { parentNoteId, position: row.position, chapterNoteId: row.chapterNoteId, chapterId: row.chapterId },
        ...merged.slice(insertAt),
      ];
    }

    return merged.map((chapter, index) => ({ ...chapter, position: index }));
  }

  /** Rewrites every chapter's position from an explicit final order -- used for drag-reorder. No UNIQUE(parentNoteId, position) constraint (mirroring reorderNoteTabs) since a straight per-row position rewrite can transiently collide mid-transaction otherwise. */
  reorderChapters(parentNoteId: string, orderedChapterNoteIds: string[]): ChapterEntry[] {
    this.assertNotTimeless(parentNoteId);
    const db = this.requireDb();
    const tx = db.transaction(() => {
      orderedChapterNoteIds.forEach((chapterNoteId, index) => {
        db.prepare('UPDATE chapters SET position = ? WHERE parentNoteId = ? AND chapterNoteId = ?').run(index, parentNoteId, chapterNoteId);
      });
    });
    tx();
    return this.listChaptersForNote(parentNoteId);
  }

  /**
   * Forces `chapterNoteId` to position 0 among `parentNoteId`'s chapters,
   * shifting every other chapter back by one -- used once, right after the
   * auto-TOC chapter is created, to pin it first. Ordinary drag-reorder
   * (useNoteChapters.ts) never moves it again after that: the chapter bar
   * excludes it from the draggable/droppable set entirely, so this method
   * only ever needs to run at creation time, not on every regeneration.
   */
  pinChapterToFront(parentNoteId: string, chapterNoteId: string): ChapterEntry[] {
    const db = this.requireDb();
    const tx = db.transaction(() => {
      db.prepare('UPDATE chapters SET position = position + 1 WHERE parentNoteId = ? AND chapterNoteId != ?').run(parentNoteId, chapterNoteId);
      db.prepare('UPDATE chapters SET position = 0 WHERE parentNoteId = ? AND chapterNoteId = ?').run(parentNoteId, chapterNoteId);
    });
    tx();
    return this.listChaptersForNote(parentNoteId);
  }

  /**
   * Forces `chapterNoteId` to position 1 -- right after the auto-TOC
   * chapter, which is guaranteed to already exist by the time an auto-Open-
   * Items chapter is ever created (Open Items requires at least one real
   * chapter to aggregate across, the exact same precondition regenerateAutoTocChapter
   * already requires, so TOC is always created first). Every other chapter
   * (positions 1+) shifts back by one; the auto-TOC chapter at position 0 is
   * untouched.
   */
  pinChapterAfterAutoToc(parentNoteId: string, chapterNoteId: string): ChapterEntry[] {
    const db = this.requireDb();
    const tx = db.transaction(() => {
      db.prepare('UPDATE chapters SET position = position + 1 WHERE parentNoteId = ? AND chapterNoteId != ? AND position >= 1').run(parentNoteId, chapterNoteId);
      db.prepare('UPDATE chapters SET position = 1 WHERE parentNoteId = ? AND chapterNoteId = ?').run(parentNoteId, chapterNoteId);
    });
    tx();
    return this.listChaptersForNote(parentNoteId);
  }

  /**
   * The stored text of a note whose content lives in the database rather than
   * in a file of its own (a temp/external note).
   *
   * ## The inversion this used to have
   *
   * It read the NEWEST SNAPSHOT first and fell back to the stored content.
   * That made an external note's current text a function of its own history:
   * `note_snapshots` is the timeline, and the timeline was deciding what the
   * document said. It mostly worked only because the save queue writes a
   * snapshot on every save, so the newest row usually happened to match --
   * but it meant that adding any snapshot could change the note's content,
   * and it left "the original" and "the current text" as two competing
   * guesses over one undifferentiated table.
   *
   * History is derived from content, never the reverse. So the stored content
   * (`note_content`, written by upsertNoteContent on every save) is the answer,
   * and snapshots are consulted only as a legacy fallback: a note last written
   * by an older build may have no stored content row yet, and returning null
   * for it would present an existing note as empty.
   */
  readStoredNoteContent(noteId: string): string | null {
    const db = this.requireDb();

    const contentRow = db.prepare('SELECT content FROM note_content WHERE noteId = ?').get(noteId) as { content: string } | undefined;
    if (contentRow?.content !== undefined && contentRow.content !== null) {
      return contentRow.content;
    }

    const snapshotRow = db.prepare(`
      SELECT content
      FROM note_snapshots
      WHERE noteId = ?
      ORDER BY timestamp DESC, id DESC
      LIMIT 1
    `).get(noteId) as { content: string } | undefined;

    return snapshotRow?.content ?? null;
  }

  /**
   * Permanently deletes a note. If it's a parent, every one of its chapters
   * cascade-deletes with it -- chapters have no life outside their parent
   * (see `chapters` table doc) -- regardless of that chapter's own
   * archived/deleted status: a plain attached (live, untagged) chapter is
   * swept via the `chapters` table; a chapter currently DETACHED (tagged
   * 'deleted' or 'archived' via detachChapter, no `chapters` row any more)
   * is swept via its own `detachedChapterParentId`, or it would otherwise
   * be left behind as an orphaned note nothing can ever reach again (no
   * `chapters` row to show it in a chapter bar, no live parent to restore
   * it to). `ON DELETE CASCADE` alone isn't enough for either case: it only
   * removes the `chapters` join row, not the chapter's own `notes` row, and
   * has no bearing on `detachedChapterParentId` at all (a plain column, not
   * a foreign key). One level only -- chapters can't have sub-chapters.
   * Returns the id of every note deleted.
   */
  deleteNote(id: string): string[] {
    this.assertNotTimeless(id);
    const db = this.requireDb();
    const attachedChapterNoteIds = (db.prepare('SELECT chapterNoteId FROM chapters WHERE parentNoteId = ?').all(id) as Array<{ chapterNoteId: string }>)
      .map((row) => row.chapterNoteId);
    const detachedChapterNoteIds = (db.prepare('SELECT id FROM notes WHERE chapterOnly = 1 AND detachedChapterParentId = ?').all(id) as Array<{ id: string }>)
      .map((row) => row.id);
    const chapterNoteIds = [...new Set([...attachedChapterNoteIds, ...detachedChapterNoteIds])];

    return db.transaction(() => (
      [...chapterNoteIds, id].filter((noteId) => {
        this.removeStoredContent(noteId);
        return db.prepare('DELETE FROM notes WHERE id = ?').run(noteId).changes > 0;
      })
    ))();
  }

  getNoteTags(noteId: string): string[] {
    const db = this.requireDb();
    const rows = db.prepare(`
      SELECT t.name
      FROM note_tags nt
      JOIN tags t ON nt.tagId = t.id
      WHERE nt.noteId = ?
      ORDER BY nt.position ASC
    `).all(noteId) as Array<{ name: string }>;

    return rows.map((row) => row.name);
  }

  addTagToNote(noteId: string, rawTagName: string, position: number): string[] {
    const normalizedTag = normalizeTagName(rawTagName);
    if (!normalizedTag) {
      return this.getNoteTags(noteId);
    }

    const current = this.getNoteTags(noteId);
    if (hasExternalTag(current) && normalizedTag !== EXTERNAL_TAG) {
      return current;
    }
    const withoutDup = current.filter((tag) => tag !== normalizedTag);
    const insertionIndex = Math.max(0, Math.min(Math.floor(position), withoutDup.length));
    withoutDup.splice(insertionIndex, 0, normalizedTag);

    let next = withoutDup;
    if (PROTECTED_TAGS.includes(normalizedTag as typeof PROTECTED_TAGS[number])) {
      next = [
        normalizedTag,
        ...withoutDup.filter((tag) => !PROTECTED_TAGS.includes(tag as typeof PROTECTED_TAGS[number])),
      ];
    }

    const finalTags = withProtectedTagsFirst(next);
    this.writeNoteTags(noteId, finalTags);
    return finalTags;
  }

  removeTagFromNote(noteId: string, rawTagName: string): string[] {
    const normalizedTag = normalizeTagName(rawTagName);
    const current = this.getNoteTags(noteId);
    if (hasExternalTag(current) && normalizedTag !== EXTERNAL_TAG) {
      return current;
    }
    const finalTags = withProtectedTagsFirst(current.filter((tag) => tag !== normalizedTag));
    this.writeNoteTags(noteId, finalTags);
    return finalTags;
  }

  reorderNoteTags(noteId: string, requestedTagNames: string[]): string[] {
    const current = this.getNoteTags(noteId);
    if (hasExternalTag(current)) {
      return current;
    }
    const requested = uniqueNormalizedTags(requestedTagNames);

    const merged: string[] = [];
    for (const tag of requested) {
      if (current.includes(tag)) {
        merged.push(tag);
      }
    }
    for (const tag of current) {
      if (!merged.includes(tag)) {
        merged.push(tag);
      }
    }

    const finalTags = withProtectedTagsFirst(merged);
    this.writeNoteTags(noteId, finalTags);
    return finalTags;
  }

  renameTag(input: { fromName: string; toName: string }): { updatedNoteIds: string[] } {
    const db = this.requireDb();
    const fromName = normalizeTagName(input.fromName);
    const toName = normalizeTagName(input.toName);

    if (!fromName || !toName || fromName === toName) {
      return { updatedNoteIds: [] };
    }

    // Neither from nor TO one: archived, deleted and external are states with
    // their own ways in and out, and renaming a tag to one put every note
    // carrying the tag in the trash at once.
    const isProtected = (name: string) => PROTECTED_TAGS.includes(name as typeof PROTECTED_TAGS[number]);
    if (isProtected(fromName) || isProtected(toName)) {
      throw new Error('This tag is protected and cannot be renamed');
    }

    const existingTag = db.prepare('SELECT id FROM tags WHERE name = ?').get(fromName) as { id: number } | undefined;
    if (!existingTag) {
      return { updatedNoteIds: [] };
    }

    const updatedNoteIds = db.prepare('SELECT noteId FROM note_tags WHERE tagId = ?').all(existingTag.id) as Array<{ noteId: string }>;
    const conflict = db.prepare('SELECT id FROM tags WHERE name = ?').get(toName) as { id: number } | undefined;

    const tx = db.transaction(() => {
      if (conflict && conflict.id !== existingTag.id) {
        db.prepare(`
          UPDATE note_tags
          SET tagId = ?
          WHERE tagId = ?
            AND NOT EXISTS (
              SELECT 1
              FROM note_tags nt2
              WHERE nt2.noteId = note_tags.noteId
                AND nt2.tagId = ?
            )
        `).run(conflict.id, existingTag.id, conflict.id);

        db.prepare('DELETE FROM note_tags WHERE tagId = ?').run(existingTag.id);
        db.prepare('DELETE FROM tags WHERE id = ?').run(existingTag.id);
      } else {
        db.prepare('UPDATE tags SET name = ? WHERE id = ?').run(toName, existingTag.id);
      }
    });

    tx();

    return { updatedNoteIds: updatedNoteIds.map((row) => row.noteId) };
  }

  // Per the scroll-sync rewrite's policy, this now persists exactly one
  // mode-agnostic scroll concept -- anchorBlockIndex, the canonical BLOCK
  // (an index into the note's current PreviewMarkdownBlock[] array, see
  // PreviewBlockIndex.ts) -- alongside cursorPos, an unrelated caret-position
  // concern that stays a first-class field. progressPreview/progressEdit/
  // scrollTop/sourceAnchorLine/sourceAnchorText remain as dead columns (see
  // schema init below) rather than being dropped, matching this table's
  // existing precedent for retiring columns without a drop-column migration.
  saveNoteUiState(noteId: string, payload: {
    anchorBlockIndex?: number | null;
    cursorPos?: number | null;
    previewBlockCache?: string | null;
  }): void {
    const db = this.requireDb();
    // A field left out keeps what is stored; a null clears it.
    const columns = (['anchorBlockIndex', 'cursorPos'] as const).filter((column) => payload[column] !== undefined);
    db.transaction(() => {
      if (columns.length > 0) {
        const values = columns.map((column) => payload[column]);
        db.prepare(`
          UPDATE notes SET ${columns.map((column) => `${column} = ?`).join(', ')}
          WHERE id = ? AND (${columns.map((column) => `${column} IS NOT ?`).join(' OR ')})
        `).run(...values, noteId, ...values);
      }
      if (payload.previewBlockCache) this.writeBlockMap(noteId, payload.previewBlockCache);
      else if (payload.previewBlockCache === null) db.prepare('DELETE FROM note_block_maps WHERE noteId = ?').run(noteId);
    })();
  }

  /** Stores a note's block map (see note_block_maps), unless the note is gone. */
  private writeBlockMap(noteId: string, record: string): void {
    this.requireDb().prepare(`
      INSERT INTO note_block_maps (noteId, record) SELECT id, ? FROM notes WHERE id = ?
      ON CONFLICT(noteId) DO UPDATE SET record = excluded.record WHERE record IS NOT excluded.record
    `).run(record, noteId);
  }

  getNoteUiState(noteId: string): {
    anchorBlockIndex: number;
    cursorPos: number | null;
    previewBlockCache: string | null;
  } {
    const db = this.requireDb();

    const row = db.prepare(`
      SELECT n.anchorBlockIndex, n.cursorPos, m.record AS previewBlockCache
      FROM notes n LEFT JOIN note_block_maps m ON m.noteId = n.id
      WHERE n.id = ?
    `).get(noteId) as {
      anchorBlockIndex?: number | null;
      cursorPos?: number | null;
      previewBlockCache?: string | null;
    } | undefined;

    // A note row can sit with these columns at SQL NULL from creation until
    // the first UI-state save fires (see saveNoteUiState) -- if the app
    // closes or the note is switched away from before that, NULL persists
    // indefinitely. A missing scroll anchor means the top of the note, so it
    // reads as 0. A missing CARET is not a position at all and stays null:
    // the restore path (EditRestoreMath's buildEditRestoreSnapshotFromUiState)
    // places a note that has none at its END, and reading null as 0 here
    // made that rule unreachable -- every never-edited note opened with the
    // caret in front of its first character.
    return {
      anchorBlockIndex: row?.anchorBlockIndex ?? 0,
      cursorPos: row?.cursorPos ?? null,
      previewBlockCache: row?.previewBlockCache ?? null,
    };
  }

  // Records a new snapshot. Automatic snapshots accumulate (the editor's
  // timeline thins them, computeSnapshotsToDelete, not this method); the only pruning done here is deduping unchanged content:
  //  - if content is identical to the immediately preceding snapshot, no new
  //    row is written (nothing changed, nothing to record).
  //  - if that preceding snapshot was automatic and this save is manual, the
  //    existing row is promoted to manual in place, rather than leaving a
  //    duplicate automatic snapshot sitting right next to a new manual one
  //    with the same content.
  /** Returns the resulting snapshot's ID -- either newly inserted, or the existing latest one if content is unchanged (see dedup below). */
  saveNoteSnapshot(
    noteId: string,
    content: string,
    isManual = false,
    options?: {
      /** Records what was on disk for an external note. See the column's own comment. */
      isFromDisk?: boolean;
      /** ISO timestamp to record instead of "now" -- for a from-disk snapshot, the FILE's own modified time. */
      timestamp?: string;
    },
  ): number {
    this.assertNotTimeless(noteId);
    const db = this.requireDb();
    const isFromDisk = options?.isFromDisk === true;
    const timestamp = options?.timestamp ?? new Date().toISOString();

    return db.transaction(() => {
      // A from-disk snapshot is never deduplicated or merged into an existing
      // row. It is a record that the file held this content at this time, and
      // two of those are two distinct events even when the bytes match --
      // whereas the dedup below exists to stop the ordinary save cadence from
      // filling the timeline with identical rows. It also carries the file's
      // own mtime, so "the latest row" is not necessarily where it belongs.
      if (!isFromDisk) {
        const latest = db.prepare(`
          SELECT id, isManual, content = ? AS isSame FROM note_snapshots
          WHERE noteId = ? AND isFromDisk = 0
          ORDER BY timestamp DESC, id DESC
          LIMIT 1
        `).get(content, noteId) as { id: number; isManual: number; isSame: number } | undefined;

        if (latest?.isSame) {
          if (isManual && latest.isManual === 0) {
            db.prepare('UPDATE note_snapshots SET isManual = 1, timestamp = ? WHERE id = ?')
              .run(timestamp, latest.id);
          }
          return latest.id;
        }
      }

      const result = db.prepare(`
        INSERT INTO note_snapshots (noteId, content, timestamp, isManual, isFromDisk, contentKey, wordCount)
        VALUES (@noteId, @content, @timestamp, @isManual, @isFromDisk, @contentKey, @wordCount)
      `).run({ noteId, content, timestamp, isManual: isManual ? 1 : 0, isFromDisk: isFromDisk ? 1 : 0, ...snapshotTextFacts(content) });

      return Number(result.lastInsertRowid);
    })();
  }

  /**
   * The snapshot an external note's "has unsaved changes" is judged against:
   * the most recent record of what the FILE held.
   *
   * Identified by its own column, never by scanning for a row that happens not
   * to be manual -- that older heuristic picked a different row as soon as a
   * second automatic snapshot existed, which is how "original" and "newest"
   * came to be two guesses over one undifferentiated pool.
   *
   * The most recently RECORDED, not the one with the latest timestamp: the
   * timestamp is the file's own modified time, which a copy that preserves
   * times (`cp -p`, rsync, an unzip, a sync client) sets into the past. Ordered
   * by it, a newer record of the file sorted below an older one and the
   * baseline stayed stale, so every later look at the file found it changed.
   */
  getLatestFromDiskSnapshot(noteId: string): { id: number; content: string; timestamp: string } | null {
    const db = this.requireDb();
    const row = db.prepare(`
      SELECT id, content, timestamp
      FROM note_snapshots
      WHERE noteId = ? AND isFromDisk = 1
      ORDER BY id DESC
      LIMIT 1
    `).get(noteId) as { id: number; content: string; timestamp: string } | undefined;
    return row ?? null;
  }

  /** A note's timeline, newest first, without the texts (getSnapshotById reads one). */
  listNoteSnapshots(noteId: string): NoteSnapshotEntry[] {
    const db = this.requireDb();
    const read = () => db.prepare(`
      SELECT id, noteId, timestamp, isManual, isFromDisk, contentKey, wordCount
      FROM note_snapshots
      WHERE noteId = ?
      ORDER BY timestamp DESC, id DESC
    `).all(noteId) as Array<Omit<NoteSnapshotEntry, 'isManual' | 'isFromDisk' | 'contentKey'> & { isManual: number; isFromDisk: number; contentKey: string | null }>;

    let rows = read();
    const unread = rows.filter((row) => row.contentKey === null);
    if (unread.length > 0) {
      const readText = db.prepare('SELECT content FROM note_snapshots WHERE id = ?');
      const update = db.prepare('UPDATE note_snapshots SET contentKey = @contentKey, wordCount = @wordCount WHERE id = @id');
      db.transaction(() => {
        for (const { id } of unread) update.run({ id, ...snapshotTextFacts((readText.get(id) as { content: string }).content) });
      })();
      rows = read();
    }
    return rows.map((row) => ({ ...row, contentKey: row.contentKey ?? '', isManual: Boolean(row.isManual), isFromDisk: Boolean(row.isFromDisk) }));
  }

  deleteNoteSnapshots(snapshotIds: readonly number[]): void {
    const db = this.requireDb();
    const remove = db.prepare('DELETE FROM note_snapshots WHERE id = ?');
    db.transaction(() => {
      for (const id of snapshotIds) remove.run(id);
    })();
  }

  listReviewFlags(noteId: string): ReviewFlagEntry[] {
    const db = this.requireDb();
    const rows = db.prepare(`
      SELECT id, noteId, lineNumber, severity, lineHash
      FROM review_flags
      WHERE noteId = ?
      ORDER BY lineNumber ASC
    `).all(noteId) as ReviewFlagEntry[];
    return rows;
  }

  /** Upserts the flag at `flag.lineNumber` -- one flag per line, click-cycle path. */
  setReviewFlag(noteId: string, flag: ReviewFlagWrite): ReviewFlagEntry[] {
    const db = this.requireDb();
    db.transaction(() => {
      const existing = db.prepare('SELECT id FROM review_flags WHERE noteId = ? AND lineNumber = ?')
        .get(noteId, flag.lineNumber) as { id: number } | undefined;
      if (existing) {
        db.prepare('UPDATE review_flags SET severity = ?, lineHash = ? WHERE id = ?')
          .run(flag.severity, flag.lineHash, existing.id);
      } else {
        db.prepare('INSERT INTO review_flags (noteId, lineNumber, severity, lineHash) VALUES (?, ?, ?, ?)')
          .run(noteId, flag.lineNumber, flag.severity, flag.lineHash);
      }
    })();
    return this.listReviewFlags(noteId);
  }

  /** Deletes the flag at `lineNumber`, if any -- the deliberate right-click-to-resolve path. */
  clearReviewFlag(noteId: string, lineNumber: number): ReviewFlagEntry[] {
    const db = this.requireDb();
    db.prepare('DELETE FROM review_flags WHERE noteId = ? AND lineNumber = ?').run(noteId, lineNumber);
    return this.listReviewFlags(noteId);
  }

  /**
   * Applies exact post-edit line-number/hash corrections (computed via CM6
   * ChangeSet.mapPos in the renderer) keyed by each flag's row id. Any
   * existing flag for this note whose id is absent from `remaps` is deleted
   * -- the caller already resolved a remap collision (two flags landing on
   * the same line) by dropping the less severe one before calling this.
   */
  syncReviewFlags(noteId: string, remaps: ReviewFlagRemap[]): ReviewFlagEntry[] {
    const db = this.requireDb();
    db.transaction(() => {
      const keepIds = new Set(remaps.map((remap) => remap.id));
      const existingIds = (db.prepare('SELECT id FROM review_flags WHERE noteId = ?').all(noteId) as Array<{ id: number }>)
        .map((row) => row.id);
      for (const id of existingIds) {
        if (!keepIds.has(id)) {
          db.prepare('DELETE FROM review_flags WHERE id = ?').run(id);
        }
      }
      const update = db.prepare('UPDATE review_flags SET lineNumber = ?, lineHash = ? WHERE id = ? AND noteId = ?');
      for (const remap of remaps) {
        update.run(remap.lineNumber, remap.lineHash, remap.id, noteId);
      }
    })();
    return this.listReviewFlags(noteId);
  }

  // Per-snapshot counterpart to saveNoteUiState/getNoteUiState -- a Timeline
  // snapshot tracks its own canonical BLOCK independently once loaded,
  // written when it's navigated away from (see useNoteSnapshotTimeline.ts's
  // handleNavigateSnapshot) rather than sharing the live note's position.
  saveSnapshotAnchor(snapshotId: number, anchorBlockIndex: number | null): void {
    const db = this.requireDb();
    db.prepare('UPDATE note_snapshots SET anchorBlockIndex = ? WHERE id = ?').run(anchorBlockIndex, snapshotId);
  }

  getSnapshotAnchor(snapshotId: number): number {
    const db = this.requireDb();
    const row = db.prepare('SELECT anchorBlockIndex FROM note_snapshots WHERE id = ?').get(snapshotId) as { anchorBlockIndex?: number | null } | undefined;
    return row?.anchorBlockIndex ?? 0;
  }

  getSnapshotById(snapshotId: number): {
    id: number;
    noteId: string;
    content: string;
    timestamp: string;
    isManual: boolean;
  } | undefined {
    const db = this.requireDb();
    const row = db.prepare(`
      SELECT id, noteId, content, timestamp, isManual
      FROM note_snapshots
      WHERE id = ?
    `).get(snapshotId) as {
      id: number;
      noteId: string;
      content: string;
      timestamp: string;
      isManual: number;
    } | undefined;

    if (!row) return undefined;

    return {
      id: row.id,
      noteId: row.noteId,
      content: row.content,
      timestamp: row.timestamp,
      isManual: Boolean(row.isManual),
    };
  }


  updateTempNoteState(noteId: string, hasUnsavedChanges: boolean, syncMode: boolean): void {
    const db = this.requireDb();
    db.prepare(`
      UPDATE notes
      SET hasUnsavedChanges = ?, syncMode = ?, updatedAt = ?
      WHERE id = ? AND isTemp = 1
    `).run(hasUnsavedChanges ? 1 : 0, syncMode ? 1 : 0, new Date().toISOString(), noteId);
  }

  convertTempNoteToRegular(noteId: string): void {
    const db = this.requireDb();
    db.prepare(`
      UPDATE notes
      SET
        isTemp = 0,
        externalPath = NULL,
        hasUnsavedChanges = 0,
        syncMode = 0,
        originalEncoding = NULL,
        updatedAt = ?
      WHERE id = ? AND isTemp = 1
    `).run(new Date().toISOString(), noteId);

    const tempTagId = this.findTagIdByName(EXTERNAL_TAG);
    if (tempTagId !== null) {
      const dbRows = db.prepare('SELECT tagId FROM note_tags WHERE noteId = ? ORDER BY position ASC').all(noteId) as Array<{ tagId: number }>;
      const filtered = dbRows.map((row) => row.tagId).filter((tagId) => tagId !== tempTagId);
      this.writeTagRelations(noteId, filtered);
    }
  }

  markExternalNoteSynced(noteId: string): void {
    const db = this.requireDb();
    db.prepare(`
      UPDATE notes
      SET hasUnsavedChanges = 0, syncMode = 1, updatedAt = ?
      WHERE id = ? AND isTemp = 1
    `).run(new Date().toISOString(), noteId);
  }

  /** The file behind an external note, or null for any other note. */
  getExternalPathOfNote(noteId: string): string | null {
    const row = this.requireDb().prepare('SELECT externalPath FROM notes WHERE id = ? AND isTemp = 1')
      .get(noteId) as { externalPath: string | null } | undefined;
    return row?.externalPath ?? null;
  }

  getTempNoteIdByExternalPath(externalPath: string): string | null {
    const db = this.requireDb();
    const row = db.prepare(`
      SELECT id
      FROM notes
      WHERE isTemp = 1 AND externalPath = ?
      ORDER BY updatedAt DESC
      LIMIT 1
    `).get(externalPath) as { id: string } | undefined;

    return row?.id ?? null;
  }

  /** Block maps used to be a column of `notes`; see note_block_maps. */
  private moveBlockMapsOutOfNotes(): void {
    const db = this.requireDb();
    const columns = db.prepare('PRAGMA table_info(notes)').all() as Array<{ name: string }>;
    if (!columns.some((column) => column.name === 'previewBlockCache')) return;
    db.transaction(() => {
      db.exec(`
        INSERT OR IGNORE INTO note_block_maps (noteId, record)
          SELECT id, previewBlockCache FROM notes WHERE previewBlockCache IS NOT NULL;
        ALTER TABLE notes DROP COLUMN previewBlockCache;
      `);
    })();
  }

  /**
   * Reverts the multi-parent chapter experiment: a chapter note can only
   * ever belong to one parent. For any chapterNoteId still attached to more
   * than one parent (left over from before this migration), keeps the
   * oldest attachment (lowest `chapters.id`) and drops the rest, then adds a
   * unique index enforcing this going forward. ALTER TABLE can't add a
   * UNIQUE constraint to an existing table, hence the index rather than a
   * rewritten CREATE TABLE.
   */
  private migrateChaptersToSingleParent(): void {
    const db = this.requireDb();
    db.exec(`
      DELETE FROM chapters
      WHERE id NOT IN (SELECT MIN(id) FROM chapters GROUP BY chapterNoteId);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_chapters_chapterNoteId_unique ON chapters(chapterNoteId);
    `);
  }

  /**
   * Chapters have no *regular* tag life of their own -- tags always belong
   * to the parent note. Merges any regular tags still sitting on a
   * `chapterOnly` note (leftover from before chapters stopped exposing
   * their own tag bar) up onto that chapter's parent, then clears just
   * those rows.
   *
   * Protected tags ('archived'/'deleted'/the external-file tag) are
   * deliberately left untouched here -- unlike regular tags, a chapter's
   * own archived/deleted state is real per-chapter data (see
   * ChapterBar.tsx's archive/delete split pill), not a stray leftover to
   * fold into the parent. Getting this filter wrong would silently strip
   * that state back off the chapter on every single app boot, since this
   * migration re-runs idempotently on every startup -- exactly the kind of
   * bug this codebase has shipped more than once (see CLAUDE.md's state-
   * persistence contract for the general pattern).
   */
  private migrateChapterTagsToParent(): void {
    const db = this.requireDb();
    const orphanTagRows = db.prepare(`
      SELECT nt.noteId AS chapterNoteId, nt.tagId AS tagId, c.parentNoteId AS parentNoteId, t.name AS tagName
      FROM note_tags nt
      JOIN notes n ON n.id = nt.noteId AND n.chapterOnly = 1
      JOIN chapters c ON c.chapterNoteId = nt.noteId
      JOIN tags t ON t.id = nt.tagId
    `).all() as Array<{ chapterNoteId: string; tagId: number; parentNoteId: string; tagName: string }>;

    const regularTagRows = orphanTagRows.filter((row) => !PROTECTED_TAGS.includes(row.tagName as typeof PROTECTED_TAGS[number]));
    if (regularTagRows.length === 0) return;

    const insertOntoParentStmt = db.prepare(`
      INSERT OR IGNORE INTO note_tags (noteId, tagId, position)
      VALUES (?, ?, (SELECT COALESCE(MAX(position), -1) + 1 FROM note_tags WHERE noteId = ?))
    `);
    const clearChapterTagStmt = db.prepare('DELETE FROM note_tags WHERE noteId = ? AND tagId = ?');

    const tx = db.transaction(() => {
      for (const row of regularTagRows) {
        insertOntoParentStmt.run(row.parentNoteId, row.tagId, row.parentNoteId);
        clearChapterTagStmt.run(row.chapterNoteId, row.tagId);
      }
    });
    tx();
  }

  /**
   * A note's stored text, written or replaced (and removed, below).
   *
   * The only two writers of note_content. The text used to live in an FTS5
   * table addressed with `WHERE noteId = ?`, which FTS5 cannot index (every
   * lookup read every stored document), and whose every write tokenised the
   * whole text for a search index nothing queries -- measured on a 2MB
   * external note as ~200ms synchronous on import and ~90ms on each save,
   * plus a per-note scan of the whole index on every launch, since the
   * notes folder was then re-read into every note's row at startup.
   */
  /** In a transaction of the caller's. */
  private writeStoredContent(noteId: string, title: string, content: string): void {
    this.requireDb().prepare(`
      INSERT INTO note_content (noteId, title, content) VALUES (?, ?, ?)
      ON CONFLICT(noteId) DO UPDATE SET title = excluded.title, content = excluded.content
    `).run(noteId, title, content);
    this.indexImageReferences(noteId, content);
  }

  private removeStoredContent(noteId: string): void {
    const db = this.requireDb();
    db.prepare('DELETE FROM note_content WHERE noteId = ?').run(noteId);
    db.prepare('DELETE FROM image_refs WHERE noteId = ?').run(noteId);
  }

  // Stored images (packages/notes/images/images.ts) ----------------------------------

  private indexImageReferences(noteId: string, content: string): void {
    const db = this.requireDb();
    db.prepare('DELETE FROM image_refs WHERE noteId = ?').run(noteId);
    const insert = db.prepare('INSERT OR IGNORE INTO image_refs (noteId, imageId) VALUES (?, ?)');
    for (const imageId of imageReferencesIn(content)) insert.run(noteId, imageId);
  }

  /** Rebuilds image_refs for every note when the scanner that fills it has changed since it was last built. */
  private ensureImageReferenceIndex(): void {
    const version = String(IMAGE_REFERENCE_SCANNER_VERSION);
    if (this.getAppMeta(IMAGE_REFS_SCANNER_KEY) === version) return;
    const db = this.requireDb();
    db.transaction(() => {
      db.prepare('DELETE FROM image_refs').run();
      // Read in full first: better-sqlite3 refuses a write on a connection
      // while one of its statements is still iterating.
      for (const row of db.prepare('SELECT noteId, content FROM note_content').all() as Array<{ noteId: string; content: string }>) {
        this.indexImageReferences(row.noteId, row.content);
      }
      this.setAppMeta(IMAGE_REFS_SCANNER_KEY, version);
    })();
  }

  /**
   * Stores an image and names it. The same bytes from the same origin keep
   * the id they already have, so dropping one file twice makes one image;
   * anything else is a new id, `&n` (bytes already stored are shared). An
   * image stored again is wanted again, so it comes back out of the trash.
   */
  importImage(request: ImageImportRequest): ImageImportResult {
    const bytes = request.bytes;
    if (bytes.byteLength > MAX_STORED_IMAGE_BYTES) return { ok: false, reason: 'too-large' };
    const sniffed = sniffImage(bytes);
    if (!sniffed) return { ok: false, reason: 'not-an-image' };
    const hash = this.platform.sha256(bytes);
    const db = this.requireDb();
    return db.transaction((): ImageImportResult => {
      const requested = request.requestedId ? normalizeImageId(request.requestedId) : null;
      const blobOf = (id: string) => (db.prepare('SELECT blobHash FROM images WHERE id = ?').get(id) as { blobHash: string } | undefined)?.blobHash;
      const stored = (id: string): ImageImportResult => {
        this.setImageTrashed(id, false);
        return { ok: true, id };
      };
      if (requested) {
        // The name already means these bytes: nothing to store.
        if (blobOf(requested) === hash) return stored(requested);
      } else {
        const existing = db.prepare('SELECT id FROM images WHERE blobHash = ? AND origin IS ? ORDER BY createdAt LIMIT 1')
          .get(hash, request.origin) as { id: string } | undefined;
        if (existing) return stored(existing.id);
      }
      db.prepare(`
        INSERT OR IGNORE INTO image_blobs (hash, mime, width, height, byteLength, data) VALUES (?, ?, ?, ?, ?, ?)
      `).run(hash, sniffed.mime, sniffed.width, sniffed.height, bytes.byteLength, bytes);
      let id: string;
      if (requested) {
        // Taken by other bytes: the next free -n, which may itself already
        // name these bytes from an earlier store.
        id = requested;
        for (let n = 2; blobOf(id) !== undefined && blobOf(id) !== hash; n += 1) id = `${requested}-${n}`;
        if (blobOf(id) === hash) return stored(id);
      } else {
        id = buildNextAutoImageId([...this.listImageNames().keys()], this.lastRetiredImageNumber());
      }
      db.prepare('INSERT INTO images (id, blobHash, origin, createdAt) VALUES (?, ?, ?, ?)')
        .run(id, hash, request.origin, new Date().toISOString());
      // A new image takes its name back from an old one's alias.
      db.prepare('DELETE FROM image_aliases WHERE oldId = ?').run(id);
      return { ok: true, id };
    })();
  }

  /** The stored image each id names: the hash its bytes are served under, its type and its size. */
  resolveImages(ids: string[]): Record<string, StoredImageRow | null> {
    const lookup = this.requireDb().prepare(`
      SELECT images.blobHash AS hash, image_blobs.mime AS mime, image_blobs.width AS width, image_blobs.height AS height, images.origin AS origin,
             (${IMAGE_TRASHED}) AS trashed
      FROM images JOIN image_blobs ON image_blobs.hash = images.blobHash WHERE images.id = ?
    `);
    const alias = this.requireDb().prepare('SELECT imageId FROM image_aliases WHERE oldId = ?');
    const resolved: Record<string, StoredImageRow | null> = {};
    for (const id of ids) {
      const canonical = normalizeImageId(id);
      // A name in use wins; one an image used to have finds it through its alias.
      const name = canonical && (lookup.get(canonical) ? canonical : (alias.get(canonical) as { imageId: string } | undefined)?.imageId);
      resolved[id] = (name ? lookup.get(name) as StoredImageRow | undefined : undefined) ?? null;
    }
    return resolved;
  }

  /** An image's bytes and type by the hash it is served under; null when nothing is stored there. */
  readImageBlob(hash: string): { mime: string; data: Uint8Array } | null {
    return (this.requireDb().prepare('SELECT mime, data FROM image_blobs WHERE hash = ?').get(hash) as { mime: string; data: Uint8Array } | undefined) ?? null;
  }

  /** Every stored image with its tags, use count and trash state, newest first (packages/notes/images/images.ts StoredImageSummary, minus src). */
  listImages(): Array<Omit<StoredImageSummary, 'src'> & { hash: string }> {
    const db = this.requireDb();
    const rows = db.prepare(`
      SELECT images.id AS id, images.blobHash AS hash, image_blobs.width AS width, image_blobs.height AS height,
             image_blobs.mime AS mime, image_blobs.byteLength AS byteLength, images.origin AS origin,
             images.createdAt AS createdAt, (${IMAGE_USE_COUNT}) AS useCount
      FROM images
      JOIN image_blobs ON image_blobs.hash = images.blobHash
      ORDER BY images.createdAt DESC, images.id ASC
    `).all() as Array<Omit<StoredImageSummary, 'src' | 'tags'> & { hash: string }>;
    const tags = new Map<string, string[]>();
    for (const row of db.prepare(`
      SELECT image_tags.imageId AS imageId, tags.name AS name FROM image_tags
      JOIN tags ON tags.id = image_tags.tagId ORDER BY image_tags.imageId, image_tags.position
    `).all() as Array<{ imageId: string; name: string }>) {
      const list = tags.get(row.imageId) ?? [];
      list.push(row.name);
      tags.set(row.imageId, list);
    }
    return rows.map((row) => ({ ...row, tags: tags.get(row.id) ?? [] }));
  }

  /** An image's tags in order; empty when it has none or does not exist. */
  imageTagNames(id: string): string[] {
    const imageId = normalizeImageId(id);
    if (!imageId) return [];
    return (this.requireDb().prepare(`
      SELECT tags.name AS name FROM image_tags JOIN tags ON tags.id = image_tags.tagId
      WHERE image_tags.imageId = ? ORDER BY image_tags.position
    `).all(imageId) as Array<{ name: string }>).map((row) => row.name);
  }

  /**
   * Replaces an image's regular tags; answers its tags afterwards (normalized,
   * de-duplicated). The protected ones are not the tag bar's to give or take:
   * those it already carries ('deleted', the trash) are kept, in front, and
   * any passed in are ignored -- only setImageTrashed moves an image in or out.
   */
  setImageTags(id: string, rawTags: string[]): string[] {
    const imageId = normalizeImageId(id);
    const db = this.requireDb();
    if (!imageId || !db.prepare('SELECT 1 FROM images WHERE id = ?').get(imageId)) return [];
    const isProtected = (tag: string) => PROTECTED_TAGS.includes(tag as typeof PROTECTED_TAGS[number]);
    const tags = [
      ...this.imageTagNames(imageId).filter(isProtected),
      ...uniqueNormalizedTags(rawTags).filter((tag) => !isProtected(tag)),
    ];
    const findTag = db.prepare('SELECT id FROM tags WHERE name = ?');
    const insertTag = db.prepare('INSERT INTO tags (name) VALUES (?)');
    db.transaction(() => {
      db.prepare('DELETE FROM image_tags WHERE imageId = ?').run(imageId);
      const insert = db.prepare('INSERT INTO image_tags (imageId, tagId, position) VALUES (?, ?, ?)');
      tags.forEach((tag, position) => {
        const tagId = (findTag.get(tag) as { id: number } | undefined)?.id ?? Number(insertTag.run(tag).lastInsertRowid);
        insert.run(imageId, tagId, position);
      });
    })();
    return tags;
  }

  setImageTrashed(id: string, trashed: boolean): void {
    const imageId = normalizeImageId(id);
    if (!imageId) return;
    const db = this.requireDb();
    db.transaction(() => {
      if (!db.prepare('SELECT 1 FROM images WHERE id = ?').get(imageId)) return;
      const tagId = (db.prepare("SELECT id FROM tags WHERE name = 'deleted'").get() as { id: number } | undefined)?.id
        ?? Number(db.prepare("INSERT INTO tags (name) VALUES ('deleted')").run().lastInsertRowid);
      if (trashed) {
        // In front of the image's own tags, where a note's protected tag sits.
        db.prepare(`
          INSERT OR IGNORE INTO image_tags (imageId, tagId, position)
          VALUES (?, ?, (SELECT COALESCE(MIN(position), 0) - 1 FROM image_tags WHERE imageId = ?))
        `).run(imageId, tagId, imageId);
      } else {
        db.prepare('DELETE FROM image_tags WHERE imageId = ? AND tagId = ?').run(imageId, tagId);
      }
    })();
  }

  /** Removes a trashed image no note uses for good; its bytes go too when no other name uses them. */
  purgeImage(id: string): boolean {
    const imageId = normalizeImageId(id);
    if (!imageId) return false;
    const db = this.requireDb();
    return db.transaction(() => {
      if (!db.prepare(`SELECT 1 FROM images WHERE id = ? AND ${IMAGE_TRASHED}`).get(imageId)) return false;
      // A note still uses it: deleting it would break that note, so it waits
      // until the reader has taken it out of them.
      if ((db.prepare(`SELECT (${IMAGE_USE_COUNT}) AS uses FROM images WHERE id = ?`).get(imageId) as { uses: number }).uses > 0) return false;
      const hash = (db.prepare('SELECT blobHash FROM images WHERE id = ?').get(imageId) as { blobHash: string } | undefined)?.blobHash;
      const names = [imageId, ...(this.listImageAliases().get(imageId) ?? [])];
      this.setAppMeta(LAST_RETIRED_IMAGE_NUMBER_KEY, String(Math.max(this.lastRetiredImageNumber(), ...names.map(autoImageNumber))));
      db.prepare('DELETE FROM images WHERE id = ?').run(imageId);
      if (hash && !db.prepare('SELECT 1 FROM images WHERE blobHash = ?').get(hash)) {
        db.prepare('DELETE FROM image_blobs WHERE hash = ?').run(hash);
      }
      return true;
    })();
  }

  /**
   * Renames an image (ImagesApi.renameImage): the row and everything keyed by
   * it, an alias from the old name, and the stored text of every note the
   * reference index lists -- except open notes (the renderer edits those) and
   * frozen ones (history keeps the old name and resolves it by the alias).
   */
  renameImage(request: { id: string; newId: string; openNoteIds: string[] }): ImageRenameResult {
    const from = normalizeImageId(request.id);
    const to = normalizeImageId(request.newId);
    if (!from || !to) return { ok: false, reason: 'invalid' };
    const db = this.requireDb();
    return db.transaction((): ImageRenameResult => {
      if (!db.prepare('SELECT 1 FROM images WHERE id = ?').get(from)) return { ok: false, reason: 'missing' };
      if (to === from) return { ok: true, id: to, rewrittenNoteIds: [] };
      if (db.prepare('SELECT 1 FROM images WHERE id = ?').get(to)) return { ok: false, reason: 'taken' };
      // The rows keyed by the id move together; the foreign keys are checked
      // when the transaction commits rather than between the updates.
      db.exec('PRAGMA defer_foreign_keys = ON');
      db.prepare('UPDATE images SET id = ? WHERE id = ?').run(to, from);
      db.prepare('UPDATE image_tags SET imageId = ? WHERE imageId = ?').run(to, from);
      db.prepare('UPDATE image_aliases SET imageId = ? WHERE imageId = ?').run(to, from);
      db.prepare('DELETE FROM image_aliases WHERE oldId = ?').run(to);
      db.prepare('INSERT OR REPLACE INTO image_aliases (oldId, imageId) VALUES (?, ?)').run(from, to);

      const open = new Set(request.openNoteIds);
      const rewritten: string[] = [];
      const users = db.prepare(`
        SELECT note_content.noteId AS noteId, note_content.title AS title, note_content.content AS content, notes.isTimeless AS isTimeless
        FROM image_refs JOIN note_content ON note_content.noteId = image_refs.noteId
        JOIN notes ON notes.id = image_refs.noteId
        WHERE image_refs.imageId = ?
      `).all(from) as Array<{ noteId: string; title: string; content: string; isTimeless: number }>;
      for (const user of users) {
        if (open.has(user.noteId) || user.isTimeless) continue;
        const next = renameImageReferences(user.content, from, to);
        if (next === null) continue;
        this.writeStoredContent(user.noteId, user.title, next);
        // An external note's file still says the old name.
        db.prepare('UPDATE notes SET hasUnsavedChanges = 1 WHERE id = ? AND isTemp = 1').run(user.noteId);
        rewritten.push(user.noteId);
      }
      return { ok: true, id: to, rewrittenNoteIds: rewritten };
    })();
  }

  /** Every name that finds an image, in use or former, and the image it finds. */
  listImageNames(): Map<string, string> {
    const db = this.requireDb();
    const names = new Map((db.prepare('SELECT oldId, imageId FROM image_aliases').all() as Array<{ oldId: string; imageId: string }>)
      .map((row) => [row.oldId, row.imageId]));
    for (const { id } of db.prepare('SELECT id FROM images').all() as Array<{ id: string }>) names.set(id, id);
    return names;
  }

  /** The highest `&n` a deleted image had, 0 when none was deleted. */
  lastRetiredImageNumber(): number {
    return Number(this.getAppMeta(LAST_RETIRED_IMAGE_NUMBER_KEY) ?? 0) || 0;
  }

  /** Every image's former names (image_aliases), by the image they now lead to. */
  listImageAliases(): Map<string, string[]> {
    const aliases = new Map<string, string[]>();
    for (const row of this.requireDb().prepare('SELECT oldId, imageId FROM image_aliases ORDER BY oldId').all() as Array<{ oldId: string; imageId: string }>) {
      const list = aliases.get(row.imageId) ?? [];
      list.push(row.oldId);
      aliases.set(row.imageId, list);
    }
    return aliases;
  }

  /** Gives an image former names back (a restored backup); a name another image now has, or an alias already has, is left alone. */
  addImageAliases(id: string, oldIds: readonly string[]): void {
    const imageId = normalizeImageId(id);
    const db = this.requireDb();
    if (!imageId || !db.prepare('SELECT 1 FROM images WHERE id = ?').get(imageId)) return;
    const insert = db.prepare('INSERT OR IGNORE INTO image_aliases (oldId, imageId) SELECT ?, ? WHERE NOT EXISTS (SELECT 1 FROM images WHERE id = ?)');
    for (const raw of oldIds) {
      const oldId = normalizeImageId(raw);
      if (oldId && oldId !== imageId) insert.run(oldId, imageId, oldId);
    }
  }

  /** The ids of stored images a note's current text uses (the reference index). */
  listImageReferences(noteId: string): string[] {
    return (this.requireDb().prepare('SELECT imageId FROM image_refs WHERE noteId = ? ORDER BY imageId').all(noteId) as Array<{ imageId: string }>)
      .map((row) => row.imageId);
  }

  /**
   * Moves the stored text out of the FTS5 table an older build kept it in,
   * the newest row per note winning (that table accumulated duplicates, see
   * sanitizeNotes's history), then drops it. Idempotent: it does nothing
   * once notes_fts is gone.
   */
  private migrateStoredContentOutOfFts(): void {
    const db = this.requireDb();
    const hasFts = db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'notes_fts'").get();
    db.transaction(() => {
      if (hasFts) {
        db.prepare(`
          INSERT INTO note_content (noteId, title, content)
          SELECT noteId, title, content FROM notes_fts
          WHERE rowid IN (SELECT MAX(rowid) FROM notes_fts GROUP BY noteId)
          ON CONFLICT(noteId) DO NOTHING
        `).run();
        db.exec('DROP TABLE notes_fts');
      }
      db.exec('DROP TABLE IF EXISTS notes_fts_map');
    })();
  }

  /**
   * A `chapterOnly` note with no `chapters` row and no live remembered
   * parent can't be reached from anywhere -- it isn't shown in any menu
   * view, it isn't anyone's chapter, and nothing can ever restore it.
   * Cleans up leftovers from prior states/bugs rather than leaving them
   * permanently invisible. A chapter currently DETACHED (via detachChapter,
   * sitting in Trash or an Archive fold-out) also has no `chapters` row, by design --
   * but that's a legitimate, restorable state, not orphan garbage, as long
   * as `detachedChapterParentId` still points at a note that exists
   * (deleteNote purges a parent's detached chapters right alongside its
   * attached ones, so this should be rare -- but old data, or a bug
   * elsewhere leaving a stale pointer, are exactly what this sweep exists
   * to catch).
   */
  private purgeParentlessChapters(): void {
    const db = this.requireDb();
    const parentless = db.prepare(`
      SELECT id FROM notes WHERE chapterOnly = 1
        AND id NOT IN (SELECT chapterNoteId FROM chapters)
        AND (detachedChapterParentId IS NULL OR detachedChapterParentId NOT IN (SELECT id FROM notes))
    `).all() as Array<{ id: string }>;
    db.transaction(() => {
      for (const { id } of parentless) {
        this.removeStoredContent(id);
        db.prepare('DELETE FROM notes WHERE id = ?').run(id);
      }
    })();
  }

  private ensureProtectedTags(): void {
    const db = this.requireDb();
    const findTagStmt = db.prepare('SELECT id FROM tags WHERE name = ?');
    const insertTagStmt = db.prepare('INSERT INTO tags (name) VALUES (?)');

    const tx = db.transaction(() => {
      for (const tagName of PROTECTED_TAGS) {
        const existing = findTagStmt.get(tagName) as { id: number } | undefined;
        if (existing) continue;
        insertTagStmt.run(tagName);
      }
    });

    tx();
  }

  /** Closes the gaps in each note's tag positions; how many tags that moved. */
  protected normalizeAllTagPositions(): number {
    return this.requireDb().prepare(`
      UPDATE note_tags SET position = placed.place
      FROM (
        SELECT noteId, tagId, ROW_NUMBER() OVER (PARTITION BY noteId ORDER BY position, tagId) - 1 AS place FROM note_tags
      ) AS placed
      WHERE note_tags.noteId = placed.noteId AND note_tags.tagId = placed.tagId AND note_tags.position <> placed.place
    `).run().changes;
  }

  private writeNoteTags(noteId: string, orderedTags: string[]): void {
    this.assertNotTimeless(noteId);
    const db = this.requireDb();
    const findTagStmt = db.prepare('SELECT id FROM tags WHERE name = ?');
    const insertTagStmt = db.prepare('INSERT INTO tags (name) VALUES (?)');
    const deleteNoteTagsStmt = db.prepare('DELETE FROM note_tags WHERE noteId = ?');
    const insertNoteTagStmt = db.prepare('INSERT OR REPLACE INTO note_tags (noteId, tagId, position) VALUES (?, ?, ?)');

    const getOrCreateTagId = (tagNameRaw: string): number => {
      const tagName = normalizeTagName(tagNameRaw);
      const existing = findTagStmt.get(tagName) as { id: number } | undefined;
      if (existing) return existing.id;
      const created = insertTagStmt.run(tagName);
      return Number(created.lastInsertRowid);
    };

    const tx = db.transaction(() => {
      deleteNoteTagsStmt.run(noteId);
      orderedTags.forEach((tagName, position) => {
        const tagId = getOrCreateTagId(tagName);
        insertNoteTagStmt.run(noteId, tagId, position);
      });
    });

    tx();
  }

  private findTagIdByName(tagNameRaw: string): number | null {
    const db = this.requireDb();
    const tagName = normalizeTagName(tagNameRaw);
    const row = db.prepare('SELECT id FROM tags WHERE name = ?').get(tagName) as { id: number } | undefined;
    return row?.id ?? null;
  }

  protected getOrCreateTagId(tagNameRaw: string): number {
    const db = this.requireDb();
    const tagName = normalizeTagName(tagNameRaw);
    const existing = db.prepare('SELECT id FROM tags WHERE name = ?').get(tagName) as { id: number } | undefined;
    if (existing) return existing.id;
    const created = db.prepare('INSERT INTO tags (name) VALUES (?)').run(tagName);
    return Number(created.lastInsertRowid);
  }

  private writeTagRelations(noteId: string, orderedTagIds: number[]): void {
    const db = this.requireDb();
    const deleteStmt = db.prepare('DELETE FROM note_tags WHERE noteId = ?');
    const insertStmt = db.prepare('INSERT OR REPLACE INTO note_tags (noteId, tagId, position) VALUES (?, ?, ?)');

    const tx = db.transaction(() => {
      deleteStmt.run(noteId);
      orderedTagIds.forEach((tagId, position) => {
        insertStmt.run(noteId, tagId, position);
      });
    });

    tx();
  }

  /** Runs `work`, whose writes are stored together or not at all. */
  transact<T>(work: () => T): T {
    return this.requireDb().transaction(work)();
  }

  /**
   * Creates what is missing of the tables the notes are kept in, and brings
   * those of an older build up to date.
   */
  protected ensureNoteSchema(): void {
    const db = this.requireDb();

    db.exec(`
      CREATE TABLE IF NOT EXISTS notes (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        createdAt TEXT NOT NULL,
        updatedAt TEXT NOT NULL,
        lastEdited TEXT,
        progressPreview REAL,
        progressEdit REAL,
        cursorPos INTEGER,
        scrollTop INTEGER,
        sourceAnchorLine INTEGER,
        sourceAnchorText TEXT,
        contentChecksum TEXT,
        isTemp INTEGER DEFAULT 0,
        externalPath TEXT,
        hasUnsavedChanges INTEGER DEFAULT 0,
        syncMode INTEGER DEFAULT 0,
        originalEncoding TEXT,
        fileToken TEXT UNIQUE
      );

      -- The parsed block map of a note's text, keyed to the text by its hash,
      -- so the note's next opening does not parse it again. Safe to lose (the
      -- note is parsed once more). Apart from the note's own row because it is
      -- as large as the text: in the row, every read and every save of the
      -- note's title or date went through it.
      CREATE TABLE IF NOT EXISTS note_block_maps (
        noteId TEXT PRIMARY KEY REFERENCES notes(id) ON DELETE CASCADE,
        record TEXT NOT NULL
      );

      -- The undo steps kept with a note (store/undoSteps.ts), in the app that
      -- keeps them past its closing: the phone's. notes.undoChecksum says
      -- which text of the note they lead to.
      CREATE TABLE IF NOT EXISTS note_undo_steps (
        noteId   TEXT    NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
        isUndone INTEGER NOT NULL,
        place    INTEGER NOT NULL,
        step     TEXT    NOT NULL,
        PRIMARY KEY (noteId, isUndone, place)
      ) WITHOUT ROWID;

      CREATE TABLE IF NOT EXISTS tags (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT UNIQUE NOT NULL
      );

      CREATE TABLE IF NOT EXISTS note_tags (
        noteId TEXT NOT NULL,
        tagId INTEGER NOT NULL,
        position INTEGER NOT NULL,
        PRIMARY KEY (noteId, tagId),
        FOREIGN KEY (noteId) REFERENCES notes(id) ON DELETE CASCADE,
        FOREIGN KEY (tagId) REFERENCES tags(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_note_tags_tag ON note_tags(tagId);

      CREATE TABLE IF NOT EXISTS note_snapshots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        noteId TEXT NOT NULL,
        content TEXT NOT NULL,
        timestamp TEXT NOT NULL,
        isManual INTEGER NOT NULL DEFAULT 0,
        -- A snapshot of what was on DISK, for an external note. Its own kind
        -- rather than a flavor of isManual: the original an external note is
        -- compared against has to be identifiable outright, and code that
        -- looked for "the one that isn't manual" would find the wrong row the
        -- moment a second automatic snapshot existed. Carries the FILE's
        -- modified time as its timestamp, so it can legitimately sort older
        -- than snapshots already present.
        isFromDisk INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY (noteId) REFERENCES notes(id) ON DELETE CASCADE
      );


      -- Each note's stored text (see writeStoredContent). This is where an
      -- external note's content lives, and the copy readStoredNoteContent
      -- serves for every other note. A plain table keyed on the note id: it
      -- used to be an FTS5 table (notes_fts), which tokenised the whole
      -- document on every save for a full-text index nothing ever queried.
      CREATE TABLE IF NOT EXISTS note_content (
        noteId TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        content TEXT NOT NULL
      );

      -- Generic app-level key/value store -- small, cross-cutting flags that
      -- don't belong to any one feature's own table. First user: helpGuideNote.ts's content-hash
      -- gate, so a startup with an unchanged guide can skip reseeding it
      -- entirely instead of unconditionally rewriting it every launch.
      CREATE TABLE IF NOT EXISTS app_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      -- A note can be a chapter of at most one parent, ever -- enforced by
      -- idx_chapters_chapterNoteId_unique below (added via migration, since
      -- ALTER TABLE can't add a UNIQUE constraint directly on an existing
      -- table). The (parentNoteId, chapterNoteId) pair below is redundant
      -- with that global constraint but harmless to keep.
      CREATE TABLE IF NOT EXISTS chapters (
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        parentNoteId  TEXT    NOT NULL,
        position      INTEGER NOT NULL,
        chapterNoteId TEXT    NOT NULL,
        -- User-assignable label ($noteid section chapterId link syntax,
        -- chapter-bar right-click) -- same normalization/dedup rules as
        -- notes.assignedId, but scoped per parentNoteId instead of globally.
        -- Null until first assigned; displayed as the chapter bar's
        -- placeholder ("...") until then.
        chapterId     TEXT,
        UNIQUE (parentNoteId, chapterNoteId),
        CHECK (parentNoteId != chapterNoteId),
        FOREIGN KEY (parentNoteId)  REFERENCES notes(id) ON DELETE CASCADE,
        FOREIGN KEY (chapterNoteId) REFERENCES notes(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_chapters_parent_position ON chapters(parentNoteId, position);

      -- One row per flagged line. No UNIQUE(noteId, lineNumber): a live edit
      -- can transiently remap two flags onto the same line before collision
      -- resolution (keep-the-more-severe, done by the caller) runs and
      -- deletes the loser via syncReviewFlags. lineHash is a cold-load
      -- sanity check only -- see packages/notes/editor/reviewFlags.ts.
      CREATE TABLE IF NOT EXISTS review_flags (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        noteId     TEXT    NOT NULL,
        lineNumber INTEGER NOT NULL,
        severity   TEXT    NOT NULL CHECK (severity IN ('review', 'warning')),
        lineHash   TEXT    NOT NULL,
        FOREIGN KEY (noteId) REFERENCES notes(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_review_flags_note ON review_flags(noteId);

      -- Stored images (packages/notes/images/images.ts). The bytes are kept once per
      -- distinct image, addressed by their SHA-256; an id is a name a note
      -- uses for them, so two ids may share bytes. mime, width and height
      -- are read from the bytes (imageSniff.ts). origin is the file path or
      -- URL the image came from, which a restore writes back; NULL for a
      -- clipboard image.
      CREATE TABLE IF NOT EXISTS image_blobs (
        hash       TEXT    PRIMARY KEY,
        mime       TEXT    NOT NULL,
        width      INTEGER NOT NULL,
        height     INTEGER NOT NULL,
        byteLength INTEGER NOT NULL,
        data       BLOB    NOT NULL
      );

      CREATE TABLE IF NOT EXISTS images (
        id        TEXT PRIMARY KEY,
        blobHash  TEXT NOT NULL REFERENCES image_blobs(hash),
        origin    TEXT,
        createdAt TEXT NOT NULL
      );

      -- Which stored images each note's current text uses: a cache of the
      -- text, rewritten by writeStoredContent from imageReferencesIn and
      -- rebuilt for every note whenever that scanner's version changes
      -- (ensureImageReferenceIndex). Snapshots are history and not indexed.
      CREATE TABLE IF NOT EXISTS image_refs (
        noteId  TEXT NOT NULL,
        imageId TEXT NOT NULL,
        PRIMARY KEY (noteId, imageId)
      );

      CREATE INDEX IF NOT EXISTS idx_image_refs_image ON image_refs(imageId);

      -- An image's own tags, the library's categories (the same tags table
      -- notes use, so one name is one tag). The trash IS a tag, the
      -- protected 'deleted', as for a note. Archive is NOT a tag here: an
      -- image no note uses is archived, derived from image_refs.
      CREATE TABLE IF NOT EXISTS image_tags (
        imageId  TEXT    NOT NULL REFERENCES images(id) ON DELETE CASCADE,
        tagId    INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
        position INTEGER NOT NULL,
        PRIMARY KEY (imageId, tagId)
      );

      -- Names an image used to have (a rename records the old one), so a
      -- snapshot or a frozen note written before it still shows the image.
      -- A new image taking one of these names replaces the alias.
      CREATE TABLE IF NOT EXISTS image_aliases (
        oldId   TEXT PRIMARY KEY,
        imageId TEXT NOT NULL REFERENCES images(id) ON DELETE CASCADE
      );

      -- The trash used to be a table of its own; it is the 'deleted' tag now.
      DROP TABLE IF EXISTS image_trash;
    `);

    // sourceAnchorLine/sourceAnchorText retained as dead columns (superseded
    // by anchorBlockIndex below, per the scroll-sync rewrite -- see
    // saveNoteUiState/getNoteUiState) rather than dropped, matching this
    // table's existing precedent (progressPreview/progressEdit/scrollTop)
    // for retiring columns without a drop-column migration.
    this.ensureColumn('notes', 'sourceAnchorLine', 'INTEGER');
    this.ensureColumn('notes', 'sourceAnchorText', 'TEXT');
    this.ensureColumn('notes', 'contentChecksum', 'TEXT');
    this.ensureColumn('notes', 'undoChecksum', 'TEXT');
    this.ensureColumn('notes', 'assignedId', 'TEXT');
    // The canonical mode-agnostic BLOCK: an index into the note's current
    // PreviewMarkdownBlock[] array (PreviewBlockIndex.ts), not a pixel
    // offset or a raw line number. See docs/editor-contract.md's Viewport
    // Model section.
    this.ensureColumn('notes', 'anchorBlockIndex', 'INTEGER');
    this.moveBlockMapsOutOfNotes();
    // A note created as a chapter of another note (via the chapter bar's "+"
    // button) -- excluded from every menu view (date/category/archive/trash)
    // since it only exists to be shown through its parent's chapter bar. See
    // the `chapters` table above for the parent/position/chapter linkage.
    this.ensureColumn('notes', 'chapterOnly', 'INTEGER NOT NULL DEFAULT 0');
    // Marks the one chapter (if any) that's the auto-generated table of
    // contents for its parent's whole chapter family -- see
    // regenerateAutoTocChapter, for what populates it. A dedicated flag
    // rather than reusing chapterId (e.g. a reserved "TOC" label) deliberately:
    // reserved "TOC" label) deliberately: chapterId is user-editable text
    // (right-click any chapter to retype it), so a reserved string could
    // collide with something a user typed themselves, silently reassigning
    // "the auto-TOC chapter" identity or getting quietly renamed out from
    // under it by resolveUniqueChapterId's own dedup suffixing. This flag
    // can't collide with anything.
    this.ensureColumn('notes', 'isAutoToc', 'INTEGER NOT NULL DEFAULT 0');
    // Marks the one chapter (if any) that's the auto-generated Open Items
    // (unchecked checklist items) chapter for its parent's whole chapter
    // family -- see noteLifecycleService.ts's refreshOpenItemsGroup and
    // neighbors. Same "dedicated flag, not a reserved chapterId" reasoning
    // as isAutoToc just above.
    this.ensureColumn('notes', 'isAutoOpenItems', 'INTEGER NOT NULL DEFAULT 0');
    // Marks a note as frozen in time -- see freezeNoteFamily/unfreezeNoteFamily
    // and assertNotTimeless. Stamped on every member of a chapter family
    // together (the root note, every real chapter, the auto-TOC chapter),
    // not cascade-derived from a parent lookup, since freezing already has
    // to enumerate every chapter (to clear its snapshot history) at the
    // moment it's set. assertNotTimeless rejects every other note-mutating
    // method in this class once this is true -- the only way to alter a
    // timeless note again is to unfreeze it first.
    this.ensureColumn('notes', 'isTimeless', 'INTEGER NOT NULL DEFAULT 0');
    // Where a chapter was detached FROM, while it's sitting outside the
    // `chapters` table entirely with its own 'deleted' or 'archived'
    // protected tag applied -- see detachChapter's own doc comment for why
    // this can't just live in the `chapters` table itself (a detached
    // chapter has no row there at all, by design: it needs to be invisible
    // to every single one of the many call sites that already treat "has a
    // chapters row" as "is a live chapter of this parent" --
    // getChapterParent, listChaptersForNote, TOC/Open-Items generation,
    // ... -- rather than requiring every one of them to also remember to
    // check a tag). ChapterId is remembered too, so restoring/reattaching
    // doesn't lose an assigned id along the way. Sequence is a single
    // global (not per-parent) monotonic counter, stamped fresh on every
    // detach -- listChaptersIncludingArchived needs it to know which of a
    // parent's own several archived chapters was detached most recently,
    // to replay them back in the right order (see that method's own doc
    // comment for why detach order, not remembered position, is what makes
    // its reconstruction exact). All four null except during that detached
    // window; restoreDetachedChapter clears them back to null once it
    // reattaches.
    this.ensureColumn('notes', 'detachedChapterParentId', 'TEXT');
    this.ensureColumn('notes', 'detachedChapterPosition', 'INTEGER');
    this.ensureColumn('notes', 'detachedChapterChapterId', 'TEXT');
    this.ensureColumn('notes', 'detachedChapterSequence', 'INTEGER');
    this.ensureColumn('chapters', 'chapterId', 'TEXT');
    // Deliberately after the column, not inside the CREATE TABLE
    // block above: on a database that already had a `chapters` table before
    // chapterId existed, CREATE TABLE IF NOT EXISTS is a no-op, so an index
    // referencing chapterId there would run before the ALTER TABLE that adds
    // it -- "no such column: chapterId", aborting ensureSchema (and startup)
    // entirely. Same reasoning, and same fix, as idx_notes_internal_id below.
    this.requireDb().exec(`
      CREATE INDEX IF NOT EXISTS idx_chapters_parent_chapterid ON chapters(parentNoteId, chapterId);
    `);
    // One-time (but idempotent -- safe to re-run every startup) migration
    // back to "a chapter belongs to at most one parent, ever", reverting the
    // multi-parent experiment. Order matters: dedupe before the unique index,
    // tag merge before the orphan purge (purge would otherwise silently drop
    // tags along with truly-orphaned notes, which is fine, but merge first
    // means only actually-orphaned notes lose anything).
    this.migrateChaptersToSingleParent();
    this.migrateChapterTagsToParent();
    this.migrateStoredContentOutOfFts();
    this.purgeParentlessChapters();
    this.ensureColumn('note_snapshots', 'anchorBlockIndex', 'INTEGER');
    this.ensureColumn('note_snapshots', 'isFromDisk', 'INTEGER NOT NULL DEFAULT 0');
    // snapshotFacts.ts; NULL for a snapshot from before they were
    // stored, until its note's timeline is first read (listNoteSnapshots).
    this.ensureColumn('note_snapshots', 'contentKey', 'TEXT');
    this.ensureColumn('note_snapshots', 'wordCount', 'INTEGER');
    this.requireDb().exec(`
      -- Holds everything a timeline shows, so listing one never opens the
      -- rows, whose texts stand in front of those columns.
      CREATE INDEX IF NOT EXISTS idx_note_snapshots_timeline
        ON note_snapshots(noteId, timestamp DESC, isManual, isFromDisk, contentKey, wordCount);
      DROP INDEX IF EXISTS idx_note_snapshots_note_timestamp;
      -- The primary key already starts with the note.
      DROP INDEX IF EXISTS idx_note_tags_note;
      -- What deleting a note, an image or a tag looks up, in this app or through a foreign key.
      CREATE INDEX IF NOT EXISTS idx_notes_external_path ON notes(externalPath) WHERE externalPath IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_notes_detached_parent ON notes(detachedChapterParentId) WHERE detachedChapterParentId IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_images_blob ON images(blobHash);
      CREATE INDEX IF NOT EXISTS idx_image_aliases_image ON image_aliases(imageId);
      CREATE INDEX IF NOT EXISTS idx_image_tags_tag ON image_tags(tagId);
    `);

    // Notes are inserted (both on creation and on filesystem-sync upsert)
    // without ever setting cursorPos/anchorBlockIndex/progress*, so they
    // start at SQL NULL until the first UI-state save. The scroll columns
    // are backfilled to their default; cursorPos is NOT, because NULL there
    // means "no caret recorded" and getNoteUiState passes it on as such.
    db.exec(`
      UPDATE notes SET progressPreview = 0 WHERE progressPreview IS NULL;
      UPDATE notes SET progressEdit = 0 WHERE progressEdit IS NULL;
      UPDATE notes SET anchorBlockIndex = 0 WHERE anchorBlockIndex IS NULL;
    `);

    this.requireDb().exec(`
      CREATE INDEX IF NOT EXISTS idx_notes_internal_id ON notes(assignedId);
    `);

    // Where a note's `.md` file was. The database became the only store of
    // a note's text (retireNotesFolder), and nothing reads the column, so it
    // is removed rather than left for code to start believing again.
    this.dropColumn('notes', 'filePath');

    this.ensureImageReferenceIndex();
    this.ensureProtectedTags();
  }

  protected ensureColumn(table: string, column: string, definition: string): void {
    if (!this.hasColumn(table, column)) this.requireDb().exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }

  protected dropColumn(table: string, column: string): void {
    if (this.hasColumn(table, column)) this.requireDb().exec(`ALTER TABLE ${table} DROP COLUMN ${column}`);
  }

  private hasColumn(table: string, column: string): boolean {
    return (this.requireDb().prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).some(({ name }) => name === column);
  }

  protected requireDb(): Database {
    if (!this.db) throw new Error('The database is not open');
    return this.db;
  }
}
