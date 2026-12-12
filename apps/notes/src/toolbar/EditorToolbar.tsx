import { encodeTooltip } from '@thockdown/interaction/tooltipContent'
import { useLayoutEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import type { UseMarkdownFormattingToolbarResult } from '../editorSection/useMarkdownFormattingToolbar'

/**
 * Picks the formatting group's layout from the room it actually has: full-size
 * buttons (a tab/chapter-bar icon button) on one row while they fit, mini
 * squares wrapping onto two rows when they don't. Both keep the same row
 * height, so the toolbar never changes shape as it switches.
 *
 * The threshold is measured, not a hardcoded breakpoint, because every term in
 * it -- button size, gaps, padding -- scales with the user's spacing setting,
 * and the button count changes whenever this file's JSX does.
 *
 * Those terms have to be the *full-size* layout's even while the compact one is
 * showing, or the question being asked ("would the full-size row fit?") would
 * be answered with the compact row's numbers, and the toolbar could never
 * decide to switch back. Reading them off the live toolbar can't do that, and
 * custom properties don't help either -- their computed value is an unresolved
 * token list, not a length. Hence the size probe: a hidden element (see
 * toolbar.css) carrying the full-size layout's button size, padding and button
 * gap as ordinary properties, which do resolve to pixels.
 */
function useFormattingToolbarCompact(toolbarRef: RefObject<HTMLDivElement | null>) {
  const [isCompact, setIsCompact] = useState(false)

  // Deliberately no dependency array: this re-measures after every render as
  // well as on every resize. The ResizeObserver alone would be enough in a
  // steady state, but at mount the toolbar hasn't been given its final grid
  // width yet, so the first measurement is against a width that's about to
  // change -- and anything that changes the spacing tokens re-renders without
  // necessarily resizing this element.
  useLayoutEffect(() => {
    const el = toolbarRef.current
    if (!el) return

    const measure = () => {
      // clientWidth is the padding box -- it already includes the toolbar's own
      // left/right padding, which is why requiredWidthPx below adds the padding
      // too and the two stay comparable. (Adding it to both sides instead let
      // the row overflow by a whole inset before this flipped, which looked
      // like the rightmost button being sliced off.)
      const availableWidthPx = el.clientWidth
      const probeEl = el.querySelector<HTMLElement>('.markdown-toolbar-size-probe')
      const groups = Array.from(el.querySelectorAll<HTMLElement>('.toolbar-group'))
      if (!availableWidthPx || !probeEl || !groups.length) return

      const probeStyles = getComputedStyle(probeEl)
      const buttonSizePx = parseFloat(probeStyles.width)
      const paddingXPx = 2 * parseFloat(probeStyles.paddingLeft)
      const buttonGapPx = parseFloat(probeStyles.columnGap) || 0
      const groupGapPx = parseFloat(getComputedStyle(el).columnGap) || 0
      if (!(buttonSizePx > 0)) return

      let requiredWidthPx = paddingXPx + groupGapPx * (groups.length - 1)
      for (const group of groups) {
        const buttonCount = group.querySelectorAll('button').length
        requiredWidthPx += buttonCount * buttonSizePx
          + Math.max(0, buttonCount - 1) * buttonGapPx
      }
      // Switching layouts changes neither the row height nor the toolbar's own
      // width, so this can't feed back into the observer (or the render) that
      // triggered it -- setIsCompact with an unchanged value is a no-op.
      setIsCompact(requiredWidthPx > availableWidthPx)
    }

    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  })

  return isCompact
}

export interface EditorToolbarProps extends UseMarkdownFormattingToolbarResult {
  /** The image button also turns the sidebar to the image library, to pick what goes in the empty image. */
  showImageLibrary: () => void
  isPreviewMode: boolean
  /** True while the active note is an auto-TOC/auto-Open-Items chapter, which is always shown in the reader and can't be switched to the editor. The formatting buttons stay visible but disabled, since their preview-mode behavior (switch to the editor) is impossible there. */
  isForcedPreview: boolean
  activeNoteId: string | null
  /** Flips the active section between editor and reader -- what every formatting button does instead of formatting while the section is in the reader. */
  toggleRenderViewMode: () => void
  /** Spell checking on (`features.spellCheck`) -- drives the top arm of the display-modes split button. Dark mode is F3 and the Layouts view's switch. */
  isSpellCheckOn: boolean
  toggleSpellCheck: () => void
  isDoubleSizeMode: boolean
  /** False while double size does not fit the screen: the mode is off, the button refuses, and its glyph dims. */
  isDoubleSizeAvailable: boolean
  handleToggleDoubleSizeMode: () => void
}

/**
 * The single global toolbar -- one instance for the whole app, a "remote
 * control" that always acts on the active section rather than one per
 * section. Sits in the `toolbar` grid cell, sharing the top row with
 * `window_control`; the tabbar/viewer rectangle below it is what actually
 * repeats per section.
 *
 * The formatting group is rendered in both edit and reader -- the
 * toolbar's shape shouldn't change under you just because the active section
 * flipped to the reader. In reader every one of those buttons is
 * re-purposed into "switch this section to the editor" (see `inEditMode`)
 * rather than being hidden or inert: the first click gets you somewhere the
 * button can actually work, the second click does the formatting.
 */
export function EditorToolbar({
  isPreviewMode,
  isForcedPreview,
  activeNoteId,
  toggleRenderViewMode,
  isSpellCheckOn,
  toggleSpellCheck,
  isDoubleSizeMode,
  isDoubleSizeAvailable,
  handleToggleDoubleSizeMode,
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
  toggleBulletedList,
  toggleNumberedList,
  toggleChecklistList,
  toggleBlockquote,
  applyLink,
  insertImagePlaceholder,
  showImageLibrary,
  applyAnchor,
  applyInlineCode,
  applyCodeBlock,
  insertHorizontalRule,
  applyTable,
  insertTableOfContents,
  toggleTableOfContents,
}: EditorToolbarProps) {
  const formattingToolbarRef = useRef<HTMLDivElement | null>(null)
  const isFormattingToolbarCompact = useFormattingToolbarCompact(formattingToolbarRef)

  /**
   * Wraps a formatting action so it only ever runs in the editor. While the
   * active section is in the reader the click leaves the document alone and
   * switches to the editor instead -- deliberately NOT "switch, then apply",
   * so a stray click on a rendered note can't silently edit it.
   */
  const inEditMode = (action: () => void) => () => {
    if (isPreviewMode) {
      toggleRenderViewMode()
      return
    }
    action()
  }

  // A forced-preview chapter can't leave reader at all, so the
  // preview-mode behavior above has nowhere to go -- disable rather than
  // leaving a row of buttons that do nothing when clicked.
  const formattingDisabled = !activeNoteId || (isPreviewMode && isForcedPreview)

  return (
    <section className="toolbar-grid" style={{ gridArea: 'toolbar' }} aria-label="Editor toolbar">
      <div className="display-modes">
        <div className="display-modes-split" role="group" aria-label="Spell check and double size controls">
          <button
            type="button"
            className={`btn-icon display-modes-split-btn spell-check${isSpellCheckOn ? ' is-active' : ''}`}
            data-tooltip={encodeTooltip({ intention: isSpellCheckOn ? 'Spell check off' : 'Spell check' })}
            aria-label="Spell check"
            aria-pressed={isSpellCheckOn}
            onClick={toggleSpellCheck}
          >
            <span className="fa-solid fa-spell-check" aria-hidden="true" />
          </button>
          <button
            type="button"
            className={`btn-icon display-modes-split-btn double-size${isDoubleSizeMode ? ' is-active' : ''}${isDoubleSizeAvailable ? '' : ' is-unavailable'}`}
            data-tooltip={encodeTooltip({ intention: isDoubleSizeMode ? 'Exit double size' : isDoubleSizeAvailable ? 'Double size' : 'Double size (no room)', shortcut: 'doubleSize' })}
            aria-label={isDoubleSizeMode ? 'Exit double size mode' : 'Enable double size mode'}
            aria-pressed={isDoubleSizeMode}
            onClick={handleToggleDoubleSizeMode}
          >
            <span className="double-size-glyph fa-solid fa-voicemail fa-rotate-180" aria-hidden="true" />
          </button>
        </div>
      </div>
      <div className="toolbar-container">
        <div
          className={`markdown-toolbar${isFormattingToolbarCompact ? ' is-compact' : ''}`}
          aria-label="Markdown toolbar"
          ref={formattingToolbarRef}
        >
          {/* Never painted -- carries the full-size layout's metrics for the fit
              measurement above. See toolbar.css. */}
          <span className="markdown-toolbar-size-probe" aria-hidden="true" />
          <div className="toolbar-group">
            <button
              type="button"
              className={`btn-icon ${activeDecorationFormats.has('bold') ? 'is-active' : ''}`}
              onClick={inEditMode(() => applyTextDecoration('bold'))}
              data-tooltip={encodeTooltip({ intention: 'Bold', shortcut: 'bold' })}
              aria-label="Bold"
              disabled={formattingDisabled}
            >
              <span className="fa-solid fa-bold" aria-hidden="true" />
            </button>
            <button
              type="button"
              className={`btn-icon ${activeDecorationFormats.has('italic') ? 'is-active' : ''}`}
              onClick={inEditMode(() => applyTextDecoration('italic'))}
              data-tooltip={encodeTooltip({ intention: 'Italic', shortcut: 'italic' })}
              aria-label="Italic"
              disabled={formattingDisabled}
            >
              <span className="fa-solid fa-italic" aria-hidden="true" />
            </button>
            <button
              type="button"
              className={`btn-icon ${activeDecorationFormats.has('strikethrough') ? 'is-active' : ''}`}
              onClick={inEditMode(() => applyTextDecoration('strikethrough'))}
              data-tooltip={encodeTooltip({ intention: 'Strikethrough', shortcut: 'strikethrough' })}
              aria-label="Strikethrough"
              disabled={formattingDisabled}
            >
              <span className="fa-solid fa-strikethrough" aria-hidden="true" />
            </button>
          </div>

          <div className="toolbar-group">
            <button type="button" className={`btn-icon ${activeHeadingLevel === 1 ? 'is-active' : ''}`} data-tooltip="Heading 1" aria-label="Heading 1" onClick={inEditMode(() => applyHeading(1))} disabled={formattingDisabled}>
              <span className="fa-solid fa-heading toolbar-heading-icon toolbar-heading-icon--h1" aria-hidden="true" />
            </button>
            <button type="button" className={`btn-icon ${activeHeadingLevel === 2 ? 'is-active' : ''}`} data-tooltip="Heading 2" aria-label="Heading 2" onClick={inEditMode(() => applyHeading(2))} disabled={formattingDisabled}>
              <span className="fa-solid fa-heading toolbar-heading-icon toolbar-heading-icon--h2" aria-hidden="true" />
            </button>
            <button type="button" className={`btn-icon ${activeHeadingLevel === 3 ? 'is-active' : ''}`} data-tooltip="Heading 3" aria-label="Heading 3" onClick={inEditMode(() => applyHeading(3))} disabled={formattingDisabled}>
              <span className="fa-solid fa-heading toolbar-heading-icon toolbar-heading-icon--h3" aria-hidden="true" />
            </button>
          </div>

          <div className="toolbar-group">
            <button type="button" className={`btn-icon ${isBulletedListActive ? 'is-active' : ''}`} data-tooltip={encodeTooltip({ intention: 'Bulleted list', shortcut: 'bulletedList' })} aria-label="Bulleted list" onClick={inEditMode(toggleBulletedList)} disabled={formattingDisabled}>
              <span className="fa-solid fa-list" aria-hidden="true" />
            </button>
            <button type="button" className={`btn-icon ${isNumberedListActive ? 'is-active' : ''}`} data-tooltip={encodeTooltip({ intention: 'Numbered list', shortcut: 'numberedList' })} aria-label="Numbered list" onClick={inEditMode(toggleNumberedList)} disabled={formattingDisabled}>
              <span className="fa-solid fa-list-ol" aria-hidden="true" />
            </button>
            <button type="button" className={`btn-icon ${isChecklistActive ? 'is-active' : ''}`} data-tooltip="Checklist" aria-label="Checklist" onClick={inEditMode(toggleChecklistList)} disabled={formattingDisabled}>
              <span className="fa-regular fa-square-check" aria-hidden="true" />
            </button>
          </div>

          <div className="toolbar-group">
            <button type="button" className={`btn-icon ${isBlockquoteActive ? 'is-active' : ''}`} data-tooltip="Blockquote" aria-label="Blockquote" onClick={inEditMode(toggleBlockquote)} disabled={formattingDisabled}>
              <span className="fa-solid fa-quote-left" aria-hidden="true" />
            </button>
            <button type="button" className={`btn-icon ${isCodeBlockActive ? 'is-active' : ''}`} data-tooltip="Code block" aria-label="Code block" onClick={inEditMode(applyCodeBlock)} disabled={formattingDisabled}>
              <span className="fa-solid fa-terminal" aria-hidden="true" />
            </button>
            <button type="button" className={`btn-icon ${isInlineCodeActive ? 'is-active' : ''}`} data-tooltip="Inline code" aria-label="Inline code" onClick={inEditMode(applyInlineCode)} disabled={formattingDisabled}>
              <span className="fa-solid fa-code" aria-hidden="true" />
            </button>
          </div>

          <div className="toolbar-group">
            <button type="button" className="btn-icon" data-tooltip="Horizontal rule" aria-label="Horizontal rule" onClick={inEditMode(insertHorizontalRule)} disabled={formattingDisabled}>
              <span className="fa-solid fa-window-minimize" aria-hidden="true" />
            </button>
            <button
              type="button"
              className={`btn-icon ${isTableActive ? 'is-active' : ''}`}
              data-tooltip={isTableActive ? 'Tidy table' : 'Table'}
              aria-label={isTableActive ? 'Tidy table' : 'Table'}
              onClick={inEditMode(applyTable)}
              disabled={formattingDisabled}
            >
              <span className="fa-solid fa-table" aria-hidden="true" />
            </button>
            <button
              type="button"
              className="btn-icon"
              data-tooltip="Insert image"
              aria-label="Image"
              onClick={() => { showImageLibrary(); inEditMode(insertImagePlaceholder)() }}
              disabled={formattingDisabled}
            >
              <span className="fa-solid fa-image" aria-hidden="true" />
            </button>
            <button type="button" className="btn-icon" data-tooltip={encodeTooltip({ intention: 'Link', shortcut: 'link' })} onClick={inEditMode(applyLink)} disabled={formattingDisabled}><span className="fa-solid fa-link" aria-hidden="true" /></button>
            <button type="button" className="btn-icon" data-tooltip={encodeTooltip({ intention: 'Anchor', shortcut: 'anchor' })} onClick={inEditMode(applyAnchor)} disabled={formattingDisabled}><span className="fa-solid fa-anchor" aria-hidden="true" /></button>
          </div>
          <div className="toolbar-group chapter-group">
            <button
              type="button"
              className={`btn-icon ${isTableOfContentsActive ? 'is-active' : ''}`}
              data-tooltip={isTableOfContentsActive ? 'Remove table of contents' : 'Insert table of contents'}
              aria-label={isTableOfContentsActive ? 'Remove table of contents' : 'Insert table of contents'}
              disabled={formattingDisabled}
              onClick={inEditMode(() => {
                if (isTableOfContentsActive) {
                  toggleTableOfContents()
                } else {
                  insertTableOfContents()
                }
              })}
            >
              <span className="fa-solid fa-bars-staggered" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </section>
  )
}
