import type { SidebarMode } from '../shared/appState'
import type { VisualizerFont } from '@thockdown/visualizer/shared/visualizerFont'
import { useImagePreviewGestures } from './useImagePreviewGestures'
import { useSpeedReading } from '../speedReading/useSpeedReading'
import { isSealedNoteId } from '../shared/helpGuide'
import { useImageStorageButton } from './useImageStorageButton'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Dispatch, DragEvent, MouseEvent, MutableRefObject, SetStateAction } from 'react'
import type { NoteSummary, NoteUiStatePayload } from '../shared/noteLifecycle'
import { isExternalNote } from '../shared/noteLifecycle'
import { NOTE_DRAG_MIME_TYPE, parseNoteDragPayload } from '../shared/noteDrag'
import { normalizeInternalText } from '../editor/TextPolicy'
import { tableOfContentsLevelsOf } from '../editor/noteTableOfContents'
import { CHAPTER_HEADLINE_LEVEL_RULE, NOTE_HEADLINE_LEVEL_RULE } from '../shared/markdownHeadings'
import { countWords, trackWordCount } from '../editor/WordCount'
import { buildEditRestoreSnapshotFromUiState } from '../editor/EditRestoreMath'
import type { EditorRuntimeMetrics } from '../editor/EditorTypography'
import type { EditorTextEdit } from '../editor/EditorContract'
import type { InlineStateLineCache } from '../editor/MarkdownContext'
import type { UseSectionTabsResult } from '../tabBar/useSectionTabs'
import type { NoteTabEntry } from '../shared/tabs'
import { isAutoAssignedId } from '../shared/assignedIds'
import { occupancyOf, type SlotOccupancy, type SlotOverlay } from '../shared/slotOverlay'
import { SectionTabBar } from '../tabBar/SectionTabBar'
import { TagBar } from '../tabBar/TagBar'
import { SectionEditorArea, type SectionEditorAreaProps } from './SectionEditorArea'
import { useDisplayedNoteRenderMode } from './useDisplayedNoteRenderMode'
import { useActiveNoteId } from './useActiveNoteId'
import { useDisplayedNoteText } from './useDisplayedNoteText'
import { useStableCallbacks } from '../shared/useStableCallbacks'
import { usePreviewedSnapshot } from './usePreviewedSnapshot'
import { useDisplayedNoteSelection } from './useDisplayedNoteSelection'
import { useNoteSaveQueue } from './useNoteSaveQueue'
import { useEditorSectionMount } from './useEditorSectionMount'
import { createSlotNoteRequests } from './slotNoteRequests'
import type { NoteDocumentEvent, NoteDocumentListener, NoteDocumentLoad, NoteDocumentStore } from './noteDocumentStore'
import { useSectionTabs } from '../tabBar/useSectionTabs'
import { useNoteChapters } from '../chapters/useNoteChapters'
import { useChapterPillActions } from '../chapters/useChapterPillActions'
import { useNoteProtectionActions } from './useNoteProtectionActions'
import { useNoteSnapshotTimeline } from './useNoteSnapshotTimeline'
import { useDocumentFind } from '../find/useDocumentFind'
import { usePreviewMarkdownRendering } from './usePreviewMarkdownRendering'
import type { PreviewDocumentPositionApi } from './usePreviewMarkdownRendering'
import { useCanonicalScroller } from './useCanonicalScroller'
import { useDocumentFindNavigation } from './useDocumentFindNavigation'
import { useMarkdownFormattingToolbar } from './useMarkdownFormattingToolbar'
import type { PreviewMarkdownBlock, PreviewBlockSplitCache } from '../editor/PreviewBlockSplit'
import type { SectionHandle } from './sectionRegistry'
import { buildPersistedBlockMap, restorePersistedBlockMap } from '../editor/persistedBlockMap'
import { requestFullBlockSplit } from '../editor/documentFactsClient'
import { sanitizeDocumentText } from '@thockdown/visualizer/shared/textSanitization'
import { inputLagLog, traceInputLag } from '../shared/inputLagTrace'

/** Same seed text as App.tsx's own NEW_NOTE_TEMPLATE (createNote) -- kept as its own local copy rather than a shared import to avoid a circular dependency (App.tsx is what mounts EditorSection). */
const NEW_NOTE_TEMPLATE = '# '

type ViewStyleKey =
  | 'modern'
  | 'narrow'
  | 'cute'
  | 'boogaloo'
  | 'print'
  | 'calibrilight'
  | 'opensans'
  | 'notoserif'
  | 'neuton'
  | 'faunaone'
  | 'fredericka'
  | 'bubblerone'
export interface EditorSectionProps extends Omit<SectionEditorAreaProps,
  'sectionId' | 'isSectionActive' | 'activeNoteId' | 'isPreviewMode' | 'previewedSnapshotId' | 'bindings' | 'adapterRef' | 'sectionContainerRef'
  | 'onEditorSurfaceReady' | 'tableOfContentsLevels' | 'readEstablishedSelection'
  | 'readDisplayedText' | 'displayedTextKey' | 'isPreviewingSnapshot' | 'isCaretSuspended' | 'previewTextureRef' | 'previewBridgeHostRef'
  | 'previewScrollRef' | 'handlePreviewScroll' | 'previewMarkdownElement'
  | 'previewScrollbarTrackRef' | 'handlePreviewTrackPointerDown' | 'handlePreviewTrackContextMenu' | 'previewScrollbarThumbRef' | 'isDraggingPreviewScrollThumb'
  | 'isPreviewScrollThumbActive' | 'handlePreviewThumbPointerDown' | 'activeNoteDocumentStats' | 'noteSnapshots'
  | 'handleNavigateSnapshot' | 'handleBranchOpened' | 'handleBranchError' | 'timelineCurveConstant' | 'setTimelineCurveConstant'
  | 'setTimelineTrackLengthPx' | 'handleCreateManualSnapshot' | 'handleReturnToPresent' | 'handleMergeAdjacentSnapshots'
  | 'scrollbarHostEl' | 'setScrollbarHostEl' | 'notes' | 'menuIdentityNoteId' | 'chapters' | 'archivedMergedChapterIds' | 'onParentTabClick' | 'onCreateChapter' | 'onChapterClick'
  | 'onChapterDragStart' | 'onChapterDragEnd' | 'onChapterDrop'
  | 'editingChapterNoteId' | 'chapterIdDraft' | 'setChapterIdDraft' | 'onCommitChapterIdEdit' | 'onCancelChapterIdEdit'
  | 'onCollapseChapterIntoPrevious' | 'onExtractSelectionToChapter' | 'isViewingAutoTocChapter' | 'isViewingAutoOpenItemsChapter'
  | 'isViewingTimelessNote' | 'onToggleTimeless' | 'isForcedPreviewNote' | 'onToggleRenderViewMode'
  | 'splitArmedChapter' | 'onChapterPillPointerDown' | 'onChapterPillPointerUp' | 'onChapterPillMouseLeave' | 'onChapterPillContextMenu'
  | 'onArchiveChapterClick' | 'onDeleteChapterClick' | 'imageStorage'
  | 'isTagBarMode' | 'toggleTagBarMode' | 'tagBar' | 'isSpeedReading' | 'onToggleSpeedReading' | 'isReadingEditView'> {
  sectionId: string
  /**
   * Set when THIS slot is showing a note created undocked -- born from the
   * shortcut or quick-actions menu, belonging to no section yet. See App.tsx's
   * `undockedNote` and docs/user-workflow-design.md.
   */
  /**
   * The one record of a slot given over to something that is not a note
   * (App.tsx, src/shared/slotOverlay.ts). Read here only to DERIVE what this
   * slot is showing -- never trusted on its own.
   */
  slotOverlay: SlotOverlay | null
  /**
   * Tells App what this slot turns out to be showing. One direction: the
   * slot is the authority on itself, and App only aggregates.
   *
   * `arrival` is non-null ONLY on the render where this slot's note actually
   * changed, and carries what that change displaced. App needs it to record
   * a RETURN for an overlay it did not open itself -- a restored session or
   * one of the guide's own cross-references activates a guide note by the
   * ordinary note route, and only this slot ever knew what was here first.
   *
   * It is a transition rather than a standing value on purpose. A snapshot
   * cannot tell "the guide just arrived" from "the guide is on its way out",
   * and closing the guide passes through exactly one render where the record
   * has been cleared but the note has not yet changed -- on which a
   * snapshot-driven App re-recorded the overlay it had just closed.
   */
  reportSlotOccupancy: (
    sectionId: string,
    occupancy: SlotOccupancy,
    arrival: { arrivedNoteId: string | null; displacedNoteId: string | null } | null,
  ) => void
  /** Files the undocked note into an existing section picked from the section picker. */
  onDockUndockedNoteIntoSection: (candidateSectionId: string) => void
  /** Ends the undocked state -- called the moment a commit gesture is taken, not after its async work lands. */
  onDockUndockedNote: () => void
  /** Dismisses the undocked note and brings this slot's own section back. */
  onSetAsideUndockedNote: () => void
  /** Closes whatever overlay is up and restores what its slot was showing before. */
  onCloseSlotOverlay: () => void
  markSectionActive: (sectionId: string) => void
  isSidebarVisible: boolean
  toggleSidebarVisible: () => void
  persistenceReady: boolean
  notes: NoteSummary[]
  setNotes: Dispatch<SetStateAction<NoteSummary[]>>
  notesRef: MutableRefObject<NoteSummary[]>
  /** A note's content by id -- summaries do not carry it (see shared/noteContentStore.ts). */
  readNoteContent: (noteId: string) => string

  activeSectionId: string
  registerSectionHandle: (sectionId: string, handle: SectionHandle) => void
  reportSectionHandle: (sectionId: string, handle: SectionHandle) => void

  externalNoteOriginalTextByIdRef: MutableRefObject<Map<string, string>>

  queueAppStateSaveStable: (selectedNoteId: string | null) => void
  updateActiveNoteTitlePreviewStable: (nextText: string) => void

  saveSelectedNoteState: (selectedNoteId: string | null) => Promise<void>
  refreshNotes: (preferredId?: string | null) => Promise<string | null>
  noteTransitionLockRef: MutableRefObject<boolean>
  updateNoteAssignedId: (noteId: string, assignedId: string) => void
  /** Records the note/chapter this anchor lives in (as `$id`/`chapterId` labels, "" if unassigned) plus its own id, whenever an anchor is set anywhere in the app -- see App.tsx's `lastAnchorRef` doc comment. */
  recordLastAnchor: (payload: { noteId: string; chapterId: string; anchorId: string }) => void
  /** Builds the `$<noteid>§<chapterid>#<anchorid>` link target to prefill "Insert Link" with, from whatever `recordLastAnchor` last recorded (each part "" if nothing's been recorded yet this session). */
  getLinkTargetPrefill: () => string
  restoredTabBarMode: 'tags' | 'tabs' | null
  chapterBarModeRef: MutableRefObject<'tags' | 'tabs'>

  sidebarMode: SidebarMode

  restoredDocumentFindCaseSensitive: boolean | null
  /** Reports this slot's find options up, to be saved. */
  onDocumentFindOptionsChange: (options: { caseSensitive: boolean; wholeWord: boolean }) => void
  restoredDocumentFindWholeWord: boolean | null

  editorRuntimeMetrics: EditorRuntimeMetrics
  visualizerFont: VisualizerFont
  noteSizeThresholdBlocks: number
  forceCharacterScrollbarThumb: boolean
  viewStyle: ViewStyleKey
  viewFontSize: number
  viewSpacing: number
  viewLetterSpacingEm: number

  isLeftmostSlot: boolean
  canCreateSlot: boolean
  onCreateSlot: () => void
  onCloseSlot: () => void
  onCloseSlotLeft: (() => void) | null
  /** "Clear this section" from the section picker's leading pill: vacates this slot (parking/deleting the section per the usual close rules) and backfills it with a fresh blank section, without touching this section's own name/tabs/note. */
  onClearSection: () => void

  sectionName: string | null
  onRenameSection: (name: string | null) => void
  onFetchSwapCandidates: () => Promise<{ id: string; name: string }[]>
  onSwapSection: (incomingSectionId: string) => void
  /** Permanently deletes a named section -- the section picker's right-click-then-left-click confirm gesture on one of its candidate pills. */
  onDeleteSection: (sectionId: string) => void

  /** Unpins a note's tab from a *different* section -- called when this section claims a tab dragged in from elsewhere. */
  unpinNoteFromSection: (sectionId: string, noteId: string) => void
  /**
   * The open notes' documents, shared by every section: this section is a
   * view of its note's document, which holds the text and writes it
   * (noteDocumentStore.ts). Stable for the app's lifetime.
   */
  noteDocuments: NoteDocumentStore
}

/**
 * The listener a slot binds to a note's document. Built here, from the note
 * id and the handler ref alone, because the store keeps it for as long as
 * the slot shows the note: a closure made inside `activateNote` would keep
 * that call's whole scope alive with it, the loaded note's text included.
 */
function documentListener(
  handlerRef: { readonly current: (noteId: string, event: NoteDocumentEvent) => void },
  noteId: string,
): NoteDocumentListener {
  return (event) => handlerRef.current(noteId, event)
}

/**
 * One full editor section: every section-scoped hook (note identity/text/
 * selection, the editor mount, snapshot freeze/thaw, tabs, note-protection
 * actions, the Time Machine timeline, document find, preview rendering,
 * the preview scrollbar, and the markdown-formatting toolbar), plus
 * `activateNote` itself -- all called once per <EditorSection> instance,
 * self-registering into the section registry so chrome (EditorToolbar, the
 * sidebar, export, etc.) can read/act on "the active section" without
 * knowing how many sections exist. App.tsx mounts one of these per entry
 * in window.thockdownSections.listSections() (Phase 4c), side by side in
 * a plain flex row -- no divider/drag/create/close UI yet (Phase 6).
 */
export function EditorSection(rawProps: EditorSectionProps) {
  // Callback props go through stable wrappers so this component's memoized
  // callbacks never capture an App render scope (see useStableCallbacks.ts).
  const {
  sectionId,
  slotOverlay,
  reportSlotOccupancy,
  onCloseSlotOverlay,
  onDockUndockedNote,
  onDockUndockedNoteIntoSection,
  onSetAsideUndockedNote,
  markSectionActive,
  isSidebarVisible,
  toggleSidebarVisible,
  persistenceReady,
  notes,
  setNotes,
  notesRef,
  readNoteContent,
  activeSectionId,
  registerSectionHandle,
  reportSectionHandle,
  externalNoteOriginalTextByIdRef,
  queueAppStateSaveStable,
  updateActiveNoteTitlePreviewStable,
  saveSelectedNoteState,
  refreshNotes,
  noteTransitionLockRef,
  updateNoteAssignedId,
  recordLastAnchor,
  getLinkTargetPrefill,
  restoredTabBarMode,
  chapterBarModeRef,
  sidebarMode,
  restoredDocumentFindCaseSensitive,
  onDocumentFindOptionsChange,
  restoredDocumentFindWholeWord,
  editorRuntimeMetrics,
  visualizerFont,
  noteSizeThresholdBlocks,
  forceCharacterScrollbarThumb,
  viewStyle,
  viewFontSize,
  viewSpacing,
  viewLetterSpacingEm,
  editorFontFamily,
  editorFontLoadVersion,
  spellCheckEnabled,
  highlightSearchColor,
  caretSizeDeviationPx,
  showLineNumbers,
  showReviewFlags,
  emptySceneStep,
  onEmptySceneStep,
  isImmersiveMode,
  isVisualizerMode,
  onExitVisualizer,
  onToggleReviewGutter,
  onToggleReviewFlags,
  isEscapeHoldPanelOpen,
  onEscapeHoldPanelClose,
  onEscapeHoldCreateNote,
  onEscapeHoldCreateChapter,
  onEscapeHoldExportPdf,
  onEscapeHoldExportMd,
  onEscapeHoldOpenHelp,
  escapeMenu,
  isExportingPdf,
  isExportingMd,
  borderRadiusRegularPx,
  spacingRegularPx,
  isLeftmostSlot,
  canCreateSlot,
  onCreateSlot,
  onCloseSlot,
  onCloseSlotLeft,
  onClearSection,
  sectionName,
  onRenameSection,
  onFetchSwapCandidates,
  onSwapSection,
  onDeleteSection,
  unpinNoteFromSection,
  noteDocuments,
} = useStableCallbacks(rawProps)
  // Local, not a prop: the scrollbar-slot DOM node lives entirely within
  // this section's own SectionEditorArea render, so each section needs its
  // own -- sharing one across instances would have every section but the
  // last-mounted one's custom scrollbar pointing at the wrong DOM node.
  const [scrollbarHostEl, setScrollbarHostEl] = useState<HTMLDivElement | null>(null)

  // Identity-tab UI state: renaming this section, and the right-click
  // section-picker that takes over the tab bar's pill area to offer a swap.
  // Purely transient chrome, not section content -- stays local rather than
  // round-tripping to App.tsx. (Editing a note's own assigned id now
  // happens by right-clicking its tab pill directly, see useSectionTabs.ts's
  // editingTabNoteId -- the identity tab no longer has a tag-bar-mode role.)
  const [isEditingSectionName, setIsEditingSectionName] = useState(false)
  const [sectionNameDraft, setSectionNameDraft] = useState('')
  const [isSectionPickerOpen, setIsSectionPickerOpen] = useState(false)
  const [swapCandidates, setSwapCandidates] = useState<{ id: string; name: string }[]>([])
  /** Right-click on a picker candidate pill arms it for deletion; a left-click while armed confirms. Anything else (mouse leaving, picking a different candidate) disarms it. */
  const [deletionPrimedSectionId, setDeletionPrimedSectionId] = useState<string | null>(null)

  const startRenamingSection = useCallback(() => {
    setSectionNameDraft(sectionName ?? '')
    setIsEditingSectionName(true)
  }, [sectionName])

  const commitSectionRename = useCallback(() => {
    setIsEditingSectionName(false)
    const trimmed = sectionNameDraft.trim()
    if (trimmed === (sectionName ?? '')) return
    onRenameSection(trimmed.length > 0 ? trimmed : null)
  }, [onRenameSection, sectionName, sectionNameDraft])

  const cancelSectionRename = useCallback(() => {
    setIsEditingSectionName(false)
  }, [])

  const openSectionPicker = useCallback(async () => {
    const candidates = await onFetchSwapCandidates()
    setSwapCandidates(candidates)
    setIsSectionPickerOpen(true)
  }, [onFetchSwapCandidates])

  const closeSectionPicker = useCallback(() => {
    setIsSectionPickerOpen(false)
    setDeletionPrimedSectionId(null)
  }, [])

  const handleSectionPickerCandidateContextMenu = useCallback((event: MouseEvent<HTMLButtonElement>, candidateId: string) => {
    event.preventDefault()
    setDeletionPrimedSectionId(candidateId)
  }, [])

  const handleSectionPickerCandidateMouseLeave = useCallback((candidateId: string) => {
    setDeletionPrimedSectionId((previous) => (previous === candidateId ? null : previous))
  }, [])

  // Dismiss the section picker on any click outside it -- a standard
  // click-away pattern, scoped to only run while it's actually open. The
  // picker itself lives inside the tab bar's own pill area now (not a
  // floating dropdown), so its own pills are excluded the same way the
  // identity button already is.
  useEffect(() => {
    if (!isSectionPickerOpen) return
    const handleWindowPress = (event: globalThis.PointerEvent) => {
      const target = event.target
      if (target instanceof HTMLElement && target.closest('.tabbar-section-picker, .section-identity-tab')) {
        return
      }
      setIsSectionPickerOpen(false)
    }
    window.addEventListener('pointerdown', handleWindowPress)
    return () => window.removeEventListener('pointerdown', handleWindowPress)
  }, [isSectionPickerOpen])
  const { isPreviewMode: persistedIsPreviewMode, setIsPreviewMode } = useDisplayedNoteRenderMode(sectionId)
  // TOC/Open Items are synthetic, link-only notes -- raw markdown bracket
  // syntax looks broken in edit mode there, so they're hard-locked to render
  // view (no toggle at all), without touching the real per-section
  // isPreviewMode toggle: leaving a forced note reveals whatever mode the
  // user actually had it in.
  const [isForcedPreviewNote, setIsForcedPreviewNote] = useState(false)
  const isPreviewMode = isForcedPreviewNote || persistedIsPreviewMode
  /**
   * Read by activateNote, which needs to know whether the render view is the
   * one being switched (only it crossfades) without taking `isPreviewMode` as
   * a dependency -- activateNote's identity is registered in the section
   * registry, and churning it on every mode toggle is not worth a boolean it
   * only reads at call time.
   */
  const isPreviewModeRef = useRef(isPreviewMode)
  isPreviewModeRef.current = isPreviewMode
  const { activeNoteId, setActiveNoteId: setActiveNoteIdState } = useActiveNoteId(sectionId)
  const [slotRequests] = useState(createSlotNoteRequests)
  // Leaving a note and ceasing to be a view of it are one step, so a section
  // that has let go of its note is never handed that note's next change.
  // Only activateNote sets a note, and it binds first; everything else
  // clears it, through here.
  const setActiveNoteId = useCallback<Dispatch<SetStateAction<string | null>>>((next) => {
    if (next === null) {
      slotRequests.begin(null).complete()
      noteDocuments.unbind(sectionId)
    }
    setActiveNoteIdState(next)
  }, [noteDocuments, sectionId, setActiveNoteIdState, slotRequests])
  useEffect(() => () => noteDocuments.unbind(sectionId), [noteDocuments, sectionId])
  const {
    readEditorText,
    editorTextVersion,
    commitEditorText,
    latestEditorTextRef,
  } = useDisplayedNoteText(sectionId)
  const { previewedSnapshot, showSnapshot } = usePreviewedSnapshot(activeNoteId)
  const previewedSnapshotId = previewedSnapshot?.id ?? null
  const { editorSelection, setEditorSelection, latestEditorSelectionRef } = useDisplayedNoteSelection(sectionId)
  const [isCaretSuspended, setIsCaretSuspended] = useState(false)
  // Owned here so useNoteSaveQueue (which must be declared earlier) and
  // useEditorSectionMount share the same preview-block split cache.
  const previewBlockSplitCacheRef = useRef<PreviewBlockSplitCache | null>(null)
  const previewBlocksCacheRef = useRef<{ text: string; blocks: PreviewMarkdownBlock[] } | null>(null)
  // useNoteChapters (which owns refreshChapters) is declared further down
  // this function than useNoteSaveQueue needs it -- routed through a ref,
  // kept current by the effect right after useNoteChapters below.
  const refreshChaptersRef = useRef<() => Promise<void>>(async () => {})
  // useSectionTabs (which owns pinnedTabs) is declared further down this
  // function than activateNote needs it -- routed through a ref, same
  // pattern as refreshChaptersRef just above. activateNote is the single
  // choke point every note switch funnels through, including chapter-bar
  // navigation that never goes through useSectionTabs' own handleTabClick,
  // so it's the one place that must independently keep this section's
  // cached pinnedTabs in sync after writing lastActiveChapterNoteId out of
  // band (otherwise the local cache would silently go stale the moment a
  // chapter is opened, since nothing else ever re-fetches it).
  const applyPinnedTabsUpdateRef = useRef<(tabs: NoteTabEntry[]) => void>(() => {})
  // Stable identity (empty deps -- only ever reads the ref) so it doesn't
  // recreate useNoteSaveQueue's own memoized callbacks on every render; an
  // inline arrow here previously did exactly that, cascading into an
  // infinite render loop the moment any effect downstream depended on
  // flushPendingSaveNow's identity.
  const handleSaveCompleted = useCallback(() => {
    void refreshChaptersRef.current()
  }, [])
  const { queueSave, flushPendingSaveNow, cancelPendingSave } = useNoteSaveQueue({
    sectionId,
    noteDocuments,
    activeNoteId,
    persistenceReady,
    notesRef,
    previewBlockSplitCacheRef,
    setNotes,
    onSaveCompleted: handleSaveCompleted,
  })

  /**
   * One markdown inline-state cache per section, shared by everything in the
   * section that needs to know what formatting the caret sits inside.
   *
   * Owned here rather than by either consumer because there are two of them
   * -- the formatting toolbar's active-state highlighting and the Enter
   * transform's fenced-code check -- and they ask the same question about the
   * same document a few milliseconds apart. Two private caches would each
   * maintain a full copy of the note's lines and each pay to catch up.
   *
   * `markdownEditRef` carries the edit that produced the current text, so the
   * cache can be advanced in O(edit) instead of by diffing two whole
   * documents. Written by useEditorSectionMount, which is where edits arrive.
   * Stale or missing is safe: both readers verify it and fall back.
   */
  const markdownInlineCacheRef = useRef<InlineStateLineCache | null>(null)
  const markdownEditRef = useRef<{ previousText: string; edit: EditorTextEdit } | null>(null)
  const buildTextDecorationTransformRef = useRef<(text: string, selection: import('../editor/EditorContract').EditorSelectionState, format: 'bold' | 'italic' | 'strikethrough') => import('../editor/EditorContract').EditorTransformResult | null>(() => null)
  const buildToggleCurrentLineHeadingTransformRef = useRef<(text: string, selection: import('../editor/EditorContract').EditorSelectionState) => import('../editor/EditorContract').EditorTransformResult | null>(() => null)
  const buildToggleBulletedListTransformRef = useRef<(text: string, selection: import('../editor/EditorContract').EditorSelectionState) => import('../editor/EditorContract').EditorTransformResult | null>(() => null)
  const buildToggleNumberedListTransformRef = useRef<(text: string, selection: import('../editor/EditorContract').EditorSelectionState) => import('../editor/EditorContract').EditorTransformResult | null>(() => null)
  const sectionContainerRef = useRef<HTMLDivElement | null>(null)
  const tabbarGridRef = useRef<HTMLElement | null>(null)
  /** See useEditorSectionMount's UseEditorSectionMountOptions doc comment -- written below, once useNoteSnapshotTimeline resolves the previewed snapshot's content. */
  const previewedSnapshotContentRef = useRef<string | null>(null)

  const publishText = useCallback((noteId: string, text: string, from?: { previousText: string; edits: readonly EditorTextEdit[] | null }) => {
    noteDocuments.publish(sectionId, noteId, text, from)
  }, [noteDocuments, sectionId])

  const {
    adapterRef,
    previewScrollRef,
    editModeSnapshotByNoteIdRef,
    pendingEditRestoreSnapshotRef,
    pendingRenderViewSourceAnchorRef,
    latestViewportRef,
    latestEditViewportRef,
    readCurrentEditUiPayload,
    updateEditModeSnapshotCache,
    captureEditModeSnapshotFromEditor,
    captureCurrentAnchorBlockIndex,
    savePreviewedSnapshotPosition,
    scheduleFocusEditorInEditMode,
    handleEditorSurfaceReady,
    readEstablishedSelection,
    applyEditRestoreSnapshot,
    bindings,
    toggleRenderViewMode,
    applyProgrammaticEditorText,
    ...editorSectionMountRest
  } = useEditorSectionMount({
    activeNoteId,
    readEditorText,
    editorTextVersion,
    commitEditorText,
    editorSelection,
    setEditorSelection,
    isPreviewMode,
    setIsPreviewMode,
    previewedSnapshotId,
    persistenceReady,
    lineHeightPx: editorRuntimeMetrics.lineHeightPx,
    latestEditorTextRef,
    latestEditorSelectionRef,
    notes,
    setIsCaretSuspended,
    queueSave,
    publishText,
    queueAppStateSave: queueAppStateSaveStable,
    updateActiveNoteTitlePreview: updateActiveNoteTitlePreviewStable,
    buildTextDecorationTransformRef,
    buildToggleCurrentLineHeadingTransformRef,
    buildToggleBulletedListTransformRef,
    buildToggleNumberedListTransformRef,
    sectionContainerRef,
    previewedSnapshotContentRef,
    previewBlockSplitCacheRef,
    previewBlocksCacheRef,
    markdownInlineCacheRef,
    markdownEditRef,
  })

  // A permanently-deleted note's id can never be loaded again, so any
  // per-note-id cache keyed on it (unlike the note-switch caches these
  // maps/sets otherwise exist for) is pure dead weight from this point on --
  // evicted here rather than left to accumulate for the rest of the app
  // session. externalNoteOriginalTextByIdRef/HashByIdRef already self-evict
  // in closeExternalNoteWithoutSaving; this covers the other permanent-
  // deletion paths (trash purge, chapter collapse/merge) that don't.
  const evictPermanentlyDeletedNoteCaches = useCallback((noteId: string) => {
    editModeSnapshotByNoteIdRef.current.delete(noteId)
    externalNoteOriginalTextByIdRef.current.delete(noteId)
  }, [editModeSnapshotByNoteIdRef, externalNoteOriginalTextByIdRef])


  /**
   * What this section does with an event from its note's document (set
   * below, once everything it calls is declared). Read through a ref so the
   * listener handed to the store at bind time never goes stale.
   */
  const documentEventHandlerRef = useRef<(noteId: string, event: NoteDocumentEvent) => void>(() => {})

  /**
   * `overrideSourceAnchorLine` opens the note *at* that line instead of
   * resuming it where it was last left -- used when an anchor/TOC link is
   * what opened it. It feeds both panes' restore paths (the edit snapshot
   * built below, and the render pane's own pendingRenderViewSourceAnchorRef),
   * so the note's first painted frame is already the target: no restoring
   * to the old position and then travelling from it, in either mode.
   */
  const activateNote = useCallback(async (noteId: string, overrideCursorPos?: number, overrideSourceAnchorLine?: number) => {
    if (!window.thockdownNotes) return

    const debugTiming = inputLagLog.isOn()
    const logStep = (label: string, start: number) => {
      if (debugTiming) {
        traceInputLag(`[activate-note-timing] ${label}: ${(performance.now() - start).toFixed(1)}ms`)
      }
    }
    const activateStart = performance.now()

    const previousNoteId = activeNoteId
    // The reader may have gone on to another note by the end of any wait
    // below (slotNoteRequests.ts), so each is followed by a look, and nothing
    // the slot shows is changed before the last of them.
    const wasSwitching = slotRequests.isPending()
    const request = slotRequests.begin(noteId)
    const endSwitchCover = () => {
      setIsCaretSuspended(false)
      editorSectionMountRest.previewSettleGateRef.current?.forceReveal('switch-abandoned')
    }
    // Back to the note on screen while another was on its way: nothing will
    // be restored, so nothing else would end what that switch began.
    if (wasSwitching && previousNoteId === noteId) endSwitchCover()

    // Only an actual note switch needs the caret suspended -- the
    // note-activation effect (useEditorSectionMount.ts) deliberately skips
    // re-restoring when noteId hasn't changed ("Avoid re-restoring on plain
    // edit-mode re-renders or same-note updates"), so nothing would ever
    // clear the flag again for a same-note reactivation (e.g. tag
    // add/remove/rename re-calling activateNote(activeNoteId) to refresh
    // note metadata) -- leaving the caret permanently hidden until a real
    // note switch happens to clear it.
    if (previousNoteId !== noteId) {
      setIsCaretSuspended(true)
    }

    // Start the render view's fade-out HERE -- the top of the switch, before
    // any of the awaits below -- because this is the last moment the OUTGOING
    // note is still what is mounted. Everything that follows (the IPC load,
    // the UI-state round trip, hashing) runs while the fade plays, so the
    // fade is cover for work already happening rather than a delay added in
    // front of it. Only a real note change, and only in the render view: edit
    // mode restores its own way and has no settle to conceal.
    // Nothing below waits for it. On a slow load the fade finishes on its own
    // and costs nothing; on a fast one the switch commits first and the fade
    // is cut short, which is the trade the fade is allowed to make -- it may
    // cover a wait, it may not create one.
    //
    // Only when a SETTLE will follow to end it: a fade is undone by the
    // settle the same switch opens, and a fade with nothing to end it leaves
    // the pane hidden until the five-second abandon valve fires.
    const willOpenSettle = isPreviewModeRef.current
      && previousNoteId !== null
      && previousNoteId !== noteId
    if (willOpenSettle) {
      editorSectionMountRest.previewSettleGateRef.current?.beginFadeOut()
    }
    let documentLoad: NoteDocumentLoad | null = null
    try {
    const persistOutStart = performance.now()
    if (persistenceReady && previousNoteId && previousNoteId !== noteId) {
      const anchorBlockIndex = await savePreviewedSnapshotPosition() ? null : await captureCurrentAnchorBlockIndex()
      if (anchorBlockIndex !== null) {
        const cursorPos = readCurrentEditUiPayload()?.cursorPos
          ?? editModeSnapshotByNoteIdRef.current.get(previousNoteId)?.fullSelection.end
        const leavingText = readEditorText()
        const previewBlockMap = await buildPersistedBlockMap(previewBlockSplitCacheRef.current, leavingText)
        // Whether the note being LEFT stays warm. Silent until it was
        // measured: this used to hand-roll the record with a hardcoded
        // `v: 1` while its three siblings used the version constant, which
        // is the drift the constant exists to prevent.
        if (inputLagLog.isOn()) {
          traceInputLag('[preview-block-cache] persisting out', {
            noteId: previousNoteId,
            leavingLength: leavingText.length,
            cacheLength: previewBlockSplitCacheRef.current?.text.length ?? null,
            carried: !!previewBlockMap,
          })
        }
        // Absent, never null: an omitted field keeps whatever is on disk,
        // and what is on disk is either provably good or discarded on read.
        const payload: NoteUiStatePayload = { anchorBlockIndex }
        if (cursorPos !== undefined) payload.cursorPos = cursorPos
        if (previewBlockMap) payload.previewBlockCache = previewBlockMap
        await window.thockdownNotes.saveNoteUiState({ id: previousNoteId, payload })
      }
    }
    logStep('persist outgoing UI state', persistOutStart)
    if (!request.isCurrent()) return

    // Begun immediately before the request, so the store's clock orders this
    // load against the note's writes the way the main process will
    // (noteDocumentStore.ts, rule 3), and held until the bind below so the
    // note's document cannot be dropped in between (rule 4).
    documentLoad = noteDocuments.beginLoad(noteId)
    const loadStart = performance.now()
    const [loadedInitial, nextUiState] = await Promise.all([
      window.thockdownNotes.loadNote({ id: noteId }),
      window.thockdownNotes?.getNoteUiState({ id: noteId }) ?? Promise.resolve(null),
    ])
    let loaded = loadedInitial
    logStep('load note + UI state', loadStart)
    if (!request.isCurrent()) return

    // Refreshes the auto-TOC chapter's own content the instant it's about to
    // be shown -- see noteLifecycleService.ts's regenerateAutoTocChapter doc
    // comment for why this is a "materialized view, refreshed on read"
    // rather than eagerly kept in sync in the background: zero cost while
    // it's not being looked at, always accurate the moment it is. Every way
    // of switching to a note funnels through this one function, so this is
    // the single choke point that needs to know about it, not each
    // individual navigation path (chapter-pill click, a link, session
    // restore, ...).
    //
    // Checked off `loaded` itself (a fresh DB read, via the loadNote call
    // just above), not the `notes` summaries array -- found live, not
    // assumed: a brand-new note's own summary isn't guaranteed to be in
    // `notes` yet at the moment some *other* in-flight callback's closure
    // reads it (refreshNotes()'s setNotes() call schedules a re-render, it
    // doesn't synchronously hand an already-running callback's own closure a
    // fresh `notes` to read) -- a `notes.find(...)` check here can silently
    // find nothing and skip regeneration entirely right after creation.
    // `loaded`/`chapterParentId` carry no such staleness --
    // they're both real DB reads.
    let isForcedPreview = false
    if (loaded.isAutoToc && loaded.chapterParentId && window.thockdownChapters) {
      await window.thockdownChapters.regenerateAutoTocChapter(loaded.chapterParentId)
      loaded = await window.thockdownNotes.loadNote({ id: noteId })
      // Edit mode shows raw markdown text -- `[Label]($noteId#anchor)` isn't
      // a real, clickable link there, only in the rendered preview pane (see
      // PreviewMarkdown.tsx). A read-only page that exists purely to be
      // clicked through would otherwise look broken (unclickable bracket
      // syntax) to anyone who happens to be in edit mode when they open it,
      // so force preview mode on entry. Not restored on the way back out --
      // same as every other view-mode change, it's just where you land, not
      // a special saved/restored state.
      isForcedPreview = true
    } else if (loaded.isAutoOpenItems && loaded.chapterParentId && window.thockdownChapters) {
      // Same "its own links look broken as raw bracket syntax in edit mode"
      // reasoning as the auto-TOC branch above, but Open Items also needs a
      // pre-render refresh: it is materialized from live checklist state, not
      // persisted as its own source of truth, so opening it must regenerate
      // before the editor paints any stale version.
      await window.thockdownChapters.regenerateAllOpenItems(loaded.chapterParentId)
      loaded = await window.thockdownNotes.loadNote({ id: noteId })
      isForcedPreview = true
    } else if (loaded.isTimeless) {
      // A timeless note is permanently frozen (databaseService.ts's
      // assertNotTimeless) -- edit mode has nothing to offer it, so it's
      // always shown in render/preview, exactly like the two auto-chapter
      // kinds above. Not restored on the way out, same as those.
      isForcedPreview = true
    }
    if (!request.isCurrent()) return

    const cacheRestoreStart = performance.now()
    // The note's live text when it is already open in another slot -- the
    // database is behind it by whatever is still debouncing -- and what was
    // loaded otherwise (noteDocumentStore.ts's `bind`).
    const hydratedText = noteDocuments.textToShow(documentLoad, normalizeInternalText(loaded.text))
    const restored = await restorePersistedBlockMap(nextUiState?.previewBlockCache, hydratedText)
    let blockSplit: PreviewBlockSplitCache | null = restored.cache
      ?? (previewBlockSplitCacheRef.current?.text === hydratedText ? previewBlockSplitCacheRef.current : null)
    if (!blockSplit) {
      // Nothing usable: no persisted record, and what is in memory is for
      // DIFFERENT text. (Only then -- nulling regardless is what made the
      // background prewarm pointless, since a note is activated more than
      // once per click and the second activation threw away the split the
      // first had just built.)
      //
      // So parse HERE, once, and keep the result. The parse is not new work:
      // `buildEditRestoreSnapshotFromUiState` below has always done it
      // implicitly when handed no blocks (EditRestoreMath.ts's `blocks ??
      // splitMarkdownIntoPreviewBlocks(text)`) -- but that helper returns
      // only the blocks and throws the RANGES away, so the result could not
      // be published and the background prewarm had no way to know the
      // document had just been parsed. It parsed it a second time.
      //
      // Measured on a 320KB note: 1.6s in the snapshot build, then another
      // 1.7s in the prewarm half a second later. Same parse, twice, on the
      // first open of every large note.
      // DOES THIS ACTIVATION ACTUALLY NEED THE MAP? Only to place a stored
      // anchor, and only a real one: block zero is line zero by definition
      // (EditRestoreMath.ts), and zero is exactly what `getNoteUiState`
      // returns for a note nobody has positioned yet. So the case this whole
      // cost was being paid for -- opening a freshly imported document for
      // the first time -- is the one case that needs nothing at all.
      //
      // When it is needed, the parse happens OFF THE MAIN THREAD
      // (editor/documentFactsClient.ts) and is awaited here: `activateNote` is
      // already async and already behind the render view's fade, so the wait
      // costs the same wall time and spends none of it frozen.
      //
      // When it is not, nothing is parsed on this path at all. The map still
      // gets built -- by the background prewarm, on the worker, half a second
      // later -- and persisted for next time. The reader is not kept waiting
      // for it.
      const storedAnchor = nextUiState?.anchorBlockIndex
      const needsBlockMap = typeof storedAnchor === 'number' && storedAnchor > 0
      if (needsBlockMap) blockSplit = await requestFullBlockSplit(hydratedText)
    }
    if (!request.isCurrent()) return
    if (inputLagLog.isOn()) {
      traceInputLag('[preview-block-cache] activation', {
        noteId,
        persisted: restored.reason,
        memoryMatches: previewBlockSplitCacheRef.current?.text === hydratedText,
        hasBlocks: blockSplit !== null,
      })
    }
    logStep('block map: restore, or parse when there is none', cacheRestoreStart)

    const fallbackViewport = latestEditViewportRef.current ?? latestViewportRef.current
    const restoreSnapshotStart = performance.now()
    const preloadedSnapshot = buildEditRestoreSnapshotFromUiState({
      noteId,
      text: hydratedText,
      uiState: nextUiState,
      fallbackViewport,
      overrideCursorPos,
      overrideSourceAnchorLine,
      previewBlocks: blockSplit?.blocks ?? [],
    })
    logStep('build edit restore snapshot', restoreSnapshotStart)
    updateEditModeSnapshotCache(preloadedSnapshot)

    const externalStart = performance.now()

    if (isExternalNote(loaded)) {
      // The newest record of what the file held, fetched on its own. This
      // used to load EVERY snapshot of the note, each a full copy of its text,
      // over IPC, just to pick this one row out of them.
      let baselineRow: { content: string; timestamp: string } | null =
        await window.thockdownNotes?.getFromDiskBaseline({ id: loaded.id }) ?? null

      // A note imported by an older build has no from-disk row yet. Establish
      // one from the FILE, not from the hydrated database text: a baseline is
      // a claim about what is on disk, and seeding it from the note's current
      // content would assert the file matches when it may not -- exactly the
      // false "in sync" this rework exists to remove. Reading the file once,
      // on first activation of a legacy note, is the honest migration.
      if (!baselineRow && loaded.externalPath && window.thockdownExternalFiles) {
        const diskSnapshot = await window.thockdownExternalFiles.readFileSnapshot(loaded.externalPath)
        if (diskSnapshot) {
          const diskContent = normalizeInternalText(diskSnapshot.content)
          await window.thockdownNotes?.saveNoteSnapshot({
            id: loaded.id,
            content: diskContent,
            isManual: true,
            isFromDisk: true,
            timestamp: new Date(diskSnapshot.modifiedAtMs).toISOString(),
          })
          baselineRow = {
            content: diskContent,
            timestamp: new Date(diskSnapshot.modifiedAtMs).toISOString(),
          }
          console.warn('[external-note] backfilled from-disk baseline for a legacy external note', {
            noteId: loaded.id, textLength: diskContent.length, modifiedAtMs: diskSnapshot.modifiedAtMs,
          })
        }
      }

      // Only if the file could not be read at all. The note still needs some
      // baseline to compare against, and its own hydrated text at least makes
      // the modified indicator quiet rather than permanently wrong.
      const originalText = baselineRow ? sanitizeDocumentText(baselineRow.content) : hydratedText

      externalNoteOriginalTextByIdRef.current.set(loaded.id, originalText)
    }
    logStep('external note setup', externalStart)
    if (!request.isCurrent()) return

    const stateUpdateStart = performance.now()
    // Binding and showing the text happen in one synchronous step, so no
    // change from another view can fall between them. The text can differ
    // from `hydratedText` only if the note changed during the awaits above;
    // the restore snapshot then lands on a position in the older text, which
    // the restore clamps, rather than the newer text being dropped.
    const shownText = noteDocuments.bind(sectionId, documentLoad, hydratedText, documentListener(documentEventHandlerRef, loaded.id))
    // Deleted while it was loading: what was read is a note that no longer
    // exists, and the slot keeps what it had.
    if (shownText === null) {
      request.abandon()
      endSwitchCover()
      return
    }
    request.complete()
    if (previewBlockSplitCacheRef.current?.text !== shownText) {
      previewBlockSplitCacheRef.current = blockSplit
      previewBlocksCacheRef.current = blockSplit ? { text: hydratedText, blocks: blockSplit.blocks } : null
    }
    // The render pane restores through its own channel, not the edit
    // snapshot -- so an anchored activation has to hand it the same landing
    // line, or preview would still restore to the stored position and have
    // to be scrolled off it afterwards.
    if (typeof overrideSourceAnchorLine === 'number' && Number.isFinite(overrideSourceAnchorLine)) {
      pendingRenderViewSourceAnchorRef.current = {
        sourceAnchorLine: Math.max(0, Math.round(overrideSourceAnchorLine)),
      }
    }
    setIsForcedPreviewNote(isForcedPreview)
    commitEditorText(shownText)
    pendingEditRestoreSnapshotRef.current = preloadedSnapshot
    setActiveNoteId(loaded.id)
    await saveSelectedNoteState(loaded.id)
    logStep('state updates + save selected note', stateUpdateStart)
    logStep('total activateNote', activateStart)
    if (!request.isCurrent()) return
    void window.thockdownSections?.setActiveNote(sectionId, loaded.id)
    // Every note activation (not just tab clicks) records itself as this
    // tab's last-shown chapter -- a chapter records itself against its
    // parent's tab; the base note records a null (viewing the base) against
    // its own tab. A no-op in the DB if `noteId` here isn't actually pinned
    // as a tab in this section (see setNoteTabLastActiveChapter's own doc
    // comment) -- this is the single choke point every activation funnels
    // through, so it's simpler to always call it than to first check whether
    // it's tabbed.
    // chapterParentId is null for a chapter currently detached (Trash, or
    // an Archive fold-out) -- see NoteSummary.detachedChapterParentId's own
    // doc comment -- so it isn't enough on its own to resolve a chapter
    // opened directly from one of those rows back to its real parent.
    const resolvedChapterParentId = loaded.chapterParentId ?? loaded.detachedChapterParentId
    const chapterTabNoteId = loaded.chapterOnly && resolvedChapterParentId ? resolvedChapterParentId : loaded.id
    const chapterNoteIdForTab = loaded.chapterOnly && resolvedChapterParentId ? loaded.id : null
    void window.thockdownTabs?.setLastActiveChapter(sectionId, chapterTabNoteId, chapterNoteIdForTab).then((updatedTabs) => {
      applyPinnedTabsUpdateRef.current(updatedTabs)
    })
    } catch (error) {
      // It could not be read. The slot keeps its note, caret and all, unless
      // the reader has moved on, when the newer request decides.
      if (request.isCurrent()) {
        request.abandon()
        endSwitchCover()
      }
      throw error
    } finally {
      documentLoad?.release()
    }
  }, [
    noteDocuments,
    slotRequests,
    activeNoteId,
    captureCurrentAnchorBlockIndex,
    savePreviewedSnapshotPosition,
    editorSectionMountRest.previewSettleGateRef,
    persistenceReady,
    saveSelectedNoteState,
    sectionId,
    updateEditModeSnapshotCache,
    commitEditorText,
    editModeSnapshotByNoteIdRef,
    externalNoteOriginalTextByIdRef,
    latestEditViewportRef,
    latestViewportRef,
    pendingEditRestoreSnapshotRef,
    pendingRenderViewSourceAnchorRef,
    readCurrentEditUiPayload,
    readEditorText,
    setActiveNoteId,
    setIsForcedPreviewNote,
  ])

  // Unloads this section back to its brand-new-section empty state -- same
  // "no note loaded" state a freshly created section starts in, just applied
  // in place rather than by creating a new slot. Persists the outgoing
  // note's edit-ui state the same way activateNote does when switching notes.
  const clearActiveNote = useCallback(async () => {
    const previousNoteId = activeNoteId
    const request = slotRequests.begin(null)
    if (!previousNoteId) {
      request.complete()
      return
    }

    setIsCaretSuspended(true)
    await flushPendingSaveNow()

    if (persistenceReady) {
      const anchorBlockIndex = await savePreviewedSnapshotPosition() ? null : await captureCurrentAnchorBlockIndex()
      if (anchorBlockIndex !== null) {
        const cursorPos = readCurrentEditUiPayload()?.cursorPos
          ?? editModeSnapshotByNoteIdRef.current.get(previousNoteId)?.fullSelection.end
        await window.thockdownNotes?.saveNoteUiState({
          id: previousNoteId,
          payload: cursorPos === undefined ? { anchorBlockIndex } : { anchorBlockIndex, cursorPos },
        })
      }
    }
    if (!request.isCurrent()) return

    commitEditorText('')
    pendingEditRestoreSnapshotRef.current = null
    setActiveNoteId(null)
    await saveSelectedNoteState(null)
    void window.thockdownSections?.setActiveNote(sectionId, null)
  }, [
    slotRequests,
    activeNoteId,
    captureCurrentAnchorBlockIndex,
    savePreviewedSnapshotPosition,
    flushPendingSaveNow,
    persistenceReady,
    saveSelectedNoteState,
    sectionId,
    editModeSnapshotByNoteIdRef,
    commitEditorText,
    pendingEditRestoreSnapshotRef,
    readCurrentEditUiPayload,
    setActiveNoteId,
  ])

  const activeNoteSummary = useMemo(() => {
    if (!activeNoteId) return null
    return notes.find((note) => note.id === activeNoteId) ?? null
  }, [activeNoteId, notes])

  // See sectionRegistry.ts's SectionHandle doc comment: the note identity
  // menu-facing code (sidebar highlight/reveal, tab bar pill highlighting +
  // pinning) should treat as active. Resolves to the active note's own
  // `chapterParentId` when it's a chapter -- a DB fact now (a chapter
  // belongs to exactly one parent, ever), not navigation state -- otherwise
  // falls back to the note's own identity. Chapters never appear in any menu
  // view themselves regardless. `chapterParentId` is null for a chapter
  // currently detached (Trash, or an Archive fold-out row) -- opening one
  // of those directly (their rows are clickable, same as any note) needs
  // `detachedChapterParentId` instead, or the chapter bar renders as if the
  // chapter were its own parent (see NoteSummary.detachedChapterParentId's
  // own doc comment).
  const menuIdentityNoteId = useMemo(() => {
    const resolvedChapterParentId = activeNoteSummary?.chapterParentId ?? activeNoteSummary?.detachedChapterParentId
    if (activeNoteSummary?.chapterOnly && resolvedChapterParentId) {
      return resolvedChapterParentId
    }
    return activeNoteId
  }, [activeNoteId, activeNoteSummary])

  const menuIdentityNoteSummary = useMemo(() => {
    if (!menuIdentityNoteId) return null
    if (menuIdentityNoteId === activeNoteId) return activeNoteSummary
    return notes.find((note) => note.id === menuIdentityNoteId) ?? null
  }, [menuIdentityNoteId, activeNoteId, activeNoteSummary, notes])

  const {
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
    activeTagsStrip,
    isSuggestedTagsExpanded,
    toggleSuggestedTagsExpanded,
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
  }: UseSectionTabsResult = useSectionTabs({
    sectionId,
    activeNoteId,
    tabIdentityNoteId: menuIdentityNoteId,
    notes,
    persistenceReady,
    activateNote,
    wantsNote: slotRequests.wants,
    clearActiveNote,
    flushPendingSaveNow,
    refreshNotes,
    noteTransitionLockRef,
    scheduleFocusEditorInEditMode,
    updateNoteAssignedId,
    initialChapterBarMode: restoredTabBarMode,
  })

  // The tab bar's own "+" pill (SectionTabBar.tsx): creates a brand-new note
  // and pins it as this section's own rightmost tab, same "attach a note to
  // this section" verb pinNoteAsRightmostTab already gives a note dragged in
  // from the sidebar or a tab dragged in from another section. Deliberately
  // section-scoped (activateNote/pinNoteAsRightmostTab both close over this
  // section's own sectionId) rather than App.tsx's createNote, which always
  // targets whichever section is globally "active" -- this needs to target
  // the section whose own "+" was actually clicked, active or not.
  const handleCreateNoteInSection = useCallback(async () => {
    if (!window.thockdownNotes || !persistenceReady) return
    const initialText = NEW_NOTE_TEMPLATE
    const created = await window.thockdownNotes.createNote({ initialText })
    await refreshNotes(created.id)
    await pinNoteAsRightmostTab(created.id)
    await activateNote(created.id, initialText.length)
  }, [persistenceReady, refreshNotes, pinNoteAsRightmostTab, activateNote])

  useEffect(() => {
    applyPinnedTabsUpdateRef.current = applyTabsUpdate
  }, [applyTabsUpdate])

  const {
    chapters,
    archivedMergedChapterIds,
    refreshChapters,
    handleCreateChapter,
    handleChapterClick,
    handleCloneNoteAsChapter,
    handleExtractSelectionToChapter,
    handleCollapseChapterIntoPrevious,
    onChapterDragStart,
    onChapterDragEnd,
    onChapterDrop,
    editingChapterNoteId,
    chapterIdDraft,
    setChapterIdDraft,
    startEditingChapterId,
    commitChapterIdEdit,
    cancelChapterIdEdit,
  } = useNoteChapters({
    menuIdentityNoteId,
    activeNoteId,
    notes,
    persistenceReady,
    activateNote,
    wantsNote: slotRequests.wants,
    refreshNotes,
    readEditorText,
    isPreviewMode,
    isForcedPreviewNote,
    setIsPreviewMode,
    toggleRenderViewMode,
    editorSelection,
    applyProgrammaticEditorText,
    flushPendingSaveNow,
    noteDocuments,
    onNotePermanentlyDeleted: evictPermanentlyDeletedNoteCaches,
  })

  const {
    splitArmedChapter,
    handleChapterPillPointerDown,
    handleChapterPillPointerUp,
    handleChapterPillMouseLeave,
    handleChapterPillContextMenu,
    handleArchiveChapterClick,
    handleDeleteChapterClick,
  } = useChapterPillActions({
    chapters,
    notes,
    menuIdentityNoteId,
    activeNoteId,
    activateNote,
    wantsNote: slotRequests.wants,
    refreshNotes,
    refreshChapters,
    flushPendingSaveNow,
    persistenceReady,
    noteTransitionLockRef,
    startEditingChapterId,
  })

  useEffect(() => {
    refreshChaptersRef.current = refreshChapters
  }, [refreshChapters])

  // Clicking the chapter bar's parent tab returns to the parent's own
  // content. A no-op if it's already what's showing (matches handleTabClick's
  // own "second click doesn't reload" rule, though there's no reveal-in-menu
  // equivalent to fall back to here).
  const handleParentTabClick = useCallback(() => {
    if (!menuIdentityNoteId || (menuIdentityNoteId === activeNoteId && slotRequests.wants(menuIdentityNoteId))) return
    void activateNote(menuIdentityNoteId)
  }, [menuIdentityNoteId, activeNoteId, activateNote, slotRequests])

  // Fires whenever useMarkdownFormattingToolbar's applyAnchor sets a new
  // anchor -- records which note/chapter it lives in (as `$id`/`chapterId`
  // labels, matching the $noteid§chapterid#anchorid link syntax) so
  // "Insert Link" can prefill a working link to it later, from anywhere.
  // `$noteid` is always the *parent's* label (menuIdentityNoteSummary,
  // already resolved through chapterParentId when viewing a chapter);
  // `chapterId` is only non-empty when the anchor itself was set inside a
  // chapter, not the parent.
  const handleAnchorCreated = useCallback((anchorId: string) => {
    const isChapter = Boolean(activeNoteSummary?.chapterOnly)
    const noteId = (isChapter ? menuIdentityNoteSummary?.assignedId : activeNoteSummary?.assignedId) ?? ''
    const chapterId = isChapter ? (chapters.find((chapter) => chapter.chapterNoteId === activeNoteId)?.chapterId ?? '') : ''
    recordLastAnchor({ noteId, chapterId, anchorId })
  }, [activeNoteSummary, menuIdentityNoteSummary, chapters, activeNoteId, recordLastAnchor])

  useEffect(() => {
    chapterBarModeRef.current = chapterBarMode
  }, [chapterBarMode, chapterBarModeRef])

  /**
   * Which layer this bar falls back to when the user goes back to writing.
   *
   * Normally the chapters: the tag bar is transient chrome, not a sticky
   * preference. But while the note's id is still provisional the polarity
   * flips -- metadata becomes the resting state and the chapters are the
   * temporary excursion. That is the entire "commit to an id" nudge: nothing
   * is blocked, the chapters stay one click away and stay put for as long as
   * the user is actually there, but clicking back into the text returns to
   * the layer still asking for something. Giving the note an id ends it
   * permanently, with no further prompting anywhere.
   */
  const restingChapterBarMode: 'tags' | 'tabs' = useMemo(() => {
    const note = menuIdentityNoteId ? notes.find((entry) => entry.id === menuIdentityNoteId) : undefined
    return isAutoAssignedId(note?.assignedId) ? 'tags' : 'tabs'
  }, [menuIdentityNoteId, notes])

  // The resting mode must survive clicks that pick a different note to tag
  // (sidebar, a *different* section's tab bar) so bulk-assigning a tag across
  // several notes doesn't require re-opening tag mode after every click. Only
  // clicking into an editor's own text -- i.e. actually going back to
  // writing -- returns the bar to rest.
  useEffect(() => {
    if (chapterBarMode === restingChapterBarMode) return
    const handleWindowPress = (event: globalThis.PointerEvent) => {
      const target = event.target
      if (!(target instanceof Node)) return
      if (target instanceof HTMLElement && target.closest('.editor-stage')) {
        setChapterBarMode(restingChapterBarMode)
      }
    }
    window.addEventListener('pointerdown', handleWindowPress)
    return () => window.removeEventListener('pointerdown', handleWindowPress)
  }, [chapterBarMode, restingChapterBarMode, setChapterBarMode])

  /**
   * Opening a note lands on that note's resting layer -- metadata while its id
   * is still provisional, chapters once it has one of its own.
   *
   * Keyed on the note's identity, never on the id VALUE, so committing an id
   * does not flip the bar out from under the user mid-edit: it simply changes
   * where the bar comes to rest from then on.
   */
  const restingModeAppliedForNoteIdRef = useRef<string | null>(null)
  useEffect(() => {
    if (!menuIdentityNoteId) return
    if (restingModeAppliedForNoteIdRef.current === menuIdentityNoteId) return
    restingModeAppliedForNoteIdRef.current = menuIdentityNoteId
    setChapterBarMode(restingChapterBarMode)
  }, [menuIdentityNoteId, restingChapterBarMode, setChapterBarMode])

  const {
    clearTrashButtonHold,
    consumeTrashViewHoldClick,
    leaveTrashViewButton,
    handleTrashViewButtonPointerDown,
    restoreNote,
    handleSaveButtonClick,
    handleCloseButtonClick,
    handleArchiveClick,
    handleTrashClick,
    purgeDeletedNotesPermanently,
  } = useNoteProtectionActions({
    notes,
    activeNoteId,
    setNotes,
    setActiveNoteId,
    commitEditorText,
    activateNote,
    wantsNote: slotRequests.wants,
    flushPendingSaveNow,
    persistenceReady,
    refreshNotes,
    noteTransitionLockRef,
    externalNoteOriginalTextByIdRef,
    noteDocuments,
    onNotePermanentlyDeleted: evictPermanentlyDeletedNoteCaches,
    menuIdentityNoteId,
    refreshChapters,
  })

  // The auto-TOC and auto-Open-Items chapters are materialized views,
  // regenerated from live state rather than typed into -- a snapshot
  // history for either is meaningless, so the whole Time Machine timeline
  // is suppressed while viewing one (see useNoteSnapshotTimeline.ts's
  // isViewingEphemeralAutoChapter doc comment). The manual-save button
  // stays live for these, just rewired below (handleManualSaveOrRefresh) to
  // trigger a regeneration instead of a snapshot.
  //
  // The single source of truth for "is the active note this kind of
  // auto-chapter" -- computed once here, off the same activeNoteSummary
  // every other per-render fact about the active note already goes through,
  // and threaded down as props/options to SectionEditorArea and
  // usePreviewMarkdownRendering instead of each of them re-deriving its own
  // copy via a fresh notes.find(...). A third auto-chapter kind, if one is
  // ever added, only needs updating here.
  const isViewingAutoTocChapter = Boolean(activeNoteSummary?.isAutoToc)
  const isViewingAutoOpenItemsChapter = Boolean(activeNoteSummary?.isAutoOpenItems)
  const isViewingEphemeralAutoChapter = isViewingAutoTocChapter || isViewingAutoOpenItemsChapter
  // Same "single source of truth, computed once off activeNoteSummary"
  // pattern as the two booleans above -- a timeless note is frozen at the
  // database layer (databaseService.ts's assertNotTimeless), so every one
  // of its own structural/content-mutation affordances is disabled the
  // same way an auto-chapter's are, plus the Time Machine timeline (its
  // entire history was cleared the moment it was frozen -- see
  // freezeNoteFamily).
  const isViewingTimelessNote = Boolean(activeNoteSummary?.isTimeless)

  const {
    noteSnapshots,
    timelineCurveConstant,
    setTimelineCurveConstant,
    setTimelineTrackLengthPx,
    isPreviewingSnapshot,
    readDisplayedText,
    displayedTextKey,
    handleNavigateSnapshot,
    handleCreateManualSnapshot,
    handleMergeAdjacentSnapshots,
    handleReturnToPresent,
    handleBranchOpened,
    handleBranchError,
  } = useNoteSnapshotTimeline({
    activeNoteId,
    readEditorText,
    editorTextVersion,
    previewedSnapshotContentRef,
    previewedSnapshot,
    showSnapshot,
    captureEditModeSnapshotFromEditor,
    savePreviewedSnapshotPosition,
    flushPendingSaveNow,
    applyEditRestoreSnapshot,
    editModeSnapshotByNoteIdRef,
    refreshNotes,
    activateNote,
    isViewingEphemeralAutoChapter,
    isViewingTimelessNote,
  })

  const canRewriteImages = !isViewingTimelessNote && !isPreviewingSnapshot && !isViewingEphemeralAutoChapter && !isSealedNoteId(activeNoteId)
  useImagePreviewGestures({ activeNoteId, scrollerRef: previewScrollRef, adapterRef, readEditorText, canEdit: canRewriteImages && isPreviewMode })
  const imageStorage = useImageStorageButton({
    activeNoteId,
    readEditorText,
    editorTextVersion,
    adapterRef,
    canRewrite: canRewriteImages,
    createSnapshot: handleCreateManualSnapshot,
  })

  // Plain render-time mutation, not an effect -- lets
  // handleManualSaveOrRefresh's own async closure below check, once its
  // awaits resolve, whether this section has since switched to a different
  // note, without needing activeNoteId in its own dependency array to stay
  // fresh.
  const activeNoteIdRef = useRef(activeNoteId)
  activeNoteIdRef.current = activeNoteId

  documentEventHandlerRef.current = (noteId, event) => {
    if (event.kind === 'change') {
      editorSectionMountRest.receiveExternalChange(noteId, event.change)
    } else if (event.kind === 'saved') {
      // Another slot's save of this note may have changed its chapter family
      // (the Open Items chapter follows checklists) -- the same reason this
      // section's own saves refresh it.
      void refreshChaptersRef.current()
    } else {
      // The note was deleted (the store has already let go of this view).
      // There is nothing to flush or position: show the empty slot.
      evictPermanentlyDeletedNoteCaches(noteId)
      if (activeNoteIdRef.current !== noteId) return
      commitEditorText('')
      pendingEditRestoreSnapshotRef.current = null
      setActiveNoteIdState(null)
      void saveSelectedNoteState(null)
      void window.thockdownSections?.setActiveNote(sectionId, null)
    }
  }

  // The manual-save button's actual click handler: for a real note, this is
  // just handleCreateManualSnapshot (a Time Machine save point). For the
  // auto-TOC/auto-Open-Items chapters, the button means something different
  // -- there's no snapshot to take, so it instead re-runs that chapter's own
  // regeneration pass against current live state and pushes the refreshed
  // text into the (read-only) editor without a full note-switch. TOC
  // regeneration already happens on every view (EditorSection.tsx's
  // activateNote above); Open Items never does (only incrementally, on a
  // checklist-changing save elsewhere) -- see noteLifecycleService.ts's
  // regenerateAllOpenItems doc comment.
  const handleManualSaveOrRefresh = useCallback(async () => {
    const parentNoteId = activeNoteSummary?.chapterParentId ?? null
    const noteIdAtClick = activeNoteId
    if (!parentNoteId || !window.thockdownChapters || (!isViewingAutoTocChapter && !isViewingAutoOpenItemsChapter)) {
      await handleCreateManualSnapshot()
      return
    }

    if (isViewingAutoTocChapter) {
      await window.thockdownChapters.regenerateAutoTocChapter(parentNoteId)
    } else {
      await window.thockdownChapters.regenerateAllOpenItems(parentNoteId)
    }

    if (!noteIdAtClick || !window.thockdownNotes) return
    // Through the note's document, like any load: every slot showing this
    // chapter takes the regenerated text, not only this one.
    const documentLoad = noteDocuments.beginLoad(noteIdAtClick)
    try {
      const refreshed = await window.thockdownNotes.loadNote({ id: noteIdAtClick })
      // The section may have switched to a different note while the two
      // awaits above were in flight -- only commit the regenerated text if
      // it's still the note actually on screen, otherwise this would
      // silently overwrite whatever the user has since navigated to.
      if (activeNoteIdRef.current !== noteIdAtClick) return
      const shownText = noteDocuments.bind(sectionId, documentLoad, normalizeInternalText(refreshed.text), documentListener(documentEventHandlerRef, noteIdAtClick))
      // Null: deleted meanwhile, and its removal has already cleared the slot.
      if (shownText !== null) commitEditorText(shownText)
    } finally {
      documentLoad.release()
    }
  }, [activeNoteSummary, activeNoteId, isViewingAutoTocChapter, isViewingAutoOpenItemsChapter, handleCreateManualSnapshot, commitEditorText, noteDocuments, sectionId])

  // The repurposed line-numbers/review-flags button's preview-mode
  // behavior (SectionEditorArea.tsx) -- freezes/unfreezes the active
  // note's whole chapter family (databaseService.ts's freezeNoteFamily/
  // unfreezeNoteFamily, via the notes:setTimeless IPC call). Mirrors
  // useSectionTabs.ts's runActiveNoteTagMutation: flush any pending save
  // first (nothing should be in flight against a note about to become
  // read-only), mutate, then refreshNotes + re-activateNote the same note
  // so its freshly-flipped isTimeless (and the forced-preview branch in
  // activateNote above) take effect immediately.
  const onToggleTimeless = useCallback(async () => {
    if (!window.thockdownNotes) return
    if (!persistenceReady) return
    if (!activeNoteId) return
    if (noteTransitionLockRef.current) return

    noteTransitionLockRef.current = true
    try {
      await flushPendingSaveNow()
      await window.thockdownNotes.setNoteTimeless({ id: activeNoteId, value: !isViewingTimelessNote })
      await refreshNotes(activeNoteId)
      if (slotRequests.wants(activeNoteId)) await activateNote(activeNoteId)
    } catch (error) {
      console.error('Failed to toggle timeless state', error)
    } finally {
      noteTransitionLockRef.current = false
    }
  }, [activeNoteId, isViewingTimelessNote, activateNote, flushPendingSaveNow, noteTransitionLockRef, persistenceReady, refreshNotes, slotRequests])

  // Word count is now "establish once, track the delta" (WordCount.ts):
  // countWords is the full O(document length) scan, run only when there's
  // no usable previous count to track forward from (note switch, or the
  // very first computation); trackWordCount reuses that baseline and only
  // rescans the small window actually touched by the edit, regardless of
  // document size. Character count needs none of this -- `text.length` is
  // already O(1). This value only ever feeds a footer word/character count
  // display (SectionEditorArea.tsx), never editor state, selection, or save
  // logic, so the still-present 200ms debounce (now just pacing the display
  // refresh, not hiding an expensive computation) is about not thrashing the
  // footer's re-render during a fast typing burst, not about performance.
  const [activeNoteDocumentStats, setActiveNoteDocumentStats] = useState({ wordCount: 0, characterCount: 0 })
  const documentWordCountBaselineRef = useRef<{ noteId: string | null; text: string; wordCount: number } | null>(null)
  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      const liveText = readEditorText()
      const hasSelection = !editorSelection.isCollapsed && editorSelection.end > editorSelection.start
      const selectionStart = Math.max(0, Math.min(liveText.length, editorSelection.start))
      const selectionEnd = Math.max(selectionStart, Math.min(liveText.length, editorSelection.end))

      if (hasSelection) {
        // Bounded by the selection's own size, not the document's -- no
        // baseline to track against (the selection can jump anywhere), and
        // a full scan of a user-selected range is never the O(document)
        // per-keystroke cost this was built to eliminate.
        const text = liveText.slice(selectionStart, selectionEnd)
        setActiveNoteDocumentStats({ wordCount: countWords(text), characterCount: text.length })
        return
      }

      const baseline = documentWordCountBaselineRef.current
      const wordCount = baseline && baseline.noteId === activeNoteId
        ? trackWordCount(baseline.text, baseline.wordCount, liveText)
        : countWords(liveText)
      documentWordCountBaselineRef.current = { noteId: activeNoteId, text: liveText, wordCount }

      setActiveNoteDocumentStats({ wordCount, characterCount: liveText.length })
    }, 200)
    return () => window.clearTimeout(timeoutId)
    // editorTextVersion is not read: it is what schedules a recount.
  }, [activeNoteId, readEditorText, editorTextVersion, editorSelection.end, editorSelection.isCollapsed, editorSelection.start])

  /**
   * Whether find is actually being looked at.
   *
   * The same condition decided whether search HIGHLIGHTS were drawn, while
   * the search itself ran regardless -- so a query left in the box kept
   * working forever: every note switch, in any sidebar view, re-ran a
   * whole-document find against the newly opened note. Visibly, once the
   * cogwheel existed to report it. The only way to stop it was to clear the
   * box by hand, which is not a thing a reader should have to know.
   *
   * A search nobody is looking at is not a search. One predicate now decides
   * both, because they were never two questions.
   */
  const isFindActive = isSidebarVisible && sidebarMode === 'find'

  const {
    documentFindQuery,
    setDocumentFindQuery,
    documentReplaceQuery,
    setDocumentReplaceQuery,
    isDocumentReplaceMode,
    setIsDocumentReplaceMode,
    isDocumentFindCaseSensitive,
    setIsDocumentFindCaseSensitive,
    isDocumentFindWholeWord,
    setIsDocumentFindWholeWord,
    findMatching,
    preserveCase,
    documentFindDirective,
    documentFindHits,
    isDocumentFindTruncated,
    isDocumentFindSearching,
  } = useDocumentFind({
    sectionId,
    isFindActive,
    readSourceText: readEditorText,
    sourceTextVersion: editorTextVersion,
    initialCaseSensitive: restoredDocumentFindCaseSensitive,
    initialWholeWord: restoredDocumentFindWholeWord,
    isPreviewMode,
  })

  useEffect(() => {
    onDocumentFindOptionsChange({ caseSensitive: isDocumentFindCaseSensitive, wholeWord: isDocumentFindWholeWord })
  }, [isDocumentFindCaseSensitive, isDocumentFindWholeWord, onDocumentFindOptionsChange])

  // Mirrors SectionEditorArea.tsx's own editorReadOnly expression (its
  // negation) -- see usePreviewMarkdownRendering's isActiveNoteEditable doc
  // comment for why the preview pane's own checkbox-click mechanism needs
  // the same gate the real editor's read-only state already uses.
  const isActiveNoteEditable = !isPreviewingSnapshot && !isViewingEphemeralAutoChapter && !isViewingTimelessNote

  // Stable identity (reads the gate through its ref at call time), so
  // handing it to the preview hook can never itself be the reason that hook
  // re-runs -- see previewSettleGate.ts.
  const notifyPreviewSettleGateOfCommit = useCallback(() => {
    editorSectionMountRest.previewSettleGateRef.current?.notifyCommit()
  }, [editorSectionMountRest.previewSettleGateRef])

  /** Same stable-identity reasoning as the commit bridge above. */
  const isPreviewSettleHolding = useCallback(() => (
    editorSectionMountRest.previewSettleGateRef.current?.isHolding() ?? false
  ), [editorSectionMountRest.previewSettleGateRef])

  // Published by usePreviewMarkdownRendering (which owns the block list and
  // the virtualizer) and consumed by useCanonicalScroller (which owns the
  // thumb): the preview's position in character space. See
  // previewCharPosition.ts for why the thumb is not a pixel quantity.
  const previewDocumentPositionRef = useRef<PreviewDocumentPositionApi | null>(null)
  // The non-scrolling pane box the long-journey bridge draws into --
  // see useCanonicalScroller's own note on why it is not the scroller.
  const previewBridgeHostRef = useRef<HTMLDivElement | null>(null)

  const { previewMarkdownElement, previewBlockCount, readWordsBelowView } = usePreviewMarkdownRendering({
    notes,
    noteDocuments,
    activeNoteId,
    readEditorText,
    readNoteContent,
    activateNote,
    previewScrollRef,
    isPreviewMode,
    adapterRef,
    documentFindDirective,
    findMatching,
    isSearchHighlightActive: isFindActive,
    readDisplayedText,
    displayedTextKey,
    previewScrollToSourceLineRef: editorSectionMountRest.previewScrollToSourceLineRef,
    previewDocumentPositionRef,
    previewBlockSplitCacheRef,
    isViewingAutoOpenItemsChapter,
    isActiveNoteEditable,
    applyProgrammaticEditorText,
    noteSizeThresholdBlocks,
    forceCharacterScrollbarThumb,
    onPreviewCommitted: notifyPreviewSettleGateOfCommit,
    isPreviewSettleHolding,
  })

  /**
   * WHAT THIS SLOT IS SHOWING -- derived, every render, from the record plus
   * this slot's own active note (src/shared/slotOverlay.ts). The single
   * answer every consumer below reads, and the reason this component no
   * longer carries a pair of "have I seen it yet" latches that watched the
   * note and told App to retract a flag.
   *
   * The guide is matched against its whole FAMILY rather than one note id,
   * so clicking through its chapters keeps the guide open: a chapter of the
   * guide is still the guide, and the bar must not flip back to the
   * collection underneath halfway through reading.
   */
  const occupancy = useMemo(
    () => occupancyOf(sectionId, activeNoteId, slotOverlay),
    [sectionId, activeNoteId, slotOverlay],
  )
  const isShowingGuide = occupancy.kind === 'guide'
  const isShowingUndockedNote = occupancy.kind === 'undocked'
  const shownImageId = occupancy.kind === 'image' ? occupancy.imageId : null

  const {
    textureLayerRef: previewTextureRef,
    scrollbarTrackRef: previewScrollbarTrackRef,
    scrollbarThumbRef: previewScrollbarThumbRef,
    isThumbActive: isPreviewScrollThumbActive,
    isDraggingThumb: isDraggingPreviewScrollThumb,
    syncScrollbar: syncPreviewCustomScrollbar,
    handleTrackPointerDown: handlePreviewTrackPointerDown,
    handleTrackContextMenu: handlePreviewTrackContextMenu,
    handleThumbPointerDown: handlePreviewThumbPointerDown,
    handleScroll: handlePreviewScroll,
    travelToRatio: travelPreviewToRatio,
  } = useCanonicalScroller({
    isEnabled: isPreviewMode,
    isScrollInteractionBlocked: editorSectionMountRest.isPreviewScrollInteractionBlocked,
    scrollerRef: previewScrollRef,
    ownsKeyboard: sectionId === activeSectionId && !shownImageId,
    layoutKey: `${activeNoteId}|${editorTextVersion}|${viewStyle}|${viewFontSize}|${viewSpacing}|${viewLetterSpacingEm}`,
    documentPositionRef: previewDocumentPositionRef,
    bridgeHostRef: previewBridgeHostRef,
    readBridgeText: readEditorText,
  })

  // Hands the settle gate the render view's scrollbar. It is not inside the
  // pane the gate hides -- it lives in its own <aside> (SectionEditorArea) --
  // so without this it stayed visible through the hold and settled in full
  // view once the measurement survey committed, which is the same defect the
  // gate exists to remove, just in the half of the window it could not reach.
  useEffect(() => {
    const scrollbarRef = editorSectionMountRest.previewSettleScrollbarRef
    scrollbarRef.current = {
      getThumb: () => previewScrollbarThumbRef.current,
      sync: syncPreviewCustomScrollbar,
    }
    return () => {
      scrollbarRef.current = null
    }
  }, [editorSectionMountRest.previewSettleScrollbarRef, previewScrollbarThumbRef, syncPreviewCustomScrollbar])

  const {
    visibleDocumentFindHitRange,
    markedFindHitPosition,
    jumpToDocumentFindHitAt,
    handleJumpToDocumentFindHit,
    replaceDocumentFindHit,
    replaceAllDocumentFindHits,
    replaceSelectedDocumentFindHit,
    stepDocumentFindHit,
  } = useDocumentFindNavigation({
    previewBlockCount,
    previewScrollRef,
    previewScrollToSourceLineRef: editorSectionMountRest.previewScrollToSourceLineRef,
    previewDocumentPositionRef,
    travelPreviewToRatio,
    documentFindDirective,
    documentFindHits,
    findMatching,
    preserveCase,
    readEditorText,
    syncPreviewCustomScrollbar,
    isPreviewMode,
    adapterRef,
    documentFindQuery,
    documentReplaceQuery,
    isDocumentReplaceMode,
    applyProgrammaticEditorText,
    focusEditorInEditMode: editorSectionMountRest.focusEditorInEditMode,
  })

  // The heading levels the app writes this note's table of contents at. An
  // external note's structure isn't this app's to assume, and the auto-TOC and
  // Open Items chapters are generated output nobody edits.
  const tableOfContentsLevels = useMemo(() => {
    if (!activeNoteSummary || activeNoteSummary.isAutoToc || activeNoteSummary.isAutoOpenItems || isExternalNote(activeNoteSummary)) {
      return tableOfContentsLevelsOf(null)
    }
    return tableOfContentsLevelsOf(activeNoteSummary.chapterOnly ? CHAPTER_HEADLINE_LEVEL_RULE : NOTE_HEADLINE_LEVEL_RULE)
  }, [activeNoteSummary])

  const {
    activeDecorationFormats,
    activeHeadingLevel,
    isChecklistActive,
    isBulletedListActive,
    isNumberedListActive,
    isBlockquoteActive,
    isCodeBlockActive,
    isInlineCodeActive,
    isTableOfContentsActive,
    isTableActive,
    applyTextDecoration,
    applyHeading,
    toggleCurrentLineHeading,
    toggleBulletedList,
    toggleNumberedList,
    toggleChecklistList,
    toggleBlockquote,
    applyLink,
    insertImagePlaceholder,
    applyAnchor,
    applyInlineCode,
    applyCodeBlock,
    insertHorizontalRule,
    applyTable,
    toggleTableOfContents,
  } = useMarkdownFormattingToolbar({
    activeNoteId,
    readEditorText,
    editorTextVersion,
    editorSelection,
    markdownInlineCacheRef,
    markdownEditRef,
    latestEditorSelectionRef,
    applyProgrammaticEditorText,
    buildTextDecorationTransformRef,
    buildToggleCurrentLineHeadingTransformRef,
    buildToggleBulletedListTransformRef,
    buildToggleNumberedListTransformRef,
    getLinkTargetPrefill,
    onAnchorCreated: handleAnchorCreated,
    tableOfContentsLevels,
  })


  /**
   * What the slot's render-mode control means right now -- non-null when
   * this slot is showing something a view toggle makes no sense for, and
   * therefore shows an EXIT instead.
   *
   * One answer, read by both the button and the Escape key, because Escape
   * IS that button: teaching each of them separately about the guide and
   * about modes is the shape that drifts apart.
   *
   * A mode exits by LOWERING THE RING rather than by a route of its own. A
   * mode and its ring are one unit (escapeMenuContract.ts) and lowering it
   * already ends the mode through `onDismiss`, so a second path to the same
   * place would be a second thing to keep correct.
   */
  const { isSpeedReading, isReadingEditView, toggleSpeedReading } = useSpeedReading({
    isPreviewMode,
    isSectionActive: sectionId === activeSectionId,
    isNoteCovered: Boolean(escapeMenu?.activeMode) || (isEscapeHoldPanelOpen && sectionId === activeSectionId) || isVisualizerMode,
    activeNoteId,
    readDisplayedText,
    latestEditorSelectionRef,
    adapterRef,
    previewScrollRef,
    readWordsBelowView,
  })

  const exitSlotOverlay = useMemo<(() => void) | null>(() => {
    if (escapeMenu?.activeMode) return onEscapeHoldPanelClose
    if (isShowingGuide || shownImageId) return onCloseSlotOverlay
    return null
  }, [escapeMenu?.activeMode, onEscapeHoldPanelClose, isShowingGuide, shownImageId, onCloseSlotOverlay])

  // The slot's close button: whatever the slot shows, it closes that. An
  // overlay leaves the way Escape does; an undocked note is set aside (kept,
  // never discarded); a note leaves the collection for its right-most
  // remaining tab. Kept apart from exitSlotOverlay because Escape in a note
  // switches modes and must not start closing it.
  const closeSlotResource = useMemo<(() => void) | null>(() => {
    if (exitSlotOverlay) return exitSlotOverlay
    if (isShowingUndockedNote) return onSetAsideUndockedNote
    if (menuIdentityNoteId) return () => void closeActiveTab()
    return null
  }, [exitSlotOverlay, isShowingUndockedNote, onSetAsideUndockedNote, menuIdentityNoteId, closeActiveTab])

  const currentSectionHandle: SectionHandle = {
    ...editorSectionMountRest,
    // Destructured out of editorSectionMountRest above (activateNote writes
    // it), so the spread no longer carries it -- put it back by hand.
    pendingRenderViewSourceAnchorRef,
    // Same: destructured out above to hand to the editor (its ready signal
    // and its starting selection), so the spread no longer carries them.
    handleEditorSurfaceReady,
    readEstablishedSelection,
    queueSave,
    flushPendingSaveNow,
    cancelPendingSave,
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
    activeTagsStrip,
    isSuggestedTagsExpanded,
    toggleSuggestedTagsExpanded,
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
    chapters,
    archivedMergedChapterIds,
    refreshChapters,
    handleCreateChapter,
    handleChapterClick,
    handleCloneNoteAsChapter,
    handleExtractSelectionToChapter,
    handleCollapseChapterIntoPrevious,
    onChapterDragStart,
    onChapterDragEnd,
    onChapterDrop,
    editingChapterNoteId,
    chapterIdDraft,
    setChapterIdDraft,
    startEditingChapterId,
    commitChapterIdEdit,
    cancelChapterIdEdit,
    adapterRef,
    previewScrollRef,
    editModeSnapshotByNoteIdRef,
    pendingEditRestoreSnapshotRef,
    latestViewportRef,
    latestEditViewportRef,
    previewBlockSplitCacheRef,
    previewBlocksCacheRef,
    readCurrentEditUiPayload,
    updateEditModeSnapshotCache,
    captureEditModeSnapshotFromEditor,
    captureCurrentAnchorBlockIndex,
    savePreviewedSnapshotPosition,
    scheduleFocusEditorInEditMode,
    applyEditRestoreSnapshot,
    bindings,
    toggleRenderViewMode,
    exitSlotOverlay,
    toggleSpeedReading,
    applyProgrammaticEditorText,
    sectionId,
    activeNoteId,
    setActiveNoteId,
    readEditorText,
    editorTextVersion,
    activeNoteSummary,
    menuIdentityNoteId,
    menuIdentityNoteSummary,
    editorSelection,
    previewedSnapshotId,
    isPreviewMode,
    setIsPreviewMode,
    isForcedPreviewNote,
    activateNote,
    wantsNote: slotRequests.wants,
    clearActiveNote,
    activeDecorationFormats,
    activeHeadingLevel,
    isChecklistActive,
    isBulletedListActive,
    isNumberedListActive,
    isBlockquoteActive,
    isCodeBlockActive,
    isInlineCodeActive,
    isTableOfContentsActive,
    isTableActive,
    applyTextDecoration,
    applyHeading,
    toggleCurrentLineHeading,
    toggleBulletedList,
    toggleNumberedList,
    toggleChecklistList,
    toggleBlockquote,
    applyLink,
    insertImagePlaceholder,
    applyAnchor,
    applyInlineCode,
    applyCodeBlock,
    insertHorizontalRule,
    applyTable,
    toggleTableOfContents,
    clearTrashButtonHold,
    consumeTrashViewHoldClick,
    leaveTrashViewButton,
    handleTrashViewButtonPointerDown,
    restoreNote,
    handleSaveButtonClick,
    handleCloseButtonClick,
    handleArchiveClick,
    handleTrashClick,
    purgeDeletedNotesPermanently,
    documentFindQuery,
    setDocumentFindQuery,
    documentReplaceQuery,
    setDocumentReplaceQuery,
    isDocumentReplaceMode,
    setIsDocumentReplaceMode,
    isDocumentFindCaseSensitive,
    setIsDocumentFindCaseSensitive,
    isDocumentFindWholeWord,
    setIsDocumentFindWholeWord,
    findMatching,
    preserveCase,
    documentFindDirective,
    documentFindHits,
    isDocumentFindTruncated,
    isDocumentFindSearching,
    visibleDocumentFindHitRange,
    markedFindHitPosition,
    jumpToDocumentFindHitAt,
    handleJumpToDocumentFindHit,
    replaceDocumentFindHit,
    replaceAllDocumentFindHits,
    replaceSelectedDocumentFindHit,
    stepDocumentFindHit,
  }

  // Section-wide drop target: a tab dragged in from another section, or a
  // note dragged from the sidebar, lands anywhere on this section (not just
  // its tab bar) and becomes its new rightmost tab.
  //
  // Runs in the *capture* phase (top-down, before the event reaches
  // whatever's actually under the pointer) rather than the usual bubble
  // phase. The editor content is a contentEditable region (CodeMirror
  // internally, or the render-mode preview), and contentEditable elements
  // get their own native/library drag-and-drop handling for text -- which,
  // for a payload type it doesn't recognize, may swallow the drop outright
  // before it can bubble back up here. Capturing lets us claim the event on
  // the way down, before any of that runs. (dragover acceptance/cursor is
  // handled separately, globally, in App.tsx -- purely cosmetic and not
  // tied to any one section.)
  //
  // An in-bar reorder (same sectionId as the drag's source) needs to reach
  // the more specific, index-aware pill/container bubble handlers in
  // useSectionTabs instead, so this only claims (and stops) drops that are
  // actually headed somewhere else -- a different section's tab, or a
  // sidebar note.
  const handleSectionDropCapture = useCallback((event: DragEvent<HTMLDivElement>) => {
    const raw = event.dataTransfer.getData(NOTE_DRAG_MIME_TYPE)
    if (!raw) return
    const payload = parseNoteDragPayload(raw)
    if (!payload) return

    // A drop landing on the chapter bar always means "clone this note's
    // content into a new chapter of whichever note it's showing chapters
    // of" -- regardless of where the drag started (sidebar or a tab, even
    // one of this section's own), since that's a structurally different
    // drop target than "open/pin this as a tab." Claimed before the
    // same-section check below, which exists only to let an in-bar *tab*
    // reorder drag fall through to useSectionTabs's own handlers --
    // irrelevant here. Dropping directly on an existing chapter pill inserts
    // the new chapter right in front of it instead of appending it last.
    // (The "+" add-chapter button used to be part of this drop target too,
    // but it now lives in the global toolbar, outside this section's DOM
    // subtree, so it can no longer receive these drops.)
    const dropTarget = event.target
    if (dropTarget instanceof Element && dropTarget.closest('.chapter-bar-display')) {
      event.preventDefault()
      event.stopPropagation()
      // A timeless family can't gain a new chapter (databaseService.ts's
      // assertNotTimeless would reject it anyway) -- claim and swallow the
      // drop rather than letting it fall through to a failed IPC call.
      if (isViewingTimelessNote) return
      const targetPill = dropTarget.closest<HTMLElement>('.chapter-pill[data-chapter-note-id]')
      void handleCloneNoteAsChapter(payload.noteId, targetPill?.dataset.chapterNoteId)
      return
    }

    if (payload.sourceSectionId === sectionId) return

    event.preventDefault()
    event.stopPropagation()

    // A sidebar-origin drop also loads the note into this section's editor
    // -- unlike a tab dragged in from another section, there's no tab to
    // switch away from, so nothing else should happen there. If it's
    // already pinned here, this is just a shortcut to switch to it, not a
    // request to re-pin/reorder it.
    if (payload.sourceSectionId === null) {
      if (pinnedTabs.some((tab) => tab.noteId === payload.noteId)) {
        void activateNote(payload.noteId)
      } else {
        void pinNoteAsRightmostTab(payload.noteId).then(() => activateNote(payload.noteId))
      }
      return
    }

    void pinNoteAsRightmostTab(payload.noteId)
    unpinNoteFromSection(payload.sourceSectionId, payload.noteId)
  }, [activateNote, pinNoteAsRightmostTab, pinnedTabs, sectionId, unpinNoteFromSection, handleCloneNoteAsChapter, isViewingTimelessNote])

  // Plain assignment (not an effect) -- safe, it's just a ref mutation. Powers
  // imperative, non-reactive registry lookups (getActiveSectionHandle()).
  registerSectionHandle(sectionId, currentSectionHandle)

  // Reactive counterpart: tells App.tsx (the parent) about this section's
  // latest state via an effect, since a child's own state changes don't
  // automatically re-render its parent (or the parent's other children,
  // like the global EditorToolbar). See App.tsx's reportSectionHandle for
  // the shallow-equality guard that keeps this from looping.
  useEffect(() => {
    reportSectionHandle(sectionId, currentSectionHandle)
  })

  // The identity button only shows/does anything in tab-bar mode now: it's
  // the section id, left-click opens the section-picker (this slot's swap
  // targets, rendered into the tab bar's own pill area), right-click renames
  // this section. It doesn't render at all in tag-bar mode (SectionTabBar.tsx
  // hides it there) -- editing a note's own id moved to right-clicking its
  // tab pill directly, and the suggested-tags-expand toggle moved to
  // right-clicking the tag input.
  /**
   * True while this slot is showing a note that belongs to no section yet.
   * The bar goes blank for it -- no identity, no tabs, no prompt -- and the
   * ordinary section picker becomes the way to file it.
   */

  // Reported rather than inferred by the parent, because this is the only
  // place that knows this slot's active note as it changes. The note being
  // displaced goes with it: see reportSlotOccupancy's doc comment.
  const lastReportedNoteIdRef = useRef<string | null>(null)
  useEffect(() => {
    const switched = lastReportedNoteIdRef.current !== activeNoteId
    const displacedNoteId = lastReportedNoteIdRef.current
    lastReportedNoteIdRef.current = activeNoteId
    reportSlotOccupancy(sectionId, occupancy, switched ? { arrivedNoteId: activeNoteId, displacedNoteId } : null)
  }, [reportSlotOccupancy, sectionId, occupancy, activeNoteId])

  /** Files the undocked note into the section this slot already holds. */
  const handleDockUndockedNoteHere = useCallback(async () => {
    if (!activeNoteId) return
    closeSectionPicker()
    onDockUndockedNote()
    await pinNoteAsRightmostTab(activeNoteId)
  }, [activeNoteId, closeSectionPicker, onDockUndockedNote, pinNoteAsRightmostTab])

  const handleIdentityClick = useCallback(() => {
    // The guide belongs to no collection and cannot be filed into one, so
    // there is nothing for the picker to offer: the button is a label here,
    // not a control.
    if (isShowingGuide) return
    if (isSectionPickerOpen) {
      closeSectionPicker()
    } else {
      void openSectionPicker()
    }
  }, [isShowingGuide, isSectionPickerOpen, closeSectionPicker, openSectionPicker])

  const handleIdentityContextMenu = useCallback((event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault()
    // Same gesture, two verbs, decided by state: an undocked note is set
    // aside (the note is not this slot's to rename), otherwise the section
    // itself is renamed.
    //
    // Closing the GUIDE used to be a third verb here, and is not any more:
    // the guide now has a visible exit where the render-mode toggle sits,
    // and a hidden gesture duplicating a visible control is exactly what
    // docs/user-workflow-design.md forbids.
    if (isShowingUndockedNote) {
      onSetAsideUndockedNote()
      return
    }
    startRenamingSection()
  }, [isShowingUndockedNote, onSetAsideUndockedNote, startRenamingSection])


  const handleSectionPickerCandidateClick = useCallback((candidateId: string) => {
    if (deletionPrimedSectionId === candidateId) {
      closeSectionPicker()
      onDeleteSection(candidateId)
      return
    }
    closeSectionPicker()
    // Picking a section for an undocked note FILES it there, rather than
    // swapping that section in over the top of it and losing what the reader
    // was writing.
    if (isShowingUndockedNote) {
      onDockUndockedNoteIntoSection(candidateId)
      return
    }
    onSwapSection(candidateId)
  }, [deletionPrimedSectionId, closeSectionPicker, onDeleteSection, onSwapSection, isShowingUndockedNote, onDockUndockedNoteIntoSection])

  const handleSectionPickerClearClick = useCallback(() => {
    closeSectionPicker()
    // For an undocked note the picker's create button means "make a section
    // for this note": clearing the slot produces a fresh blank section, and
    // pinning lands the note in it.
    // For an undocked note this means "make a section for it": App's clear
    // path produces the fresh section and pins the note into it (the pinning
    // has to happen there, since only that path knows the new section's id).
    // The undocked FLAG is dropped here, at the gesture, rather than inside
    // that async path -- the slot is torn down and rebuilt around a new
    // section id partway through, and a state update landing across that
    // boundary left the rebuilt bar still rendering as undocked.
    if (isShowingUndockedNote) onDockUndockedNote()
    onClearSection()
  }, [closeSectionPicker, onClearSection, isShowingUndockedNote, onDockUndockedNote])

  // One bundle, two consumers: the tab bar and the tag bar (which now lives
  // on the chapter bar -- see ChapterBar's `tagBar` prop).
  const sectionTabsBundle: UseSectionTabsResult = {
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
          activeTagsStrip,
          isSuggestedTagsExpanded,
          toggleSuggestedTagsExpanded,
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

  return (
    <div
      className={`editor-section-column${sectionId === activeSectionId ? ' is-active' : ''}`}
      data-section-id={sectionId}
      // The slot itself holds the keyboard when it has no note to put a caret
      // in (App.tsx's returnKeyboardToActiveSurface). -1: reachable by focus(),
      // never a Tab stop.
      tabIndex={-1}
      onDropCapture={handleSectionDropCapture}
      onFocusCapture={() => markSectionActive(sectionId)}
      onPointerDownCapture={() => markSectionActive(sectionId)}
      onKeyDownCapture={() => markSectionActive(sectionId)}
    >
      <SectionTabBar
        modeStatus={escapeMenu?.activeMode?.status ?? null}
        tabbarGridRef={tabbarGridRef}
        tabs={sectionTabsBundle}
        isShowingUndockedNote={isShowingUndockedNote}
        isShowingGuide={isShowingGuide}
        shownImageId={shownImageId}
        onDockUndockedNoteHere={() => void handleDockUndockedNoteHere()}
        isSidebarVisible={isSidebarVisible}
        toggleSidebarVisible={toggleSidebarVisible}
        persistenceReady={persistenceReady}
        activeNoteId={activeNoteId}
        tabIdentityNoteId={menuIdentityNoteId}
        notes={notes}
        isLeftmostSlot={isLeftmostSlot}
        canCreateSlot={canCreateSlot}
        isPreviewMode={isPreviewMode}
        isForcedPreviewNote={isForcedPreviewNote}
        onToggleRenderViewMode={toggleRenderViewMode}
        isSpeedReading={isSpeedReading}
        onToggleSpeedReading={toggleSpeedReading}
        onCreateSlot={onCreateSlot}
        onCloseSlot={onCloseSlot}
        onCloseSlotLeft={onCloseSlotLeft}
        onCreateNote={handleCreateNoteInSection}
        sectionName={sectionName}
        isEditingSectionName={isEditingSectionName}
        sectionNameDraft={sectionNameDraft}
        setSectionNameDraft={setSectionNameDraft}
        onCommitSectionRename={commitSectionRename}
        onCancelSectionRename={cancelSectionRename}
        onIdentityClick={handleIdentityClick}
        onIdentityContextMenu={handleIdentityContextMenu}
        exitSlotOverlay={exitSlotOverlay}
        closeSlotResource={closeSlotResource}
        isSectionPickerOpen={isSectionPickerOpen}
        swapCandidates={swapCandidates}
        onSectionPickerCandidateClick={handleSectionPickerCandidateClick}
        deletionPrimedSectionId={deletionPrimedSectionId}
        onSectionPickerCandidateContextMenu={handleSectionPickerCandidateContextMenu}
        onSectionPickerCandidateMouseLeave={handleSectionPickerCandidateMouseLeave}
        onSectionPickerClearClick={handleSectionPickerClearClick}
      />

      <SectionEditorArea
        sectionId={sectionId}
        isSectionActive={sectionId === activeSectionId}
        isPreviewMode={isPreviewMode}
        sectionContainerRef={sectionContainerRef}
        previewedSnapshotId={previewedSnapshotId}
        bindings={bindings}
        adapterRef={adapterRef}
        onEditorSurfaceReady={handleEditorSurfaceReady}
        readEstablishedSelection={readEstablishedSelection}
        activeNoteId={activeNoteId}
        readDisplayedText={readDisplayedText}
        displayedTextKey={displayedTextKey}
        scrollbarHostEl={scrollbarHostEl}
        setScrollbarHostEl={setScrollbarHostEl}
        editorFontFamily={editorFontFamily}
        visualizerFont={visualizerFont}
        editorRuntimeMetrics={editorRuntimeMetrics}
        editorFontLoadVersion={editorFontLoadVersion}
        isPreviewingSnapshot={isPreviewingSnapshot}
        isCaretSuspended={isCaretSuspended}
        isEscapeHoldPanelOpen={isEscapeHoldPanelOpen}
        isReadingEditView={isReadingEditView}
        isSpeedReading={isSpeedReading}
        onToggleSpeedReading={toggleSpeedReading}
        onEscapeHoldPanelClose={onEscapeHoldPanelClose}
        onEscapeHoldCreateNote={onEscapeHoldCreateNote}
        onEscapeHoldCreateChapter={onEscapeHoldCreateChapter}
        onEscapeHoldExportPdf={onEscapeHoldExportPdf}
        onEscapeHoldExportMd={onEscapeHoldExportMd}
        onEscapeHoldOpenHelp={onEscapeHoldOpenHelp}
        escapeMenu={escapeMenu}
        shownImageId={shownImageId}
        isExportingPdf={isExportingPdf}
        isExportingMd={isExportingMd}
        borderRadiusRegularPx={borderRadiusRegularPx}
        spacingRegularPx={spacingRegularPx}
        spellCheckEnabled={spellCheckEnabled}
        tableOfContentsLevels={tableOfContentsLevels}
        previewTextureRef={previewTextureRef}
        previewBridgeHostRef={previewBridgeHostRef}
        previewScrollRef={previewScrollRef}
        handlePreviewScroll={handlePreviewScroll}
        viewStyle={viewStyle}
        viewFontSize={viewFontSize}
        viewSpacing={viewSpacing}
        viewLetterSpacingEm={viewLetterSpacingEm}
        highlightSearchColor={highlightSearchColor}
        caretSizeDeviationPx={caretSizeDeviationPx}
        showLineNumbers={showLineNumbers}
        showReviewFlags={showReviewFlags}
        emptySceneStep={emptySceneStep}
        onEmptySceneStep={onEmptySceneStep}
        isImmersiveMode={isImmersiveMode}
        isVisualizerMode={isVisualizerMode}
        onExitVisualizer={onExitVisualizer}
        onToggleReviewGutter={onToggleReviewGutter}
        onToggleReviewFlags={onToggleReviewFlags}
        isViewingAutoTocChapter={isViewingAutoTocChapter}
        isViewingAutoOpenItemsChapter={isViewingAutoOpenItemsChapter}
        isTagBarMode={chapterBarMode === 'tags'}
        toggleTagBarMode={toggleChapterBarMode}
        tagBar={(
          <TagBar
            tabs={sectionTabsBundle}
            persistenceReady={persistenceReady}
            activeNoteId={activeNoteId}
            identityNoteId={menuIdentityNoteId}
            notes={notes}
            updateNoteAssignedId={updateNoteAssignedId}
          />
        )}
        isViewingTimelessNote={isViewingTimelessNote}
        onToggleTimeless={onToggleTimeless}
        previewMarkdownElement={previewMarkdownElement}
        previewScrollbarTrackRef={previewScrollbarTrackRef}
        handlePreviewTrackPointerDown={handlePreviewTrackPointerDown}
        handlePreviewTrackContextMenu={handlePreviewTrackContextMenu}
        previewScrollbarThumbRef={previewScrollbarThumbRef}
        isDraggingPreviewScrollThumb={isDraggingPreviewScrollThumb}
        isPreviewScrollThumbActive={isPreviewScrollThumbActive}
        handlePreviewThumbPointerDown={handlePreviewThumbPointerDown}
        activeNoteDocumentStats={activeNoteDocumentStats}
        noteSnapshots={noteSnapshots}
        handleNavigateSnapshot={handleNavigateSnapshot}
        handleBranchOpened={handleBranchOpened}
        handleBranchError={handleBranchError}
        timelineCurveConstant={timelineCurveConstant}
        setTimelineCurveConstant={setTimelineCurveConstant}
        setTimelineTrackLengthPx={setTimelineTrackLengthPx}
        handleCreateManualSnapshot={handleManualSaveOrRefresh}
        imageStorage={imageStorage}
        handleReturnToPresent={handleReturnToPresent}
        handleMergeAdjacentSnapshots={handleMergeAdjacentSnapshots}
        notes={notes}
        menuIdentityNoteId={menuIdentityNoteId}
        chapters={chapters}
        archivedMergedChapterIds={archivedMergedChapterIds}
        onParentTabClick={handleParentTabClick}
        onCreateChapter={handleCreateChapter}
        onChapterClick={handleChapterClick}
        onChapterDragStart={onChapterDragStart}
        onChapterDragEnd={onChapterDragEnd}
        onChapterDrop={onChapterDrop}
        editingChapterNoteId={editingChapterNoteId}
        chapterIdDraft={chapterIdDraft}
        setChapterIdDraft={setChapterIdDraft}
        onCommitChapterIdEdit={commitChapterIdEdit}
        onCancelChapterIdEdit={cancelChapterIdEdit}
        onCollapseChapterIntoPrevious={handleCollapseChapterIntoPrevious}
        onExtractSelectionToChapter={handleExtractSelectionToChapter}
        splitArmedChapter={splitArmedChapter}
        onChapterPillPointerDown={handleChapterPillPointerDown}
        onChapterPillPointerUp={handleChapterPillPointerUp}
        onChapterPillMouseLeave={handleChapterPillMouseLeave}
        onChapterPillContextMenu={handleChapterPillContextMenu}
        onArchiveChapterClick={handleArchiveChapterClick}
        onDeleteChapterClick={handleDeleteChapterClick}
      />
    </div>
  )
}
