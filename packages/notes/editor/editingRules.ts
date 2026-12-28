import { resolveMarkdownChecklistCaretClickToggleTransform } from './ChecklistCaretClickTogglePolicy'
import { resolveMarkdownChecklistTypeoverTransform } from './ChecklistTypingTransformPolicy'
import type { EditorBindings, EditorTransformResult } from './EditorContract'
import { resolveMarkdownEnterTransform } from './EnterTransformPolicy'
import { indentSelectionByStep, isOffsetInFencedCodeBlock, resolveMarkdownSelectionContext, type InlineStateLineCache } from './MarkdownContext'
import { resolveImageArrowTransform, resolveImageClearLayoutTransform } from './MarkdownImageTransforms'
import {
  resolveTableCellDrop,
  resolveTableCharacterTransform,
  resolveTableDeleteColumnTransform,
  resolveTableDeleteTransform,
  resolveTableDividerDigitTransform,
  resolveTableDividerPress,
  resolveTableEnterTransform,
  resolveTableMoveTransform,
  resolveTableTabTransform,
} from './MarkdownTableTransforms'
import { toggleLineHeading, toggleList, toggleTextDecoration } from './ToolbarTransforms'
import { buildTransformResult } from './TransformResult'

/*
 * WHAT A KEY OR A CLICK DOES TO THE TEXT, beyond what it does in any editor:
 * Tab and Shift+Tab, Enter in a list or a table, the formatting shortcuts, a
 * character typed over a checkbox, a press on a checkbox or a table's divider,
 * moving rows, columns and images. The same in every app; each spreads these
 * into the bindings of the note it shows.
 *
 * `text` is canonical by construction: CanonicalTextFilter.ts is the
 * document's ingress invariant. Normalizing it again here would cost the whole
 * document on every keypress, and would be unsound in exactly the case where
 * it did anything, since `selection` indexes the document as it is.
 */

export type EditingRules = Required<Pick<
  EditorBindings,
  | 'onTabIndentTransform'
  | 'onMarkdownShortcutTransform'
  | 'onCharacterInsertTransform'
  | 'onCaretClickTransform'
  | 'onEnterTransform'
  | 'onModifiedBackspaceTransform'
  | 'onTableCellDropTransform'
  | 'onModifiedArrowTransform'
>>

export interface EditingRulesOptions {
  /** Whether the text on screen is a note that may be changed now. */
  isEditable: () => boolean
  /** The note's inline-state cache, or null: with it a code-block check reads the caret's own line. */
  inlineCache: () => InlineStateLineCache | null
  /** The heading level a line without one is given. */
  lastHeadingLevel: () => number
  /** Enter was pressed in the text, whatever it goes on to do. */
  onEnter?: () => void
}

export function createEditingRules({ isEditable, inlineCache, lastHeadingLevel, onEnter }: EditingRulesOptions): EditingRules {
  /**
   * The table transforms' code-block check, bound to one text: a scan of the
   * caret's own line when the cache is current, and the whole-document ground
   * truth when it is not.
   */
  const isInFence = (text: string) => (offset: number) => isOffsetInFencedCodeBlock(text, offset, inlineCache())

  return {
    onTabIndentTransform: ({ shiftKey, text, selection }) => {
      if (!isEditable()) return null
      const tableNext = resolveTableTabTransform({ shiftKey, text, selection }, isInFence(text))
      if (tableNext) return tableNext

      const lineContext = resolveMarkdownSelectionContext(text, selection).line

      if (lineContext.headingLevel > 0) {
        const nextHeadingLevel = shiftKey
          ? Math.max(1, lineContext.headingLevel - 1)
          : Math.min(6, lineContext.headingLevel + 1)

        if (nextHeadingLevel !== lineContext.headingLevel) {
          const nextLineText = lineContext.lineText.replace(
            /^(\s*(?:>\s*)*)#{1,6}(?=\s|$)/,
            `$1${'#'.repeat(nextHeadingLevel)}`,
          )

          if (nextLineText !== lineContext.lineText) {
            const markerMatch = lineContext.lineText.match(/^(\s*(?:>\s*)*)#{1,6}/)
            const markerStart = lineContext.lineStart + (markerMatch ? markerMatch[1].length : 0)
            const oldMarkerEnd = markerStart + lineContext.headingLevel
            const headingDelta = nextHeadingLevel - lineContext.headingLevel

            const remapSelectionOffset = (offset: number) => {
              if (offset <= markerStart) return offset
              if (offset <= oldMarkerEnd) {
                const relative = offset - markerStart
                return markerStart + Math.min(relative, nextHeadingLevel)
              }
              return offset + headingDelta
            }

            // The edit is the heading line and nothing else, so its length
            // delta is the whole difference the remap has to account for.
            const nextLength = text.length + (nextLineText.length - lineContext.lineText.length)
            const nextAnchor = Math.max(0, Math.min(nextLength, remapSelectionOffset(selection.anchor)))
            const nextFocus = Math.max(0, Math.min(nextLength, remapSelectionOffset(selection.focus)))

            return buildTransformResult(
              text,
              { from: lineContext.lineStart, to: lineContext.lineEndExclusive, insert: nextLineText },
              {
                anchor: nextAnchor,
                focus: nextFocus,
                start: Math.min(nextAnchor, nextFocus),
                end: Math.max(nextAnchor, nextFocus),
                isCollapsed: nextAnchor === nextFocus,
              },
            )
          }
        }
      }

      const direction = shiftKey ? 'outdent' : 'indent'
      const next = indentSelectionByStep(text, selection, direction, 3)

      const didTextChange = next.text !== text
      const didSelectionChange =
        next.selection.anchor !== selection.anchor ||
        next.selection.focus !== selection.focus

      if (!didTextChange && !didSelectionChange) {
        return null
      }

      return next
    },
    onMarkdownShortcutTransform: ({ shortcut, text, selection }) => {
      if (!isEditable()) return null
      let next: EditorTransformResult | null = null

      if (shortcut === 'bold' || shortcut === 'italic' || shortcut === 'strikethrough') {
        next = toggleTextDecoration(text, selection, shortcut)
      } else if (shortcut === 'heading-toggle') {
        next = toggleLineHeading(text, selection, lastHeadingLevel())
      } else if (shortcut === 'unordered-list') {
        next = toggleList(text, selection, 'bulleted')
      } else if (shortcut === 'ordered-list') {
        next = toggleList(text, selection, 'numbered')
      }

      return next
    },
    onCharacterInsertTransform: ({ char, text, selection }) => {
      if (!isEditable()) return null
      const next = resolveTableCharacterTransform({ char, text, selection }, isInFence(text))
        ?? resolveTableDividerDigitTransform({ char, text, selection }, isInFence(text))
        ?? resolveMarkdownChecklistTypeoverTransform({
          char,
          text,
          selection,
        })
      return next
    },
    onCaretClickTransform: ({ text, selection, clickOffset }) => {
      if (!isEditable()) return null
      const divider = resolveTableDividerPress({ text, clickOffset }, isInFence(text))
      if (divider) {
        return {
          click: () => divider.click,
          hold: () => divider.hold,
        }
      }
      const next = resolveMarkdownChecklistCaretClickToggleTransform({
        text,
        selection,
        clickOffset,
      })
      return next ? { click: () => next } : null
    },
    onEnterTransform: (event) => {
      if (!isEditable()) return null
      onEnter?.()
      // The note's shared inline-state cache turns Enter's fenced-code
      // check from a scan of everything before the caret into a scan of the
      // caret's own line. Verified against the text inside applyMarkdownEnter,
      // so a cache that has fallen behind costs correctness nothing.
      const isPlainEnter = !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey
      const next = (isPlainEnter ? resolveTableEnterTransform(event, isInFence(event.text)) : null)
        ?? resolveMarkdownEnterTransform(event, inlineCache())
      return next
    },
    onModifiedBackspaceTransform: ({ modifier, text, selection }) => {
      if (!isEditable()) return null
      const next = modifier === 'ctrl-shift'
        ? resolveTableDeleteColumnTransform({ text, selection }, isInFence(text))
        : resolveTableDeleteTransform({ modifier, text, selection }, isInFence(text))
          ?? (modifier === 'shift' ? resolveImageClearLayoutTransform({ text, selection }, isInFence(text)) : null)
      return next
    },
    onTableCellDropTransform: ({ text, selection, targetOffset }) => {
      if (!isEditable()) return null
      const drop = resolveTableCellDrop({ text, selection, targetOffset }, isInFence(text))
      return drop ? drop.result : null
    },
    onModifiedArrowTransform: ({ direction, text, selection }) => {
      if (!isEditable()) return null
      // A table's keys win over an image's: an image inside a table cell is
      // shaped in the preview, and its row and column still move here.
      const next = resolveTableMoveTransform({ direction, text, selection }, isInFence(text))
        ?? resolveImageArrowTransform({ direction, text, selection }, isInFence(text))
      return next
    },
  }
}
