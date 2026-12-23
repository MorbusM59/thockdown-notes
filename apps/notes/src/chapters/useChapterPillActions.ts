import { useCallback, useEffect, useRef, useState } from 'react'
import type { MouseEvent, MutableRefObject } from 'react'
import type { ChapterEntry } from '../shared/chapters'
import type { NoteSummary } from '../shared/noteLifecycle'
import { applyProtectedTagDestination } from '../shared/protectedTagActions'
import { armHold, HOLD_CONFIRM_MS } from '@thockdown/interaction/holdTiming'

/** Matches the sidebar's own right-click-hold gesture (useNoteProtectionActions.ts's NOTE_RIGHT_CLICK_HOLD_MS) -- same duration, so the two gestures feel identical even though this one shows both options at once instead of escalating a single primed action. */
// Splitting a pill is "I meant this one" -- the app's CONFIRM threshold
// (`packages/interaction/holdTiming.ts`). Was 200ms of its own.
const CHAPTER_PILL_SPLIT_HOLD_MS = HOLD_CONFIRM_MS

export interface ChapterPillSplitArm {
  chapterNoteId: string
  /** The real chapter pill's rendered width at the moment the hold armed, in px -- the split wrapper is pinned to this so the bar doesn't reflow when the pill splits or un-splits. */
  widthPx: number
}

export interface UseChapterPillActionsOptions {
  chapters: ChapterEntry[]
  notes: NoteSummary[]
  /** The chapter-aware "menu identity" note -- every chapter this hook ever acts on belongs to it (a chapter has exactly one parent, ever), see useNoteChapters.ts's own doc comment. */
  menuIdentityNoteId: string | null
  activeNoteId: string | null
  activateNote: (noteId: string, overrideCursorPos?: number) => Promise<void>
  /** Whether the slot is still to show that note (slotNoteRequests.ts), for what follows a wait. */
  wantsNote: (noteId: string) => boolean
  refreshNotes: (preferredId?: string | null) => Promise<string | null>
  refreshChapters: () => Promise<void>
  flushPendingSaveNow: () => Promise<void>
  persistenceReady: boolean
  noteTransitionLockRef: MutableRefObject<boolean>
  /** Same handler the existing quick-right-click rename already calls -- a hold released before CHAPTER_PILL_SPLIT_HOLD_MS falls through to it unchanged. */
  startEditingChapterId: (chapterNoteId: string) => void
}

export interface UseChapterPillActionsResult {
  /** Which chapter pill (if any) is currently showing the split archive/delete mini pills, and the width to pin the split wrapper to. */
  splitArmedChapter: ChapterPillSplitArm | null
  handleChapterPillPointerDown: (event: MouseEvent<HTMLDivElement>, chapterNoteId: string) => void
  handleChapterPillPointerUp: (event: MouseEvent<HTMLDivElement>, chapterNoteId: string) => void
  handleChapterPillMouseLeave: (chapterNoteId: string) => void
  handleChapterPillContextMenu: (event: MouseEvent<HTMLDivElement>) => void
  handleArchiveChapterClick: (chapterNoteId: string) => void
  handleDeleteChapterClick: (chapterNoteId: string) => void
}

/**
 * Owns the chapter bar's right-click-hold-to-split gesture: holding the
 * right mouse button on a chapter pill for CHAPTER_PILL_SPLIT_HOLD_MS
 * replaces it with two mini pills (archive, delete) sized and iconed
 * exactly like the sidebar's own note-card archive/trash buttons -- see
 * ChapterBar.tsx's own doc comment on the split wrapper's markup/CSS.
 * Deliberately distinct from the sidebar's own hold gesture
 * (useNoteProtectionActions.ts): that one escalates a *single* pill through
 * two states (quick release = archive-primed, held = delete-primed) and
 * needs a second confirming click, since only one label fits in the full
 * pill's width at a time. A chapter pill's split shows both options side by
 * side up front instead -- clicking one fires it immediately, no priming.
 * A release before the hold completes is a quick right-click, which still
 * starts the existing chapterId rename (startEditingChapterId), unchanged.
 *
 * handleDeleteChapterClick and handleArchiveChapterClick share the same
 * detach mutation (databaseService.detachChapter -- see its own doc
 * comment for why detach rather than leave-and-filter), each preceded by
 * tagging the chapter 'deleted' or 'archived' respectively. Both leave the
 * chapter bar (a detached chapter has no live `chapters` row either way),
 * landing back on the parent if the detached chapter was the active note.
 */
export function useChapterPillActions({
  chapters,
  notes,
  menuIdentityNoteId,
  activeNoteId,
  activateNote,
  wantsNote,
  refreshNotes,
  refreshChapters,
  flushPendingSaveNow,
  persistenceReady,
  noteTransitionLockRef,
  startEditingChapterId,
}: UseChapterPillActionsOptions): UseChapterPillActionsResult {
  const [splitArmedChapter, setSplitArmedChapter] = useState<ChapterPillSplitArm | null>(null)
  const holdTimerRef = useRef<{ chapterNoteId: string; cancelHold: () => void } | null>(null)

  const clearHoldTimer = useCallback(() => {
    if (holdTimerRef.current !== null) {
      holdTimerRef.current.cancelHold()
      holdTimerRef.current = null
    }
  }, [])

  useEffect(() => () => clearHoldTimer(), [clearHoldTimer])

  // A chapter can disappear out from under an in-progress or already-armed
  // hold (collapsed into the previous chapter, dragged elsewhere and
  // removed, ...) -- same defensive pattern as useNoteProtectionActions.ts's
  // primedNoteActionState effect.
  useEffect(() => {
    if (!splitArmedChapter) return
    if (!chapters.some((chapter) => chapter.chapterNoteId === splitArmedChapter.chapterNoteId)) {
      setSplitArmedChapter(null)
    }
  }, [chapters, splitArmedChapter])

  const handleChapterPillPointerDown = useCallback((event: MouseEvent<HTMLDivElement>, chapterNoteId: string) => {
    if (event.button !== 2) return
    clearHoldTimer()
    const widthPx = event.currentTarget.getBoundingClientRect().width
    const cancelHold = armHold(() => {
      holdTimerRef.current = null
      setSplitArmedChapter({ chapterNoteId, widthPx })
    }, CHAPTER_PILL_SPLIT_HOLD_MS)
    holdTimerRef.current = { chapterNoteId, cancelHold }
  }, [clearHoldTimer])

  const handleChapterPillPointerUp = useCallback((event: MouseEvent<HTMLDivElement>, chapterNoteId: string) => {
    if (event.button !== 2) return
    const wasQuickRelease = holdTimerRef.current?.chapterNoteId === chapterNoteId
    clearHoldTimer()
    if (wasQuickRelease) {
      startEditingChapterId(chapterNoteId)
    }
  }, [clearHoldTimer, startEditingChapterId])

  // Attached to whichever element (the normal pill while arming, the split
  // wrapper once armed) currently renders for this chapter -- mouseleave
  // doesn't fire when the pointer moves between a parent and its own
  // children, so this alone already satisfies "hovering outside these mini
  // pills or their gap ends the interaction" once split, with no separate
  // per-mini-pill handler needed.
  const handleChapterPillMouseLeave = useCallback((chapterNoteId: string) => {
    setSplitArmedChapter((previous) => (previous?.chapterNoteId === chapterNoteId ? null : previous))
    if (holdTimerRef.current?.chapterNoteId === chapterNoteId) {
      clearHoldTimer()
    }
  }, [clearHoldTimer])

  const handleChapterPillContextMenu = useCallback((event: MouseEvent<HTMLDivElement>) => {
    event.preventDefault()
  }, [])

  const handleArchiveChapterClick = useCallback((chapterNoteId: string) => {
    setSplitArmedChapter(null)
    if (!window.thockdownChapters || !persistenceReady || !menuIdentityNoteId) return
    if (noteTransitionLockRef.current) return

    noteTransitionLockRef.current = true
    void (async () => {
      try {
        await flushPendingSaveNow()

        const summary = notes.find((note) => note.id === chapterNoteId)
        await applyProtectedTagDestination(chapterNoteId, summary?.tags ?? [], 'archived')
        await window.thockdownChapters!.detachChapter(menuIdentityNoteId, chapterNoteId)

        await refreshChapters()
        const wasActive = wantsNote(chapterNoteId)
        await refreshNotes(wasActive ? menuIdentityNoteId : activeNoteId)

        // Same landing spot as delete: an archived chapter leaves the live
        // chapter bar too (see detachChapter), so there's nothing left here
        // to keep showing.
        if (wantsNote(chapterNoteId)) {
          await activateNote(menuIdentityNoteId)
        }
      } catch (error) {
        console.error('Failed to archive chapter', error)
      } finally {
        noteTransitionLockRef.current = false
      }
    })()
  }, [persistenceReady, menuIdentityNoteId, noteTransitionLockRef, flushPendingSaveNow, notes, refreshChapters, refreshNotes, activeNoteId, activateNote, wantsNote])

  const handleDeleteChapterClick = useCallback((chapterNoteId: string) => {
    setSplitArmedChapter(null)
    if (!window.thockdownChapters || !persistenceReady || !menuIdentityNoteId) return
    if (noteTransitionLockRef.current) return

    noteTransitionLockRef.current = true
    void (async () => {
      try {
        await flushPendingSaveNow()

        const summary = notes.find((note) => note.id === chapterNoteId)
        await applyProtectedTagDestination(chapterNoteId, summary?.tags ?? [], 'deleted')
        await window.thockdownChapters!.detachChapter(menuIdentityNoteId, chapterNoteId)

        await refreshChapters()
        const wasActive = wantsNote(chapterNoteId)
        await refreshNotes(wasActive ? menuIdentityNoteId : activeNoteId)

        // The deleted chapter can no longer be displayed -- fall back to its
        // parent, same as handleCollapseChapterIntoPrevious's own "nothing
        // left to show, go to the parent" landing spot.
        if (wantsNote(chapterNoteId)) {
          await activateNote(menuIdentityNoteId)
        }
      } catch (error) {
        console.error('Failed to delete chapter', error)
      } finally {
        noteTransitionLockRef.current = false
      }
    })()
  }, [persistenceReady, menuIdentityNoteId, noteTransitionLockRef, flushPendingSaveNow, notes, refreshChapters, refreshNotes, activeNoteId, activateNote, wantsNote])

  return {
    splitArmedChapter,
    handleChapterPillPointerDown,
    handleChapterPillPointerUp,
    handleChapterPillMouseLeave,
    handleChapterPillContextMenu,
    handleArchiveChapterClick,
    handleDeleteChapterClick,
  }
}
