import { noteById } from '@thockdown/notes/store/noteById'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Dispatch, DragEvent, KeyboardEvent, MouseEvent, RefObject, SetStateAction } from 'react'
import type { NoteSummary } from '@thockdown/notes/store/noteLifecycle'
import type { NoteTabEntry } from '../shared/tabs'
import { PROTECTED_TAGS, normalizeTagName, isProtectedTagName, isExternalTagName } from '@thockdown/notes/store/tags'
import { isAutoAssignedId } from '@thockdown/notes/store/assignedIds'
import { NOTE_DRAG_MIME_TYPE, serializeNoteDragPayload } from '../shared/noteDrag'
import { useInlinePillEdit } from '../shared/useInlinePillEdit'
import { useObservedBoxRef, usePillStripScroll, type PillStripScroll } from '../shared/usePillStripScroll'
import type { TransitionLock } from '../shared/transitionLock'
import { compareNames } from '@thockdown/visualizer/shared/compareNames'
import { armHold, HOLD_COMMIT_MS } from '@thockdown/interaction/holdTiming'

/** How long the temp tab must be held down (left mouse button) before it's promoted to a permanent pinned tab. */
// Pinning a temp tab, and arming a pinned one for unpin, are both "I know
// this is not undoable" -- the app's COMMIT threshold
// (`packages/interaction/holdTiming.ts`), which also announces the completion in the
// cursor. Was 500ms of its own.
export const TEMP_TAB_PIN_HOLD_MS = HOLD_COMMIT_MS

export interface UseSectionTabsOptions {
  /** Which section this instance belongs to -- scopes both the tag bar (this section's active note) and the pinned tabs it shows. */
  sectionId: string
  activeNoteId: string | null
  /**
   * The note identity both halves of this hook treat as active -- equal to
   * `activeNoteId` except when a chapter is loaded, in which case this is
   * the chapter's parent (see EditorSection.tsx's `menuIdentityNoteId`).
   * Chapters must never appear as their own tab pill; the parent's pill
   * stays highlighted/pinnable instead. Chapters also have no tag life of
   * their own -- tags always belong to the parent note -- so the *tag bar*
   * reads/writes through this same identity, not the true `activeNoteId`.
   */
  tabIdentityNoteId: string | null
  notes: NoteSummary[]
  persistenceReady: boolean
  /** Switches which note this section is showing. Will become section-scoped itself once sections can diverge; passed straight through for now. */
  activateNote: (noteId: string) => Promise<void>
  /** Whether the slot is still to show that note (slotNoteRequests.ts), for what follows a wait. */
  wantsNote: (noteId: string) => boolean
  /** Unloads this section's active note back to its blank, no-note-loaded state -- used whenever the active note's tab closes, instead of auto-selecting a neighboring tab. */
  clearActiveNote: () => Promise<void>
  flushPendingSaveNow: () => Promise<void>
  refreshNotes: () => Promise<void>
  /** Shared across every note-mutating operation in the app, not owned by this hook -- guards against overlapping note transitions. */
  noteTransitionLockRef: TransitionLock
  scheduleFocusEditorInEditMode: () => void
  /** Patches a note's assignedId in the shared notes list after a `$id` assignment or a lazily-generated default. */
  updateNoteAssignedId: (noteId: string, assignedId: string) => void
  /** Applied once (e.g. after the persisted app-state round-trip resolves); null/omitted leaves the default 'tags' mode. */
  initialChapterBarMode?: 'tags' | 'tabs' | null
}

export interface UseSectionTabsResult {
  // ── Tag bar ──
  tagInputRef: RefObject<HTMLInputElement>
  tagInputValue: string
  setTagInputValue: Dispatch<SetStateAction<string>>
  orderedActiveTags: string[]
  suggestedTags: string[]
  deletePrimedTagName: string | null
  renamingTagName: string | null
  tagRenameDraft: string
  setTagRenameDraft: Dispatch<SetStateAction<string>>
  commitTagRename: () => void
  cancelTagRename: () => void
  isTagMutationPending: boolean
  activeNoteIsExternal: boolean
  activeNoteIsTimeless: boolean
  handleTagInputKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void
  handleAddSuggestedTag: (tagName: string) => void
  handleTagChipClick: (tagName: string) => void
  handleTagChipMouseLeave: (tagName: string) => void
  handleTagDragStart: (event: DragEvent<HTMLDivElement>, index: number) => void
  handleTagDragEnd: () => void
  handleTagDrop: (event: DragEvent<HTMLDivElement>, targetIndex: number) => void
  handleTagContainerDrop: (event: DragEvent<HTMLDivElement>) => void
  handleTagContextMenu: (event: MouseEvent<HTMLDivElement>, tagName: string) => void
  activeTagsStrip: PillStripScroll
  /** Whether the suggested-tags row is occupying the whole tag bar (hiding the tag input and currently-assigned tags) -- toggled by clicking the identity tab while it's showing the assigned id. */
  isSuggestedTagsExpanded: boolean
  toggleSuggestedTagsExpanded: () => void
  /** The compact (non-expanded) suggested-tags row, measured so a suggestion the bar can't finish is dropped rather than sliced. */
  /** Callback ref -- attach with `ref={...}`; see useObservedBoxRef for why this is not an object ref. */
  suggestedTagsRowRef: (element: HTMLDivElement | null) => void
  suggestedTagsStrip: PillStripScroll

  // ── Tab bar ──
  chapterBarMode: 'tags' | 'tabs'
  toggleChapterBarMode: () => void
  /** Imperative escape hatch for callers outside this section (App.tsx, post-swap) to force a specific bar mode -- e.g. so a section swapped in from a tab-bar-mode picker doesn't revert to its own fresh default of 'tags'. */
  setChapterBarMode: Dispatch<SetStateAction<'tags' | 'tabs'>>
  pinnedTabs: NoteTabEntry[]
  unpinPrimedTabNoteId: string | null
  activeNoteIsPinned: boolean
  tempTabNoteId: string | null
  pinArmingTabNoteId: string | null
  /** Which tab pill (if any) is mid in-place id edit -- chapter-pill style, entered via a quick right-click. */
  editingTabNoteId: string | null
  tabIdDraft: string
  setTabIdDraft: Dispatch<SetStateAction<string>>
  commitTabIdEdit: () => void
  cancelTabIdEdit: () => void
  /** Which tab pill (if any) is mid held-right-click, arming for unpin -- distinct from unpinPrimedTabNoteId, which is the post-arm "click again to confirm" state. */
  unpinArmingTabNoteId: string | null
  tabsStrip: PillStripScroll
  handleAddCurrentNoteToTabs: () => Promise<void>
  handleTabContextMenu: (event: MouseEvent<HTMLDivElement>) => void
  /** Arms the in-place assigned-id edit for a note -- the tab pills' quick-right-click gesture, reused by the tag bar's note-id pill. */
  startEditingTabId: (noteId: string) => void
  handleTabMouseLeave: (noteId: string) => void
  handleTabClick: (noteId: string) => void
  handleTabPointerDown: (event: MouseEvent<HTMLDivElement>, noteId: string) => void
  handleTabPointerUp: (event: MouseEvent<HTMLDivElement>, noteId: string) => void
  clearTabHoldTimer: () => void
  handleTempTabPointerDown: (event: MouseEvent<HTMLDivElement>, noteId: string) => void
  clearTempTabHoldTimer: () => void
  handleTabDragStart: (event: DragEvent<HTMLDivElement>, index: number) => void
  handleTabDragEnd: () => void
  handleTabDrop: (event: DragEvent<HTMLDivElement>, targetIndex: number) => void
  handleTabsContainerDrop: (event: DragEvent<HTMLDivElement>) => void
  /** Removes a note's pinned tab in this section, without touching activation -- used when a foreign section claims it via drag-and-drop. */
  unpinNoteTab: (noteId: string) => Promise<void>
  /**
   * The slot's close button for a note: takes the shown note's tab out of the
   * collection (or drops the unpinned temp tab), then shows the collection's
   * right-most remaining tab in its place, or the empty scene when none is
   * left. The note itself is untouched: closing is never deleting.
   */
  closeActiveTab: () => Promise<void>
  /** Pins `noteId` to this section (if not already pinned) and moves it to the rightmost position -- used by section-wide drop targets (cross-section tab moves, sidebar note drops). */
  pinNoteAsRightmostTab: (noteId: string) => Promise<void>
  /** Lets a caller outside this hook (EditorSection.tsx's activateNote, routed through a ref -- see its own doc comment) hand back a fresh tab list after its own out-of-band write (recording a tab's last-active chapter) so this section's locally cached pinnedTabs doesn't go stale until the next full remount. */
  applyTabsUpdate: (tabs: NoteTabEntry[]) => void
}

const NO_TAGS: string[] = []

/**
 * Owns the tag bar / tab bar UI that sits above one editor section: tag
 * add/remove/rename/reorder for the section's active note, `$id` assignment,
 * and the pinned + temp-tab quick-access strip (including its horizontal
 * scroll). Deliberately does not know how to load, save, or activate a note
 * beyond calling the `activateNote` it's given -- that's still owned by the
 * broader note-lifecycle machinery, injected in.
 */
export function useSectionTabs(options: UseSectionTabsOptions): UseSectionTabsResult {
  const {
    sectionId,
    activeNoteId,
    tabIdentityNoteId,
    notes,
    persistenceReady,
    activateNote,
    wantsNote,
    clearActiveNote,
    flushPendingSaveNow,
    refreshNotes,
    noteTransitionLockRef,
    scheduleFocusEditorInEditMode,
    updateNoteAssignedId,
    initialChapterBarMode,
  } = options

  // ── Tag bar state ──────────────────────────────────────────────────────

  const tagInputRef = useRef<HTMLInputElement | null>(null)
  const [tagInputValue, setTagInputValue] = useState('')
  const [isTagMutationPending, setIsTagMutationPending] = useState(false)
  const [deletePrimedTagName, setDeletePrimedTagName] = useState<string | null>(null)
  const [draggedTagIndex, setDraggedTagIndex] = useState<number | null>(null)

  // Tags always belong to `tabIdentityNoteId` (the parent, when a chapter is
  // loaded) -- see this hook's own doc comment on that option.
  const tagIdentityNoteSummary = useMemo(() => {
    if (!tabIdentityNoteId) return null
    return noteById(notes, tabIdentityNoteId) ?? null
  }, [tabIdentityNoteId, notes])

  const orderedActiveTags = useMemo(() => tagIdentityNoteSummary?.tags ?? [], [tagIdentityNoteSummary])
  const activeNoteIsExternal = orderedActiveTags.some((tag) => isExternalTagName(tag))
  // A timeless note is frozen at the database layer (databaseService.ts's
  // assertNotTimeless) -- every tag mutation below would just reject
  // anyway, so this blocks the affordance the same way activeNoteIsExternal
  // already does for an external note's tag bar.
  const activeNoteIsTimeless = Boolean(tagIdentityNoteSummary?.isTimeless)

  // Switching notes (or the tag-owning note's own tags changing) both
  // invalidate any in-progress "click again to delete" arm.
  useEffect(() => {
    setDeletePrimedTagName(null)
  }, [tabIdentityNoteId, orderedActiveTags])

  const [chapterBarMode, setChapterBarMode] = useState<'tags' | 'tabs'>('tabs')
  // Counted over every note's tags, and `notes` is a new list after every
  // save, so only while the tag bar, the one place that shows them, is up.
  const isTagBarShown = chapterBarMode === 'tags'
  const suggestedTags = useMemo(() => {
    if (!isTagBarShown) return NO_TAGS
    const usageByName = new Map<string, number>()

    for (const note of notes) {
      for (const tag of note.tags) {
        usageByName.set(tag, (usageByName.get(tag) ?? 0) + 1)
      }
    }

    const activeTagSet = new Set(orderedActiveTags)

    return [...usageByName.entries()]
      .filter(([name]) => !PROTECTED_TAGS.has(normalizeTagName(name)) && !activeTagSet.has(name))
      .sort((a, b) => {
        if (b[1] !== a[1]) {
          return b[1] - a[1]
        }
        return compareNames(a[0], b[0])
      })
      .map(([name]) => name)
      .slice(0, 15)
  }, [isTagBarShown, notes, orderedActiveTags])

  /** `waits`: runs in its turn when another note change is under way, rather than being dropped. */
  const runActiveNoteTagMutation = useCallback(async (mutate: (noteId: string) => Promise<void>, { waits = false } = {}) => {
    if (!window.thockdownNotes) return
    if (!persistenceReady) return
    if (!tabIdentityNoteId || !activeNoteId) return
    if (noteTransitionLockRef.current && !waits) return

    await noteTransitionLockRef.acquire()
    setIsTagMutationPending(true)
    try {
      await flushPendingSaveNow()
      await mutate(tabIdentityNoteId)
      // A note's tags are read from its summary; its text and what the slot
      // shows are as they were, so the note is not activated again.
      await refreshNotes()
    } catch (error) {
      console.error('Failed to mutate active note tags', error)
    } finally {
      setIsTagMutationPending(false)
      noteTransitionLockRef.current = false
    }
  }, [activeNoteId, tabIdentityNoteId, flushPendingSaveNow, noteTransitionLockRef, persistenceReady, refreshNotes])

  const handleAddSuggestedTag = useCallback((tagName: string) => {
    if (activeNoteIsExternal || activeNoteIsTimeless) return
    if (orderedActiveTags.includes(tagName)) return

    void runActiveNoteTagMutation(async (noteId) => {
      await window.thockdownNotes!.addTagToNote({
        id: noteId,
        tagName,
        position: orderedActiveTags.length,
      })
    })
  }, [activeNoteIsExternal, activeNoteIsTimeless, orderedActiveTags, runActiveNoteTagMutation])

  const handleTagInputEnter = useCallback(() => {
    if (!tabIdentityNoteId || !persistenceReady) return
    if (activeNoteIsExternal || activeNoteIsTimeless) return

    const rawInput = tagInputValue.trim()
    if (rawInput.startsWith('$')) {
      // A bare "$" clears the id, which hands the note back a provisional
      // NOTE-#n (databaseService resolves the empty request) -- the same rule
      // the note-id pill follows. No note is ever left without an id.
      const requestedId = rawInput.slice(1)
      setTagInputValue('')
      if (!window.thockdownNotes) return

      // The bar is the note's, so its id is too, whichever chapter is on show.
      const noteId = tabIdentityNoteId
      void (async () => {
        try {
          const updated = await window.thockdownNotes!.setNoteAssignedId({ id: noteId, requestedId })
          if (updated?.assignedId) {
            updateNoteAssignedId(noteId, updated.assignedId)
          }
        } catch (error) {
          console.error('Failed to set note internal ID', error)
        }
      })()
      return
    }

    const normalized = normalizeTagName(tagInputValue)
    if (!normalized) return

    if (isProtectedTagName(normalized)) {
      setTagInputValue('')
      return
    }

    if (orderedActiveTags.map(normalizeTagName).includes(normalized)) {
      setTagInputValue('')
      return
    }

    setTagInputValue('')
    void runActiveNoteTagMutation(async (noteId) => {
      await window.thockdownNotes!.addTagToNote({
        id: noteId,
        tagName: normalized,
        // After every tag the note has by then.
        position: Infinity,
      })
    }, { waits: true })
  }, [
    tabIdentityNoteId,
    orderedActiveTags,
    persistenceReady,
    runActiveNoteTagMutation,
    tagInputValue,
    activeNoteIsExternal,
    activeNoteIsTimeless,
    updateNoteAssignedId,
  ])

  const handleTagInputKeyDown = useCallback((event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      handleTagInputEnter()
      scheduleFocusEditorInEditMode()
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      scheduleFocusEditorInEditMode()
      return
    }
    if (event.key === 'Tab') {
      event.preventDefault()
      scheduleFocusEditorInEditMode()
    }
  }, [handleTagInputEnter, scheduleFocusEditorInEditMode])

  const handleTagChipClick = useCallback((tagName: string) => {
    if (activeNoteIsTimeless) return
    if (deletePrimedTagName === tagName) {
      setDeletePrimedTagName(null)
      void runActiveNoteTagMutation(async (noteId) => {
        await window.thockdownNotes!.removeTagFromNote({ id: noteId, tagName })
      })
      return
    }

    setDeletePrimedTagName(tagName)
  }, [activeNoteIsTimeless, deletePrimedTagName, runActiveNoteTagMutation])

  const handleTagChipMouseLeave = useCallback((tagName: string) => {
    if (deletePrimedTagName === tagName) {
      setDeletePrimedTagName(null)
    }
  }, [deletePrimedTagName])

  const handleTagDragStart = useCallback((event: DragEvent<HTMLDivElement>, index: number) => {
    const tagName = orderedActiveTags[index] ?? ''
    if (isProtectedTagName(tagName) || activeNoteIsTimeless) return

    event.dataTransfer.setData('text/plain', tagName)
    setDraggedTagIndex(index)
  }, [activeNoteIsTimeless, orderedActiveTags])

  const handleTagDragEnd = useCallback(() => {
    setDraggedTagIndex(null)
  }, [])

  const handleTagDrop = useCallback((event: DragEvent<HTMLDivElement>, targetIndex: number) => {
    event.preventDefault()
    event.stopPropagation()

    if (draggedTagIndex === null || draggedTagIndex === targetIndex) {
      setDraggedTagIndex(null)
      return
    }

    const targetTag = orderedActiveTags[targetIndex] ?? ''
    if (isProtectedTagName(targetTag)) {
      setDraggedTagIndex(null)
      return
    }

    const reordered = [...orderedActiveTags]
    const [moved] = reordered.splice(draggedTagIndex, 1)
    if (!moved) {
      setDraggedTagIndex(null)
      return
    }
    reordered.splice(targetIndex, 0, moved)
    setDraggedTagIndex(null)

    void runActiveNoteTagMutation(async (noteId) => {
      await window.thockdownNotes!.reorderNoteTags({ id: noteId, tagNames: reordered })
    })
  }, [draggedTagIndex, orderedActiveTags, runActiveNoteTagMutation])

  const handleTagContainerDrop = useCallback((event: DragEvent<HTMLDivElement>) => {
    if (draggedTagIndex === null) {
      return
    }

    event.preventDefault()
    event.stopPropagation()

    const reordered = [...orderedActiveTags]
    const [moved] = reordered.splice(draggedTagIndex, 1)
    if (!moved) {
      setDraggedTagIndex(null)
      return
    }

    reordered.push(moved)
    setDraggedTagIndex(null)

    void runActiveNoteTagMutation(async (noteId) => {
      await window.thockdownNotes!.reorderNoteTags({ id: noteId, tagNames: reordered })
    })
  }, [draggedTagIndex, orderedActiveTags, runActiveNoteTagMutation])

  // Ported from the old handleTagInputEnter rename branch, now keyed off
  // the pill's own draft instead of the shared add-tag input's value.
  const commitTagRenameValue = useCallback(async (fromName: string, draft: string) => {
    if (!activeNoteId) return

    const normalizedFrom = normalizeTagName(fromName)
    const toName = normalizeTagName(draft)
    if (!toName || normalizedFrom === toName) return
    if (isProtectedTagName(normalizedFrom)) return
    if (activeNoteIsTimeless) return
    if (!window.thockdownNotes) return
    if (noteTransitionLockRef.current) return

    noteTransitionLockRef.current = true
    setIsTagMutationPending(true)
    try {
      await flushPendingSaveNow()
      await window.thockdownNotes.renameTag({ fromName: normalizedFrom, toName })
      await refreshNotes()
    } catch (error) {
      console.error('Failed to rename tag', error)
    } finally {
      setIsTagMutationPending(false)
      noteTransitionLockRef.current = false
    }
  }, [activeNoteId, activeNoteIsTimeless, flushPendingSaveNow, noteTransitionLockRef, refreshNotes])

  const tagRenameKeyExists = useCallback((tagName: string) => (
    orderedActiveTags.includes(tagName)
  ), [orderedActiveTags])

  const {
    editingKey: renamingTagName,
    draft: tagRenameDraft,
    setDraft: setTagRenameDraft,
    start: startRenamingTag,
    cancel: cancelTagRename,
    commit: commitTagRename,
  } = useInlinePillEdit<string>({ commit: commitTagRenameValue, keyExists: tagRenameKeyExists })

  const handleTagContextMenu = useCallback((event: MouseEvent<HTMLDivElement>, tagName: string) => {
    event.preventDefault()
    if (isProtectedTagName(tagName) || activeNoteIsTimeless) return
    startRenamingTag(tagName, tagName)
  }, [activeNoteIsTimeless, startRenamingTag])

  // ── Tab bar state ──────────────────────────────────────────────────────

  useEffect(() => {
    if (initialChapterBarMode) setChapterBarMode(initialChapterBarMode)
    // Deliberately only reacting to the restored value arriving, not every
    // render -- this is a one-time hand-off from persisted app state, not a
    // controlled prop.
  }, [initialChapterBarMode])

  const [pinnedTabs, setPinnedTabs] = useState<NoteTabEntry[]>([])
  const [unpinPrimedTabNoteId, setUnpinPrimedTabNoteId] = useState<string | null>(null)
  const [draggedTabIndex, setDraggedTabIndex] = useState<number | null>(null)

  useEffect(() => {
    if (!persistenceReady) return
    if (!window.thockdownTabs) return
    let cancelled = false
    void window.thockdownTabs.listTabs().then((tabs) => {
      if (!cancelled) setPinnedTabs(tabs.filter((tab) => tab.sectionId === sectionId))
    })
    return () => {
      cancelled = true
    }
  }, [persistenceReady, sectionId])

  // Permanently deleting a note cascade-removes its note_tabs row in SQLite,
  // but this section's own in-memory pinnedTabs was fetched once above and
  // has no way to hear about that -- prune it here whenever a pinned note
  // drops out of the shared notes list (soft-deleted/archived notes stay in
  // that list, so they're untouched; only a true `deleteNote` makes a note
  // vanish from it). Gated on persistenceReady since `notes` starts empty
  // before the initial load resolves.
  //
  // Also nulls out any tab's lastActiveChapterNoteId that's gone the same
  // way -- e.g. a *different* section collapsed/merged that chapter out from
  // under a note pinned in both. The backend already re-validates this on
  // every fresh listTabs() fetch, but this section's local pinnedTabs is
  // otherwise never told about a deletion that happened elsewhere, so
  // without this it would keep offering a dead chapter id to handleTabClick
  // below until the next full refetch (e.g. a remount).
  useEffect(() => {
    if (!persistenceReady) return
    const noteIds = new Set(notes.map((note) => note.id))
    setPinnedTabs((previous) => {
      const next = previous
        .filter((tab) => noteIds.has(tab.noteId))
        .map((tab) => (
          tab.lastActiveChapterNoteId && !noteIds.has(tab.lastActiveChapterNoteId)
            ? { ...tab, lastActiveChapterNoteId: null }
            : tab
        ))
      const unchanged = next.length === previous.length && next.every((tab, index) => tab === previous[index])
      return unchanged ? previous : next
    })
    if (tabIdentityNoteId && !noteIds.has(tabIdentityNoteId) && activeNoteId && wantsNote(activeNoteId)) {
      void clearActiveNote()
    }
  }, [persistenceReady, notes, tabIdentityNoteId, activeNoteId, clearActiveNote, wantsNote])

  const toggleChapterBarMode = useCallback(() => {
    setChapterBarMode((previous) => (previous === 'tags' ? 'tabs' : 'tags'))
    setUnpinPrimedTabNoteId(null)
  }, [])

  // ── Suggested tags, expanded to fill the whole bar ──────────────────────
  // Toggled by clicking the identity tab while it's showing the assigned id
  // (tag-bar mode); hides the tag input and currently-assigned tags so the
  // full suggestion list gets the whole width, wheel-scrollable exactly like
  // the tab bar's own horizontal scroll below.

  const [isSuggestedTagsExpanded, setIsSuggestedTagsExpanded] = useState(false)

  const toggleSuggestedTagsExpanded = useCallback(() => {
    setIsSuggestedTagsExpanded((previous) => !previous)
  }, [])

  // Leaving tag-bar mode (or switching notes) collapses it back -- it's
  // transient chrome for the note currently showing, not a sticky preference.
  useEffect(() => {
    setIsSuggestedTagsExpanded(false)
  }, [chapterBarMode, activeNoteId])

  // The note's own assigned tags scroll horizontally under the same fade mask
  // as the tab and chapter bars' pill strips -- a note with more tags than the
  // bar is wide stays fully reachable instead of having its overflow clipped
  // away with no way to see it.
  // suggestedTags is part of the key even though it renders elsewhere: the
  // suggested row shares the well and gives its width up to this row as it
  // collapses, so the tag strip's own overflow changes when it changes.
  const activeTagsStrip = usePillStripScroll(
    `${orderedActiveTags.join('\n')}\u0000${suggestedTags.join('\n')}`,
    !isSuggestedTagsExpanded,
  )

  // A suggestion is shown whole or not at all. The row is laid out row-reverse
  // (see tags.css), so it packs against the bar's right edge and anything that
  // doesn't fit falls off the LEFT -- which means the pills that go first are
  // the least-used ones, and the strongest suggestion is the last to survive.
  // This marks the ones that have fallen out of the row's box; `visibility`,
  // not `display`, so hiding a pill can't change the very widths this just
  // measured and set up an oscillation across a resize.
  //
  // It also delivers the harder half of the rule for free: when the note's own
  // tags overflow, the flex shrink in tags.css has already collapsed this row
  // to zero width, so every pill is out of bounds and no suggestion shows at
  // all -- the note's own tags never share the bar with a suggestion they
  // don't have room for.
  const suggestedTagsRowElementRef = useRef<HTMLDivElement | null>(null)

  const updateSuggestedTagFit = useCallback(() => {
    const row = suggestedTagsRowElementRef.current
    if (!row) return
    // A suggestion has to clear the note's own tags by --suggested-tag-gutter
    // (tags.css), not merely avoid overlapping them. Two reasons: it reads as
    // a deliberate gap between "yours" and "suggested" rather than as two
    // groups that happen not to touch, and it gives the resize correction a
    // margin to be late in -- the observer lands after layout but the window
    // geometry it is reacting to can still be settling, and without the
    // clearance that shows up as a suggestion briefly kissing the real tags
    // before healing.
    const rowBox = row.getBoundingClientRect()
    const gutter = Number.parseFloat(getComputedStyle(row).getPropertyValue('--suggested-tag-gutter'))
    // Half a pixel of slack on top: a pill flush with the limit lands on a
    // fractional boundary often enough that an exact compare flickers it.
    const limit = rowBox.left + (Number.isFinite(gutter) ? gutter : 0) - 0.5
    for (const pill of row.querySelectorAll<HTMLElement>('.tag-pill.suggested')) {
      pill.classList.toggle('is-out-of-bounds', pill.getBoundingClientRect().left < limit)
    }
  }, [])

  useLayoutEffect(() => {
    updateSuggestedTagFit()
  }, [suggestedTags, orderedActiveTags, isSuggestedTagsExpanded, updateSuggestedTagFit])

  const suggestedTagsRowRef = useObservedBoxRef(suggestedTagsRowElementRef, updateSuggestedTagFit, !isSuggestedTagsExpanded)

  const suggestedTagsStrip = usePillStripScroll(suggestedTags.join('\n'), isSuggestedTagsExpanded)

  // The currently open note gets a temporary, unsaved "preview" tab at the
  // leftmost position whenever it isn't already pinned. It tracks whichever
  // unpinned note is active — it isn't a real entry in note_tabs until the
  // user holds it long enough to promote it (see handleTempTabPointerDown).
  const activeNoteIsPinned = tabIdentityNoteId ? pinnedTabs.some((tab) => tab.noteId === tabIdentityNoteId) : false
  const tempTabNoteId = tabIdentityNoteId && !activeNoteIsPinned ? tabIdentityNoteId : null

  // A tab mid in-place id edit can vanish out from under the input (hard
  // delete, or the pruning effect above dropping it) -- the input just
  // unmounts, no blur fires, so this is passed as useInlinePillEdit's
  // keyExists below rather than left to dangle forever.
  const editingTabNoteIdExists = useCallback((noteId: string) => (
    noteId === tempTabNoteId || pinnedTabs.some((tab) => tab.noteId === noteId)
  ), [pinnedTabs, tempTabNoteId])

  const pinNoteToTabs = useCallback(async (noteId: string) => {
    if (!window.thockdownTabs) return

    // No id is ever auto-assigned here -- pinning is not the same thing as
    // the user explicitly typing a `$id`. An unpinned note's tab already
    // shows a live-derived label (resolveIdentityLabel) when it has no
    // assigned id; pinning doesn't change that, it just keeps the tab around.
    const updatedTabs = await window.thockdownTabs.addTab(sectionId, noteId).catch(() => null)
    if (updatedTabs) {
      setPinnedTabs(updatedTabs.filter((tab) => tab.sectionId === sectionId))
    }
  }, [sectionId])

  // Removes a note's pinned tab. If that tab belonged to the currently
  // active note, the editor blanks out rather than jumping to a neighboring
  // tab -- notes only ever get loaded by an explicit user action now, never
  // as an automatic fallback when one closes.
  const unpinNoteTab = useCallback(async (noteId: string) => {
    if (!window.thockdownTabs) return

    const wasActiveTab = noteId === tabIdentityNoteId

    const allUpdatedTabs = await window.thockdownTabs.removeTab(sectionId, noteId).catch(() => null)
    if (!allUpdatedTabs) return
    setPinnedTabs(allUpdatedTabs.filter((tab) => tab.sectionId === sectionId))

    if (wasActiveTab && activeNoteId && wantsNote(activeNoteId)) {
      await clearActiveNote()
    }
  }, [tabIdentityNoteId, activeNoteId, sectionId, clearActiveNote, wantsNote])

  // Activates the next note directly rather than blanking first, so the slot
  // goes from the closed note to its successor without an empty frame.
  const closeActiveTab = useCallback(async () => {
    const closingNoteId = tabIdentityNoteId
    if (!closingNoteId) return
    let remaining = pinnedTabs.filter((tab) => tab.noteId !== closingNoteId)
    if (activeNoteIsPinned && window.thockdownTabs) {
      const allUpdatedTabs = await window.thockdownTabs.removeTab(sectionId, closingNoteId).catch(() => null)
      if (!allUpdatedTabs) return
      remaining = allUpdatedTabs.filter((tab) => tab.sectionId === sectionId)
      setPinnedTabs(remaining)
    }
    if (activeNoteId && !wantsNote(activeNoteId)) return
    const next = remaining.at(-1)
    if (!next) {
      await clearActiveNote()
      return
    }
    // The same resolution a tab click makes: resume the chapter it last showed.
    const targetNoteId = next.lastActiveChapterNoteId && noteById(notes, next.lastActiveChapterNoteId)
      ? next.lastActiveChapterNoteId
      : next.noteId
    await activateNote(targetNoteId)
  }, [tabIdentityNoteId, activeNoteId, pinnedTabs, activeNoteIsPinned, sectionId, clearActiveNote, notes, activateNote, wantsNote])

  // Pins `noteId` to this section if it isn't already, then moves it to the
  // rightmost slot -- idempotent either way, so it's safe to call whether
  // the note is new to this section (a cross-section tab move, or a
  // sidebar-note drop) or already pinned here (dropped elsewhere in its own
  // bar). Re-derives the current order from addTab's own response rather
  // than the possibly-stale `pinnedTabs` closure, since this can race with
  // other tab mutations.
  const pinNoteAsRightmostTab = useCallback(async (noteId: string) => {
    if (!window.thockdownTabs) return

    // Same as pinNoteToTabs -- no id auto-assigned just because this note
    // got pinned.
    const afterAdd = await window.thockdownTabs.addTab(sectionId, noteId).catch(() => null)
    if (!afterAdd) return
    const currentOrder = afterAdd.filter((tab) => tab.sectionId === sectionId)
    const orderedNoteIds = [
      ...currentOrder.filter((tab) => tab.noteId !== noteId).map((tab) => tab.noteId),
      noteId,
    ]

    const afterReorder = await window.thockdownTabs.reorderTabs(sectionId, orderedNoteIds).catch(() => null)
    if (afterReorder) {
      setPinnedTabs(afterReorder.filter((tab) => tab.sectionId === sectionId))
    }
  }, [sectionId])

  // Dismissing the temp tab has nothing to persist-remove (it was never a
  // real note_tabs row) -- just blanks the editor, same as unpinning the
  // active pinned tab does.
  const dismissTempTab = useCallback((noteId: string) => {
    if (noteId !== tabIdentityNoteId) return
    void clearActiveNote()
  }, [tabIdentityNoteId, clearActiveNote])

  const handleAddCurrentNoteToTabs = useCallback(async () => {
    if (!tabIdentityNoteId || !persistenceReady) return

    // Ctrl+T toggles: pin if not already pinned, unpin if it is.
    if (activeNoteIsPinned) {
      void unpinNoteTab(tabIdentityNoteId)
    } else {
      void pinNoteToTabs(tabIdentityNoteId)
    }
  }, [tabIdentityNoteId, persistenceReady, activeNoteIsPinned, unpinNoteTab, pinNoteToTabs])

  // Holding the RIGHT mouse button on any tab (temp or pinned) for
  // TEMP_TAB_PIN_HOLD_MS arms it for unpin, same end state as the old
  // immediate-right-click behavior. Released early -- a quick right-click --
  // it starts an in-place id edit instead (startEditingTabId below). Kept
  // as its own ref/state pair, separate from the left-button pin-hold
  // (tempTabHoldTimerRef/pinArmingTabNoteId, further down), since the temp
  // tab can have both gestures live on it at once.
  const tabHoldTimerRef = useRef<(() => void) | null>(null)
  const [unpinArmingTabNoteId, setUnpinArmingTabNoteId] = useState<string | null>(null)

  const clearTabHoldTimer = useCallback(() => {
    if (tabHoldTimerRef.current !== null) {
      tabHoldTimerRef.current()
      tabHoldTimerRef.current = null
    }
    setUnpinArmingTabNoteId(null)
  }, [])

  useEffect(() => () => clearTabHoldTimer(), [clearTabHoldTimer])

  // A quick right-click starts an in-place id edit (chapter-pill style); a
  // held right-click instead primes the tab for unpinning -- the tab-bar
  // equivalent of closing it (same end result as Ctrl+T on an already-
  // pinned note). See handleTabPointerDown/handleTabPointerUp below for the
  // hold-vs-quick-click split. A left-click while primed confirms the
  // close; anything else (mouse leaving, clicking a different tab) cancels
  // the priming. Works the same way for the temp tab, which just has
  // nothing to persist-remove.
  const handleTabContextMenu = useCallback((event: MouseEvent<HTMLDivElement>) => {
    event.preventDefault()
  }, [])

  const handleTabMouseLeave = useCallback((noteId: string) => {
    setUnpinPrimedTabNoteId((previous) => (previous === noteId ? null : previous))
  }, [])

  const commitTabIdEditValue = useCallback(async (noteId: string, draft: string) => {
    if (!window.thockdownNotes) return
    const trimmed = draft.trim()
    const note = noteById(notes, noteId)
    if (trimmed === (note?.assignedId ?? '')) return
    // Per-tab, not activeNoteIsTimeless -- a pinned tab being renamed isn't
    // necessarily the active note.
    if (note?.isTimeless) return

    try {
      const updated = await window.thockdownNotes.setNoteAssignedId({ id: noteId, requestedId: trimmed })
      if (updated?.assignedId) {
        updateNoteAssignedId(noteId, updated.assignedId)
      }
    } catch (error) {
      console.error('Failed to set note internal ID', error)
    }
  }, [notes, updateNoteAssignedId])

  const {
    editingKey: editingTabNoteId,
    draft: tabIdDraft,
    setDraft: setTabIdDraft,
    start: startTabIdEdit,
    cancel: cancelTabIdEdit,
    commit: commitTabIdEdit,
  } = useInlinePillEdit<string>({ commit: commitTabIdEditValue, keyExists: editingTabNoteIdExists })

  const startEditingTabId = useCallback((noteId: string) => {
    const note = noteById(notes, noteId)
    // A provisional id (NOTE-#n) is not something the user chose, so editing
    // starts from empty rather than making them clear it first. A real id is
    // prefilled, since editing one is usually a tweak, not a replacement.
    startTabIdEdit(noteId, isAutoAssignedId(note?.assignedId) ? '' : (note?.assignedId ?? ''))
    // Defensive: a tab already primed for unpin (from a previous hold)
    // shouldn't resurface that styling/confirm-click right after a rename.
    setUnpinPrimedTabNoteId((previous) => (previous === noteId ? null : previous))
  }, [notes, startTabIdEdit])

  const handleTabClick = useCallback((noteId: string) => {
    const wasPrimed = unpinPrimedTabNoteId === noteId
    setUnpinPrimedTabNoteId(null)

    if (wasPrimed) {
      const isPinned = pinnedTabs.some((tab) => tab.noteId === noteId)
      if (isPinned) {
        void unpinNoteTab(noteId)
      } else {
        dismissTempTab(noteId)
      }
      return
    }

    // A second click on the tab that's already selected does nothing: it
    // neither reloads the note nor moves the sidebar, which never follows
    // the active note.
    if (noteId === activeNoteId && wantsNote(noteId)) {
      return
    }

    // Resume whichever chapter this tab last showed, not always its base
    // note -- but only if it's still live in `notes` (belt-and-suspenders on
    // top of the backend's own re-validation on every fetch; see the pruning
    // effect above for why a locally-cached stale id can otherwise persist
    // between refetches).
    const tab = pinnedTabs.find((entry) => entry.noteId === noteId)
    const targetNoteId = tab?.lastActiveChapterNoteId && noteById(notes, tab.lastActiveChapterNoteId)
      ? tab.lastActiveChapterNoteId
      : noteId
    void activateNote(targetNoteId)
  }, [unpinPrimedTabNoteId, pinnedTabs, unpinNoteTab, dismissTempTab, activeNoteId, activateNote, notes, wantsNote])

  // Holding the left mouse button on the temp tab for TEMP_TAB_PIN_HOLD_MS
  // promotes it to a real, permanent pinned tab.
  const tempTabHoldTimerRef = useRef<(() => void) | null>(null)
  const [pinArmingTabNoteId, setPinArmingTabNoteId] = useState<string | null>(null)

  const clearTempTabHoldTimer = useCallback(() => {
    if (tempTabHoldTimerRef.current !== null) {
      tempTabHoldTimerRef.current()
      tempTabHoldTimerRef.current = null
    }
    setPinArmingTabNoteId(null)
  }, [])

  const handleTempTabPointerDown = useCallback((event: MouseEvent<HTMLDivElement>, noteId: string) => {
    if (event.button !== 0) return
    clearTempTabHoldTimer()
    setPinArmingTabNoteId(noteId)
    tempTabHoldTimerRef.current = armHold(() => {
      tempTabHoldTimerRef.current = null
      setPinArmingTabNoteId(null)
      void pinNoteToTabs(noteId)
    }, TEMP_TAB_PIN_HOLD_MS)
  }, [clearTempTabHoldTimer, pinNoteToTabs])

  useEffect(() => () => clearTempTabHoldTimer(), [clearTempTabHoldTimer])

  // Held-right-click state/timer (see the block above handleTabContextMenu
  // for tabHoldTimerRef/unpinArmingTabNoteId/clearTabHoldTimer themselves).
  const handleTabPointerDown = useCallback((event: MouseEvent<HTMLDivElement>, noteId: string) => {
    if (event.button !== 2) return
    clearTabHoldTimer()
    setUnpinArmingTabNoteId(noteId)
    tabHoldTimerRef.current = armHold(() => {
      tabHoldTimerRef.current = null
      setUnpinArmingTabNoteId(null)
      setUnpinPrimedTabNoteId(noteId)
    }, TEMP_TAB_PIN_HOLD_MS)
  }, [clearTabHoldTimer])

  const handleTabPointerUp = useCallback((event: MouseEvent<HTMLDivElement>, noteId: string) => {
    if (event.button !== 2) return
    const wasQuickClick = tabHoldTimerRef.current !== null
    clearTabHoldTimer()
    if (wasQuickClick) {
      startEditingTabId(noteId)
    }
  }, [clearTabHoldTimer, startEditingTabId])

  // ── Tab bar horizontal scrolling (fixed-width tabs, wheel-scroll, edge fades) ──

  const tabsStrip = usePillStripScroll(
    `${pinnedTabs.map((tab) => tab.noteId).join('\n')}\u0000${tempTabNoteId ?? ''}`,
    chapterBarMode === 'tabs',
  )

  // ── Tab drag-and-drop: reorder within this bar, or hand off to a
  //    section-wide drop target (a different section, or nothing at all if
  //    it's just an aborted drag). Mirrors the tag-pill drag-reorder pattern
  //    (a plain useState index, not dataTransfer-borne data, drives the
  //    reorder), but also stamps the cross-component NOTE_DRAG_MIME_TYPE
  //    payload so a *different* section's drop handler -- which doesn't
  //    share this closure -- can pick up the note if the drop lands there
  //    instead of back in this bar.
  const reorderPinnedTabsTo = useCallback(async (reordered: NoteTabEntry[]) => {
    if (!window.thockdownTabs) return
    const orderedNoteIds = reordered.map((tab) => tab.noteId)
    const allUpdatedTabs = await window.thockdownTabs.reorderTabs(sectionId, orderedNoteIds).catch(() => null)
    if (allUpdatedTabs) {
      setPinnedTabs(allUpdatedTabs.filter((tab) => tab.sectionId === sectionId))
    }
  }, [sectionId])

  const handleTabDragStart = useCallback((event: DragEvent<HTMLDivElement>, index: number) => {
    const tab = pinnedTabs[index]
    if (!tab) return

    event.dataTransfer.setData(NOTE_DRAG_MIME_TYPE, serializeNoteDragPayload({ noteId: tab.noteId, sourceSectionId: sectionId }))
    setDraggedTabIndex(index)
  }, [pinnedTabs, sectionId])

  const handleTabDragEnd = useCallback(() => {
    setDraggedTabIndex(null)
  }, [])

  const handleTabDrop = useCallback((event: DragEvent<HTMLDivElement>, targetIndex: number) => {
    // Not a drag that started in this bar -- leave the event alone so it
    // keeps bubbling up to a section-wide drop target instead.
    if (draggedTabIndex === null) return

    event.preventDefault()
    event.stopPropagation()

    if (draggedTabIndex === targetIndex) {
      setDraggedTabIndex(null)
      return
    }

    const reordered = [...pinnedTabs]
    const [moved] = reordered.splice(draggedTabIndex, 1)
    if (!moved) {
      setDraggedTabIndex(null)
      return
    }
    reordered.splice(targetIndex, 0, moved)
    setDraggedTabIndex(null)

    void reorderPinnedTabsTo(reordered)
  }, [draggedTabIndex, pinnedTabs, reorderPinnedTabsTo])

  const handleTabsContainerDrop = useCallback((event: DragEvent<HTMLDivElement>) => {
    if (draggedTabIndex === null) return
    event.preventDefault()
    event.stopPropagation()

    const reordered = [...pinnedTabs]
    const [moved] = reordered.splice(draggedTabIndex, 1)
    if (!moved) {
      setDraggedTabIndex(null)
      return
    }
    reordered.push(moved)
    setDraggedTabIndex(null)

    void reorderPinnedTabsTo(reordered)
  }, [draggedTabIndex, pinnedTabs, reorderPinnedTabsTo])

  const applyTabsUpdate = useCallback((tabs: NoteTabEntry[]) => {
    setPinnedTabs(tabs.filter((tab) => tab.sectionId === sectionId))
  }, [sectionId])

  return {
    tagInputRef,
    tagInputValue,
    setTagInputValue,
    orderedActiveTags,
    suggestedTags,
    deletePrimedTagName,
    renamingTagName,
    tagRenameDraft,
    setTagRenameDraft,
    commitTagRename,
    cancelTagRename,
    isTagMutationPending,
    activeNoteIsExternal,
    activeNoteIsTimeless,
    handleTagInputKeyDown,
    handleAddSuggestedTag,
    handleTagChipClick,
    handleTagChipMouseLeave,
    handleTagDragStart,
    handleTagDragEnd,
    handleTagDrop,
    handleTagContainerDrop,
    handleTagContextMenu,
    isSuggestedTagsExpanded,
    toggleSuggestedTagsExpanded,
    activeTagsStrip,
    suggestedTagsRowRef,
    suggestedTagsStrip,

    chapterBarMode,
    toggleChapterBarMode,
    setChapterBarMode,
    pinnedTabs,
    unpinPrimedTabNoteId,
    activeNoteIsPinned,
    tempTabNoteId,
    pinArmingTabNoteId,
    editingTabNoteId,
    startEditingTabId,
    tabIdDraft,
    setTabIdDraft,
    commitTabIdEdit,
    cancelTabIdEdit,
    unpinArmingTabNoteId,
    tabsStrip,
    handleAddCurrentNoteToTabs,
    handleTabContextMenu,
    handleTabMouseLeave,
    handleTabClick,
    handleTabPointerDown,
    handleTabPointerUp,
    clearTabHoldTimer,
    handleTempTabPointerDown,
    clearTempTabHoldTimer,
    handleTabDragStart,
    handleTabDragEnd,
    handleTabDrop,
    handleTabsContainerDrop,
    unpinNoteTab,
    closeActiveTab,
    pinNoteAsRightmostTab,
    applyTabsUpdate,
  }
}
