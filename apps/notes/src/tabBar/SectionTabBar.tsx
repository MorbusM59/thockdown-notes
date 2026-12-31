import { memoWithStableCallbacks } from '@thockdown/interaction/stableProps'
import { noteById } from '@thockdown/notes/store/noteById'
import { encodeTooltip } from '@thockdown/interaction/tooltipContent'
import { ImageOriginPill } from '../imageLibrary/ImageOriginPill'
import type { CSSProperties, MouseEvent, RefObject } from 'react'
import type { NoteSummary } from '@thockdown/notes/store/noteLifecycle'
import { isArchivedNote, isDeletedNote } from '@thockdown/notes/store/noteLifecycle'
import { resolveIdentityLabel } from '@thockdown/notes/store/tabLabels'
import { InlinePillOrInput } from '../shared/InlinePillOrInput'
import { TEMP_TAB_PIN_HOLD_MS, type UseSectionTabsResult } from './useSectionTabs'
import type { EscapeMenuModeChrome } from '@thockdown/interaction/escapeMenu/escapeMenuContract'
import { EscapeMenuReadouts } from '../escapeMenu/EscapeMenuStatus'
import { onPressLeave } from '@thockdown/interaction/holdTiming'
import { armPointerDrag } from '@thockdown/interaction/pointerDrag'

export interface SectionTabBarProps {
  tabs: UseSectionTabsResult
  /** This slot's own tab-bar strip element -- scopes the "click outside drops the tag bar back to the tab bar" listener to this slot only. */
  tabbarGridRef: RefObject<HTMLElement>
  /** Only the leftmost slot shows this button at all; every other slot shows a close button here instead. */
  isSidebarVisible: boolean
  toggleSidebarVisible: () => void
  persistenceReady: boolean
  activeNoteId: string | null
  /** Which pinned-tab pill to highlight as active -- the chapter-aware identity (see useSectionTabs.ts's `tabIdentityNoteId`), not necessarily `activeNoteId` itself. */
  tabIdentityNoteId: string | null
  notes: NoteSummary[]
  /** The leftmost slot keeps the sidebar toggle at the left edge; every other slot shows a close button there instead. */
  isLeftmostSlot: boolean
  /** Whether there's room for one more 300px-minimum slot -- hides the "+" button when there isn't. */
  canCreateSlot: boolean
  /** This slot's current view -- drives the editor/reader toggle left of the add-slot "+" (active == editor). */
  isPreviewMode: boolean
  /** True while what's loaded is hard-locked to the reader (auto-TOC, Open Items, or a timeless note -- EditorSection.tsx's isForcedPreviewNote). The toggle shows inactive and disabled then, rather than claiming a mode the note can't leave. */
  isForcedPreviewNote: boolean
  /** Flips this slot between editor and reader. */
  onToggleRenderViewMode: () => void
  /** This slot's speed reading mode (`speedReading/useSpeedReading.ts`). */
  isSpeedReading: boolean
  onToggleSpeedReading: () => void
  /**
   * Non-null when this slot is showing something a view toggle makes no
   * sense for -- the User Guide, or a mode that has taken the slot over.
   * The mode toggle is absent then and Escape closes it, as the close
   * button does: in a note Escape switches modes, here it leaves.
   */
  exitSlotOverlay: (() => void) | null
  /** Closes whatever this slot shows (EditorSection's closeSlotResource); null when it shows nothing. */
  closeSlotResource: (() => void) | null
  /** Opens a new slot immediately to the right of this one. */
  onCreateSlot: () => void
  /** Closes this slot (only ever called for non-leftmost slots). */
  onCloseSlot: () => void
  /** Closes the immediately preceding slot, promoting this slot into its position. */
  onCloseSlotLeft: (() => void) | null
  /** The tab strip's own leading "+" pill: creates a brand-new note and pins it as this section's rightmost tab. Always rendered in tabs mode, even with zero tabs currently pinned. */
  onCreateNote: () => void | Promise<void>

  /** This section's own name -- null until the user names it via the identity tab. */
  sectionName: string | null
  isEditingSectionName: boolean
  sectionNameDraft: string
  setSectionNameDraft: (value: string) => void
  onCommitSectionRename: () => void
  onCancelSectionRename: () => void

  /**
   * True while this slot shows a note that belongs to no section yet (created
   * from the shortcut or the quick-actions menu). The bar goes blank for it --
   * no section identity, no tabs -- because the note really is attached to
   * nothing, and it deliberately prompts for NOTHING: the whole point of a
   * note born that way is that the user had no attention to spare for where it
   * belongs. Left-clicking the blank identity tab opens the ordinary picker to
   * file it; right-clicking sets it aside. See docs/user-workflow-design.md.
   */
  isShowingUndockedNote: boolean
  /**
   * True while this slot is showing the User Guide, which is undocked too but
   * presents differently: it says its own name rather than going blank, and
   * the strip carries the one instruction a reader needs (how to leave), since
   * a manual with no way out is the wrong kind of surprise.
   */
  isShowingGuide: boolean
  /** The library image this slot shows (the 'image' slot overlay): the identity reads "Image" and the strip says where it came from. */
  shownImageId?: string | null
  /**
   * Set while a mode owns this slot (escapeMenuContract.ts) -- there is no
   * note, so the identity pill says what the slot IS holding instead of a
   * collection name, and the tab strip carries the mode's one standing line
   * in place of tabs it has none of. Same treatment the guide already gets,
   * for the same reason: a slot showing something other than a note still
   * has to say what it is showing.
   */
  modeStatus?: EscapeMenuModeChrome | null
  /** Files the undocked note into the section this slot already holds — offered as the picker's first candidate, since "where I just was" is the likeliest home for it. */
  onDockUndockedNoteHere: () => void
  /** Left-click: opens (or closes) the section picker. Right-click: rename this section. Tab-bar mode only -- the identity tab doesn't render in tag-bar mode (note renaming happens by right-clicking the note's own tab now, and the suggested-tags-expand toggle moved to the tag input). */
  onIdentityClick: () => void
  onIdentityContextMenu: (event: MouseEvent<HTMLButtonElement>) => void

  /** A held left-click on the identity tab (tab-bar mode only) takes over the tab bar's own pill area with this slot's swap targets -- every other named section, offered to swap in. */
  isSectionPickerOpen: boolean
  swapCandidates: { id: string; name: string }[]
  /** Left-click swaps the candidate in, unless it's the currently deletion-primed one -- see deletionPrimedSectionId. */
  onSectionPickerCandidateClick: (candidateId: string) => void
  /** Which candidate pill (if any) is armed for permanent deletion via right-click. */
  deletionPrimedSectionId: string | null
  onSectionPickerCandidateContextMenu: (event: MouseEvent<HTMLButtonElement>, candidateId: string) => void
  onSectionPickerCandidateMouseLeave: (candidateId: string) => void
  /** Leading pill in the open picker -- resets this slot back to its blank, freshly-created state: no active note, no pinned tabs, no name. Hidden when the slot is already empty. */
  onSectionPickerClearClick: () => void
}

/**
 * The tag bar / tab bar strip above one editor section -- extracted
 * verbatim from App.tsx's JSX with zero behavior change, as the first slice
 * of turning the section chrome into a real per-section component. Still
 * entirely prop-driven (the hooks it depends on are called in App.tsx and
 * handed down as `tabs`); becoming section-scoped internally is a later step.
 */
export const SectionTabBar = memoWithStableCallbacks(function SectionTabBar({
  tabs,
  tabbarGridRef,
  isSidebarVisible,
  toggleSidebarVisible,
  persistenceReady,
  activeNoteId,
  tabIdentityNoteId,
  notes,
  isLeftmostSlot,
  canCreateSlot,
  isPreviewMode,
  isForcedPreviewNote,
  onToggleRenderViewMode,
  isSpeedReading,
  onToggleSpeedReading,
  exitSlotOverlay,
  closeSlotResource,
  onCreateSlot,
  onCloseSlot,
  onCloseSlotLeft,
  onCreateNote,
  sectionName,
  isEditingSectionName,
  sectionNameDraft,
  setSectionNameDraft,
  onCommitSectionRename,
  onCancelSectionRename,
  isShowingUndockedNote,
  isShowingGuide,
  shownImageId = null,
  modeStatus,
  onDockUndockedNoteHere,
  onIdentityClick,
  onIdentityContextMenu,
  isSectionPickerOpen,
  swapCandidates,
  onSectionPickerCandidateClick,
  deletionPrimedSectionId,
  onSectionPickerCandidateContextMenu,
  onSectionPickerCandidateMouseLeave,
  onSectionPickerClearClick,
}: SectionTabBarProps) {
  const {
    pinnedTabs,
    unpinPrimedTabNoteId,
    tempTabNoteId,
    pinArmingTabNoteId,
    editingTabNoteId,
    tabIdDraft,
    setTabIdDraft,
    commitTabIdEdit,
    cancelTabIdEdit,
    unpinArmingTabNoteId,
    tabsStrip,
    handleTabContextMenu,
    handleTabMouseLeave,
    handleTabClick,
    handleTabPointerDown,
    handleTabPointerUp,
    handleTempTabPointerDown,
    clearTabHoldTimer,
    clearTempTabHoldTimer,
    handleTabDragStart,
    handleTabDragEnd,
    handleTabDrop,
    handleTabsContainerDrop,
  } = tabs

  return (
    <section
      ref={tabbarGridRef}
      className="tabbar-grid"
      aria-label="Tab bar"
    >
      {isLeftmostSlot ? (
        <button
          type="button"
          className={`btn-icon sidebar-toggle${isSidebarVisible ? ' is-active' : ''}`}
          data-tooltip={encodeTooltip({ intention: isSidebarVisible ? 'Hide sidebar' : 'Show sidebar', shortcut: 'toggleSidebar' })}
          aria-label={isSidebarVisible ? 'Hide sidebar' : 'Show sidebar'}
          onClick={toggleSidebarVisible}
        >
          <span className="fa-solid fa-bars" aria-hidden="true" />
        </button>
      ) : (
        <button
          type="button"
          className="btn-icon section-close-toggle"
          data-tooltip={onCloseSlotLeft
            ? encodeTooltip({ intention: 'Close this slot', gestures: [{ press: 'right', intention: 'Close the slot to its left' }] })
            : 'Close this slot'}
          aria-label="Close this slot"
          data-secondary-press={onCloseSlotLeft ? 'action' : 'none'}
          onClick={onCloseSlot}
          onContextMenu={(event) => {
            event.preventDefault()
            onCloseSlotLeft?.()
          }}
        >
          <span className="fa-solid fa-chevron-right" aria-hidden="true" />
        </button>
      )}

      <div className="section-identity-tab-shell">
          {modeStatus ? (
            <span className="tag-pill section-identity-tab escape-menu-identity-tab is-inert" data-tooltip={modeStatus.identity ?? modeStatus.title}>
              <span className="tag-pill-label">{modeStatus.identity ?? modeStatus.title}</span>
            </span>
          ) : isEditingSectionName ? (
            <input
              className="tag-pill section-identity-input"
              value={sectionNameDraft}
              autoFocus
              spellCheck={false}
              autoCorrect="off"
              autoCapitalize="off"
              onChange={(event) => setSectionNameDraft(event.target.value)}
              onBlur={onCommitSectionRename}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  onCommitSectionRename()
                } else if (event.key === 'Escape') {
                  event.preventDefault()
                  onCancelSectionRename()
                }
              }}
              aria-label="Collection name"
            />
          ) : (
            <button
              type="button"
              className={`tag-pill section-identity-tab${isSectionPickerOpen ? ' is-active' : ''}`}
              onClick={isShowingGuide || shownImageId ? undefined : onIdentityClick}
              data-secondary-press={isShowingGuide || shownImageId ? 'none' : 'action'}
              onContextMenu={isShowingGuide || shownImageId ? undefined : onIdentityContextMenu}
              data-tooltip={
                isShowingGuide || shownImageId
                  ? undefined
                  : isShowingUndockedNote
                  ? encodeTooltip({ intention: 'Pick a collection for this note', gestures: [{ press: 'right', intention: `Return to ${sectionName ?? '···'}` }] })
                  : encodeTooltip({ intention: 'Pick a collection for this slot', gestures: [{ press: 'right', intention: 'Rename this collection' }] })
              }
            >
              <span className="tag-pill-label">{isShowingGuide ? 'User Guide' : shownImageId ? 'Image' : (isShowingUndockedNote ? '' : (sectionName ?? '···'))}</span>
            </button>
          )}
      </div>

      <div className="tab-mode-shell tabs-mode" role="group" aria-label="Note tabs">
          <div className={`tabbar-tabs-scroll-shell${tabsStrip.fadeClassName}`}>
            <div
              className="tabbar-tabs-display"
              aria-live="polite"
              ref={tabsStrip.ref}
              onScroll={tabsStrip.onScroll}
              onDrop={handleTabsContainerDrop}
            >
              {/* An undocked note shows an empty strip: it is in no collection,
                  so there are no tabs to show it among. The picker still opens
                  over it normally, which is how the note gets filed. The guide
                  spends that same empty space on the one thing its reader
                  needs to know, since it can never be filed anywhere. A mode
                  spends it on its STATE -- see EscapeMenuStatus.tsx for why
                  state goes here and narration goes to the bar below. */}
              {modeStatus ? (
                <EscapeMenuReadouts status={modeStatus} />
              ) : shownImageId ? (
                <ImageOriginPill imageId={shownImageId} />
              ) : isShowingGuide ? null : isShowingUndockedNote && !isSectionPickerOpen ? null : isSectionPickerOpen ? (
                <div className="tabbar-section-picker" aria-live="polite">
                  {activeNoteId || sectionName !== null || pinnedTabs.length > 0 ? (
                    <button
                      type="button"
                      className="tag-pill section-picker-item section-picker-create"
                      onClick={onSectionPickerClearClick}
                      data-tooltip="New collection"
                      aria-label="New collection in this slot"
                    >
                      <span className="fa-solid fa-book" aria-hidden="true" />
                    </button>
                  ) : null}
                  {/* The slot's own section, offered first. The picker
                      otherwise lists only PARKED sections, so without this the
                      one place a note most obviously belongs -- the workspace
                      the reader was in a moment ago -- would be the one place
                      they could not put it. */}
                  {isShowingUndockedNote ? (
                    <button
                      type="button"
                      className="tag-pill section-picker-item"
                      onClick={onDockUndockedNoteHere}
                      data-tooltip={sectionName ? `Put this note in ${sectionName}` : 'Put this note in this collection'}
                    >
                      <span className="tag-pill-label">{sectionName ?? '···'}</span>
                    </button>
                  ) : null}
                  {swapCandidates.map((candidate) => {
                    const isDeletionPrimed = deletionPrimedSectionId === candidate.id
                    return (
                      <button
                        key={candidate.id}
                        type="button"
                        className={`tag-pill section-picker-item${isDeletionPrimed ? ' deletion-primed' : ''}`}
                        onClick={() => onSectionPickerCandidateClick(candidate.id)}
                        data-secondary-press="action"
                        onContextMenu={(event) => onSectionPickerCandidateContextMenu(event, candidate.id)}
                        // mouse-default: ends the primed state, which a finger's lift must leave in place
                        onMouseLeave={() => onSectionPickerCandidateMouseLeave(candidate.id)}
                        data-tooltip={isDeletionPrimed ? `Confirm deleting "${candidate.name}"` : `Open "${candidate.name}"`}
                      >
                        <span className="tag-pill-label">{candidate.name}</span>
                      </button>
                    )
                  })}
                </div>
              ) : (
                <>
                  <div
                    className="tag-pill note-tab-pill create-pill"
                    aria-disabled={!persistenceReady}
                    data-tooltip="New note in this collection"
                    onClick={() => {
                      if (!persistenceReady) return
                      void onCreateNote()
                    }}
                  >
                    <span className="fa-solid fa-file" aria-hidden="true" />
                  </div>
                  {tempTabNoteId ? (() => {
                    const note = noteById(notes, tempTabNoteId)
                    const { text: label, isAssigned } = resolveIdentityLabel(note?.assignedId, note?.leadLine)
                    const isGhost = note ? (isArchivedNote(note) || isDeletedNote(note)) : true
                    const isPrimed = unpinPrimedTabNoteId === tempTabNoteId
                    const isPinArming = pinArmingTabNoteId === tempTabNoteId
                    const isUnpinArming = unpinArmingTabNoteId === tempTabNoteId

                    return (
                      <InlinePillOrInput
                        key={tempTabNoteId}
                        isEditing={editingTabNoteId === tempTabNoteId}
                        value={tabIdDraft}
                        onChange={setTabIdDraft}
                        onCommit={commitTabIdEdit}
                        onCancel={cancelTabIdEdit}
                        className="tag-pill note-tab-pill temp is-active note-tab-id-input"
                        ariaLabel="Note id"
                      >
                        <div
                          className={`tag-pill note-tab-pill temp is-active${isGhost ? ' ghost' : ''}${isPrimed ? ' unpin-primed' : ''}${isPinArming ? ' pin-arming' : ''}${isUnpinArming ? ' unpin-arming' : ''}`}
                          style={{ '--temp-tab-pin-hold-ms': `${TEMP_TAB_PIN_HOLD_MS}ms` } as CSSProperties}
                          onClick={() => handleTabClick(tempTabNoteId)}
                          data-secondary-press="action"
                          onContextMenu={handleTabContextMenu}
                          onPointerDown={(event) => {
                            handleTempTabPointerDown(event, tempTabNoteId)
                            handleTabPointerDown(event, tempTabNoteId)
                          }}
                          // A finger that pans the tab bar is cancelled by the
                          // browser rather than lifted; the hold ends either way.
                          onPointerCancel={clearTempTabHoldTimer}
                          onPointerUp={(event) => {
                            clearTempTabHoldTimer()
                            handleTabPointerUp(event, tempTabNoteId)
                          }}
                          onPointerLeave={onPressLeave(() => {
                            clearTabHoldTimer()
                            clearTempTabHoldTimer()
                          })}
                          // mouse-default: ends the primed state, which a finger's lift must leave in place
                          onMouseLeave={() => handleTabMouseLeave(tempTabNoteId)}
                          data-tooltip={
                            isPrimed
                              ? 'Click again to close, or move cursor away to cancel'
                              : encodeTooltip({ intention: note?.title ?? 'Open note', gestures: [{ press: 'hold', intention: 'Pin' }, { press: 'right', intention: 'Rename' }] })
                          }
                        >
                          <span className={`tag-pill-label${isAssigned ? '' : ' tag-pill-label-derived'}`}>{label}</span>
                        </div>
                      </InlinePillOrInput>
                    )
                  })() : null}
                  {pinnedTabs.map((tab, index) => {
                    const note = noteById(notes, tab.noteId)
                    const { text: label, isAssigned } = resolveIdentityLabel(note?.assignedId, note?.leadLine)
                    const isGhost = note ? (isArchivedNote(note) || isDeletedNote(note)) : true
                    const isActive = tab.noteId === tabIdentityNoteId
                    const isPrimed = unpinPrimedTabNoteId === tab.noteId
                    const isUnpinArming = unpinArmingTabNoteId === tab.noteId

                    return (
                      <InlinePillOrInput
                        key={tab.noteId}
                        isEditing={editingTabNoteId === tab.noteId}
                        value={tabIdDraft}
                        onChange={setTabIdDraft}
                        onCommit={commitTabIdEdit}
                        onCancel={cancelTabIdEdit}
                        className={`tag-pill note-tab-pill note-tab-id-input${isActive ? ' is-active' : ''}`}
                        ariaLabel={`Tab ${index + 1} note id`}
                      >
                        <div
                          className={`tag-pill note-tab-pill${isActive ? ' is-active' : ''}${isGhost ? ' ghost' : ''}${isPrimed ? ' unpin-primed' : ''}${isUnpinArming ? ' unpin-arming' : ''}`}
                          data-drag-source=""
                          onPointerDown={(event) => {
                            armPointerDrag(event)
                            handleTabPointerDown(event, tab.noteId)
                          }}
                          onDragStart={(event) => handleTabDragStart(event, index)}
                          onDragEnd={handleTabDragEnd}
                          onDrop={(event) => handleTabDrop(event, index)}
                          onClick={() => handleTabClick(tab.noteId)}
                          data-secondary-press="action"
                          onContextMenu={handleTabContextMenu}
                          onPointerUp={(event) => handleTabPointerUp(event, tab.noteId)}
                          onPointerLeave={onPressLeave(clearTabHoldTimer)}
                          // mouse-default: ends the primed state, which a finger's lift must leave in place
                          onMouseLeave={() => handleTabMouseLeave(tab.noteId)}
                          data-tooltip={
                            isPrimed
                              ? 'Click again to unpin, or move cursor away to cancel'
                              : encodeTooltip({ intention: note?.title ?? 'Open note', gestures: [{ press: 'right', intention: 'Rename' }, { press: 'holdRight', intention: 'Unpin' }] })
                          }
                        >
                          <span className={`tag-pill-label${isAssigned ? '' : ' tag-pill-label-derived'}`}>{label}</span>
                        </div>
                      </InlinePillOrInput>
                    )
                  })}
                </>
              )}
            </div>
          </div>
        </div>

      {/* The mode toggle, then the slot's CLOSE button. In the guide, an
          image or a mode there is no other mode, so the toggle is absent and
          Escape does what close does (exitSlotOverlay). In a note Escape
          switches modes, so close is only the button: it takes the note out of
          the collection and opens the right-most remaining tab. A note that
          can't leave the reader (auto-TOC, Open Items, timeless) shows the
          toggle inactive and disabled. Both sit left of the add-slot "+" so
          they read together as slot-level actions. */}
      {/* Speed reading belongs to the slot like its view does, so it sits
          beside the view toggle; it has nothing to read in the guide's
          place-holders or a mode, where the exit stands alone. */}
      {!exitSlotOverlay && activeNoteId ? (
        <button
          type="button"
          className={`btn-icon section-render-mode-toggle${isSpeedReading ? ' is-active' : ''}`}
          data-tooltip={encodeTooltip({ intention: isSpeedReading ? 'Stop speed reading' : 'Speed reading', shortcut: 'speedReading' })}
          aria-label={isSpeedReading ? 'Stop speed reading' : 'Speed reading'}
          aria-pressed={isSpeedReading}
          onClick={onToggleSpeedReading}
        >
          <span className="fa-solid fa-book-open-reader" aria-hidden="true" />
        </button>
      ) : null}
      {exitSlotOverlay ? null : (
        <button
          type="button"
          className={`btn-icon section-render-mode-toggle${!isForcedPreviewNote && !isPreviewMode ? ' is-active' : ''}`}
          data-tooltip={isForcedPreviewNote
            ? 'This note is always shown in the reader'
            : (isPreviewMode ? 'Switch to Editor (Esc)' : 'Switch to Reader (Esc)')}
          aria-label={isForcedPreviewNote
            ? 'This note is always shown in the reader'
            : (isPreviewMode ? 'Switch to Editor' : 'Switch to Reader')}
          aria-pressed={!isForcedPreviewNote && !isPreviewMode}
          disabled={isForcedPreviewNote}
          onClick={onToggleRenderViewMode}
        >
          <span className="fa-solid fa-pen-to-square" aria-hidden="true" />
        </button>
      )}
      {closeSlotResource ? (
        <button
          type="button"
          className="btn-icon section-render-mode-toggle section-overlay-exit"
          data-tooltip={encodeTooltip({ intention: 'Close' })}
          aria-label="Close"
          onClick={closeSlotResource}
        >
          <span className="fa-solid fa-xmark" aria-hidden="true" />
        </button>
      ) : null}

      {canCreateSlot ? (
        <button
          type="button"
          className="btn-icon section-create-toggle"
          data-tooltip="Add a slot"
          aria-label="Add a slot"
          onClick={onCreateSlot}
        >
          <span className="fa-solid fa-plus" aria-hidden="true" />
        </button>
      ) : null}
    </section>
  )
})
