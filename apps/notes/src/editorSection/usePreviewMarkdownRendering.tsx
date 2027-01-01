import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { MutableRefObject } from 'react'
import type { NoteSummary } from '@thockdown/notes/store/noteLifecycle'
import { resolveLinkedChapterId, resolveLinkedNoteId } from '@thockdown/notes/store/assignedIds'
import type { EditorAdapter } from '@thockdown/notes/editor/EditorContract'
import type { DocumentFindDirective, FindMatching } from '@thockdown/notes/text/FindReplaceEngine'
import {
  type ParsedInternalPreviewLink,
  normalizeInternalIdForLookup,
  createPreviewMarkdownComponents,
  createPreviewSearchHighlightRehypePlugin,
} from '@thockdown/notes/reader/PreviewMarkdown'
import {
  useReaderPane,
  type ReaderPane,
  type UseReaderPaneOptions,
} from '@thockdown/notes/reader/useReaderPane'
import { resolveMarkdownChecklistLineToggleTransform } from '@thockdown/notes/editor/ChecklistCaretClickTogglePolicy'
import { normalizeInternalText } from '@thockdown/notes/text/TextPolicy'
import { parseHeadingAnchorFragment } from '@thockdown/notes/text/tableOfContentsText'
import { HELP_GUIDE_NOTE_IDS } from '../shared/helpGuide'
import type { ParsedInternalNoteLink } from '@thockdown/notes/text/internalNoteLinks'
import type { NoteDocumentStore } from './noteDocumentStore'
import { createOpenItemToggle } from './openItemToggle'
import { resolveAnchorSourceLine } from '@thockdown/notes/text/anchorLines'
import { NoteSurroundingsContext } from '@thockdown/notes/reader/besideNote'
import { useRemoteImagesAllowed } from '@thockdown/notes/images/remoteImages'
import { fileSurroundings } from '../shared/fileSurroundings'

interface OpenItemsToggleStore {
  isChecked: (sourceLine: number) => boolean
  subscribeToLine: (sourceLine: number, listener: () => void) => () => void
  toggle: (sourceLine: number) => void
  reset: () => void
}

/**
 * Per-line checked/unchecked state for the Open Items chapter's own
 * checkboxes, with per-line subscriptions -- an external store consumed via
 * useSyncExternalStore in PreviewMarkdown.tsx's OpenItemCheckbox, not React
 * state, specifically so toggling one checkbox only re-renders that one
 * checkbox instead of forcing previewMarkdownComponents' memo (shared by
 * every mounted block) to change identity. See this store's own call site
 * below for the full rationale.
 */
function createOpenItemsToggleStore(): OpenItemsToggleStore {
  const checkedLines = new Set<number>()
  const listenersByLine = new Map<number, Set<() => void>>()

  const notify = (sourceLine: number) => {
    listenersByLine.get(sourceLine)?.forEach((listener) => listener())
  }

  return {
    isChecked: (sourceLine) => checkedLines.has(sourceLine),
    subscribeToLine: (sourceLine, listener) => {
      let listeners = listenersByLine.get(sourceLine)
      if (!listeners) {
        listeners = new Set()
        listenersByLine.set(sourceLine, listeners)
      }
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
        if (listeners.size === 0) listenersByLine.delete(sourceLine)
      }
    },
    toggle: (sourceLine) => {
      if (checkedLines.has(sourceLine)) {
        checkedLines.delete(sourceLine)
      } else {
        checkedLines.add(sourceLine)
      }
      notify(sourceLine)
    },
    reset: () => {
      const affected = Array.from(checkedLines)
      checkedLines.clear()
      affected.forEach(notify)
    },
  }
}

/** The pane's own options (useReaderPane.tsx), and what the desktop's links, checkboxes and search need. */
export interface UsePreviewMarkdownRenderingOptions extends Omit<UseReaderPaneOptions, 'components' | 'searchHighlightPlugin'> {
  notes: NoteSummary[]
  /** Where the displayed note's file is, for a note that is one: what it names beside itself is found from there (fileSurroundings.ts). */
  externalPath: string | null
  /** Opens the file at `path` as a note in this slot: its id, or null when it was not opened. */
  openNoteFile: (path: string) => Promise<string | null>
  noteDocuments: NoteDocumentStore
  /** The section's live text, read when needed (see useDisplayedNoteText.ts for why it is never a string here). */
  readEditorText: () => string
  /** Another note's content, by id, as of its last summary -- App's note-content store (see shared/noteContentStore.ts). */
  readNoteContent: (noteId: string) => string
  activateNote: (noteId: string, overrideCursorPos?: number, overrideSourceAnchorLine?: number) => Promise<void>
  /** The section's editor, for the edit-mode half of anchor navigation. */
  adapterRef: MutableRefObject<EditorAdapter | null>
  documentFindDirective: DocumentFindDirective
  findMatching: FindMatching
  /**
   * Whether the find panel is actually on screen (sidebar visible, showing
   * find). Render view highlights EVERY hit, so a query left behind in a
   * closed or switched-away find panel would otherwise keep marking up the
   * reader's text with nothing on screen to explain it. The query itself is
   * kept -- reopening the panel brings the highlights straight back. Edit
   * view needs no such gate: it only ever selects the hit you click.
   */
  isSearchHighlightActive: boolean
  /**
   * Whether the note currently being rendered is the auto-Open-Items
   * chapter -- computed once in EditorSection.tsx off the same
   * activeNoteSummary every other per-render fact about the active note
   * goes through, rather than this hook deriving its own copy via a fresh
   * notes.find(...) on every render (see EditorSection.tsx's own comment on
   * why that's the single source of truth). Only ever true does its
   * checkbox glyphs become genuinely clickable -- see
   * createPreviewMarkdownComponents' openItemsToggle param and
   * PreviewMarkdown.tsx's OpenItemCheckbox.
   */
  isViewingAutoOpenItemsChapter: boolean
  /**
   * Whether the note currently being rendered is directly editable --
   * mirrors SectionEditorArea.tsx's own `editorReadOnly` expression
   * (excludes a debug-tagged note, a Time Machine snapshot preview, the
   * auto-TOC/auto-Open-Items chapters, and a timeless/frozen note). Gates
   * the regular-preview checkbox-click mechanism below: a checkbox stays a
   * plain, non-interactive glyph everywhere the real editor would also
   * refuse to let you type.
   */
  isActiveNoteEditable: boolean
  /**
   * Pushes a text change into the editor programmatically, keeping edit
   * mode's own live text in sync -- see useEditorSectionMount.ts's own doc
   * comment on this callback (Time Machine restore, find & replace are its
   * other callers). Used here so clicking a checkbox in regular preview
   * writes straight to the one real note, identically to toggling it in
   * edit mode -- unlike the auto-Open-Items chapter's own toggle (which
   * intentionally writes to a *different* note and never touches what's on
   * screen), a regular note's preview has no such indirection: this is the
   * note itself.
   */
  applyProgrammaticEditorText: (nextText: string, selectionStart?: number, selectionEnd?: number) => void
}

export type UsePreviewMarkdownRenderingResult = Omit<ReaderPane, 'scrollToAnchor'>

/**
 * The desktop's host of the shared reader pane: what a link, an anchor and a
 * checkbox in the note DO here (other notes, chapters, the editor when the
 * slot is in edit view), and the find panel's highlights.
 */
export function usePreviewMarkdownRendering({
  notes,
  externalPath,
  openNoteFile,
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
  isSearchHighlightActive,
  readDisplayedText,
  displayedTextKey,
  previewScrollToSourceLineRef,
  previewDocumentPositionRef,
  previewBlockSplitCacheRef,
  isViewingAutoOpenItemsChapter,
  isActiveNoteEditable,
  applyProgrammaticEditorText,
  noteSizeThresholdBlocks,
  forceCharacterScrollbarThumb,
  onPreviewCommitted,
  isPreviewSettleHolding,
}: UsePreviewMarkdownRenderingOptions): UsePreviewMarkdownRenderingResult {
  // Mirrors `notes` for navigateToInternalPreviewLink's
  // call-time-only reads below, so that callback's identity -- and in turn
  // previewMarkdownComponents' -- stays stable across every keystroke. Both
  // prop otherwise changes on every keystroke (title-preview and save-queue
  // bookkeeping touch `notes`), which would force every PreviewMarkdownBlock to
  // treat `components` as "changed" and re-render, defeating the whole
  // point of splitting the preview into independently memoized blocks.
  const notesRef = useRef(notes)
  useEffect(() => {
    notesRef.current = notes
  }, [notes])

  // Which of the Open Items chapter's own checkboxes (keyed by their own
  // line within its CURRENT text -- see openItemToggle.ts) have
  // been toggled this viewing session. An external store (subscribe/
  // getSnapshot, consumed via useSyncExternalStore in OpenItemCheckbox),
  // not React state: a plain useState<Set<number>> here would mean every
  // toggle produces a new Set reference, which -- once fed into
  // previewMarkdownComponents' memo below -- forces every currently-
  // mounted/overscanned PreviewMarkdownBlock to treat `components` as
  // changed and fully re-parse+re-render, not just the one checkbox that
  // actually changed (and tears down/rebuilds focused DOM mid-keyboard-
  // toggle in the process). Individual checkboxes subscribing directly to
  // just their own line's changes avoids that entirely -- the store's own
  // reference stays perfectly stable across toggles.
  //
  // Deliberately owned HERE, not inside OpenItemCheckbox's own component
  // state, for the same virtualization reason as before: PreviewMarkdownBlock
  // is virtualized (react-virtual unmounts blocks once they scroll far
  // enough out of view, per PREVIEW_BLOCK_OVERSCAN), so a checkbox's own
  // local state would silently reset to unchecked the moment it scrolled
  // back into view again, even though the real edit had already gone
  // through on the source note -- this store lives above the virtualized
  // block tree, so it survives that.
  //
  // Reset whenever the displayed text itself changes, not just on note
  // switch: a manual refresh (the present-state circle's, for an Open Items chapter)
  // rewrites this very note's own text WITHOUT switching notes, dropping
  // whatever lines got checked off -- but every OTHER line's own line
  // number shifts up to fill the gap. Stale line-number entries left over
  // from before the rewrite would then point at the *next* item down,
  // making it look checked even though nobody touched it. A line number
  // only ever means anything against the specific text it was resolved
  // from, so any text change invalidates every entry wholesale, not just
  // whichever one the change would find.
  const openItemsToggleStoreRef = useRef<OpenItemsToggleStore | null>(null)
  if (openItemsToggleStoreRef.current === null) {
    openItemsToggleStoreRef.current = createOpenItemsToggleStore()
  }
  useEffect(() => {
    openItemsToggleStoreRef.current?.reset()
  }, [activeNoteId, displayedTextKey])

  const [toggleOpenItem] = useState(() => createOpenItemToggle(
    noteDocuments,
    async (item) => await window.thockdownChapters?.toggleOpenItem(item) ?? null,
  ))
  // Awaited, so that a click whose item is no longer there (or a failed
  // call) puts the checkbox back rather than leaving it looking checked for
  // something that was never written.
  const handleToggleOpenItem = useCallback((sourceLine: number) => {
    const store = openItemsToggleStoreRef.current
    if (!store) return
    store.toggle(sourceLine)
    void toggleOpenItem(readDisplayedText(), sourceLine)
      .then((succeeded) => {
        if (!succeeded) store.toggle(sourceLine)
      })
      .catch((error) => {
        console.error('[open-items] failed to toggle checklist item', error)
        store.toggle(sourceLine)
      })
  }, [readDisplayedText, toggleOpenItem])

  // The regular-preview counterpart of handleToggleOpenItem above: writes
  // straight to the active note's own live text via applyProgrammaticEditorText
  // (the same mechanism the formatting toolbar and find & replace already
  // use to push a transform into the editor programmatically), so the edit
  // pane picks up the flip too -- single source of truth, unlike Open
  // Items' own out-of-band write to a different note. Reuses
  // resolveMarkdownChecklistLineToggleTransform, the exact same toggle
  // primitive edit mode's own caret-click-on-a-checkbox shortcut is built
  // on (ChecklistCaretClickTogglePolicy.ts), so a click means the same
  // thing in both modes.
  const handleToggleChecklistAtLine = useCallback((sourceLine: number) => {
    const next = resolveMarkdownChecklistLineToggleTransform(readEditorText(), sourceLine)
    if (!next) return
    applyProgrammaticEditorText(next.text, next.selection.anchor, next.selection.focus)
  }, [applyProgrammaticEditorText, readEditorText])

  // Mirrors `isPreviewMode` for the navigation callbacks below, which are
  // deliberately identity-stable across renders but have to read the
  // *current* mode at click time -- and, on a note switch, a couple of
  // frames later still: leaving the auto-TOC chapter (always forced into
  // preview) for a note the reader keeps in edit mode flips this after the
  // click that started the navigation. See scrollToAnchorTarget.
  const isPreviewModeRef = useRef(isPreviewMode)
  useEffect(() => {
    isPreviewModeRef.current = isPreviewMode
  }, [isPreviewMode])

  // Mirrors `activeNoteId` for the same reason, and for one more: the
  // edit-mode anchor jump has to know when the note switch it was queued
  // behind has actually landed in this section. See scrollEditorToAnchor.
  const activeNoteIdRef = useRef(activeNoteId)
  useEffect(() => {
    activeNoteIdRef.current = activeNoteId
  }, [activeNoteId])

  /** Character offset of a 0-indexed source line's first character, clamped into `text`. */
  const resolveOffsetForSourceLine = (text: string, sourceLine: number): number => {
    if (sourceLine <= 0) return 0
    let line = 0
    for (let index = 0; index < text.length; index += 1) {
      if (text.charCodeAt(index) === 10) {
        line += 1
        if (line === sourceLine) return index + 1
      }
    }
    return text.length
  }

  /**
   * The edit-mode half of anchor navigation: puts the caret on the anchor's
   * own line and lets the editor scroll it into view.
   *
   * Everything else in this hook scrolls the *preview* pane, which is the
   * only pane an anchor could ever land in -- so following an auto-TOC entry
   * while the section is in edit mode used to activate the target note and
   * then do nothing at all to the editor, leaving it whereverits own restore
   * had put it (the top of the note, give or take a line). The link looked
   * like it did nothing but switch notes.
   *
   * `resolveLine` is re-run against the editor's own current text on every
   * attempt rather than being given a line resolved up front: on a note
   * switch the adapter still holds the *previous* note's document for a few
   * frames, and a line number resolved against the target note's text means
   * nothing in that one. Re-resolving makes the answer and the document it
   * addresses always come from the same text.
   *
   * `expectedNoteId` is what says the switch has actually landed. It is
   * deliberately not "the editor's text changed": the auto-TOC chapter is
   * forced-preview and never loads into the editor at all, so following one
   * of its links leaves the adapter holding the *target* note's text the
   * whole way through -- a text-change gate waits forever on exactly the
   * navigation this exists to serve.
   */
  const scrollEditorToAnchor = useCallback((
    resolveLine: (text: string) => number | null,
    expectedNoteId: string | null,
    instant: boolean,
    align: 'center' | 'top' = 'center',
  ) => {
    const attempt = (attemptsLeft: number) => {
      const adapter = adapterRef.current
      const text = adapter?.getSnapshot()?.text
      const isTargetActive = expectedNoteId === null || activeNoteIdRef.current === expectedNoteId
      if (adapter && typeof text === 'string' && isTargetActive) {
        const sourceLine = resolveLine(text)
        if (sourceLine !== null) {
          const offset = resolveOffsetForSourceLine(text, sourceLine)
          adapter.applySnapshot({
            selection: { anchor: offset, focus: offset, start: offset, end: offset, isCollapsed: true },
            // Animated only within the note the reader is already in -- see
            // EditorSelectionScrollBehavior. Arriving from another note is
            // instant, and normally lands on a position the note was already
            // opened at (activateNote's overrideSourceAnchorLine), leaving
            // this as a no-op correction rather than a visible second hop.
            selectionScrollBehavior: align === 'top'
              ? 'top-caged-instant'
              : (instant ? 'center-caged-instant' : 'center-caged'),
          })
          return
        }
      }

      if (attemptsLeft <= 0) return
      window.requestAnimationFrame(() => attempt(attemptsLeft - 1))
    }

    attempt(30)
  }, [adapterRef])

  // Scrolls the preview pane to the top of the document. Used for cross-note
  // links with no `#anchor-id` — deferred a couple of frames past the note
  // switch so it wins over whatever scroll position the new note's own
  // render-view restore might otherwise land on.
  const scrollPreviewToTop = useCallback((waitForNoteSwitch: boolean, expectedNoteId: string | null = null) => {
    const reset = () => {
      // Instant whenever this is a note switch (which it always is today):
      // there is no position worth travelling from -- the reader never chose
      // where the note being opened was last left, and mostly never saw it.
      // Same pane-awareness the anchor branch needs: in edit mode there is
      // no preview pane to scroll, and "go to this note" should still land
      // at its start rather than silently leaving the editor wherever the
      // note's own restore put it.
      if (!isPreviewModeRef.current) {
        // Waits for the switch the same way the anchor branch does --
        // landing on offset 0 before it completes would put the caret at the
        // top of the note being *left*, not the one being opened.
        scrollEditorToAnchor(() => 0, expectedNoteId, waitForNoteSwitch)
        return
      }
      const scroller = previewScrollRef.current
      if (!scroller) return
      if (!waitForNoteSwitch) {
        scroller.scrollTo({ top: 0, behavior: 'smooth' })
        return
      }
      // `.markdown-preview` carries `scroll-behavior: smooth` in CSS, so an
      // instant write has to force `auto` itself or the browser animates it.
      const previousScrollBehavior = scroller.style.scrollBehavior
      scroller.style.scrollBehavior = 'auto'
      scroller.scrollTop = 0
      scroller.style.scrollBehavior = previousScrollBehavior
    }

    if (waitForNoteSwitch) {
      window.requestAnimationFrame(() => window.requestAnimationFrame(reset))
    } else {
      reset()
    }
  }, [previewScrollRef, scrollEditorToAnchor])

  // The links' navigation, forwarded through refs: `components` must exist
  // before the pane they are drawn in, the navigation needs that pane, and
  // its identity follows `activateNote`'s and through it callbacks elsewhere
  // in the section. A click reads the ref, so it always runs the latest one,
  // while `components` is built once.
  const navigateToInternalPreviewLinkRef = useRef<(target: ParsedInternalPreviewLink) => void>(() => {})
  const navigateToInternalNoteLinkRef = useRef<(target: ParsedInternalNoteLink) => void>(() => {})

  // Same ref-forwarding reason as the two navigation callbacks above:
  // applyProgrammaticEditorText (and so handleToggleChecklistAtLine, which
  // closes over it) isn't keystroke-stable, so forwarding through a ref
  // keeps previewMarkdownComponents' own memo -- and every currently-
  // mounted PreviewMarkdownBlock -- from treating it as "changed" on every
  // keystroke.
  const handleToggleChecklistAtLineRef = useRef(handleToggleChecklistAtLine)
  useEffect(() => {
    handleToggleChecklistAtLineRef.current = handleToggleChecklistAtLine
  }, [handleToggleChecklistAtLine])

  // Recomputes only when isViewingAutoOpenItemsChapter/isActiveNoteEditable
  // flip or the active note switches (handleToggleOpenItem's own identity
  // only changes with activeNoteId) -- never on an individual checkbox
  // toggle, since the toggle store's own reference never changes and its
  // per-line subscriptions (see OpenItemCheckbox) are what actually
  // propagate an Open-Items toggle to the screen; a regular-preview toggle
  // instead changes the block's own `text` (see handleToggleChecklistAtLine),
  // which is what re-renders that one block. No ref-forwarding needed for
  // handleToggleOpenItem the way the navigation callbacks (and
  // handleToggleChecklistAtLine) above need it: that pattern exists
  // specifically to keep a memo stable across per-keystroke churn, and
  // handleToggleOpenItem doesn't change on a keystroke.
  const previewMarkdownComponents = useMemo(
    () => createPreviewMarkdownComponents(
      (target) => navigateToInternalPreviewLinkRef.current(target),
      (target) => navigateToInternalNoteLinkRef.current(target),
      isViewingAutoOpenItemsChapter ? {
        isChecked: openItemsToggleStoreRef.current!.isChecked,
        subscribe: openItemsToggleStoreRef.current!.subscribeToLine,
        onToggle: handleToggleOpenItem,
      } : undefined,
      (!isViewingAutoOpenItemsChapter && isActiveNoteEditable)
        ? (sourceLine) => handleToggleChecklistAtLineRef.current(sourceLine)
        : undefined,
    ),
    [isViewingAutoOpenItemsChapter, handleToggleOpenItem, isActiveNoteEditable],
  )

  // An empty needle is the plugin's own "highlight nothing" -- see
  // isSearchHighlightActive for why a hidden find panel highlights nothing.
  const highlightFindText = isSearchHighlightActive ? documentFindDirective.findText : ''
  const previewSearchHighlightPlugin = useMemo(
    () => createPreviewSearchHighlightRehypePlugin(highlightFindText, findMatching),
    [highlightFindText, findMatching],
  )

  const { scrollToAnchor, ...pane } = useReaderPane({
    activeNoteId,
    isPreviewMode,
    components: previewMarkdownComponents,
    searchHighlightPlugin: previewSearchHighlightPlugin,
    previewScrollRef,
    readDisplayedText,
    displayedTextKey,
    previewScrollToSourceLineRef,
    previewDocumentPositionRef,
    previewBlockSplitCacheRef,
    onPreviewCommitted,
    noteSizeThresholdBlocks,
    forceCharacterScrollbarThumb,
    isPreviewSettleHolding,
  })

  // Resolves a raw href anchor fragment to whichever of the app's two
  // independent anchor mechanisms it belongs to: an automatic, on-the-fly
  // heading anchor (`heading:`-prefixed, per parseHeadingAnchorFragment --
  // resolved by re-deriving the target note's headings fresh each time,
  // never by scanning for literal markup) or a manual `[Anchor Text](#id)`
  // definition (resolved the original way, by scanning for that literal
  // markup). Both resolve to the same shape -- "given some text, which
  // source line (if any) does this anchor land on" plus "how to scroll/flash
  // that target once found" -- so every navigation call site below can stay
  // anchor-mechanism-agnostic.
  const resolveAnchorTarget = useCallback((anchorId: string) => {
    const isHeading = parseHeadingAnchorFragment(anchorId) !== null
    const resolveLine = (text: string) => resolveAnchorSourceLine(text, anchorId)

    // Which pane to land in is decided at scroll time, not at click time --
    // and, on a note switch, two frames later still. Following a link out of
    // the auto-TOC chapter is exactly the case that needs this: that chapter
    // is always forced into preview, so the mode this hook rendered with is
    // "preview" no matter what mode the target note will actually open in,
    // and the flip back to the reader's own mode has to have committed
    // before the branch is taken.
    // A note switch is exactly the case with nothing to orient, so it is
    // also exactly the case that must not animate: smooth scrolling is what
    // shows a reader how the place they were relates to the place they asked
    // for, which only means anything inside one document. `waitForNoteSwitch`
    // already is "this activated a different note", so it doubles as the
    // instant flag.
    const scrollTo = (sourceLine: number, waitForNoteSwitch: boolean, expectedNoteId: string | null = null) => {
      // A heading jump never animates, even inside the note the reader is
      // already in. The orientation argument for animating a same-note jump is
      // about landing on a point in prose -- watching the travel relates where
      // you were to where you asked to go. A heading is not a point in prose:
      // it is a labelled destination, and a table of contents is a menu of
      // them, so the useful thing is simply to arrive.
      const instant = waitForNoteSwitch || isHeading
      const dispatch = () => {
        if (!isPreviewModeRef.current) {
          scrollEditorToAnchor(resolveLine, expectedNoteId, instant, isHeading ? 'top' : 'center')
          return
        }
        scrollToAnchor(anchorId, sourceLine, waitForNoteSwitch, instant)
      }

      if (waitForNoteSwitch) {
        window.requestAnimationFrame(() => window.requestAnimationFrame(dispatch))
      } else {
        dispatch()
      }
    }

    return { resolveLine, scrollTo }
  }, [scrollToAnchor, scrollEditorToAnchor])

  // Shared by both the direct-note and chapter branches of
  // navigateToInternalPreviewLink below: activates `targetNoteId` (unless
  // already active) then either scrolls to `anchorId` within it or, on a
  // genuine note switch with no anchor, resets to the top.
  const activateAndScroll = useCallback((targetNoteId: string, contentTextForExistenceCheck: string, anchorId: string | null) => {
    const isAlreadyActive = targetNoteId === activeNoteId
    const anchorTarget = anchorId !== null ? resolveAnchorTarget(anchorId) : null

    // Resolved *before* activation, not after, so the note can be opened
    // already sitting on it -- see activateNote's overrideSourceAnchorLine.
    // Resolving after (which is all the follow-up below can do) means the
    // note first restores wherever it was last left, and only then moves.
    const preResolvedLandingLine = !isAlreadyActive && anchorTarget !== null
      ? anchorTarget.resolveLine(contentTextForExistenceCheck)
      : null
    const preResolvedLandingOffset = preResolvedLandingLine !== null
      ? resolveOffsetForSourceLine(normalizeInternalText(contentTextForExistenceCheck), preResolvedLandingLine)
      : undefined
    const followUp = () => {
      if (anchorTarget !== null) {
        // Once the target note is active, its own live text is what
        // previewBlocks actually reflects -- not the (possibly stale)
        // stored contentText used for the existence check at the call site.
        const anchorSourceText = isAlreadyActive
          ? readEditorText()
          : contentTextForExistenceCheck
        const sourceLine = anchorTarget.resolveLine(anchorSourceText)
        if (sourceLine !== null) anchorTarget.scrollTo(sourceLine, !isAlreadyActive, targetNoteId)
      } else if (!isAlreadyActive) {
        // Already-active notes stay wherever the reader currently is —
        // only a genuine note switch resets to the top.
        scrollPreviewToTop(true, targetNoteId)
      }
    }

    if (isAlreadyActive) {
      followUp()
    } else {
      void activateNote(
        targetNoteId,
        preResolvedLandingOffset,
        preResolvedLandingLine ?? undefined,
      ).then(followUp)
    }
  }, [activeNoteId, activateNote, resolveAnchorTarget, scrollPreviewToTop, readEditorText])

  // Resolves and follows a `$`, `$#anchor-id`, `$NOTE-ID`,
  // `$NOTE-ID#anchor-id`, `$NOTE-ID§CHAPTER-ID`, or
  // `$NOTE-ID§CHAPTER-ID#anchor-id` preview link (also `$§CHAPTER-ID...`, a
  // chapter of "this note"). Broken destinations (unknown note/chapter ID,
  // missing anchor) are silently ignored rather than partially navigating.
  const navigateToInternalPreviewLink = useCallback((target: ParsedInternalPreviewLink) => {
    // `contextNote` is the note a `§CHAPTER-ID` segment (if present) is
    // scoped to, or the direct navigation target if there's no chapter
    // segment -- explicit via noteIdRaw, or "this note" when it's null.
    // "This note" means the *parent* when the active note is itself a
    // chapter (chapterParentId), not the literal activeNoteId -- a chapter
    // can never have chapters of its own, so resolving `$§CHAPTER-ID` while
    // viewing one against its own id would always look up an empty chapter
    // list. Matches menuIdentityNoteId's own derivation in EditorSection.tsx.
    let contextNote: NoteSummary | undefined
    if (target.noteIdRaw !== null) {
      // `$12` means the auto id `$12`: the link's own sigil doubles as the
      // id's first character, so the raw text after it has to be resolved back
      // to the stored form before lookup (store/assignedIds.ts).
      const normalizedTarget = normalizeInternalIdForLookup(resolveLinkedNoteId(target.noteIdRaw))
      // The User Guide family is excluded here for the same reason it is
      // excluded from every sidebar list: it is not a note the user reaches by
      // naming it. The window control is the only route in, and a second one
      // is what made "one guide across all slots" something to defend rather
      // than something that holds. Its own chapters address each other by
      // internal id instead (navigateToInternalNoteLink below).
      contextNote = notesRef.current.find((note) => (
        note.assignedId
        && !HELP_GUIDE_NOTE_IDS.has(note.id)
        && normalizeInternalIdForLookup(note.assignedId) === normalizedTarget
      ))
      if (!contextNote) return
    } else if (activeNoteId) {
      const activeNote = notesRef.current.find((note) => note.id === activeNoteId)
      // chapterParentId is null for a chapter currently detached (Trash, or
      // an Archive fold-out row) -- see NoteSummary.detachedChapterParentId's
      // own doc comment -- so it isn't enough alone to resolve one opened
      // directly from one of those rows back to its real parent.
      const resolvedChapterParentId = activeNote?.chapterParentId ?? activeNote?.detachedChapterParentId
      const contextNoteId = activeNote?.chapterOnly && resolvedChapterParentId ? resolvedChapterParentId : activeNoteId
      contextNote = notesRef.current.find((note) => note.id === contextNoteId)
    }

    if (target.chapterIdRaw !== null) {
      if (!contextNote || !window.thockdownChapters) return
      const parentNoteId = contextNote.id
      const normalizedChapterTarget = normalizeInternalIdForLookup(resolveLinkedChapterId(target.chapterIdRaw))
      void window.thockdownChapters.listChapters(parentNoteId).then((chapters) => {
        // This `$NOTE-ID§CHAPTER-ID` scheme is purely for hand-typed,
        // user-facing links -- matches only an explicitly user-assigned
        // chapterId (setChapterId). The auto-generated TOC/Open Items
        // chapters never produce one of these at all; they use the
        // separate, internal-only `@noteId` scheme instead (see
        // internalNoteLinks.ts and navigateToInternalNoteLink below), which
        // needs no assigned id and so has no business here.
        const chapterEntry = chapters.find((entry) => entry.chapterId && normalizeInternalIdForLookup(entry.chapterId) === normalizedChapterTarget)
        if (!chapterEntry) return
        const chapterContentText = readNoteContent(chapterEntry.chapterNoteId)
        if (target.anchorId !== null && resolveAnchorTarget(target.anchorId).resolveLine(chapterContentText) === null) return
        activateAndScroll(chapterEntry.chapterNoteId, chapterContentText, target.anchorId)
      })
      return
    }

    if (target.noteIdRaw !== null) {
      if (!contextNote) return
      const targetContentText = readNoteContent(contextNote.id)
      if (target.anchorId !== null && resolveAnchorTarget(target.anchorId).resolveLine(targetContentText) === null) return
      activateAndScroll(contextNote.id, targetContentText, target.anchorId)
      return
    }

    // No noteIdRaw and no chapterIdRaw means "this note" (a bare `$` or `$#anchor-id`).
    if (target.anchorId === null || !activeNoteId) return
    const currentText = readEditorText()
    const anchorTarget = resolveAnchorTarget(target.anchorId)
    const sourceLine = anchorTarget.resolveLine(currentText)
    if (sourceLine === null) return
    anchorTarget.scrollTo(sourceLine, false)
  }, [activeNoteId, activateAndScroll, resolveAnchorTarget, readEditorText, readNoteContent])

  // Resolves and follows an `@noteId[#fragment]` app-authored link -- the
  // addressing scheme of content this app writes rather than the user
  // (internalNoteLinks.ts): the auto-generated TOC/Open Items chapters, and
  // the shipped User Guide's own cross-references. Entirely separate from
  // navigateToInternalPreviewLink above: the target note is identified
  // directly by its own real, permanent id, no assignedId/chapterId lookup
  // involved at all, so it never fails just because the user hasn't assigned
  // one -- which is exactly why the guide can drop its own `$HELP` id and
  // still navigate itself (see electron/help/helpGuideContent.ts).
  //
  // A fragment goes through the SAME resolveAnchorTarget the `$` scheme uses,
  // rather than a second, narrower copy of anchor resolution. It used to
  // accept only a heading-derived `heading:` fragment, on the reasoning that
  // a manual `[Anchor Text](#id)` anchor is something a user types and
  // nothing generated is user-typed. The guide's prose is hand-authored and
  // uses manual anchors, so that reasoning no longer holds -- and the
  // prefix already distinguishes the two cases, so one resolver covers both.
  const navigateToInternalNoteLink = useCallback((target: ParsedInternalNoteLink) => {
    const targetContentText = readNoteContent(target.noteId)
    if (target.fragment === null) {
      activateAndScroll(target.noteId, targetContentText, null)
      return
    }
    if (resolveAnchorTarget(target.fragment).resolveLine(targetContentText) === null) return
    activateAndScroll(target.noteId, targetContentText, target.fragment)
  }, [activateAndScroll, readNoteContent, resolveAnchorTarget])
  useEffect(() => {
    navigateToInternalPreviewLinkRef.current = navigateToInternalPreviewLink
  }, [navigateToInternalPreviewLink])

  useEffect(() => {
    navigateToInternalNoteLinkRef.current = navigateToInternalNoteLink
  }, [navigateToInternalNoteLink])

  // A link to a file beside this one opens it, then goes to the place it names as any link to a note does.
  const remoteImagesAllowed = useRemoteImagesAllowed()
  const surroundings = useMemo(() => externalPath === null ? null : fileSurroundings(externalPath, remoteImagesAllowed, (path, fragment) => {
    void openNoteFile(path).then((noteId) => {
      if (noteId !== null && fragment !== null) navigateToInternalNoteLinkRef.current({ noteId, fragment })
    })
  }), [externalPath, remoteImagesAllowed, openNoteFile])

  return {
    ...pane,
    previewMarkdownElement: <NoteSurroundingsContext.Provider value={surroundings}>{pane.previewMarkdownElement}</NoteSurroundingsContext.Provider>,
  }
}
