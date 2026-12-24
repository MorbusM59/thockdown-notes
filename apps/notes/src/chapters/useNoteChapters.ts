import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Dispatch, DragEvent, SetStateAction } from 'react'
import type { ChapterEntry } from '../shared/chapters'
import { splitChapterFamily } from '../shared/chapters'
import { isArchivedNote, type NoteSummary } from '../shared/noteLifecycle'
import type { EditorSelectionState } from '../editor/EditorContract'
import type { NoteDocumentStore } from '../editorSection/noteDocumentStore'
import { collapseSurgerySite, trimBlankLines } from './chapterExtraction'
import { useChapterList } from './chapterLists'
import { useInlinePillEdit } from '../shared/useInlinePillEdit'
import type { TransitionLock } from '../shared/transitionLock'

const EMPTY_STRING_SET: ReadonlySet<string> = new Set()
const NO_CHAPTERS: ChapterEntry[] = []

export interface CreateChapterModeTransitionOptions {
  isPreviewMode: boolean
  isForcedPreviewNote: boolean
  setIsPreviewMode: Dispatch<SetStateAction<boolean>>
  toggleRenderViewMode: () => void
}

export function applyCreateChapterModeTransition({
  isPreviewMode,
  isForcedPreviewNote,
  setIsPreviewMode,
  toggleRenderViewMode,
}: CreateChapterModeTransitionOptions): void {
  if (!isPreviewMode) return
  if (isForcedPreviewNote) {
    setIsPreviewMode(false)
    return
  }
  toggleRenderViewMode()
}

export interface UseNoteChaptersOptions {
  /** The note identity the chapter bar shows chapters *of* -- the chapter-aware "menu identity" (see EditorSection.tsx's `menuIdentityNoteId`), never a chapter's own id (chapters can't have chapters in this UI). */
  menuIdentityNoteId: string | null
  /** The note actually loaded in the editor right now -- used only to tell which chapter pill (if any) is the active one. */
  activeNoteId: string | null
  /** The full shared notes list -- read to tell which chapter (if any) is the auto-generated Table of Contents (NoteSummary.isAutoToc), so it can be pinned/excluded from drag-reorder without ChapterEntry itself needing that field. */
  notes: NoteSummary[]
  persistenceReady: boolean
  /** EditorSection.tsx's own `activateNote`. Which parent a chapter belongs to is a DB fact now (a chapter has exactly one parent, ever), not navigation state, so this no longer takes a parent-context param. */
  activateNote: (noteId: string, overrideCursorPos?: number) => Promise<void>
  /** Whether the slot is still to show that note (slotNoteRequests.ts), for what follows a wait. */
  wantsNote: (noteId: string) => boolean
  refreshNotes: (preferredId?: string | null) => Promise<string | null>
  /** Held for the length of every change made to the notes, app-wide: a second press while one is under way does nothing. */
  noteTransitionLockRef: TransitionLock
  /** Whatever's actually loaded in the editor right now (parent or a chapter), read when an action runs -- never passed as a string (see editorSection/useDisplayedNoteText.ts). */
  readEditorText: () => string
  isPreviewMode: boolean
  isForcedPreviewNote: boolean
  setIsPreviewMode: Dispatch<SetStateAction<boolean>>
  toggleRenderViewMode: () => void
  editorSelection: EditorSelectionState
  /** Mutates the currently-displayed note's live text (and optionally its selection) -- see useEditorSectionMount.ts's own doc comment; used here to cut a selection out of whatever's currently open. */
  applyProgrammaticEditorText: (nextText: string, selectionStart?: number, selectionEnd?: number) => void
  /** Cancels any pending debounced autosave and writes immediately -- awaited after cutting a selection so the cut can't be lost to a crash/reload racing the normal 350ms debounce before the new chapter is created. */
  flushPendingSaveNow: () => Promise<void>
  /** The open notes' documents (editorSection/noteDocumentStore.ts): a merge into a note open in some slot goes through its document, never past it. */
  noteDocuments: NoteDocumentStore
  /** Called once a chapter note is permanently deleted (collapse/merge always deletes outright -- chapters have no independent trash state) -- lets EditorSection.tsx evict any per-note-id caches that would otherwise hold onto that id forever. */
  onNotePermanentlyDeleted?: (noteId: string) => void
}

export interface UseNoteChaptersResult {
  /** The chapter bar's render source. Merged with the parent's own archived-and-detached chapters when the parent itself is archived (every chapter, regardless of archived status -- see the doc comment on `displayChapters` at the definition site); identical to the live-only list otherwise. Every change this hook makes (reorder, create, collapse, chapterId edit, ...) works on the live-only list instead, never on this. */
  chapters: ChapterEntry[]
  /** Which of `chapters` above have no real `chapters`-table row (archived-and-detached, merged in purely for display) -- see ChapterBar.tsx's own doc comment for what it disables on those. Empty whenever the parent isn't archived. */
  archivedMergedChapterIds: ReadonlySet<string>
  /** Creates a new empty chapter of `menuIdentityNoteId` and immediately loads it into the editor. */
  handleCreateChapter: () => Promise<void>
  handleChapterClick: (chapterNoteId: string) => void
  /**
   * Clones a dragged-in note's content into a brand-new chapter of
   * `menuIdentityNoteId` -- the dragged note itself is never touched or
   * linked, only copied (see cloneNoteAsChapter's doc comment) -- and
   * immediately switches the editor to it, same as every other way a
   * chapter gets created (handleCreateChapter, handleExtractSelectionToChapter).
   * The dragged note itself is left wherever it was, untouched. No-ops for a
   * self-drop (dragging the parent onto its own bar).
   * `insertBeforeChapterNoteId`, when given (dropped directly on an existing
   * chapter pill rather than the bar's background or the "+" button), moves
   * the new chapter in front of that one instead of leaving it last.
   */
  handleCloneNoteAsChapter: (sourceNoteId: string, insertBeforeChapterNoteId?: string) => Promise<void>
  /**
   * The chapter bar's right mini button: cuts the current editor selection
   * out of whatever's actively displayed (the parent or an already-open
   * chapter), creates a brand-new chapter of `menuIdentityNoteId` positioned
   * directly behind the chapter (or parent) being cut from -- pushing every
   * later chapter back by one -- and loads it with the cut text pasted in
   * and the caret collapsed to its end, ready to keep typing. A collapsed
   * selection (just a caret, nothing highlighted) extracts everything from
   * the caret to the end of the document instead of no-op'ing. Any blank-line
   * run left behind at the cut site (e.g. a paragraph that had a blank line
   * on both sides) is collapsed down to a single blank line, and the
   * extracted content itself has its own leading/trailing blank lines
   * trimmed before landing in the new chapter. A no-op only when there's
   * genuinely nothing to extract (caret already at the end of an empty
   * selection).
   */
  handleExtractSelectionToChapter: () => Promise<void>
  /**
   * The chapter bar's left mini button: cuts the *entire* content of the
   * currently-open chapter, appends it to the previous chapter (or the
   * parent note, if this is the first chapter), permanently deletes the
   * now-empty chapter (chapters have no independent trash state -- its
   * content has already been moved out, not destroyed), and loads the
   * destination note with the caret at its end. A
   * no-op while viewing the parent directly -- there's no "current chapter"
   * to collapse. Collapsing a note's last remaining chapter back into the
   * parent leaves the chapter panel itself showing -- its visibility no
   * longer tracks `chapters.length` (see SectionEditorArea.tsx's
   * `isChapterPanelOpen`), only whether there's an active note at all.
   */
  handleCollapseChapterIntoPrevious: () => Promise<void>
  /**
   * Chapter-pill drag-to-reorder, matching useSectionTabs.ts's own
   * tab/tag-pill pattern exactly: the dragged item is tracked by *index*
   * (`onChapterDragStart`), not by id -- reading the dragged chapter's id
   * back off the drop target (as an earlier version of this did) is wrong,
   * since the drop handler only ever sees whichever pill the drop *landed
   * on*, not which one was picked up.
   */
  onChapterDragStart: (event: DragEvent<HTMLDivElement>, index: number) => void
  onChapterDragEnd: () => void
  /** Drop directly on another chapter pill -- reorders within the chapters list. Any other target is ignored. */
  onChapterDrop: (event: DragEvent<HTMLDivElement>, targetIndex: number) => void
  /** Which chapter pill (by chapterNoteId) is mid-inline-edit of its chapterId, if any. */
  editingChapterNoteId: string | null
  chapterIdDraft: string
  setChapterIdDraft: (value: string) => void
  startEditingChapterId: (chapterNoteId: string) => void
  commitChapterIdEdit: () => void
  cancelChapterIdEdit: () => void
}

/**
 * Owns the chapter bar's data: this note's chapters (read from the one list
 * every slot shares, chapterLists.ts), the create/pill/drag-in/
 * extract/collapse handlers, and the right-click-to-assign chapterId inline
 * edit. Deliberately thin, mirroring useSectionTabs.ts's own scope --
 * loading/activating a chapter is just `activateNote`, already handled
 * identically to activating any other note (a chapter is a full note).
 */
export function useNoteChapters(options: UseNoteChaptersOptions): UseNoteChaptersResult {
  const {
    menuIdentityNoteId,
    activeNoteId,
    notes,
    persistenceReady,
    activateNote,
    wantsNote,
    refreshNotes,
    noteTransitionLockRef,
    readEditorText,
    isPreviewMode,
    isForcedPreviewNote,
    setIsPreviewMode,
    toggleRenderViewMode,
    editorSelection,
    applyProgrammaticEditorText,
    flushPendingSaveNow,
    noteDocuments,
    onNotePermanentlyDeleted,
  } = options

  const [draggedChapterIndex, setDraggedChapterIndex] = useState<number | null>(null)

  // A chapter whose note is not in `notes` yet (just created; the listing that
  // brings it is on its way) is held back until it is: what kind of chapter it
  // is, and its label, are the note's. Nothing may be concluded from a chapter
  // being absent, or from how many there are, while one is held back.
  const chapterList = useChapterList(persistenceReady ? menuIdentityNoteId : null)
  const { chapters, isFamilyComplete } = useMemo(() => {
    if (!chapterList) return { chapters: NO_CHAPTERS, isFamilyComplete: false }
    const noteIds = new Set(notes.map((note) => note.id))
    const listed = chapterList.filter((chapter) => noteIds.has(chapter.chapterNoteId))
    return listed.length === chapterList.length
      ? { chapters: chapterList, isFamilyComplete: true }
      : { chapters: listed, isFamilyComplete: false }
  }, [chapterList, notes])

  // Whether the chapter bar's own parent is itself archived -- the one
  // case where its chapter bar needs to show every chapter, live or
  // archived-and-detached, regardless of that chapter's own status (see
  // App.tsx's archive-view rules). `chapters` (above) stays live-only,
  // always -- every reorder/create/collapse/chapterId-edit path in this
  // hook works on that list, since an
  // archived-and-detached chapter has no real `chapters`-table row for any
  // of those to safely operate against. The merged view assembled below is
  // purely a display-time overlay on top of it.
  const menuIdentityNoteSummary = useMemo(() => (
    menuIdentityNoteId ? (notes.find((note) => note.id === menuIdentityNoteId) ?? null) : null
  ), [notes, menuIdentityNoteId])
  const isMenuIdentityArchived = menuIdentityNoteSummary ? isArchivedNote(menuIdentityNoteSummary) : false

  const [mergedChapters, setMergedChapters] = useState<{ noteId: string; chapters: ChapterEntry[] } | null>(null)
  // Another note's, or none read yet: the live list alone meanwhile.
  const archivedMergedChapters = mergedChapters && mergedChapters.noteId === menuIdentityNoteId ? mergedChapters.chapters : chapters

  useEffect(() => {
    if (!persistenceReady || !window.thockdownChapters || !menuIdentityNoteId || !isMenuIdentityArchived) {
      setMergedChapters(null)
      return
    }
    let cancelled = false
    void window.thockdownChapters.listChaptersIncludingArchived(menuIdentityNoteId).then((entries) => {
      if (!cancelled) setMergedChapters({ noteId: menuIdentityNoteId, chapters: entries })
    })
    return () => {
      cancelled = true
    }
    // Re-fetches whenever `chapters` itself changes, whatever changed it.
  }, [persistenceReady, menuIdentityNoteId, isMenuIdentityArchived, chapters])

  // The chapter bar's actual render source -- merged when the parent is
  // archived, otherwise identical to the live list. `archivedMergedChapterIds`
  // marks which of `displayChapters` have no real `chapters`-table row, so
  // ChapterBar.tsx can render them non-interactively (no drag, no split-pill
  // hold gesture, no chapterId rename -- none of those have anywhere real to
  // write to). persistReorderedChapters below also uses this set as a
  // belt-and-suspenders guard against ever sending one of these ids through
  // reorderChapters, regardless of how it ended up mixed into a dragged
  // sequence.
  const displayChapters = isMenuIdentityArchived ? archivedMergedChapters : chapters
  const archivedMergedChapterIds = useMemo(() => {
    if (!isMenuIdentityArchived) return EMPTY_STRING_SET
    const liveIds = new Set(chapters.map((chapter) => chapter.chapterNoteId))
    return new Set(archivedMergedChapters.filter((chapter) => !liveIds.has(chapter.chapterNoteId)).map((chapter) => chapter.chapterNoteId))
  }, [isMenuIdentityArchived, chapters, archivedMergedChapters])

  // The auto-TOC and auto-Open-Items chapters (if they exist) are note-level
  // facts (NoteSummary.isAutoToc/isAutoOpenItems), not something ChapterEntry
  // itself carries -- split out via the one shared, canonical rule
  // (splitChapterFamily) rather than a locally re-derived filter, so this
  // can never drift from ChapterBar.tsx's or the main process's own
  // exclusion logic again. Both are pinned at creation time (see
  // createAutoTocChapter/regenerateOpenItemsGroup) and never moved after
  // that; drag-reorder below operates only on `reorderableChapters`
  // (everything else) so neither can ever be dragged, dropped onto, or
  // displaced by an ordinary reorder.
  const { autoTocChapter, autoOpenItemsChapter, realChapters: reorderableChapters } = useMemo(() => (
    splitChapterFamily(chapters, notes)
  ), [chapters, notes])
  const autoTocChapterNoteId = autoTocChapter?.chapterNoteId ?? null
  const autoOpenItemsChapterNoteId = autoOpenItemsChapter?.chapterNoteId ?? null

  // The auto-TOC chapter's own existence is no longer tied to chapter count
  // at all -- every new note gets one from the moment it's created
  // (NoteLifecycleService.createNote's own default, see its doc comment),
  // and it's only ever removed by deleting the note itself (ordinary
  // cascade-delete). The effect below still exists purely as a *backfill*:
  // any note created before that became the default (or one whose ToC
  // creation failed and got silently swallowed at birth -- see createNote's
  // own doc comment) picks one up reactively the moment it becomes this
  // section's `menuIdentityNoteId` -- i.e. the moment it's actually opened,
  // regardless of whether it has any real chapters. (An earlier version of
  // this gated backfill on `reorderableChapterCount > 0`, matching the
  // original "only chapter-bearing notes get one" design this whole effect
  // used to enforce as a hard invariant -- that's exactly what left a
  // pre-existing chapterless note permanently without a ToC until it
  // happened to gain a chapter, which is the gap this now closes.) The
  // auto-Open-Items chapter is different and unchanged: it has no reason to
  // exist without a chapter bar to aggregate across (see
  // regenerateOpenItemsGroup's own doc comment), so it still appears with
  // the first real chapter and is torn down with the last one, below.
  // Neither branch calls activateNote either way -- creation/removal
  // happens in the background, wherever the user already is/was headed
  // (typically the real chapter they just created or collapsed) is left
  // alone.
  const reorderableChapterCount = reorderableChapters.length

  // The note whose auto-TOC chapter is being created here: the effect below
  // runs again before the new chapter is in the list (another note chosen, a
  // callback of another identity), and would ask for a second one.
  const pendingAutoTocCreateForNoteIdRef = useRef<string | null>(null)

  useEffect(() => {
    if (!persistenceReady || !window.thockdownChapters || !window.thockdownNotes || !menuIdentityNoteId) return
    // Only of a note that is still there, and only from its whole list.
    if (!menuIdentityNoteSummary || !isFamilyComplete) return

    if (autoTocChapterNoteId === null) {
      if (pendingAutoTocCreateForNoteIdRef.current === menuIdentityNoteId) return
      pendingAutoTocCreateForNoteIdRef.current = menuIdentityNoteId
      // The list and the new note reach every slot by themselves (App.tsx's
      // chapter subscription). It throws if one exists after all, another slot
      // on the same note having asked first: nothing is left to do then.
      void window.thockdownChapters.createAutoTocChapter(menuIdentityNoteId)
        .catch(() => {})
        .finally(() => {
          if (pendingAutoTocCreateForNoteIdRef.current === menuIdentityNoteId) {
            pendingAutoTocCreateForNoteIdRef.current = null
          }
        })
      return
    }

    if (reorderableChapterCount === 0 && autoOpenItemsChapterNoteId !== null) {
      // Only the auto-Open-Items chapter is torn down here now -- the
      // auto-TOC chapter's own lifecycle is no longer tied to chapter count
      // at all, see reorderableChapterCount's own doc comment above.
      const removedId = autoOpenItemsChapterNoteId
      void (async () => {
        // The note being deleted can't be left as the active one -- switch
        // to the parent first if that's what's currently shown (this last
        // real chapter's own removal already switches the active note away
        // from *itself* through its own handler; this only ever matters if
        // the user was specifically browsing the auto-Open-Items chapter at
        // the exact moment the last real chapter disappeared elsewhere).
        if (wantsNote(removedId)) {
          await activateNote(menuIdentityNoteId)
        }
        try {
          await window.thockdownChapters!.removeChapter(menuIdentityNoteId, removedId)
          await window.thockdownNotes!.deleteNote({ id: removedId })
          onNotePermanentlyDeleted?.(removedId)
        } catch {
          // Another slot on the same note may have removed it first.
        }
      })()
    }
  }, [reorderableChapterCount, autoTocChapterNoteId, autoOpenItemsChapterNoteId, menuIdentityNoteId, menuIdentityNoteSummary, isFamilyComplete, persistenceReady, activateNote, wantsNote, onNotePermanentlyDeleted])

  /**
   * Runs one change to the chapters, holding the app's note-change lock: a
   * second press of a button while the first is still at work (a double click
   * on "merge") would otherwise do the whole change again on what it began with.
   */
  const changeChapters = useCallback(async (change: () => Promise<void>) => {
    if (noteTransitionLockRef.current) return
    noteTransitionLockRef.current = true
    try {
      await change()
    } catch (error) {
      console.error('Failed to change the chapters', error)
    } finally {
      noteTransitionLockRef.current = false
    }
  }, [noteTransitionLockRef])

  /** Shows a chapter just made from the note on show, unless the reader has moved on meanwhile. */
  const showNewChapter = useCallback(async (madeFromNoteId: string | null, noteId: string, cursorPos?: number) => {
    await refreshNotes(noteId)
    if (madeFromNoteId === null || wantsNote(madeFromNoteId)) await activateNote(noteId, cursorPos)
  }, [refreshNotes, wantsNote, activateNote])

  const handleCreateChapter = useCallback(() => changeChapters(async () => {
    if (!window.thockdownChapters || !window.thockdownNotes || !menuIdentityNoteId) return
    applyCreateChapterModeTransition({
      isPreviewMode,
      isForcedPreviewNote,
      setIsPreviewMode,
      toggleRenderViewMode,
    })
    const { created } = await window.thockdownChapters.createChapter(menuIdentityNoteId)
    const initialText = '## '
    await window.thockdownNotes.saveNote({ id: created.id, text: initialText })
    await showNewChapter(activeNoteId, created.id, initialText.length)
  }), [
    changeChapters,
    isPreviewMode,
    isForcedPreviewNote,
    menuIdentityNoteId,
    activeNoteId,
    showNewChapter,
    setIsPreviewMode,
    toggleRenderViewMode,
  ])

  const handleChapterClick = useCallback((chapterNoteId: string) => {
    // Shown already -- unless another note is on its way in, which this click takes back.
    if (chapterNoteId === activeNoteId && wantsNote(chapterNoteId)) return
    void activateNote(chapterNoteId)
  }, [activeNoteId, activateNote, wantsNote])

  const handleCloneNoteAsChapter = useCallback((sourceNoteId: string, insertBeforeChapterNoteId?: string) => changeChapters(async () => {
    if (!window.thockdownChapters || !menuIdentityNoteId) return
    if (sourceNoteId === menuIdentityNoteId) return
    applyCreateChapterModeTransition({
      isPreviewMode,
      isForcedPreviewNote,
      setIsPreviewMode,
      toggleRenderViewMode,
    })
    const { chapters: createdChapters, created } = await window.thockdownChapters.cloneNoteAsChapter(menuIdentityNoteId, sourceNoteId)

    // cloneNoteAsChapter always appends the new chapter last -- move it in
    // front of insertBeforeChapterNoteId (dropped directly on an existing
    // pill), if given, pushing that one and everything after it back by one.
    const insertAt = insertBeforeChapterNoteId
      ? createdChapters.findIndex((chapter) => chapter.chapterNoteId === insertBeforeChapterNoteId)
      : -1
    if (insertAt >= 0) {
      const orderedChapterNoteIds = createdChapters
        .filter((chapter) => chapter.chapterNoteId !== created.id)
        .map((chapter) => chapter.chapterNoteId)
      orderedChapterNoteIds.splice(insertAt, 0, created.id)
      await window.thockdownChapters.reorderChapters(menuIdentityNoteId, orderedChapterNoteIds)
    }

    await showNewChapter(activeNoteId, created.id)
  }), [
    changeChapters,
    isPreviewMode,
    isForcedPreviewNote,
    menuIdentityNoteId,
    activeNoteId,
    showNewChapter,
    setIsPreviewMode,
    toggleRenderViewMode,
  ])

  const handleExtractSelectionToChapter = useCallback(() => changeChapters(async () => {
    if (!window.thockdownChapters || !window.thockdownNotes || !menuIdentityNoteId) return
    // The auto-TOC chapter is regenerated (overwritten) on every visit --
    // cutting a "selection" out of it would just be silently discarded next
    // time it's viewed, so treat it the same as viewing nothing extractable.
    if (activeNoteId === autoTocChapterNoteId || activeNoteId === autoOpenItemsChapterNoteId) return

    const liveText = readEditorText()
    const start = Math.max(0, Math.min(editorSelection.start, liveText.length))
    // A collapsed selection is just a caret -- there's nothing to highlight,
    // so it extracts from the caret to the end of the document instead of
    // no-op'ing. An expanded selection extracts exactly what's highlighted.
    const end = editorSelection.isCollapsed
      ? liveText.length
      : Math.max(start, Math.min(editorSelection.end, liveText.length))
    if (start >= end) return

    // Leading/trailing blank lines are trimmed off the extracted content
    // itself (the new chapter's own text), separately from the surgery-site
    // cleanup below (which tidies the document being cut *from*).
    const extractedText = trimBlankLines(liveText.slice(start, end))
    const before = liveText.slice(0, start)
    const after = liveText.slice(end)
    // Tidy up the surgery site: a paragraph cut from between two blank lines
    // would otherwise leave both stacked behind it.
    const { text: remainingText, seamPos } = collapseSurgerySite(before, after)

    applyCreateChapterModeTransition({
      isPreviewMode,
      isForcedPreviewNote,
      setIsPreviewMode,
      toggleRenderViewMode,
    })
    const { chapters: createdChapters, created } = await window.thockdownChapters.createChapter(menuIdentityNoteId)
    const initialText = extractedText ? `## \n\n${extractedText}` : '## '
    await window.thockdownNotes.saveNote({ id: created.id, text: initialText })

    // Cut only once the text stands in the new chapter: a failure in between
    // leaves it in both notes, never in neither. A note changed in the
    // meantime is left as it is, its positions being another text's.
    if (readEditorText() === liveText) {
      applyProgrammaticEditorText(remainingText, seamPos, seamPos)
      await flushPendingSaveNow()
    }

    // createChapter appends the new chapter as the last one -- move it to
    // sit directly behind whichever chapter we just cut from, pushing every
    // later one back by one -- or, cut from the parent, in front of the
    // others but behind the two pinned auto-chapters.
    const orderedChapterNoteIds = createdChapters
      .filter((chapter) => chapter.chapterNoteId !== created.id)
      .map((chapter) => chapter.chapterNoteId)
    const insertAt = Math.max(...[activeNoteId, autoTocChapterNoteId, autoOpenItemsChapterNoteId]
      .map((noteId) => (noteId ? orderedChapterNoteIds.indexOf(noteId) + 1 : 0)))
    orderedChapterNoteIds.splice(insertAt, 0, created.id)
    await window.thockdownChapters.reorderChapters(menuIdentityNoteId, orderedChapterNoteIds)

    // Caret at the end of the pasted text -- "waiting for input behind" it.
    await showNewChapter(activeNoteId, created.id, initialText.length)
  }), [
    changeChapters,
    isPreviewMode,
    isForcedPreviewNote,
    menuIdentityNoteId,
    activeNoteId,
    autoTocChapterNoteId,
    autoOpenItemsChapterNoteId,
    editorSelection,
    readEditorText,
    applyProgrammaticEditorText,
    flushPendingSaveNow,
    showNewChapter,
    setIsPreviewMode,
    toggleRenderViewMode,
  ])

  const handleCollapseChapterIntoPrevious = useCallback(() => changeChapters(async () => {
    if (!window.thockdownChapters || !window.thockdownNotes || !menuIdentityNoteId) return
    // Viewing the parent directly -- there's no "current chapter" to collapse.
    if (!activeNoteId || activeNoteId === menuIdentityNoteId) return
    // The auto-TOC chapter is regenerated (overwritten) on every visit, and
    // isn't part of the real chapter sequence -- collapsing it would merge
    // its generated link markup into whatever's "previous", polluting real
    // content with throwaway TOC text.
    if (activeNoteId === autoTocChapterNoteId || activeNoteId === autoOpenItemsChapterNoteId) return

    // Positional navigation ("previous"/"next" chapter) always operates on
    // reorderableChapters, never raw `chapters` -- the pinned auto-TOC
    // chapter sits at chapters[0] whenever it exists, which would otherwise
    // shift every real chapter's index by one and point "previous" at the
    // TOC chapter instead of the parent for the first real chapter.
    const currentIndex = reorderableChapters.findIndex((chapter) => chapter.chapterNoteId === activeNoteId)
    if (currentIndex < 0) return

    const currentChapterNoteId = activeNoteId
    const currentContent = readEditorText()
    // The first chapter's "previous" is the parent note itself; every other
    // chapter's previous is whichever one sits immediately before it.
    const previousId = currentIndex > 0 ? reorderableChapters[currentIndex - 1].chapterNoteId : menuIdentityNoteId

    const merge = (previousText: string) => {
      const trimmedPrevious = previousText.replace(/\n+$/, '')
      return trimmedPrevious.length > 0 ? `${trimmedPrevious}\n\n${currentContent}` : currentContent
    }
    let mergedText = ''
    // The note merged INTO may be open in another slot, with typing there
    // not yet written: merged into its live text, which that slot then shows,
    // rather than into the database copy that slot would later write over.
    if (noteDocuments.change(previousId, (previousText) => (mergedText = merge(previousText)))) {
      await noteDocuments.flushSave(previousId)
      // The chapter is deleted below: not before its text stands elsewhere.
      if (noteDocuments.hasFailedWrite(previousId)) throw new Error('The merged note could not be saved')
    } else {
      const previousDoc = await window.thockdownNotes.loadNote({ id: previousId })
      mergedText = merge(previousDoc.text)
      await window.thockdownNotes.saveNote({ id: previousId, text: mergedText })
    }

    await window.thockdownChapters.removeChapter(menuIdentityNoteId, currentChapterNoteId)
    const isStillWanted = wantsNote(currentChapterNoteId)
    // Permanently removed, not trashed -- chapters have no independent trash
    // state, and its content has already been moved into the destination
    // note above, not destroyed.
    await window.thockdownNotes.deleteNote({ id: currentChapterNoteId })
    onNotePermanentlyDeleted?.(currentChapterNoteId)

    await refreshNotes(previousId)
    // Caret at the end of the merged note.
    if (isStillWanted) await activateNote(previousId, mergedText.length)
  }), [changeChapters, wantsNote, menuIdentityNoteId, activeNoteId, autoTocChapterNoteId, autoOpenItemsChapterNoteId, reorderableChapters, readEditorText, refreshNotes, activateNote, onNotePermanentlyDeleted, noteDocuments])

  // Chapter-pill drag-to-reorder only accepts drops onto actual chapter pills.
  // Any other drag target (the parent tab, the bar background, or any
  // non-chapter element) is deliberately ignored as a no-op; the chapter bar
  // no longer has a background-append drop path at all.
  const handleChapterDragStart = useCallback((event: DragEvent<HTMLDivElement>, index: number) => {
    const chapter = reorderableChapters[index]
    if (!chapter) return
    event.dataTransfer.setData('text/plain', chapter.chapterNoteId)
    setDraggedChapterIndex(index)
  }, [reorderableChapters])

  const handleChapterDragEnd = useCallback(() => {
    setDraggedChapterIndex(null)
  }, [])

  // Persists a new order for the reorderable subset, always re-prepending
  // the pinned auto-chapters (if any) first -- reorderChapters rewrites
  // every position from this exact list, so leaving one out (or sending it
  // anywhere but first) would un-pin it. Also strips out any
  // archived-merged id (belt-and-suspenders: those are never draggable and
  // never a drop target to begin with -- see ChapterBar.tsx -- but this is
  // the one place that would actually corrupt live chapters' positions if
  // one ever slipped through, by assigning them position numbers that
  // count a phantom entry with no real `chapters` row).
  const persistReorderedChapters = useCallback(async (reorderedReorderable: ChapterEntry[]) => {
    if (!window.thockdownChapters || !menuIdentityNoteId) return
    const orderedChapterNoteIds = [
      ...(autoTocChapterNoteId !== null ? [autoTocChapterNoteId] : []),
      ...(autoOpenItemsChapterNoteId !== null ? [autoOpenItemsChapterNoteId] : []),
      ...reorderedReorderable
        .filter((chapter) => !archivedMergedChapterIds.has(chapter.chapterNoteId))
        .map((chapter) => chapter.chapterNoteId),
    ]
    await window.thockdownChapters.reorderChapters(menuIdentityNoteId, orderedChapterNoteIds)
  }, [menuIdentityNoteId, autoTocChapterNoteId, autoOpenItemsChapterNoteId, archivedMergedChapterIds])

  const handleChapterDrop = useCallback(async (event: DragEvent<HTMLDivElement>, targetIndex: number) => {
    if (draggedChapterIndex === null) return
    event.preventDefault()
    event.stopPropagation()

    if (draggedChapterIndex === targetIndex || !window.thockdownChapters || !menuIdentityNoteId) {
      setDraggedChapterIndex(null)
      return
    }

    const reordered = [...reorderableChapters]
    const [moved] = reordered.splice(draggedChapterIndex, 1)
    setDraggedChapterIndex(null)
    if (!moved) return

    reordered.splice(targetIndex, 0, moved)
    await persistReorderedChapters(reordered)
  }, [draggedChapterIndex, reorderableChapters, menuIdentityNoteId, persistReorderedChapters])

  const commitChapterIdEditValue = useCallback(async (chapterNoteId: string, draft: string) => {
    if (!menuIdentityNoteId || !window.thockdownChapters) return

    const current = chapters.find((chapter) => chapter.chapterNoteId === chapterNoteId)
    const trimmed = draft.trim()
    if (trimmed === (current?.chapterId ?? '')) return

    await window.thockdownChapters.setChapterId(menuIdentityNoteId, chapterNoteId, trimmed)
  }, [menuIdentityNoteId, chapters])

  const chapterIdEditKeyExists = useCallback((chapterNoteId: string) => (
    chapters.some((chapter) => chapter.chapterNoteId === chapterNoteId)
  ), [chapters])

  const {
    editingKey: editingChapterNoteId,
    draft: chapterIdDraft,
    setDraft: setChapterIdDraft,
    start: startChapterIdEdit,
    cancel: cancelChapterIdEdit,
    commit: commitChapterIdEdit,
  } = useInlinePillEdit<string>({ commit: commitChapterIdEditValue, keyExists: chapterIdEditKeyExists })

  const startEditingChapterId = useCallback((chapterNoteId: string) => {
    const current = chapters.find((chapter) => chapter.chapterNoteId === chapterNoteId)
    startChapterIdEdit(chapterNoteId, current?.chapterId ?? '')
  }, [chapters, startChapterIdEdit])

  return {
    chapters: displayChapters,
    archivedMergedChapterIds,
    handleCreateChapter,
    handleChapterClick,
    handleCloneNoteAsChapter,
    handleExtractSelectionToChapter,
    handleCollapseChapterIntoPrevious,
    onChapterDragStart: handleChapterDragStart,
    onChapterDragEnd: handleChapterDragEnd,
    onChapterDrop: handleChapterDrop,
    editingChapterNoteId,
    chapterIdDraft,
    setChapterIdDraft,
    startEditingChapterId,
    commitChapterIdEdit,
    cancelChapterIdEdit,
  }
}
