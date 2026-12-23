// verify: reads-temp (scripts/verify.mjs, "what a module reads from disk")
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { DatabaseService } from './databaseService';
import type { NoteLifecycleService } from './noteLifecycleService';
import {
  BACKUP_MANIFEST_NAME, exportNoteText, IMAGE_IDS, importNoteText, NOTE_IDS, parseBackupManifest, planBackup,
  renameReferences, resolveImportIds, usedImagesIn, type ImportConflictMode, type ManifestChapter,
} from '../src/shared/notesBackup';
import { buildNextAutoImageId } from '../src/shared/images';
import type { BackupImportResult } from '../src/shared/fileSync';
import { isSealedNoteId } from '../src/shared/helpGuide';

/**
 * Writes and reads the Markdown backup laid out by src/shared/notesBackup.ts:
 * the planner and the resolver decide everything, this file only moves bytes
 * between them, the database and the disk.
 */

const normalize = (text: string) => text.replace(/\r\n?/g, '\n');

/** Writes every note and image into `root` (a new folder) with the manifest. */
export async function writeBackup(root: string, db: DatabaseService): Promise<void> {
  const records = db.listNoteRecords();
  const tagsOf = new Map(records.map((record) => [record.id, db.getNoteTags(record.id)]));
  const notes = records.map((record) => ({
    id: record.id,
    assignedId: record.assignedId,
    tags: tagsOf.get(record.id)!,
    createdAtMs: record.createdAtMs,
    updatedAtMs: record.updatedAtMs,
    isTimeless: record.isTimeless,
    isGuide: isSealedNoteId(record.id),
    isGenerated: record.isAutoToc || record.isAutoOpenItems,
  }));
  // An archived chapter has left its note's chapter list, but it is still its
  // chapter; without its note it is written as a note of its own.
  const parentOf = (record: (typeof records)[number]) => record.chapterParentId ?? record.detachedChapterParentId;
  const chapters = [...new Set(records.map(parentOf).filter((id): id is string => Boolean(id)))]
    .flatMap((parentId) => {
      const attached = new Set(db.listChaptersForNote(parentId).map((chapter) => chapter.chapterNoteId));
      return db.listChaptersIncludingArchived(parentId).map((chapter) => ({ ...chapter, isArchived: !attached.has(chapter.chapterNoteId) }));
    });
  const texts = new Map(records.map((record) => [record.id, db.readStoredNoteContent(record.id) ?? '']));
  const usedImageIds = new Set<string>();
  for (const record of records) {
    if (isSealedNoteId(record.id) || tagsOf.get(record.id)!.includes('deleted')) continue;
    for (const id of usedImagesIn(texts.get(record.id)!)) usedImageIds.add(id);
  }
  const aliases = db.listImageAliases();
  const stored = db.listImages();
  const plan = planBackup({
    notes,
    chapters,
    images: stored.map((image) => ({
      id: image.id, mime: image.mime, tags: image.tags, origin: image.origin, createdAt: image.createdAt, aliases: aliases.get(image.id) ?? [],
    })),
    usedImageIds,
    exportedAt: new Date().toISOString(),
  });

  const write = async (file: string, data: string | Buffer) => {
    const outPath = path.join(root, ...file.split('/'));
    await fs.mkdir(path.dirname(outPath), { recursive: true });
    await fs.writeFile(outPath, data);
  };
  const imageFileById = new Map(plan.imageFiles.map((entry) => [entry.imageId, entry.file]));
  const hashOf = new Map(stored.map((image) => [image.id, image.hash]));
  for (const entry of plan.imageFiles) {
    const blob = db.readImageBlob(hashOf.get(entry.imageId)!);
    if (blob) await write(entry.file, blob.data);
  }
  for (const entry of plan.noteFiles) {
    await write(entry.file, exportNoteText(texts.get(entry.noteId) ?? '', entry.file, imageFileById));
  }
  await write(BACKUP_MANIFEST_NAME, `${JSON.stringify(plan.manifest, null, 2)}\n`);
}

/**
 * Reads the backup whose manifest is `manifestPath` into the database.
 * Notes open in an editor are not rewritten here: their renames come back in
 * the result and the renderer applies them as edits, the way an image rename
 * reaches an open note (imageLibraryStore.ts's renameImage).
 */
export async function readBackup(
  manifestPath: string,
  options: { mode: ImportConflictMode; openNoteIds: readonly string[] },
  db: DatabaseService,
  lifecycle: NoteLifecycleService,
): Promise<BackupImportResult> {
  const root = path.dirname(manifestPath);
  const errors: string[] = [];
  const manifest = parseBackupManifest(JSON.parse(await fs.readFile(manifestPath, 'utf8')), new Date().toISOString());
  if (!manifest) throw new Error(`${path.basename(manifestPath)} is not a backup this version can read`);
  const fileOf = (file: string) => {
    const resolved = path.resolve(root, ...file.split('/'));
    if (!resolved.startsWith(root + path.sep)) throw new Error(`${file} lies outside the backup`);
    return resolved;
  };

  // Images first: the notes' texts are read back against their files.
  const images: Array<{ entry: (typeof manifest.images)[number]; bytes: Buffer; hash: string }> = [];
  for (const entry of manifest.images) {
    try {
      const bytes = await fs.readFile(fileOf(entry.file));
      images.push({ entry, bytes, hash: createHash('sha256').update(bytes).digest('hex') });
    } catch (error) {
      errors.push(`${entry.file}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const imageIdByFile = new Map(images.map(({ entry }) => [entry.file, entry.id]));
  const readNote = async (file: string): Promise<string | null> => {
    try {
      return importNoteText(normalize(await fs.readFile(fileOf(file), 'utf8')), file, imageIdByFile);
    } catch (error) {
      errors.push(`${file}: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }
  };
  const notes: Array<{ entry: (typeof manifest.notes)[number]; text: string; chapters: Array<{ entry: ManifestChapter; text: string }> }> = [];
  for (const entry of manifest.notes) {
    const text = await readNote(entry.file);
    if (text === null) continue;
    const chapters: Array<{ entry: ManifestChapter; text: string }> = [];
    for (const chapter of entry.chapters) {
      const chapterText = await readNote(chapter.file);
      if (chapterText !== null) chapters.push({ entry: chapter, text: chapterText });
    }
    notes.push({ entry, text, chapters });
  }

  // Ids.
  const storedImages = db.listImages();
  // By every name that finds an image, its former ones included: old text goes
  // on using those, so they are not free for another image either.
  const imageNames = db.listImageNames();
  const hashOfImage = new Map(storedImages.map((image) => [image.id, image.hash]));
  const imageHash = new Map([...imageNames].map(([name, id]) => [name, hashOfImage.get(id)]));
  const incomingHash = new Map(images.map((image) => [image.entry.file, image.hash]));
  const imageResolution = resolveImportIds({
    incoming: images.map(({ entry }) => ({ key: entry.file, id: entry.id })),
    existing: new Set(imageNames.keys()),
    fixed: new Set([...imageNames].filter(([name, id]) => name !== id).map(([name]) => name)),
    mode: options.mode,
    namespace: { ...IMAGE_IDS, nextAuto: (taken) => buildNextAutoImageId(taken, db.lastRetiredImageNumber()) },
    isIdentical: (file, id) => imageHash.get(id) === incomingHash.get(file),
  });
  const records = db.listNoteRecords();
  const recordByAssignedId = new Map(records.filter((record) => record.assignedId).map((record) => [record.assignedId!.toUpperCase(), record]));
  const noteByFile = new Map(notes.map((note) => [note.entry.file, note]));
  const withIds = notes.filter((note) => note.entry.id !== null);
  const noteResolution = resolveImportIds({
    incoming: withIds.map((note) => ({ key: note.entry.file, id: note.entry.id! })),
    existing: new Set(recordByAssignedId.keys()),
    fixed: new Set([...recordByAssignedId].filter(([, record]) => record.isTimeless).map(([id]) => id)),
    mode: options.mode,
    namespace: NOTE_IDS,
    isIdentical: (file, id) => {
      const record = recordByAssignedId.get(id);
      const incoming = noteByFile.get(file);
      return Boolean(record && incoming && normalize(db.readStoredNoteContent(record.id) ?? '') === incoming.text);
    },
  });

  // Existing items renamed out of the way, with every reference to them in
  // the notes no editor holds.
  const open = new Set(options.openNoteIds);
  const renamedImages: Array<[string, string]> = [];
  for (const [from, to] of imageResolution.existingRenames) {
    const result = db.renameImage({ id: from, newId: to, openNoteIds: [...open] });
    if (result.ok) renamedImages.push([from, result.id]);
    else errors.push(`${from}: could not be renamed (${result.reason})`);
  }
  const renamedNotes: Array<[string, string]> = [];
  for (const [from, to] of noteResolution.existingRenames) {
    renamedNotes.push([from, db.setNoteAssignedId(recordByAssignedId.get(from)!.id, to)]);
  }
  if (renamedNotes.length > 0) {
    const renames = new Map(renamedNotes);
    for (const record of db.listNoteRecords()) {
      if (open.has(record.id) || record.isTimeless || record.isTemp) continue;
      const text = db.readStoredNoteContent(record.id);
      if (text === null) continue;
      const next = renameReferences(text, renames, new Map());
      if (next !== text) db.upsertNoteContent({ ...record, text: next, externalPath: record.externalPath });
    }
  }

  // The incoming images.
  let importedImages = 0;
  const imageRenames = new Map(imageResolution.incomingRenames);
  for (const { entry, bytes } of images) {
    const resolved = imageResolution.incoming.get(entry.file);
    if (!resolved || resolved.skip) continue;
    const stored = db.importImage({ bytes: new Uint8Array(bytes), origin: entry.origin, requestedId: resolved.id });
    if (!stored.ok) {
      errors.push(`${entry.file}: ${stored.reason}`);
      continue;
    }
    db.setImageTags(stored.id, entry.tags);
    if (entry.tags.includes('deleted')) db.setImageTrashed(stored.id, true);
    db.addImageAliases(stored.id, entry.aliases);
    // A former name that finds another image here cannot find this one too, so
    // the incoming text that uses it is given the image's own name.
    for (const alias of entry.aliases) {
      const found = imageNames.get(alias);
      if (found !== undefined && found !== stored.id && !imageRenames.has(alias)) imageRenames.set(alias, stored.id);
    }
    importedImages += 1;
  }

  // The incoming notes, their references following every incoming rename.
  const noteRenames = noteResolution.incomingRenames;
  const createdNoteIds: string[] = [];
  let skipped = 0;
  const restore = (id: string, tags: readonly string[], text: string, createdAt: string, updatedAt: string) => {
    // Its file is not part of the backup: it comes back as a note of the app's own.
    tags.filter((tag) => tag.toLowerCase() !== 'external').forEach((tag, index) => db.addTagToNote(id, tag, index));
    const record = db.getNoteRecord(id)!;
    db.upsertNoteContent({ id, title: record.title, text, createdAtMs: Date.parse(createdAt), updatedAtMs: Date.parse(updatedAt) });
  };
  const importNote = async (note: (typeof notes)[number]) => {
    const resolved = note.entry.id === null ? null : noteResolution.incoming.get(note.entry.file)!;
    const text = renameReferences(note.text, noteRenames, imageRenames);
    const existing = resolved === null ? recordWithText(text) : resolved.skip ? recordByAssignedId.get(resolved.id)! : null;
    let parentId: string;
    if (existing) {
      parentId = existing.id;
      skipped += 1;
    } else {
      const created = await lifecycle.createNote({ initialText: text });
      createdNoteIds.push(created.id);
      if (resolved) db.setNoteAssignedId(created.id, resolved.id);
      restore(created.id, note.entry.tags, text, note.entry.createdAt, note.entry.updatedAt);
      parentId = created.id;
    }
    const existingTexts = existing
      ? db.listChaptersIncludingArchived(parentId).map((entry) => ({ id: entry.chapterId, text: normalize(db.readStoredNoteContent(entry.chapterNoteId) ?? '') }))
      : [];
    for (const chapter of note.chapters) {
      const chapterText = renameReferences(chapter.text, noteRenames, imageRenames);
      const chapterId = chapter.entry.chapterId;
      // Its id alone does not say which chapter it is: an archived one can
      // share it with a live one, and one read back beside a chapter that took
      // its id since stands here as `<id>-2`.
      const isHere = existingTexts.some((entry) => entry.text === chapterText
        && (entry.id === chapterId || (chapterId && entry.id?.startsWith(`${chapterId}-`) && /^\d+$/.test(entry.id.slice(chapterId.length + 1)))));
      if (isHere) continue;
      if (existing?.isTimeless) {
        errors.push(`${chapter.entry.file}: its note is frozen here and takes no new chapter`);
        continue;
      }
      const created = await lifecycle.createNote({ initialText: chapterText }, { skipAutoToc: true, skipProvisionalId: true });
      createdNoteIds.push(created.id);
      db.setNoteChapterOnly(created.id, true);
      db.addChapter(parentId, created.id);
      restore(created.id, chapter.entry.tags, chapterText, chapter.entry.createdAt, chapter.entry.updatedAt);
      // An archived chapter waits outside its note's chapter list, remembering
      // its place in it, before the next is added: a live chapter may have
      // taken its id, and neither may lose that id to the other.
      if (chapter.entry.archived) db.detachChapter(parentId, created.id, chapterId ?? undefined);
      else if (chapterId) db.setChapterId(parentId, created.id, chapterId);
    }
    if (note.entry.frozen && !existing) db.freezeNoteFamily(parentId);
  };
  // A note without an id is recognised by its text alone.
  const recordWithText = (text: string) => records.find((record) => (
    !record.chapterOnly && !db.getNoteTags(record.id).includes('deleted') && normalize(db.readStoredNoteContent(record.id) ?? '') === text
  )) ?? null;
  // Notes with an id first: one without is given the lowest free number, which
  // must not be one that a later note of the backup brings with it.
  for (const note of [...notes.filter((entry) => entry.entry.id !== null), ...notes.filter((entry) => entry.entry.id === null)]) {
    try {
      await importNote(note);
    } catch (error) {
      errors.push(`${note.entry.file}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  return {
    imported: createdNoteIds.length,
    createdNoteIds,
    importedImages,
    skipped,
    renamedNotes,
    renamedImages,
    errors,
  };
}
