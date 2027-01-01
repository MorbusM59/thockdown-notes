import type { Dispatch, MutableRefObject, SetStateAction } from 'react'
import type { NoteSummary } from '@thockdown/notes/store/noteLifecycle'
import type { DisplayedNoteSelection } from './useDisplayedNoteSelection'
import type { UseMarkdownFormattingToolbarResult } from './useMarkdownFormattingToolbar'
import type { UseNoteProtectionActionsResult } from './useNoteProtectionActions'
import type { UseDocumentFindResult } from '../find/useDocumentFind'
import type { UseDocumentFindNavigationResult } from './useDocumentFindNavigation'
import type { UseEditorSectionMountResult } from './useEditorSectionMount'
import type { UseNoteSaveQueueResult } from './useNoteSaveQueue'
import type { UseSectionTabsResult } from '../tabBar/useSectionTabs'
import type { UseNoteChaptersResult } from '../chapters/useNoteChapters'

/**
 * What one `<EditorSection>` instance publishes about itself for "chrome"
 * (App-level code outside any single section -- export, tag handlers, the
 * sidebar's reveal/open-note actions, the global toolbar,
 * etc.) to read or act through. Chrome never reaches into a section's own
 * hook state directly; it goes through this handle, resolved via whichever
 * section is currently active (see `activeSectionId`/`markSectionActive`).
 *
 * The section-scoped hooks live inside `<EditorSection>` (Phase 4a); App.tsx
 * mounts one instance per entry in `listSections()` (Phase 4c), each
 * registering its own handle here. Chrome resolves "the active section"
 * through this map rather than assuming there's only one.
 */
export interface SectionHandle extends
  UseMarkdownFormattingToolbarResult,
  UseNoteProtectionActionsResult,
  UseDocumentFindResult,
  UseDocumentFindNavigationResult,
  UseEditorSectionMountResult,
  UseNoteSaveQueueResult,
  UseSectionTabsResult,
  UseNoteChaptersResult {
  sectionId: string
  activeNoteId: string | null
  /**
   * The section's live text, read when needed. Never a string field: the
   * handle is captured by App's callbacks, and a text on it would be retained
   * once per keystroke (editorSection/useDisplayedNoteText.ts).
   */
  readEditorText: () => string
  /** Bumped on every text commit. */
  editorTextVersion: number
  activeNoteSummary: NoteSummary | null
  /**
   * The note identity that "menu views" (sidebar highlight/reveal, tab bar
   * pill highlight/pinning) should treat as active. Equal to `activeNoteId`
   * except when the active note is a chapter (`chapterOnly`), in which case
   * this resolves to that note's `chapterParentId` -- chapters are never
   * shown in any menu view themselves, so menu-facing code should never see
   * a chapter's own id. A chapter belongs to exactly one parent, ever (DB-
   * enforced), so this is a plain DB-derived fact read straight off the
   * active note's own summary, not navigation state. A chapter is loaded
   * into the editor as the section's real `activeNoteId` (so save/restore/
   * snapshot machinery all work unmodified), while the menu/tab bar keep
   * showing the parent as "active" -- this is the single derived value both
   * of those consumers read instead of `activeNoteId` directly.
   */
  menuIdentityNoteId: string | null
  menuIdentityNoteSummary: NoteSummary | null
  /** The note's caret and selection, read when acted on or followed (useDisplayedNoteSelection.ts). */
  latestEditorSelectionRef: DisplayedNoteSelection['latestEditorSelectionRef']
  subscribeEditorSelection: DisplayedNoteSelection['subscribeEditorSelection']
  previewedSnapshotId: number | null
  isPreviewMode: boolean
  /** True while the active note is a synthetic auto-TOC/Open Items chapter -- hard-locked to render view, toggle disabled. */
  isForcedPreviewNote: boolean
  /**
   * Non-null when this slot is showing something a view toggle makes no
   * sense for -- the User Guide, or a mode that has taken the slot over --
   * in which case the render-mode control is an EXIT instead. Published
   * here because Escape IS that control and the key handler lives in App:
   * one answer, two callers, so they cannot drift apart. Built in
   * EditorSection; see its own comment for why a mode exits by lowering the
   * ring rather than by a route of its own.
   */
  exitSlotOverlay: (() => void) | null
  /** Switches this slot's speed reading mode (`speedReading/useSpeedReading.ts`); F9 is App's. */
  toggleSpeedReading: () => void
  setIsPreviewMode: Dispatch<SetStateAction<boolean>>
  setActiveNoteId: Dispatch<SetStateAction<string | null>>
  /** Switches which note this section shows -- the section's own, not a shared/parameterized one (see the handover doc's design decision). */
  activateNote: (noteId: string, overrideCursorPos?: number) => Promise<void>
  /** Whether the slot is still to show that note (slotNoteRequests.ts), for what follows a wait. */
  wantsNote: (noteId: string) => boolean
  /** Unloads whatever this section is showing, returning it to its empty state. Already published by EditorSection; declared here so callers outside it (closing the User Guide in a slot that was empty) can reach it. */
  clearActiveNote: () => Promise<void>
}

/**
 * What App itself DRAWS of the active slot: the values whose change renders
 * it. Everything else on the handle is read when it is acted on, through
 * `getActiveSectionHandle`, so a caret move or a typed character, which change
 * the handle every time, do not render the app around the slot.
 */
const SECTION_VIEW_KEYS = [
  'activeNoteId',
  'menuIdentityNoteId',
  'isPreviewMode',
  'isForcedPreviewNote',
  'isDocumentReplaceMode',
  'documentFindQuery',
  'documentReplaceQuery',
  'isDocumentFindWholeWord',
  'isDocumentFindCaseSensitive',
  'documentFindHits',
  'markedFindHitPosition',
  'visibleDocumentFindHitRange',
  'isDocumentFindTruncated',
  'isDocumentFindSearching',
  'activeDecorationFormats',
  'activeHeadingLevel',
  'isChecklistActive',
  'isBulletedListActive',
  'isNumberedListActive',
  'isBlockquoteActive',
  'isCodeBlockActive',
  'isInlineCodeActive',
  'isTableOfContentsActive',
  'isTableActive',
] as const satisfies readonly (keyof SectionHandle)[]

export type SectionView = Pick<SectionHandle, (typeof SECTION_VIEW_KEYS)[number]>

/** That part of the handle, or `previous` while nothing in it changed. */
export function sectionViewOf(handle: SectionHandle, previous: SectionView | undefined): SectionView {
  if (previous && SECTION_VIEW_KEYS.every((key) => Object.is(previous[key], handle[key]))) return previous
  return Object.fromEntries(SECTION_VIEW_KEYS.map((key) => [key, handle[key]])) as unknown as SectionView
}

export type SectionRegistry = MutableRefObject<Map<string, SectionHandle>>

/** Reads whichever section's handle matches `activeSectionId` -- `undefined` before that section has registered, or if `activeSectionId` doesn't match any live section. */
export function getActiveSectionHandle(registry: SectionRegistry, activeSectionId: string): SectionHandle | undefined {
  return registry.current.get(activeSectionId)
}
