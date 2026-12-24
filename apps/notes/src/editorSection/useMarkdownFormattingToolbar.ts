import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import type { MutableRefObject } from 'react'
import { isOffsetInFencedCodeBlock, resolveMarkdownSelectionContextIncremental, type InlineStateLineCache } from '../editor/MarkdownContext'
import { isTableLine } from '../editor/MarkdownTable'
import { resolveTableToolbarTransform } from '../editor/MarkdownTableTransforms'
import type { EditorSelectionState, EditorTextEdit, EditorTransformResult } from '../editor/EditorContract'
import {
  applyHeadingLevel,
  insertHorizontalRule as horizontalRuleTransform,
  toggleBlockquoteLines,
  toggleCodeBlock,
  toggleLineHeading,
  toggleList,
  toggleTextDecoration,
  toggleWrappedMarker,
  type ListKind,
  type TextDecorationFormat,
} from '../editor/ToolbarTransforms'
import { slugifyAnchorId } from '../shared/tableOfContentsText'
import { insertTableOfContentsBlock, noteHasTableOfContents, removeTableOfContents, type TableOfContentsLevels } from '../editor/noteTableOfContents'

export interface UseMarkdownFormattingToolbarOptions {
  activeNoteId: string | null
  /** The section's live text, read when needed, and its version -- never the string itself (see useDisplayedNoteText.ts). */
  readEditorText: () => string
  editorTextVersion: number
  editorSelection: EditorSelectionState
  latestEditorSelectionRef: MutableRefObject<EditorSelectionState>
  applyProgrammaticEditorText: (nextText: string, selectionStart?: number, selectionEnd?: number) => void
  /** The section's shared markdown inline-state cache and the edit that produced the current text -- see EditorSection.tsx, which owns them, and useEditorSectionMount, which writes them. */
  markdownInlineCacheRef: MutableRefObject<InlineStateLineCache | null>
  markdownEditRef: MutableRefObject<{ previousText: string; edit: EditorTextEdit } | null>
  /** The level a heading gets where none stands above it: the last one the caret was in or a button applied. Shared with the heading shortcut (useEditorSectionMount). */
  lastHeadlineLevelRef: MutableRefObject<number>
  /** Builds "Insert Link"'s prefilled target, read fresh on every call -- see App.tsx's `getLinkTargetPrefill` doc comment. Optional so this hook stays usable without it (falls back to the old literal `url` placeholder). */
  getLinkTargetPrefill?: () => string
  /** Fired with the freshly-generated anchor id whenever applyAnchor sets one, so the caller can remember where it lives for later link prefills. */
  onAnchorCreated?: (anchorId: string) => void
  /** The active note's title level and the level its table of contents is headed at (editor/noteTableOfContents.ts). */
  tableOfContentsLevels: TableOfContentsLevels
}

export interface UseMarkdownFormattingToolbarResult {
  activeDecorationFormats: Set<TextDecorationFormat>
  activeHeadingLevel: number
  isChecklistActive: boolean
  isBulletedListActive: boolean
  isNumberedListActive: boolean
  isBlockquoteActive: boolean
  isCodeBlockActive: boolean
  isInlineCodeActive: boolean
  isTableOfContentsActive: boolean
  /** True while the caret is in a table line outside code: the table button then tidies the table rather than starting one. */
  isTableActive: boolean
  applyTextDecoration: (format: TextDecorationFormat) => void
  applyHeading: (level: 1 | 2 | 3 | 4 | 5 | 6) => void
  toggleCurrentLineHeading: () => void
  toggleBulletedList: () => void
  toggleNumberedList: () => void
  toggleChecklistList: () => void
  toggleBlockquote: () => void
  applyLink: () => void
  /** Leaves an empty image, `![]()`, with the caret between the parentheses (a selection becomes its alt text). */
  insertImagePlaceholder: () => void
  applyAnchor: () => void
  applyInlineCode: () => void
  applyCodeBlock: () => void
  insertHorizontalRule: () => void
  /** Starts a table, or tidies the one the caret is in (MarkdownTableTransforms.ts's resolveTableToolbarTransform). */
  applyTable: () => void
  toggleTableOfContents: () => void
}

/**
 * The markdown formatting toolbar's logic (bold/italic/strikethrough,
 * headings, lists, checklist, blockquote, code, link, horizontal rule): which
 * formats the caret is in, and the buttons' actions, each a transform of
 * editor/ToolbarTransforms.ts applied to the note.
 */
export function useMarkdownFormattingToolbar({
  activeNoteId,
  readEditorText,
  editorTextVersion,
  editorSelection,
  latestEditorSelectionRef,
  applyProgrammaticEditorText,
  markdownInlineCacheRef,
  markdownEditRef,
  lastHeadlineLevelRef,
  getLinkTargetPrefill,
  onAnchorCreated,
  tableOfContentsLevels: { titleLevel: tocTitleLevel, tocLevel },
}: UseMarkdownFormattingToolbarOptions): UseMarkdownFormattingToolbarResult {
  // This memo re-runs on literally every keystroke (the text version
  // changes each edit) to keep the toolbar's active-format highlighting
  // live -- resolveMarkdownSelectionContext's inline-state/line-index scan
  // is O(document length), which made this the confirmed dominant per-
  // keystroke cost on a huge document (measured via scripts/perf/
  // measureInputLag.mjs). resolveMarkdownSelectionContextIncremental reuses
  // this hook's own previous call instead of rescanning from the document
  // start every time -- see MarkdownContext.ts for the caching strategy.
  // Cache committed in a layout effect below, not here, so it never updates
  // during a render React might discard (Strict Mode's double-invoke),
  // matching usePreviewMarkdownRendering.tsx's identical pattern for its
  // own incremental cache.
  //
  // What it returns is FLAGS, never the resolver's result. The result carries
  // the inline-state cache (the whole text and its line array) and the caret's
  // line text, which is a substring -- and V8 keeps a long substring as a
  // slice of its parent, so holding the line holds the document. Either one
  // as a variable of this hook would be captured by the callbacks below and
  // retained once per edit (see useDisplayedNoteText.ts). The cache instead
  // goes into a private ref and is committed by the layout effect below;
  // it is verified against the text by every reader, so a render React later
  // discards only leaves a valid cache for some other text behind.
  const pendingInlineCacheRef = useRef<InlineStateLineCache | null>(null)
  const selectionFlags = useMemo(
    () => {
      const { context, cache } = resolveMarkdownSelectionContextIncremental(
        readEditorText(),
        editorSelection,
        markdownInlineCacheRef.current,
        markdownEditRef.current,
      )
      pendingInlineCacheRef.current = cache
      const { inline, line } = context
      const isChecklistActive = /^\s*(?:>\s*)*[-*+]\s+\[[ xX]\]\s+/.test(line.lineText)
      return {
        inBold: inline.inBold,
        inItalic: inline.inItalic,
        inStrikethrough: inline.inStrikethrough,
        activeHeadingLevel: line.headingLevel,
        isChecklistActive,
        isBulletedListActive: line.listKind === 'unordered' && !isChecklistActive,
        isNumberedListActive: line.listKind === 'ordered',
        isBlockquoteActive: line.blockquoteDepth > 0,
        isCodeBlockActive: inline.inFencedCodeBlock,
        isInlineCodeActive: inline.inInlineCode,
        isTableActive: isTableLine(line.lineText) && !inline.inFencedCodeBlock,
      }
    },
    // markdownInlineCacheRef/markdownEditRef are refs on purpose: they are
    // caches, not inputs. Their contents never change what this computes,
    // only how fast it gets there, so re-running on their identity would be
    // noise. The cache is verified against the text inside the resolver and
    // falls back when it does not match. editorTextVersion is not read: it is
    // the signal that readEditorText's answer changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [readEditorText, editorTextVersion, editorSelection],
  )
  useLayoutEffect(() => {
    if (pendingInlineCacheRef.current) markdownInlineCacheRef.current = pendingInlineCacheRef.current
  }, [markdownInlineCacheRef, selectionFlags])

  const activeDecorationFormats = useMemo(() => {
    const active = new Set<TextDecorationFormat>()

    if (selectionFlags.inBold) {
      active.add('bold')
    }
    if (selectionFlags.inItalic) {
      active.add('italic')
    }
    if (selectionFlags.inStrikethrough) {
      active.add('strikethrough')
    }

    return active
  }, [selectionFlags])

  const {
    activeHeadingLevel,
    isChecklistActive,
    isBulletedListActive,
    isNumberedListActive,
    isBlockquoteActive,
    isCodeBlockActive,
    isInlineCodeActive,
  } = selectionFlags

  useEffect(() => {
    if (activeHeadingLevel > 0) {
      lastHeadlineLevelRef.current = activeHeadingLevel
    }
  }, [activeHeadingLevel, lastHeadlineLevelRef])

  /** Applies one of the toolbar's transforms to the note at its selection. */
  const applyTransform = useCallback((transform: (text: string, selection: EditorSelectionState) => EditorTransformResult) => {
    if (!activeNoteId) return
    const next = transform(readEditorText(), latestEditorSelectionRef.current)
    applyProgrammaticEditorText(next.text, next.selection.anchor, next.selection.focus)
  }, [activeNoteId, applyProgrammaticEditorText, latestEditorSelectionRef, readEditorText])

  const applyTextDecoration = useCallback((format: TextDecorationFormat) => (
    applyTransform((text, selection) => toggleTextDecoration(text, selection, format))
  ), [applyTransform])

  const applyHeading = useCallback((level: 1 | 2 | 3 | 4 | 5 | 6) => {
    lastHeadlineLevelRef.current = level
    applyTransform((text, selection) => applyHeadingLevel(text, selection, level))
  }, [applyTransform, lastHeadlineLevelRef])

  const toggleCurrentLineHeading = useCallback(() => (
    applyTransform((text, selection) => toggleLineHeading(text, selection, lastHeadlineLevelRef.current))
  ), [applyTransform, lastHeadlineLevelRef])

  const applyList = useCallback((kind: ListKind) => (
    applyTransform((text, selection) => toggleList(text, selection, kind))
  ), [applyTransform])
  const toggleBulletedList = useCallback(() => applyList('bulleted'), [applyList])
  const toggleNumberedList = useCallback(() => applyList('numbered'), [applyList])
  const toggleChecklistList = useCallback(() => applyList('checklist'), [applyList])
  const toggleBlockquote = useCallback(() => applyTransform(toggleBlockquoteLines), [applyTransform])

  const applyLink = useCallback(() => {
    const target = getLinkTargetPrefill?.() ?? 'url'
    applyTransform((text, selection) => toggleWrappedMarker(text, selection, '[', `](${target})`, 'link'))
  }, [applyTransform, getLinkTargetPrefill])

  const insertImagePlaceholder = useCallback(() => {
    if (!activeNoteId) return
    const sourceText = readEditorText()
    const { start, end } = editorSelection
    const alt = sourceText.slice(start, end).replace(/[[\]\n]/g, ' ')
    const caret = start + alt.length + 4
    applyProgrammaticEditorText(`${sourceText.slice(0, start)}![${alt}]()${sourceText.slice(end)}`, caret, caret)
  }, [activeNoteId, applyProgrammaticEditorText, editorSelection, readEditorText])

  const applyAnchor = useCallback(() => {
    if (!activeNoteId) return
    // Nothing selected to derive a label/anchor id from -- unlike applyLink,
    // there's no sensible placeholder to fall back to here.
    if (editorSelection.isCollapsed) return

    const sourceText = readEditorText()
    const { start, end } = editorSelection
    const selectedText = sourceText.slice(start, end)
    const anchorId = slugifyAnchorId(selectedText)
    if (!anchorId) return

    const nextText = `${sourceText.slice(0, start)}[${selectedText}](#${anchorId})${sourceText.slice(end)}`
    const nextStart = start + 1
    const nextEnd = nextStart + selectedText.length
    applyProgrammaticEditorText(nextText, nextStart, nextEnd)
    onAnchorCreated?.(anchorId)
  }, [activeNoteId, applyProgrammaticEditorText, readEditorText, editorSelection, onAnchorCreated])

  const applyInlineCode = useCallback(() => (
    applyTransform((text, selection) => toggleWrappedMarker(text, selection, '`', '`', 'code'))
  ), [applyTransform])
  const applyCodeBlock = useCallback(() => applyTransform(toggleCodeBlock), [applyTransform])
  const insertHorizontalRule = useCallback(() => applyTransform(horizontalRuleTransform), [applyTransform])

  const applyTable = useCallback(() => {
    if (!activeNoteId) return

    const sourceText = readEditorText()
    const next = resolveTableToolbarTransform(
      { text: sourceText, selection: editorSelection },
      (offset) => isOffsetInFencedCodeBlock(sourceText, offset, markdownInlineCacheRef.current),
    )
    if (!next) return
    applyProgrammaticEditorText(next.text, next.selection.anchor, next.selection.focus)
  }, [activeNoteId, applyProgrammaticEditorText, editorSelection, markdownInlineCacheRef, readEditorText])

  // NOT debounced, and not a candidate for it. This looks like a passive
  // display -- it draws the is-active class on one toolbar button -- but it
  // also tells the reader whether a click inserts or removes, and a stale
  // value makes the button do the opposite of what it shows;
  // verifyChapterTocButtonFix catches exactly that, and did.
  //
  // Its cost is instead bounded by the necessary-condition guard inside
  // noteHasTableOfContents: a note with no table of contents at all -- almost
  // all of them -- is ruled out by one allocation-free substring scan.
  const isTableOfContentsActive = useMemo(
    () => {
      const text = readEditorText()
      return noteHasTableOfContents(
        text,
        tocTitleLevel,
        tocLevel,
        // selectionFlags' memo, which runs first in this same render whenever
        // the text changed, left its cache here; its line array is current
        // whenever its text matches -- unlike markdownInlineCacheRef, which is
        // only committed in a layout effect afterwards.
        pendingInlineCacheRef.current?.index.text === text
          ? pendingInlineCacheRef.current.index.lines
          : null,
      )
    },
    // editorTextVersion is not read: see selectionFlags above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [readEditorText, editorTextVersion, tocTitleLevel, tocLevel],
  )

  const toggleTableOfContents = useCallback(() => {
    if (!activeNoteId) return

    const sourceText = readEditorText()
    if (noteHasTableOfContents(sourceText, tocTitleLevel, tocLevel)) {
      applyProgrammaticEditorText(removeTableOfContents(sourceText, tocTitleLevel, tocLevel))
      return
    }

    applyProgrammaticEditorText(insertTableOfContentsBlock(sourceText, tocTitleLevel, tocLevel))
  }, [activeNoteId, applyProgrammaticEditorText, readEditorText, tocTitleLevel, tocLevel])

  return {
    activeDecorationFormats,
    activeHeadingLevel,
    isChecklistActive,
    isBulletedListActive,
    isNumberedListActive,
    isBlockquoteActive,
    isCodeBlockActive,
    isInlineCodeActive,
    isTableOfContentsActive,
    isTableActive: selectionFlags.isTableActive,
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
  }
}
