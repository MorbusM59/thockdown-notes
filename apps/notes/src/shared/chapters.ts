import type { EventChannels, InvokeChannels } from '@thockdown/visualizer/shared/ipcContract';
import type { NoteDocument, NoteSummary } from './noteLifecycle'
import type { OpenItemSource } from './openItemsText'

export const CHAPTER_CHANNELS = {
  listChapters: 'chapters:list',
  listAllChapters: 'chapters:list-all',
  createChapter: 'chapters:create',
  cloneNoteAsChapter: 'chapters:clone-from-note',
  reorderChapters: 'chapters:reorder',
  removeChapter: 'chapters:remove',
  detachChapter: 'chapters:detach',
  restoreDetachedChapter: 'chapters:restore-detached',
  listChaptersIncludingArchived: 'chapters:list-including-archived',
  setChapterId: 'chapters:set-chapter-id',
  createAutoTocChapter: 'chapters:create-auto-toc',
  regenerateAutoTocChapter: 'chapters:regenerate-auto-toc',
  regenerateAllOpenItems: 'chapters:regenerate-auto-open-items',
  toggleOpenItem: 'chapters:toggle-open-item',
} as const satisfies InvokeChannels<ChaptersApi>;

/** One note's chapters as they stand after a change to them, in order. */
export interface ChapterListChange {
  parentNoteId: string;
  chapters: ChapterEntry[];
}

export interface ChapterEvents {
  /** A note's chapters changed, whatever changed them (databaseService.ts's `watchChapterLists`). */
  changed: ChapterListChange;
}

export const CHAPTER_EVENTS = {
  changed: 'chapters:changed',
} as const satisfies EventChannels<ChapterEvents>;

/** One chapter: `chapterNoteId` is itself a full note, ordered (gapless, 0-indexed) among `parentNoteId`'s other chapters. A chapter note belongs to exactly one parent, ever. `chapterId` is a user-assignable label (chapter bar right-click, or `$noteid§chapterid` links), unique per parentNoteId; null until first assigned. */
export interface ChapterEntry {
  parentNoteId: string;
  position: number;
  chapterNoteId: string;
  chapterId: string | null;
}

export interface ChapterFamilySplit {
  /** Pinned first in the chapter bar, right after the parent tab. Not draggable, not reorderable, no user-assignable chapterId. Null if this parent has none yet. */
  autoTocChapter: ChapterEntry | null;
  /** Pinned second, right after the auto-TOC chapter. Same non-draggable, non-reorderable, no-chapterId treatment. Null if this parent has none yet (it only exists once at least one chapter has an unchecked checklist item). */
  autoOpenItemsChapter: ChapterEntry | null;
  /** Every other chapter, in chapter-bar order -- the only ones a user can drag-reorder, collapse, or assign a chapterId to. */
  realChapters: ChapterEntry[];
}

/**
 * The single source of truth for telling a parent's auto-TOC and
 * auto-Open-Items chapters apart from its real ones, by each chapter note's
 * own `isAutoToc`/`isAutoOpenItems` flag -- and *only* that; `chapters`
 * itself carries no such field (this note-level fact deliberately lives on
 * NoteSummary instead, see NoteSummary.isAutoToc's own doc comment). Every
 * frontend consumer that needs this split (pinning the two auto chapters to
 * the front of the bar, excluding them from drag-reorder, building the
 * regeneration index, ...) MUST call this rather than re-deriving its own
 * filter -- that duplication is exactly how the auto-Open-Items chapter
 * once got walked as if it were a real chapter and leaked its own group
 * headings into the generated TOC as duplicate entries (see
 * noteLifecycleService.ts's `getRealChapterRows`, the equivalent
 * single-source-of-truth for the main-process side, which this mirrors --
 * kept as two separate functions since a NoteSummary and a NoteRecord are
 * different shapes, but the *rule* must never drift between them).
 */
export function splitChapterFamily(chapters: ChapterEntry[], notes: NoteSummary[]): ChapterFamilySplit {
  const noteById = new Map(notes.map((note) => [note.id, note]));
  let autoTocChapter: ChapterEntry | null = null;
  let autoOpenItemsChapter: ChapterEntry | null = null;
  const realChapters: ChapterEntry[] = [];

  for (const chapter of chapters) {
    const note = noteById.get(chapter.chapterNoteId);
    if (note?.isAutoToc) {
      autoTocChapter = chapter;
      continue;
    }
    if (note?.isAutoOpenItems) {
      autoOpenItemsChapter = chapter;
      continue;
    }
    realChapters.push(chapter);
  }

  return { autoTocChapter, autoOpenItemsChapter, realChapters };
}

export interface ChaptersApi {
  listChapters(parentNoteId: string): Promise<ChapterEntry[]>;
  /** Every note's chapters, each note's in order. Read once, then followed through `onChaptersChanged` (chapters/chapterLists.ts). */
  listAllChapters(): Promise<ChapterEntry[]>;
  onChaptersChanged(callback: (change: ChapterListChange) => void): () => void;
  /** Creates a new empty `chapterOnly` note and appends it as `parentNoteId`'s last chapter. */
  createChapter(parentNoteId: string): Promise<{ chapters: ChapterEntry[]; created: NoteDocument }>;
  /** Clones `sourceNoteId`'s content into a brand-new `chapterOnly` note and appends that as `parentNoteId`'s last chapter (dragging a note from the sidebar onto a chapter bar). The source note is never touched, marked `chapterOnly`, or otherwise linked -- only already-`chapterOnly` notes can ever be chapters, so this is the only way a regular note's content reaches a chapter bar. */
  cloneNoteAsChapter(parentNoteId: string, sourceNoteId: string): Promise<{ chapters: ChapterEntry[]; created: NoteDocument }>;
  reorderChapters(parentNoteId: string, orderedChapterNoteIds: string[]): Promise<ChapterEntry[]>;
  removeChapter(parentNoteId: string, chapterNoteId: string): Promise<ChapterEntry[]>;
  /** Detaches `chapterNoteId` from `parentNoteId`'s chapters table (closing the position gap, like removeChapter), remembering its parent + position + chapterId so restoreDetachedChapter can put it back exactly as it was. Tag-agnostic -- the caller applies 'deleted' (Trash) or 'archived' separately, alongside this call. */
  detachChapter(parentNoteId: string, chapterNoteId: string): Promise<ChapterEntry[]>;
  /** Reverses detachChapter: reattaches the chapter to its remembered parent at its remembered (clamped) position and chapterId, shifting that position and everything after it forward to make room. Returns null if the chapter has no remembered detachment (e.g. already restored, or never a chapter). Tag-agnostic, same as detachChapter -- the caller clears 'deleted' or 'archived' separately. */
  restoreDetachedChapter(chapterNoteId: string): Promise<{ parentNoteId: string; chapters: ChapterEntry[] } | null>;
  /** The read-only "virtual merge" that lets an *archived* parent's own chapter bar show every chapter, live or archived-and-detached, without writing anything back to the `chapters` table -- reconstructs the original document order exactly by replaying each archived chapter's own detachment in reverse chronological order (see databaseService.ts's own doc comment for why that's provably correct, unlike a naive position-only splice). Only meaningfully different from listChapters when the parent itself is archived; call listChapters for every other case, since this does needless extra work otherwise. */
  listChaptersIncludingArchived(parentNoteId: string): Promise<ChapterEntry[]>;
  /** Assigns (or, given an empty string, clears) one chapter's label. Returns the final, collision-resolved id actually stored, or null if cleared. */
  setChapterId(parentNoteId: string, chapterNoteId: string, requestedId: string): Promise<string | null>;
  /** Creates the auto-generated Table of Contents chapter, pinned to position 0, populated by the same regeneration pass regenerateAutoTocChapter uses. Throws if one already exists for this parent. */
  createAutoTocChapter(parentNoteId: string): Promise<{ chapters: ChapterEntry[]; created: NoteDocument }>;
  /** Refreshes the auto-TOC chapter's content from the current state of the parent and every real chapter -- see noteLifecycleService.ts's own doc comment for exactly what this does (anchor-linkifying headings that need it, rebuilding the master index). Throws if this parent has no auto-TOC chapter. */
  regenerateAutoTocChapter(parentNoteId: string): Promise<{ chapters: ChapterEntry[]; created: NoteDocument }>;
  /** Full-rescan refresh of the auto-Open-Items chapter: re-derives every family member's (parent + each real chapter's) own group from its current live checklist state, unlike the incremental single-note patch saveNote's checklist-diff hook normally applies. The Open Items manual-save-button's own refresh action. No-op if this parent has no auto-TOC chapter yet (regenerateOpenItemsGroup's own precondition). */
  regenerateAllOpenItems(parentNoteId: string): Promise<void>;
  /** Flips a checklist item in its source note, which no slot has open (editorSection/openItemToggle.ts decides), leaving the Open Items chapter as it is. Resolves to its place among all items of its wording, or null, with nothing done, when the note no longer holds it. */
  toggleOpenItem(item: OpenItemSource): Promise<number | null>;
}
