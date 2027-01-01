import type {
  AddTagInput,
  BranchNoteFromSnapshotInput,
  CreateNoteInput,
  DeleteNoteInput,
  ListNotesInput,
  LoadNoteInput,
  NoteListing,
  NoteSnapshotEntry,
  OpenNoteInput,
  NoteDocument,
  NoteSummary,
  NoteSummaryWithContent,
  NoteUiState,
  NoteUiStatePayload,
  ReorderTagsInput,
  RemoveTagInput,
  RenameTagInput,
  SaveNoteInput,
} from './noteLifecycle';
import { leadLineOf } from './tabLabels';
import type { CanonicalText } from '@thockdown/visualizer/shared/textSanitization';
import { computeHeadingAnchors, formatHeadingAnchorFragment, formatOutlineEntryLine, formatOutlineRootTitleLine, parseMarkdownHeading, stripMarkdownInlineFormatting } from '../text/tableOfContentsText';
import { normalizeChapterHeadings } from '../text/markdownHeadings';
import { assembleOpenItemsText, buildOpenItemsGroupMarkdown, checklistStateChanged, mayHoldChecklist, type OpenItemsGroup, parseOpenItemsGroups, toggleChecklistItem, type OpenItemSource } from '../text/openItemsText';
import { resolveIdentityLabel } from './tabLabels';
import { formatInternalNoteLink } from '../text/internalNoteLinks';
import { EXTERNAL_TAG, type NoteRecord, type NoteStore } from './noteStore';
import { normalizeText, titleFromText } from './noteText';
import type { ChapterEntry } from './chapters';
import type { UndoStepsChange } from './undoSteps';

function isExternalTag(tagName: string): boolean {
  return tagName.trim().toLowerCase() === 'external';
}

function idToFileName(id: string): string {
  const safe = id.replace(/[^A-Za-z0-9_-]/g, '_');
  return `${safe}.md`;
}

const SUFFIX_CHARACTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_';

/** Seven characters no other note of the same minute has. */
function randomSuffix(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(7)), (byte) => SUFFIX_CHARACTERS[byte % SUFFIX_CHARACTERS.length]).join('');
}

function buildNoteId(now: Date): string {
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const min = String(now.getMinutes()).padStart(2, '0');
  const suffix = randomSuffix();
  return `${yy}-${mm}-${dd}_${hh}-${min}_${suffix}`;
}

// "yy-mm-dd hh:mm" label for the snapshot moment a branch was created from.
function formatBranchLabel(when: Date): string {
  const yy = String(when.getFullYear()).slice(-2);
  const mm = String(when.getMonth() + 1).padStart(2, '0');
  const dd = String(when.getDate()).padStart(2, '0');
  const hh = String(when.getHours()).padStart(2, '0');
  const min = String(when.getMinutes()).padStart(2, '0');
  return `${yy}-${mm}-${dd} ${hh}:${min}`;
}

// Branching a branch shouldn't stack "[Branch: ...] [Branch: ...]" suffixes
// onto the title indefinitely -- strip a trailing one before appending a new one.
const TRAILING_BRANCH_SUFFIX_RE = / \[Branch: \d{2}-\d{2}-\d{2} \d{2}:\d{2}\]$/;
function stripExistingBranchSuffix(title: string): string {
  return title.replace(TRAILING_BRANCH_SUFFIX_RE, '');
}

export class NoteLifecycleService {
  private readonly store: NoteStore;
  /**
   * Told the id of every note this service deletes, chapters deleted with
   * their parent and auto-generated chapters removed by a save included, so
   * the window can let go of a deleted note wherever it is open
   * (editorSection/noteDocumentStore.ts's `remove`).
   */
  private readonly onNoteDeleted: (id: string) => void;

  constructor(store: NoteStore, options: { onNoteDeleted?: (id: string) => void } = {}) {
    this.store = store;
    this.onNoteDeleted = options.onNoteDeleted ?? (() => {});
  }

  /** How many `change` calls are running, one inside the other. */
  private changeDepth = 0;
  /** Notes deleted by the change now running. */
  private readonly deletedIds: string[] = [];

  /**
   * One change to the notes, however many rows it writes: stored whole or not
   * at all, with one write to the disk. A change inside a change that fails
   * takes back only its own part. The notes it deleted are announced once it
   * is stored.
   */
  private change<T>(work: () => T): T {
    const deletedBefore = this.deletedIds.length;
    this.changeDepth += 1;
    try {
      return this.store.transact(work);
    } catch (error) {
      this.deletedIds.length = deletedBefore;
      throw error;
    } finally {
      this.changeDepth -= 1;
      if (this.changeDepth === 0) for (const id of this.deletedIds.splice(0)) this.announceDeleted(id);
    }
  }

  /**
   * The name a note is listed and searched under: the outside file's own
   * name for a note opened from a file, and `<id>.md` for every other --
   * the name its Markdown export is given.
   */
  private fileNameOf(record: Pick<NoteRecord, 'id' | 'externalPath'>): string {
    return record.externalPath ? this.store.platform.files.nameOf(record.externalPath) : idToFileName(record.id);
  }

  private summaryOf(noteId: string): NoteSummaryWithContent | null {
    const record = this.store.getNoteRecord(noteId);
    if (!record) return null;
    // The database is the only store of a note's text (see
    // the desktop's DatabaseService.retireNotesFolder for where the files went).
    const text = normalizeText(this.store.readStoredNoteContent(noteId) ?? '');
    return this.summaryFrom(text, record, this.store.getNoteTags(noteId));
  }

  private summaryFrom(contentText: CanonicalText, record: NoteRecord, tags: string[]): NoteSummaryWithContent {
    return {
      id: record.id,
      fileName: this.fileNameOf(record),
      title: titleFromText(contentText),
      leadLine: leadLineOf(contentText),
      tags,
      contentText,
      createdAtMs: record.createdAtMs,
      updatedAtMs: record.updatedAtMs,
      sizeBytes: this.store.platform.utf8Length(contentText),
      isExternal: tags.includes(EXTERNAL_TAG),
      externalPath: record.externalPath,
      hasUnsavedChanges: record.hasUnsavedChanges,
      isInSync: Boolean(record.syncMode && !record.hasUnsavedChanges),
      assignedId: record.assignedId,
      chapterOnly: record.chapterOnly,
      isAutoToc: record.isAutoToc,
      isAutoOpenItems: record.isAutoOpenItems,
      isTimeless: record.isTimeless,
      chapterParentId: record.chapterParentId,
      chapterId: record.chapterId,
      detachedChapterParentId: record.detachedChapterParentId,
    };
  }

  async listNotes(input?: ListNotesInput): Promise<NoteListing> {
    const { notes, ...listing } = this.store.readNoteListing(input?.since);
    return { ...listing, notes: notes.map(({ record, text, tags }) => this.summaryFrom(normalizeText(text), record, tags)) };
  }

  async loadNote(input: OpenNoteInput): Promise<NoteDocument> {
    const record = this.recordOf(input.id);
    const stored = this.store.readStoredNoteContent(input.id);
    // A note opened from a file whose stored copy was never written: the
    // file is the only place its text is.
    const fileText = stored === null && record.isTemp && record.externalPath ? await this.store.platform.files.read(record.externalPath) : null;
    const parentNoteId = record.chapterParentId;
    if (input.refreshGenerated && parentNoteId && !record.isTimeless && (record.isAutoToc || record.isAutoOpenItems)) {
      this.change(() => {
        if (record.isAutoToc) this.refreshAutoToc(parentNoteId);
        else this.refreshOpenItems(parentNoteId);
      });
      // Read once that is stored: with no open item left, the chapter is gone.
      return this.read(input.id);
    }
    return this.change(() => this.documentOf(record, stored ?? fileText ?? ''));
  }

  private recordOf(noteId: string): NoteRecord {
    const record = this.store.getNoteRecord(noteId);
    if (record) return record;
    // Whoever asked still believes in this note (a stale list entry, a
    // restored slot). Announcing it as deleted lets the window let go of it
    // everywhere, so the request is not repeated.
    this.announceDeleted(noteId);
    throw new Error(`Note ${noteId} does not exist`);
  }

  private read(noteId: string): NoteDocument {
    return this.documentOf(this.recordOf(noteId), this.store.readStoredNoteContent(noteId) ?? '');
  }

  /** A note with `rawText` as its text, cleaned up and stored again where it was not canonical. */
  private documentOf(record: NoteRecord, rawText: string): NoteDocument {
    let text = rawText;
    let shouldSanitize = true;

    // External/temp notes are always full-pass sanitized.
    if (!record.isTemp) {
      const storedChecksum = record.contentChecksum;
      const currentChecksum = this.store.platform.sha256(rawText);
      // Trusted fast path for internal notes: text stored through
      // upsertNoteContent was sanitized on the way in and carries that
      // checksum, so it is not sanitized again.
      shouldSanitize = !(storedChecksum && storedChecksum === currentChecksum);
    }

    if (shouldSanitize) {
      const sanitizedText = normalizeText(rawText);
      text = sanitizedText;

      if (record.isTemp) {
        const sanitizedTitle = titleFromText(sanitizedText);
        const shouldUpdateTempNote =
          sanitizedText !== rawText ||
          sanitizedTitle !== record.title;

        // A timeless note is protected against every database alteration
        // (see noteStore.ts's assertNotTimeless) except clearing the
        // flag itself -- this self-healing resave would otherwise throw and
        // break loading the note at all. `text` below still reflects the
        // freshly sanitized content for display; it's only the persistence
        // that's skipped.
        if (shouldUpdateTempNote && !record.isTimeless) {
          this.store.writeNoteContent({
            id: record.id,
            title: sanitizedTitle,
            externalPath: record.externalPath,
            text: sanitizedText,
            createdAtMs: record.createdAtMs,
            updatedAtMs: Date.now(),
            isTemp: true,
            hasUnsavedChanges: record.hasUnsavedChanges,
            syncMode: record.syncMode,
          });
        }
      } else if (!record.isTimeless) {
        // Also refreshes a stale checksum, so the next load takes the fast path.
        this.store.writeNoteContent({
          id: record.id,
          title: titleFromText(sanitizedText),
          text: sanitizedText,
          createdAtMs: record.createdAtMs,
          updatedAtMs: record.updatedAtMs,
          hasUnsavedChanges: record.hasUnsavedChanges,
          syncMode: record.syncMode,
        });
      }
    }

    const tags = this.store.getNoteTags(record.id);

    return {
      id: record.id,
      fileName: this.fileNameOf(record),
      title: titleFromText(text),
      leadLine: leadLineOf(text),
      tags,
      createdAtMs: record.createdAtMs,
      updatedAtMs: record.updatedAtMs,
      sizeBytes: this.store.platform.utf8Length(text),
      text,
      isExternal: tags.includes(EXTERNAL_TAG),
      externalPath: record.externalPath,
      hasUnsavedChanges: record.hasUnsavedChanges,
      isInSync: Boolean(record.syncMode && !record.hasUnsavedChanges),
      chapterOnly: record.chapterOnly,
      isAutoToc: record.isAutoToc,
      isAutoOpenItems: record.isAutoOpenItems,
      isTimeless: record.isTimeless,
      chapterParentId: record.chapterParentId,
      chapterId: record.chapterId,
      detachedChapterParentId: record.detachedChapterParentId,
    };
  }

  // Every note gets a contents chapter from the moment it exists, not just
  // once it gains its first real chapter. Its failing is reported rather than
  // thrown: the note itself is what this method promises, and a note without
  // its contents chapter gets one as soon as it is opened with a chapter
  // (the backfill effect in useNoteChapters.ts).
  async createNote(input?: CreateNoteInput): Promise<NoteDocument> {
    return this.change(() => {
      const id = this.newNote(input);
      if (input?.externalPath) {
        this.store.addTagToNote(id, EXTERNAL_TAG, 0);
      } else {
        input?.initialTags?.forEach((tag, position) => this.store.addTagToNote(id, tag, position));
        // Every note starts with a provisional id (NOTE-#n). It is written to the
        // same column a user-chosen id uses -- the difference lives in the value's
        // shape, not in a second field (store/assignedIds.ts explains why).
        this.store.assignProvisionalNoteId(id);
      }
      try {
        this.change(() => this.newAutoToc(id));
      } catch (error) {
        console.error(`Failed to create auto-TOC chapter for new note ${id}`, error);
      }
      return this.read(id);
    });
  }

  /** Stores a new note's text, title and dates, and nothing else a note or a chapter has. */
  private newNote(input?: CreateNoteInput): string {
    const id = buildNoteId(new Date());
    const text = normalizeText(input?.initialText ?? '');
    const nowMs = Date.now();
    this.store.writeNoteContent({
      id,
      title: input?.title?.trim() || titleFromText(text),
      text,
      createdAtMs: nowMs,
      updatedAtMs: nowMs,
      ...(input?.externalPath ? { externalPath: input.externalPath, isTemp: true, hasUnsavedChanges: false, syncMode: true } : {}),
    });
    return id;
  }

  /**
   * New notes with nothing but a text, dated one after another in their order,
   * and their ids: how an app without chapters and tabs makes them, one or a
   * folder full. A provisional id and a contents chapter come to them where
   * those are used (NoteStore.sanitizeNotes, the desktop's useNoteChapters.ts).
   */
  createPlainNotes(texts: readonly string[]): string[] {
    const nowMs = Date.now();
    const ids = texts.map(() => buildNoteId(new Date()));
    this.store.addNotes(texts.map((text, index) => this.plainNote(ids[index], text, nowMs + index)));
    return ids;
  }

  /** A plain note that was deleted for good is there again under the id it had, with this text. */
  recreatePlainNote(id: string, text: string): void {
    this.store.addNotes([this.plainNote(id, text, Date.now())]);
  }

  private plainNote(id: string, rawText: string, atMs: number) {
    const text = normalizeText(rawText);
    return { id, title: titleFromText(text), text, createdAtMs: atMs, updatedAtMs: atMs };
  }

  /**
   * Stores a plain note's text with the undo steps leading to it. What the
   * desktop's save does beyond that (open items, files) concerns no plain
   * note. False when the text is not stored as it was given: steps are
   * positions in the text, so the note then has none that count.
   */
  savePlainNote(id: string, rawText: string, undo: UndoStepsChange | null): boolean {
    const text = normalizeText(rawText);
    const isAsGiven = text === rawText;
    this.store.saveNoteWithUndoSteps({ id, title: titleFromText(text), text }, isAsGiven ? undo : null);
    return isAsGiven;
  }

  /**
   * A new note as the last chapter of `parentNoteId`. Chapters are notes with
   * their own tags, text and snapshots; chapterOnly keeps them out of the menu
   * views. They get no provisional note id (NOTE-#n), having no tab identity
   * of their own, and no contents chapter.
   */
  private newChapter(parentNoteId: string, input?: CreateNoteInput, generated?: 'toc' | 'openItems'): string {
    if (!this.store.getNoteRecord(parentNoteId)) throw new Error(`Parent note ${parentNoteId} not found`);
    const id = this.newNote(input);
    this.store.setNoteChapterOnly(id, true);
    if (generated === 'toc') this.store.setNoteAutoToc(id, true);
    if (generated === 'openItems') this.store.setNoteAutoOpenItems(id, true);
    this.store.addChapter(parentNoteId, id);
    return id;
  }

  // Without a text, the chapter bar's "+" button.
  async createChapterNote(parentNoteId: string, initialText = '## '): Promise<NoteDocument> {
    return this.change(() => this.read(this.newChapter(parentNoteId, { initialText })));
  }

  // Creates the auto-generated Table of Contents chapter, pinned to position 0
  // (before every real chapter) and filled by the same pass a later refresh
  // uses. Throws if one already exists for this parent. Every new note gets
  // one (createNote); useNoteChapters.ts's effect asks for one for a note from
  // before that, the moment it has a chapter.
  async createAutoTocChapter(parentNoteId: string): Promise<{ chapters: ChapterEntry[]; created: NoteDocument }> {
    return this.change(() => {
      const id = this.newAutoToc(parentNoteId);
      return { chapters: this.store.listChaptersForNote(parentNoteId), created: this.read(id) };
    });
  }

  private newAutoToc(parentNoteId: string): string {
    if (this.store.getAutoTocChapterNoteId(parentNoteId)) {
      throw new Error(`Parent ${parentNoteId} already has an auto-TOC chapter`);
    }
    const id = this.newChapter(parentNoteId, undefined, 'toc');
    this.store.pinChapterToFront(parentNoteId, id);
    this.refreshAutoToc(parentNoteId);
    return id;
  }

  // Refreshes the auto-TOC chapter's content from the *current* state of the
  // parent and every real chapter -- done right before the auto-TOC
  // chapter is actually displayed (loadNote's refreshGenerated), so
  // it's always accurate the moment it's looked at without ever being
  // eagerly kept in sync in the background.
  //
  // The master index is rebuilt: the parent's own title first, as a bold
  // non-bulleted root line (formatOutlineRootTitleLine) -- deliberately not
  // just another bullet in the same list, since it's the root of the
  // outline, not a sibling of what's under it. Every `##` heading after
  // that is a flat, depth-0 bullet: the parent's own `##` headings and every
  // chapter's own title all sit at the same level, each with its own
  // deeper headings nested one level under IT specifically (a chapter's
  // `###`+ under its own `##` title, the parent's own `###`+ under
  // whichever of the parent's `##` headings precedes them). Every link is
  // built with formatInternalNoteLink (internalNoteLinks.ts) -- the
  // `@<noteId>` scheme, addressed purely by real internal note ids
  // (parentNoteId / row.chapterNoteId), which every note has the instant
  // it's created. This is deliberately a *different* linking system from
  // the user-facing `$NOTE-ID§CHAPTER-ID` scheme (see
  // usePreviewMarkdownRendering.tsx's navigateToInternalPreviewLink): that
  // one exists for a PERSON to type, read, and remember, so it's built
  // entirely around assignedId/chapterId (ids that only exist because the
  // user explicitly set them). Auto-TOC navigation has no such audience --
  // it's generated and consumed entirely by this app's own code -- so it
  // has no business being gated on whether the user happened to assign an
  // id. The TOC is therefore always fully linked, with or without any
  // assigned id anywhere in the chain.
  //
  // A chapter's own entry is its own FIRST heading -- not a separate
  // chapter-id-labeled line above it. Opening the chapter from that entry
  // already lands at the top, at that very heading, which is what makes a
  // separate identity line redundant. (A chapter with no heading at all yet
  // -- an edge case the heading-level invariant doesn't prevent, since it
  // only clamps existing headings, never synthesizes one -- falls back to
  // the same identity label its own pill would show, via
  // resolveIdentityLabel: its chapterId if assigned, otherwise a live
  // content-derived snippet, same as always. That's purely a display
  // choice, unrelated to the link itself, which is always present.) Every
  // other heading nests one level under it.
  //
  // Heading anchor ids are computed on the fly (computeHeadingAnchors) and
  // wrapped in a `heading:` fragment (formatHeadingAnchorFragment) --
  // deliberately never rewriting the parent's or any chapter's own heading
  // source just because a second chapter came into existence. Neither the
  // parent nor any chapter is ever written here; only the
  // TOC chapter's own content changes. See computeHeadingAnchors's doc
  // comment for the full rationale.
  async regenerateAutoTocChapter(parentNoteId: string): Promise<{ chapters: ChapterEntry[]; created: NoteDocument }> {
    return this.change(() => {
      const id = this.refreshAutoToc(parentNoteId);
      return { chapters: this.store.listChaptersForNote(parentNoteId), created: this.read(id) };
    });
  }

  private refreshAutoToc(parentNoteId: string): string {
    const tocChapterNoteId = this.store.getAutoTocChapterNoteId(parentNoteId);
    if (!tocChapterNoteId) {
      throw new Error(`Parent ${parentNoteId} has no auto-TOC chapter to regenerate`);
    }

    const parentRecord = this.store.getNoteRecord(parentNoteId);
    if (!parentRecord) {
      throw new Error(`Parent note ${parentNoteId} not found`);
    }

    const parentDoc = this.read(parentNoteId);
    const parentHeadings = computeHeadingAnchors(parentDoc.text);
    const parentHref = formatInternalNoteLink(parentNoteId);

    const lines = ['# Table of Contents', '', formatOutlineRootTitleLine(parentRecord.title || 'Untitled', parentHref)];
    // Nested by level relative to the shallowest heading present, same
    // formula outlineLines (packages/notes/editor/noteTableOfContents.ts)
    // already uses for its own single-note TOC -- a flat depth-0 list here
    // regardless of a heading's own level (### under ##, #### under ###, ...)
    // was the bug: every heading rendered flush no matter how deeply nested
    // its source actually was.
    const parentRootLevel = parentHeadings.length > 0 ? Math.min(...parentHeadings.map((heading) => heading.level)) : 2;
    for (const heading of parentHeadings) {
      const depth = Math.max(0, heading.level - parentRootLevel);
      lines.push(formatOutlineEntryLine(depth, heading.label, formatInternalNoteLink(parentNoteId, formatHeadingAnchorFragment(heading.anchorId))));
    }

    const chapterRows = this.getRealChapterRows(parentNoteId);
    for (const row of chapterRows) {
      const chapterDoc = this.read(row.chapterNoteId);
      const [rootHeading, ...restHeadings] = computeHeadingAnchors(chapterDoc.text);

      const rootHref = formatInternalNoteLink(row.chapterNoteId);
      const rootLabel = rootHeading ? rootHeading.label : resolveIdentityLabel(row.chapterId, chapterDoc.text).text;
      lines.push(formatOutlineEntryLine(0, rootLabel, rootHref));
      // Same relative-depth formula, scoped to this chapter: nested against
      // its own root heading's level, not a hardcoded depth-1 for every
      // subheading regardless of how deep it actually sits.
      for (const heading of restHeadings) {
        const depth = rootHeading ? Math.max(1, heading.level - rootHeading.level) : 1;
        lines.push(formatOutlineEntryLine(depth, heading.label, formatInternalNoteLink(row.chapterNoteId, formatHeadingAnchorFragment(heading.anchorId))));
      }
    }

    const tocText = lines.join('\n');
    if (tocText !== this.read(tocChapterNoteId).text) this.save({ id: tocChapterNoteId, text: tocText });
    return tocChapterNoteId;
  }

  // The single canonical source of "real" chapters for parentNoteId --
  // every row in listChaptersForNote() with the auto-TOC and auto-Open-Items
  // chapters (if either exists) excluded, decided the same way in exactly
  // one place: by reading each chapter note's own isAutoToc/isAutoOpenItems
  // flags off its NoteRecord. Every content-facing consumer in this file
  // (TOC regeneration, Open-Items family ordering, and any future one) MUST
  // go through this rather than re-deriving its own exclusion filter --
  // that duplication is exactly how regenerateAutoTocChapter previously
  // excluded only the TOC chapter itself and left the auto-Open-Items
  // chapter to be walked as if it were a real chapter (its own "## Bugs" /
  // "## Features" group headings got anchor-linkified and indexed as
  // duplicate, malformed chapter entries in the generated TOC). If a third
  // auto-chapter kind is ever added, extend the check inside this one
  // function -- nowhere else.
  private getRealChapterRows(parentNoteId: string): ChapterEntry[] {
    return this.store.listChaptersForNote(parentNoteId)
      .filter((chapter) => {
        const chapterRecord = this.store.getNoteRecord(chapter.chapterNoteId);
        return chapterRecord ? !chapterRecord.isAutoToc && !chapterRecord.isAutoOpenItems : false;
      });
  }

  // The groups of the auto-Open-Items chapter: one per note of the family
  // with an unchecked item, the parent first and then its real chapters in
  // chapter-bar order. Groups are kept as they are where their note did not
  // change, so a checklist edit rebuilds one group rather than the family's.
  private readOpenItemsGroups(parentNoteId: string): { chapterNoteId: string | null; text: string; groups: OpenItemsGroup[] } {
    const chapterNoteId = this.store.getAutoOpenItemsChapterNoteId(parentNoteId);
    const text = chapterNoteId ? this.read(chapterNoteId).text : '';
    return { chapterNoteId, text, groups: chapterNoteId ? parseOpenItemsGroups(text) : [] };
  }

  /**
   * Stores `groups` as the auto-Open-Items chapter: creates it for the first
   * one, deletes it when none is left (an empty title with nothing under it is
   * never left behind), and writes nothing when the text stays the same.
   */
  private writeOpenItemsGroups(
    parentNoteId: string,
    { chapterNoteId, text }: { chapterNoteId: string | null; text: string },
    groups: readonly OpenItemsGroup[],
    familyOrder: readonly string[] = this.openItemsFamilyOrder(parentNoteId),
  ): void {
    const places = new Map(familyOrder.map((id, index) => [id, index]));
    const placeOf = (group: OpenItemsGroup) => places.get(group.noteId) ?? Number.MAX_SAFE_INTEGER;
    const nextText = assembleOpenItemsText([...groups].sort((a, b) => placeOf(a) - placeOf(b)));
    if (nextText === null) {
      if (chapterNoteId) {
        this.store.removeChapter(parentNoteId, chapterNoteId);
        this.remove(chapterNoteId);
      }
      return;
    }
    if (nextText === text) return;
    let id = chapterNoteId;
    if (!id) {
      id = this.newChapter(parentNoteId, undefined, 'openItems');
      this.store.pinChapterAfterAutoToc(parentNoteId, id);
    }
    this.save({ id, text: nextText });
  }

  private openItemsFamilyOrder(parentNoteId: string): string[] {
    return [parentNoteId, ...this.getRealChapterRows(parentNoteId).map((chapter) => chapter.chapterNoteId)];
  }

  /** Takes a note's group out: the note is leaving the family. */
  private dropOpenItemsGroup(parentNoteId: string, noteIdToRemove: string): void {
    const current = this.readOpenItemsGroups(parentNoteId);
    const remaining = current.groups.filter((group) => group.noteId !== noteIdToRemove);
    if (remaining.length !== current.groups.length) this.writeOpenItemsGroups(parentNoteId, current, remaining);
  }

  // Rebuilds the group of one note whose checklist changed (see
  // checklistStateChanged for what counts). Only in a note with a contents
  // chapter, which every note with a chapter has; one from before that gets
  // it when it is opened, and its next checklist change comes here again.
  private refreshOpenItemsGroup(parentNoteId: string, changedNoteId: string): void {
    if (!this.store.getAutoTocChapterNoteId(parentNoteId)) return;
    const current = this.readOpenItemsGroups(parentNoteId);
    const groups = current.groups.filter((group) => group.noteId !== changedNoteId);
    const markdown = this.openItemsGroupMarkdown(parentNoteId, changedNoteId);
    if (markdown !== null) groups.push({ noteId: changedNoteId, markdown });
    this.writeOpenItemsGroups(parentNoteId, current, groups);
  }

  private openItemsGroupMarkdown(parentNoteId: string, noteId: string): string | null {
    const document = this.read(noteId);
    // Same internal-only `@noteId` addressing refreshAutoToc uses
    // (formatInternalNoteLink, internalNoteLinks.ts) -- an Open Items entry
    // is always exactly as clickable as the TOC's own entry for the same
    // note/chapter, with or without any user-assigned id. The label shown
    // (groupLabel) is a separate, purely cosmetic concern: the parent's own
    // title, or a chapter's own title -- its literal first line, heading
    // markers stripped -- deliberately never the chapterId, unlike the
    // pill/tab-label convention (resolveIdentityLabel) used everywhere else.
    // A person recognizes a chapter by what it's titled, not by whatever
    // short id they happened to assign it for linking purposes; those can
    // easily diverge (a chapter titled "The Garden Party" might be linked as
    // `$BOOK§CH7`), and this list is read, not navigated by id. Only falls
    // back to the chapterId/derived-snippet label (resolveIdentityLabel) for
    // a chapter with no heading at all yet -- deliberately NOT
    // computeHeadingAnchors' root-heading resolution (refreshAutoToc's
    // own approach): that helper treats a lone leading `#` (h1) line as the
    // note's own excluded "title," which would skip straight to a body
    // heading below it. A chapter's first line is its title regardless of
    // what level it happens to be (chapters are only ever *supposed* to
    // start at h2+, but nothing here should silently mislabel one that
    // doesn't), so this reads that line directly instead.
    let groupLabel: string;
    if (noteId === parentNoteId) {
      groupLabel = document.title || 'Untitled';
    } else {
      const firstLineHeading = parseMarkdownHeading(document.text.split('\n', 1)[0] ?? '');
      groupLabel = firstLineHeading
        ? stripMarkdownInlineFormatting(firstLineHeading.text)
        : resolveIdentityLabel(document.chapterId, document.text).text;
    }
    return buildOpenItemsGroupMarkdown(document.text, formatInternalNoteLink(noteId), groupLabel);
  }

  // Rebuilds the whole auto-Open-Items chapter from the family's checklists:
  // when it is opened, by its own refresh button, and when a chapter comes
  // back to the family.
  private refreshOpenItems(parentNoteId: string): void {
    if (!this.store.getAutoTocChapterNoteId(parentNoteId)) return;
    const familyOrder = this.openItemsFamilyOrder(parentNoteId);
    const groups = familyOrder.flatMap((noteId) => {
      const markdown = this.openItemsGroupMarkdown(parentNoteId, noteId);
      return markdown === null ? [] : [{ noteId, markdown }];
    });
    this.writeOpenItemsGroups(parentNoteId, this.readOpenItemsGroups(parentNoteId), groups, familyOrder);
  }

  // Flips the checklist item a click in the auto-Open-Items chapter stands
  // for, in its own source note, when that note is not open in any slot (an
  // open one is changed through the renderer's document store instead,
  // src/editorSection/openItemToggle.ts). Only the source is written:
  // the Open Items chapter keeps listing the item, so checking it off does
  // not make it vanish out from under the reader. Only a real refresh
  // (refreshOpenItems) drops it from the list. Resolves to the item's
  // place among all of its wording (OpenItemSource), or null when the source
  // no longer holds it.
  async toggleOpenItem(item: OpenItemSource): Promise<number | null> {
    return this.change(() => {
      const toggled = toggleChecklistItem(this.read(item.noteId).text, item);
      if (toggled === null) return null;
      this.save({ id: item.noteId, text: toggled.text });
      return toggled.index;
    });
  }

  // Wraps NoteStore.reorderChapters with the Open Items "smart reorder"
  // sync -- every chapter-bar reorder (drag-and-drop, or any of the
  // extract/split/merge handlers repositioning a freshly-created chapter)
  // goes through this single choke point (main.ts's CHAPTER_CHANNELS.reorder
  // handler), so callers never need to remember to sync it themselves.
  async reorderChaptersAndSyncOpenItems(parentNoteId: string, orderedChapterNoteIds: string[]): Promise<ChapterEntry[]> {
    return this.change(() => {
      const chapters = this.store.reorderChapters(parentNoteId, orderedChapterNoteIds);
      const openItems = this.readOpenItemsGroups(parentNoteId);
      if (openItems.groups.length > 0) this.writeOpenItemsGroups(parentNoteId, openItems, openItems.groups);
      return chapters;
    });
  }

  // Wraps NoteStore.removeChapter with the Open Items "smart delete"
  // sync -- drops the removed chapter's own group (if any) before the
  // chapter row itself is deleted, same single-choke-point reasoning as
  // reorderChaptersAndSyncOpenItems (main.ts's CHAPTER_CHANNELS.remove
  // handler).
  async removeChapterAndSyncOpenItems(parentNoteId: string, chapterNoteId: string): Promise<ChapterEntry[]> {
    return this.change(() => {
      this.dropOpenItemsGroup(parentNoteId, chapterNoteId);
      return this.store.removeChapter(parentNoteId, chapterNoteId);
    });
  }

  // Chapter delete AND chapter archive's shared mechanic (the caller
  // applies 'deleted' or 'archived' alongside this -- see ChapterBar.tsx's
  // split pill): detaches rather than truly removing
  // (NoteStore.detachChapter keeps the note and remembers where it
  // was, chapterId included, for restoreDetachedChapter below to undo).
  // Same Open Items "smart delete" sync as removeChapterAndSyncOpenItems
  // above and for the same reason: a chapter that's left the live family
  // (trashed OR archived) shouldn't keep cluttering the aggregated list.
  async detachChapter(parentNoteId: string, chapterNoteId: string): Promise<ChapterEntry[]> {
    return this.change(() => {
      this.dropOpenItemsGroup(parentNoteId, chapterNoteId);
      return this.store.detachChapter(parentNoteId, chapterNoteId);
    });
  }

  // The restore half: reattaches (NoteStore.restoreDetachedChapter),
  // then re-derives the chapter's own Open Items group from its current
  // live checklist state -- refreshOpenItems is a full family rescan,
  // so simply being back in the family (getRealChapterRows, via
  // openItemsFamilyOrder) is enough to pick it back up, no separate "add it
  // back" call needed. Returns null (a no-op) if there was nothing to
  // restore -- see NoteStore.restoreDetachedChapter's own doc comment
  // for when that happens (never detached in the first place, or its
  // remembered parent no longer exists).
  async restoreDetachedChapter(chapterNoteId: string): Promise<{ parentNoteId: string; chapters: ChapterEntry[] } | null> {
    return this.change(() => {
      const result = this.store.restoreDetachedChapter(chapterNoteId);
      if (result) this.refreshOpenItems(result.parentNoteId);
      return result;
    });
  }

  // Dragging a note from the sidebar onto a chapter bar: clones the dragged
  // note's content into a brand-new chapterOnly note and appends that as
  // parentNoteId's last chapter. The dragged note itself is never touched,
  // marked chapterOnly, or linked -- only already-chapterOnly notes can ever
  // be chapters (see the chapterOnly doc comment on NoteSummary), so this is
  // the only way a regular note's content reaches a chapter bar, and it's
  // also what rules out sub-chapters: a chapterOnly note is never a valid
  // drag source in the first place. The clone's headings are normalized
  // (see normalizeChapterHeadings' doc comment) the same way every other
  // chapter-creation path is -- the source note itself keeps its original
  // heading levels.
  async cloneNoteAsChapter(parentNoteId: string, sourceNoteId: string): Promise<{ chapters: ChapterEntry[]; created: NoteDocument }> {
    const sourceRecord = this.store.getNoteRecord(sourceNoteId);
    if (sourceRecord?.chapterOnly) {
      throw new Error(`Cannot clone chapter-only note ${sourceNoteId} as a chapter -- only regular notes can be dragged onto a chapter bar`);
    }

    return this.change(() => {
      const source = this.read(sourceNoteId);
      const id = this.newChapter(parentNoteId, { initialText: normalizeChapterHeadings(source.text), title: source.title });
      return { chapters: this.store.listChaptersForNote(parentNoteId), created: this.read(id) };
    });
  }

  // Clones a past snapshot of an existing note into a brand-new, independent
  // note: same content as of that moment and same tags. Its history starts
  // there; it has no further connection to the source note.
  async branchNoteFromSnapshot(input: BranchNoteFromSnapshotInput): Promise<NoteDocument> {
    const snapshot = this.store.getSnapshotById(input.snapshotId);
    if (!snapshot || snapshot.noteId !== input.sourceNoteId) {
      throw new Error(`Snapshot ${input.snapshotId} does not belong to note ${input.sourceNoteId}`);
    }

    const sourceRecord = this.store.getNoteRecord(input.sourceNoteId);
    const sourceTitle = sourceRecord?.title?.trim() || titleFromText(snapshot.content);
    const sourceTags = this.store.getNoteTags(input.sourceNoteId);

    const branchLabel = formatBranchLabel(new Date(snapshot.timestamp));
    const newTitle = `${stripExistingBranchSuffix(sourceTitle)} [Branch: ${branchLabel}]`;

    return this.createNote({ initialText: snapshot.content, title: newTitle, initialTags: sourceTags });
  }

  async saveNote(input: SaveNoteInput): Promise<NoteSummary> {
    return this.change(() => {
      const { text, checklistFamily } = this.save(input);
      if (checklistFamily) {
        // Never blocks the save itself if it fails: the list catches up on
        // the next checklist-changing save, or when it is opened.
        try {
          this.change(() => this.refreshOpenItemsGroup(checklistFamily, input.id));
        } catch (error) {
          console.error(`Failed to update the open items of note ${checklistFamily}`, error);
        }
      }
      const { contentText: _contentText, ...summary } = this.summaryFrom(text, this.recordOf(input.id), this.store.getNoteTags(input.id));
      // Without the text: the caller is the renderer, which holds what it
      // saved, and sending it back cost a clone of the whole note per save.
      return summary;
    });
  }

  /**
   * Stores a note's text. `checklistFamily` is the root of the note's chapter
   * family where the save changed its checklist (an item created or removed,
   * or one checked or unchecked, never a mere rewording), which is when the
   * family's Open Items chapter has to appear, change or go. The contents
   * chapter needs nothing: it is rebuilt when it is opened (refreshAutoToc).
   */
  private save(input: SaveNoteInput): { text: CanonicalText; checklistFamily: string | null } {
    const record = this.store.getNoteRecord(input.id);
    // A note is created by createNote and by nothing else. A save of an id
    // with no note is a write that outlived the note (a slot still showing
    // it, a debounced write in flight when it was deleted), and storing it
    // would bring the deleted note back as a row with no tags, chapters or
    // history.
    if (!record) throw new Error(`Note ${input.id} does not exist`);
    const text = normalizeText(input.text);

    // Compared against the most recent record of what the FILE held, found by
    // its own column: any automatic snapshot can be newer than it.
    const isCleanAgainstFile = record.isTemp && this.isFileText(input.id, text);
    const checklistFamily = record.isTemp ? null : this.familyOfChangedChecklist(record, text);
    this.store.writeNoteContent({
      id: input.id,
      title: titleFromText(text),
      text,
      createdAtMs: record.createdAtMs,
      updatedAtMs: Date.now(),
      externalPath: record.externalPath,
      isTemp: record.isTemp,
      hasUnsavedChanges: record.isTemp ? !isCleanAgainstFile : record.hasUnsavedChanges,
      syncMode: record.isTemp ? isCleanAgainstFile : record.syncMode,
      cursorPos: input.cursorPos,
      previewBlockCache: input.previewBlockCache ? JSON.stringify(input.previewBlockCache) : null,
    });
    return { text, checklistFamily };
  }

  private isFileText(noteId: string, text: CanonicalText): boolean {
    const fileText = this.store.getLatestFromDiskSnapshot(noteId)?.content;
    // Stored in canonical form, except by an older build.
    return fileText !== undefined && (fileText === text || normalizeText(fileText) === text);
  }

  /** Asked before `text` is stored: the text it replaces is what it is compared with. */
  private familyOfChangedChecklist(record: NoteRecord, text: string): string | null {
    // The generated chapters' own lists are output, not a checklist of the family.
    if (record.isAutoToc || record.isAutoOpenItems) return null;
    const family = record.chapterParentId ?? record.id;
    // Without an item now, and none listed, there was none to take away.
    if (!mayHoldChecklist(text) && !this.store.getAutoOpenItemsChapterNoteId(family)) return null;
    return checklistStateChanged(this.store.readStoredNoteContent(record.id) ?? '', text) ? family : null;
  }

  // Chapters have no life outside their parent, so its deletion takes them
  // too, the ones in the trash or the archive included. Every note that went
  // is announced.
  async deleteNote(input: DeleteNoteInput): Promise<void> {
    this.change(() => this.remove(input.id));
  }

  private remove(noteId: string): void {
    this.deletedIds.push(...this.store.deleteNote(noteId));
  }

  private announceDeleted(id: string): void {
    // The row is already gone: a listener failing must not make the deletion
    // (or the failed load) look like something else to the caller.
    try {
      this.onNoteDeleted(id);
    } catch (error) {
      console.error('[notes] failed to announce a deleted note', { id, error });
    }
  }

  async saveNoteUiState(input: { id: string; payload: NoteUiStatePayload }): Promise<void> {
    const payload: Parameters<NoteStore['saveNoteUiState']>[1] = {
      anchorBlockIndex: input.payload.anchorBlockIndex,
      cursorPos: input.payload.cursorPos,
      previewBlockCache: input.payload.previewBlockCache
        ? JSON.stringify(input.payload.previewBlockCache)
        : input.payload.previewBlockCache,
    };
    this.store.saveNoteUiState(input.id, payload);
  }

  async getNoteUiState(input: LoadNoteInput): Promise<NoteUiState> {
    const uiState = this.store.getNoteUiState(input.id);
    let previewBlockCache: NoteUiState['previewBlockCache'] = null;
    if (uiState.previewBlockCache) {
      try {
        previewBlockCache = JSON.parse(uiState.previewBlockCache) as NoteUiState['previewBlockCache'];
      } catch {
        previewBlockCache = null;
      }
    }
    return {
      anchorBlockIndex: uiState.anchorBlockIndex,
      cursorPos: uiState.cursorPos,
      previewBlockCache,
    };
  }

  async updateExternalNoteState(input: { id: string; hasUnsavedChanges: boolean; syncMode: boolean }): Promise<NoteSummaryWithContent> {
    this.store.updateTempNoteState(input.id, input.hasUnsavedChanges, input.syncMode);
    const summary = this.summaryOf(input.id);
    if (!summary) throw new Error(`Note ${input.id} does not exist`);
    return summary;
  }

  async saveNoteSnapshot(input: {
    id: string;
    content: string;
    isManual?: boolean;
    /** Records what the FILE held, for an external note -- see the column's own comment in noteStore.ts. */
    isFromDisk?: boolean;
    /** ISO timestamp to record instead of "now"; for a from-disk snapshot, the file's own modified time. */
    timestamp?: string;
  }): Promise<number> {
    // A from-disk snapshot is what saveNote judges a note clean against, so
    // it is stored in the form a note's own text is stored in: a file
    // holding anything the note text cannot (an emoji, a tab) otherwise
    // never equals the note it was loaded into, and reads as edited forever.
    const content = input.isFromDisk ? normalizeText(input.content) : input.content;
    return this.store.saveNoteSnapshot(input.id, content, Boolean(input.isManual), {
      isFromDisk: input.isFromDisk,
      timestamp: input.timestamp,
    });
  }

  async getFromDiskBaseline(input: LoadNoteInput): Promise<{ content: string; timestamp: string } | null> {
    const row = this.store.getLatestFromDiskSnapshot(input.id);
    return row ? { content: row.content, timestamp: row.timestamp } : null;
  }

  async listNoteSnapshots(input: LoadNoteInput): Promise<NoteSnapshotEntry[]> {
    return this.store.listNoteSnapshots(input.id);
  }

  async readNoteSnapshot(input: { snapshotId: number }): Promise<string | null> {
    return this.store.getSnapshotById(input.snapshotId)?.content ?? null;
  }

  async saveSnapshotAnchor(input: { snapshotId: number; anchorBlockIndex: number | null }): Promise<void> {
    this.store.saveSnapshotAnchor(input.snapshotId, input.anchorBlockIndex);
  }

  async getSnapshotAnchor(input: { snapshotId: number }): Promise<number> {
    return this.store.getSnapshotAnchor(input.snapshotId);
  }

  async deleteNoteSnapshots(input: { snapshotIds: readonly number[] }): Promise<void> {
    this.store.deleteNoteSnapshots(input.snapshotIds);
  }

  async syncExternalNoteToFile(input: { id: string; content: string }): Promise<boolean> {
    const record = this.store.getNoteRecord(input.id);
    if (!record?.isTemp || !record.externalPath) {
      return false;
    }

    try {
      if (!(await this.store.platform.files.save(record.externalPath, input.content))) return false;
      this.store.markExternalNoteSynced(input.id);
      return true;
    } catch {
      return false;
    }
  }

  async getNoteIdByExternalPath(input: { externalPath: string }): Promise<string | null> {
    return this.store.getTempNoteIdByExternalPath(input.externalPath);
  }

  async addTagToNote(input: AddTagInput): Promise<string[]> {
    return this.store.addTagToNote(input.id, input.tagName, input.position);
  }

  async removeTagFromNote(input: RemoveTagInput): Promise<string[]> {
    const record = this.store.getNoteRecord(input.id);
    const removingExternalTag = isExternalTag(input.tagName);

    if (record?.isTemp && removingExternalTag) {
      const snapshot = this.store.readStoredNoteContent(input.id) ?? '';
      return this.change(() => {
        this.store.convertTempNoteToRegular(input.id);
        this.store.upsertNoteContent({
          id: input.id,
          title: titleFromText(snapshot),
          text: snapshot,
          createdAtMs: record.createdAtMs,
          updatedAtMs: Date.now(),
        });
        return this.store.removeTagFromNote(input.id, EXTERNAL_TAG);
      });
    }

    return this.store.removeTagFromNote(input.id, input.tagName);
  }

  async reorderNoteTags(input: ReorderTagsInput): Promise<string[]> {
    return this.store.reorderNoteTags(input.id, input.tagNames);
  }

  async renameTag(input: RenameTagInput): Promise<{ updatedNoteIds: string[] }> {
    return this.store.renameTag(input);
  }

  /**
   * Assigns a user-entered `$id` value to a note (tab-bar label). Always
   * overwrites any existing internal ID; collisions with another note's ID
   * get an incremental "-2", "-3", ... suffix. Returns the refreshed
   * summary so the renderer can pick up the resolved ID immediately.
   */
  async setNoteAssignedId(input: { id: string; requestedId: string }): Promise<NoteSummaryWithContent | null> {
    this.store.setNoteAssignedId(input.id, input.requestedId);
    return this.summaryOf(input.id);
  }

  /**
   * Freezes/unfreezes the *whole family* `noteId` belongs to, not just
   * `noteId` itself -- resolves up to the chapter family's root first (a
   * chapter has no independent timeless state of its own), so toggling
   * while viewing any chapter affects the same root+chapters set
   * freezeNoteFamily/unfreezeNoteFamily themselves already operate on.
   */
  async setNoteTimeless(input: { id: string; value: boolean }): Promise<NoteSummaryWithContent | null> {
    const rootNoteId = this.store.getChapterParent(input.id) ?? input.id;
    // A sealed family (the built-in User Guide) can never be unfrozen from
    // here. This is the whole hard-protection mechanism: writes are already
    // rejected while frozen, so refusing the unfreeze is what makes the
    // document permanently read-only rather than merely frozen-by-default.
    // Enforced in the main process, not just by a disabled button, so it holds
    // regardless of what the renderer sends.
    if (!input.value && (this.store.platform.isSealed(rootNoteId) || this.store.platform.isSealed(input.id))) {
      return this.summaryOf(input.id);
    }
    return this.change(() => {
      if (input.value) {
        // Nothing rebuilds the generated chapters of a frozen family.
        if (!this.store.getNoteRecord(rootNoteId)?.isTimeless && this.store.getAutoTocChapterNoteId(rootNoteId)) {
          this.refreshAutoToc(rootNoteId);
          this.refreshOpenItems(rootNoteId);
        }
        this.store.freezeNoteFamily(rootNoteId);
      } else {
        this.store.unfreezeNoteFamily(rootNoteId);
      }
      return this.summaryOf(input.id);
    });
  }
}
