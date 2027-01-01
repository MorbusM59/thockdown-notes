/* eslint-disable react-refresh/only-export-components -- this module exports
   pure preview-markdown primitives (rehype plugins, link parsing, the
   ReactMarkdown component-renderer factory) shared with the PDF/MD export
   path; none of the top-level exports is itself a component, so there's
   nothing here for Fast Refresh to preserve state across. */
import { EMPTY_IMAGE_LAYOUT, imageLayoutStyles, parseImageTitle } from '../images/imageLayout'
import { useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { Root } from 'hast'
import type { Root as MdastRoot } from 'mdast'
import { isFlowParent, type MdastAstNode } from '../text/mdastShape'
import { visit } from 'unist-util-visit'
import remarkGfm from 'remark-gfm'
import { defaultUrlTransform } from 'react-markdown'
import { localImagePath } from '../images/localImages'
import { externalImageSrc, isRemoteImageSrc, remoteImageRefusal, useRemoteImagesAllowed } from '../images/remoteImages'
import { useStoredImage } from '../images/storedImages'
import { besideAddress, NoteSurroundingsContext, type BesideAddress, type NoteSurroundings } from './besideNote'
import { parseInternalNoteLink, type ParsedInternalNoteLink } from '../text/internalNoteLinks'
import { GROUP_MARKER_PREFIX, GROUP_MARKER_SUFFIX } from '../text/openItemsText'
import { createFindScanner, MAX_FIND_HITS, type FindMatching } from '../text/FindReplaceEngine'
import { openWebLink } from './webLinks'
import { dividerColumnShares } from '../text/MarkdownTable'

// The rehype plugins below walk/splice hast trees generically across
// root/element/text nodes without narrowing to hast's discriminated union,
// so they share this loose structural shape instead of `any`.
/** Exported so tests can build a tree the plugin accepts without casting through `any`. */
export interface RehypeAstNode {
  type: string
  value?: string
  tagName?: string
  properties?: Record<string, unknown>
  children?: RehypeAstNode[]
  position?: { start?: { line?: number }; end?: { line?: number } }
}

function isSafePreviewHref(href: string | undefined): boolean {
  if (!href) return false
  try {
    const parsed = new URL(href)
    return PREVIEW_LINK_PROTOCOLS.has(parsed.protocol)
  } catch {
    return false
  }
}

/**
 * An image in a note: stored in the app, a file on this computer, or a remote
 * image. Remote images
 * load only while the reader has turned them on (packages/notes/images/remoteImages.ts);
 * otherwise the alt text says why the image is missing, since an image that
 * silently does not appear reads as a broken note.
 */
interface PreviewImageProps {
  src?: string
  alt?: string
  title?: string
  /** The source line the image was parsed from, for the render view's image gestures. */
  sourceLine?: string
}

function PreviewImage(props: PreviewImageProps) {
  const surroundings = useContext(NoteSurroundingsContext)
  if (props.src?.startsWith('&')) return <StoredPreviewImage {...props} id={props.src} />
  const beside = surroundings && besideAddress(props.src)
  if (beside) return <BesidePreviewImage {...props} path={beside.path} surroundings={surroundings} />
  return <ExternalPreviewImage {...props} />
}

/** A picture beside the note's own file (besideNote.ts). */
function BesidePreviewImage({ path, surroundings, alt, title, sourceLine }: PreviewImageProps & { path: string; surroundings: NoteSurroundings }) {
  const asked = useMemo(() => surroundings.imageSrc(path), [surroundings, path])
  const [found, setFound] = useState<{ asked: unknown; src: string | null } | null>(null)
  useEffect(() => {
    if (!(asked instanceof Promise)) return undefined
    let current = true
    void asked.catch(() => null).then((src) => { if (current) setFound({ asked, src }) })
    return () => { current = false }
  }, [asked])
  const src = asked instanceof Promise ? (found?.asked === asked ? found.src : undefined) : asked
  if (src) return <FramedImage src={src} alt={alt} title={title} width={0} height={0} sourceLine={sourceLine} />
  return <span data-image-line={sourceLine}>{src === undefined ? alt ?? '' : `[Image not found: ${path}]`}</span>
}

// A file on this computer is always shown: reading it is no network request.
function ExternalPreviewImage({ src, alt, title, sourceLine }: PreviewImageProps) {
  const drawn = externalImageSrc(src, useRemoteImagesAllowed())
  if (drawn !== null) return <FramedImage src={drawn} alt={alt} title={title} width={0} height={0} sourceLine={sourceLine} />
  if (!isRemoteImageSrc(src)) return <span data-image-line={sourceLine}>{alt ?? 'Image'}</span>
  return <span data-image-line={sourceLine}>{alt ? `[${remoteImageRefusal()}]: ${alt}` : `[${remoteImageRefusal()}]`}</span>
}

// An image stored in the database (packages/notes/images/images.ts). It is local, so the
// remote-images setting does not apply. Its intrinsic size arrives with its
// address, so the frame is the right size before the bytes load.
function StoredPreviewImage({ id, alt, title, sourceLine }: PreviewImageProps & { id: string }) {
  const image = useStoredImage(id)
  // Every outcome carries the source line, so the render view's gestures
  // count the images drawn from a line the same way the text counts them.
  if (image === undefined) return <span data-image-line={sourceLine}>{alt ?? ''}</span>
  if (image === null) return <span data-image-line={sourceLine}>{alt ? `[Image not found: ${id}]: ${alt}` : `[Image not found: ${id}]`}</span>
  if (image.trashed) return <span data-image-line={sourceLine}>{alt ? `[Image in the trash: ${id}]: ${alt}` : `[Image in the trash: ${id}]`}</span>
  return <FramedImage src={image.src} alt={alt} title={title} width={image.width} height={image.height} sourceLine={sourceLine} />
}

function FramedImage({ src, alt, title, width, height, sourceLine }: { src: string; alt?: string; title?: string; width: number; height: number; sourceLine?: string }) {
  // The title carries the image's size and alignment (packages/notes/images/imageLayout.ts);
  // a title that is not layout is the image's tooltip, drawn by TooltipLayer.
  const parsed = parseImageTitle(title)
  const layout = parsed.kind === 'layout' ? parsed.layout : EMPTY_IMAGE_LAYOUT
  const styles = imageLayoutStyles(layout)
  const keptWidth = layout.inset ? (100 - layout.inset.left - layout.inset.right) / 100 : 1
  const keptHeight = layout.inset ? (100 - layout.inset.top - layout.inset.bottom) / 100 : 1
  return (
    <span
      className={`markdown-image-frame${layout.align ? ` is-aligned-${layout.align}` : ''}`}
      style={styles.frame}
      data-image-line={sourceLine}
      // Ctrl + right-click takes a crop off (useImagePreviewGestures.ts).
      data-secondary-press={layout.inset ? 'action' : 'none'}
      // Two fingers spreading or closing on it resize it, as Shift + drag
      // does (TOUCH_PINCH_ATTRIBUTE, packages/interaction/touchInput.ts).
      data-touch-pinch={sourceLine === undefined ? undefined : ''}
    >
      <img
        src={src}
        alt={alt ?? ''}
        data-tooltip={parsed.kind === 'layout' ? undefined : parsed.text}
        // The intrinsic size, when known, gives the image its aspect ratio
        // before it loads (CSS keeps it no wider than its frame); a crop's
        // size is the part of it that is kept.
        width={(width && Math.round(width * keptWidth)) || undefined}
        height={(height && Math.round(height * keptHeight)) || undefined}
        style={styles.image}
        referrerPolicy="no-referrer"
      />
    </span>
  )
}

/** A link to a file beside the note's own (besideNote.ts), or its plain text in a note that has nothing beside it. */
function BesideLink({ address, children }: { address: BesideAddress; children?: ReactNode }) {
  const surroundings = useContext(NoteSurroundingsContext)
  if (!surroundings) return <span>{children}</span>
  return (
    <a
      href={address.path}
      rel="noopener noreferrer"
      onClick={(event) => {
        event.preventDefault()
        surroundings.openFile(address.path, address.anchorId)
      }}
    >
      {children}
    </a>
  )
}

// What a link in a note may point at. Web, mail and phone links are handed to
// the system's default handler; a `file:` link reveals the file in Explorer or
// Finder and never opens it, since opening would run an executable
// (electron/networkIsolation.ts, `openExternalIfAllowed`).
const PREVIEW_LINK_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'tel:', 'file:'])

/**
 * react-markdown's `urlTransform`. Its default strips every scheme outside a
 * short list that omits `file:` and `tel:`, so those links reached the
 * components above as empty hrefs. This keeps exactly the link schemes the
 * preview accepts and defers to the default for everything else, image
 * sources included (`PreviewImage` decides what an image may load).
 */
export function previewUrlTransform(url: string, key: string): string {
  if (key === 'href' && isSafePreviewHref(url)) return url
  // A local image path (`C:\...` reads as an unknown `c:` scheme) reaches
  // `PreviewImage` as written; it is served by the app, never fetched.
  if (key === 'src' && localImagePath(url) !== null) return url
  return defaultUrlTransform(url)
}

// ── Internal note/anchor links ────────────────────────────────────────────
//
// Link destinations of the form `#anchor-id`, `$#anchor-id`, `$NOTE-ID`, or
// `$NOTE-ID#anchor-id` are handled entirely in-app instead of being treated
// as external URLs. A bare `#anchor-id` (no leading `$`) is never a link —
// it's how `[Anchor Text](#anchor-id)` DEFINES an anchor at that spot,
// rendered inert. Every destination that actually navigates starts with
// `$`: `$` alone selects "this note" (an empty note-id slot can never
// collide with a real one, since assigned IDs are never empty — see
// setNoteAssignedId), or `$NOTE-ID` selects another note by its
// user-assignable internal ID. An optional `§CHAPTER-ID` segment right
// after the note id (or right after the bare `$` for a chapter of "this
// note") drills into one of that note's chapters by its own user-assignable
// id (same normalization/dedup rules as a note id, scoped per parent -- see
// setChapterId). An optional trailing `#anchor-id` on any of these jumps to
// the matching `[Anchor Text](#anchor-id)` definition once the target note
// (or chapter) is open. Because every form here is an ordinary Markdown
// link — not a separate text-scanning syntax — an example shown inside a
// code span is never mistaken for a live one.

/** Mirrors the desktop's note-ID normalization so `$meeting-2` in a link matches a stored `MEETING-2` ID regardless of case. */
export function normalizeInternalIdForLookup(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, '-')
}

/** A `[Anchor Text](#anchor-id)` definition — rendered inert, never clickable. */
export interface ParsedAnchorDefinition {
  kind: 'anchor-definition'
  anchorId: string
}

/**
 * A `$` / `$#anchor-id` / `$NOTE-ID` / `$NOTE-ID#anchor-id` /
 * `$NOTE-ID§CHAPTER-ID` / `$NOTE-ID§CHAPTER-ID#anchor-id` navigable link
 * (and the `$§CHAPTER-ID...` variants, a chapter of "this note").
 * `noteIdRaw === null` means "this note"; `chapterIdRaw === null` means no
 * (non-empty) chapter segment was present.
 */
export interface ParsedInternalPreviewLink {
  kind: 'internal-link'
  noteIdRaw: string | null
  chapterIdRaw: string | null
  anchorId: string | null
}

export type ParsedPreviewHref = ParsedAnchorDefinition | ParsedInternalPreviewLink

/** Parses a preview link href into an anchor definition or a navigable internal link, or null if it isn't one of ours. */
export function parseInternalPreviewHref(rawHref: string): ParsedPreviewHref | null {
  // mdast-util-to-hast's CommonMark-spec-mandated destination percent-encoding
  // (https://spec.commonmark.org/0.31.2/#example-599) leaves ASCII `$`/`#`
  // alone but always percent-encodes non-ASCII characters -- so a `§`
  // chapter-segment separator survives markdown parsing as `%C2%A7`, not the
  // literal character, by the time it reaches this function as `href`.
  // Decoding first (falling back to the raw string on a malformed sequence)
  // makes every downstream check below operate on what the user actually
  // typed, regardless of that encoding step.
  let href = rawHref
  try {
    href = decodeURIComponent(rawHref)
  } catch {
    // Malformed percent-encoding -- fall back to the raw string rather than throwing.
  }

  const definitionMatch = /^#([^#]+)$/.exec(href)
  if (definitionMatch) {
    return { kind: 'anchor-definition', anchorId: definitionMatch[1] }
  }

  const linkMatch = /^\$([^#§]*)(?:§([^#]*))?(?:#([^#]+))?$/.exec(href)
  if (linkMatch) {
    const noteIdRaw = linkMatch[1].length > 0 ? linkMatch[1] : null
    const chapterIdRaw = linkMatch[2] != null && linkMatch[2].length > 0 ? linkMatch[2] : null
    const anchorId = linkMatch[3] ?? null
    if (noteIdRaw === null && chapterIdRaw === null && anchorId === null) return null
    return { kind: 'internal-link', noteIdRaw, chapterIdRaw, anchorId }
  }

  return null
}

/**
 * Raw HTML in a note is shown as the text it is. react-markdown does that on
 * its own, but as a bare text node outside every element, so an HTML block
 * had no source line (scroll restore, find jumps) and find could not mark a
 * hit in one. Here it becomes the text, or for a block the paragraph, it is
 * drawn as. PreviewVisibleText.ts counts it as visible for the same reason.
 */
function remarkHtmlAsText() {
  const convert = (node: MdastAstNode, inFlow: boolean): void => {
    if (node.type === 'html') {
      const text: MdastAstNode = { type: 'text', value: node.value ?? '', position: node.position }
      node.type = inFlow ? 'paragraph' : 'text'
      if (inFlow) {
        node.children = [text]
        delete node.value
      }
      return
    }
    for (const child of node.children ?? []) convert(child, isFlowParent(node.type))
  }
  return (tree: MdastRoot) => { convert(tree as MdastAstNode, true) }
}

/**
 * Gives a table's columns the widths its divider's dashes set
 * (dividerColumnShares), as percentages on the header's cells. Under the
 * table's automatic layout a percentage is a preference: a column never gets
 * narrower than its longest word. A remark plugin, because the divider is not
 * part of the tree and is read from the source, on the line below the header,
 * and because the Reader and the exports share this plugin list.
 */
function remarkTableColumnWidths() {
  return (tree: MdastRoot, file: { value: unknown }) => {
    const source = String(file.value)
    visit(tree, 'table', (table) => {
      const header = table.children[0]
      const headerEnd = header?.position?.end.offset
      if (headerEnd === undefined) return
      const dividerFrom = source.indexOf('\n', headerEnd) + 1
      const dividerTo = source.indexOf('\n', dividerFrom)
      const shares = dividerColumnShares(source.slice(dividerFrom, dividerTo === -1 ? undefined : dividerTo))
      header.children.forEach((cell, column) => {
        const style = `width: ${(shares[column] * 100).toFixed(3)}%`
        cell.data = { ...cell.data, hProperties: { style } }
      })
    })
  }
}

// Stable references for ReactMarkdown so per-frame App re-renders (e.g. from
// scroll-driven thumb state updates) don't force a full markdown reconciliation.
export const PREVIEW_MARKDOWN_REMARK_PLUGINS = [remarkGfm, remarkHtmlAsText, remarkTableColumnWidths]

// The PDF-export render path (renderToStaticMarkup) never dispatches click
// events, so it gets a no-op navigator instead of threading live app state
// into a static export.
export const PREVIEW_MARKDOWN_NOOP_NAVIGATE = (): void => {}

/** Flattens a react-markdown children tree down to its plain text -- used only to recognize the Open Items marker line below, which is always a lone text node. */
function extractPlainText(node: ReactNode): string {
  if (typeof node === 'string') return node
  if (typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(extractPlainText).join('')
  return ''
}

// The Open Items chapter (openItemsText.ts's assembleOpenItemsText) writes a
// `[open-items-group:noteId]` marker line ahead of each note's own group, so
// parseOpenItemsGroups can patch/reorder one note's group without
// re-deriving every other note's. It is never meant for a reader to see, so
// it's rendered as nothing here rather than as a stray
// "[open-items-group:...]" line under every heading.
function isOpenItemsGroupMarkerText(text: string): boolean {
  const trimmed = text.trim()
  return trimmed.startsWith(GROUP_MARKER_PREFIX) && trimmed.endsWith(GROUP_MARKER_SUFFIX)
}

/**
 * Pulls just the source-line data attributes back out of a component
 * override's props. An override that renders its own element (rather than
 * spreading what react-markdown handed it) silently drops every attribute
 * the rehype plugins added -- which is how `<p>` ended up as the one
 * createPreviewSourceAnchorRehypePlugin tag that never actually carried its
 * own line numbers in the DOM, even though the plugin has always listed it.
 * Everything that resolves a rendered element back to a source line
 * (preview scroll restore, edit-mode restore, find-hit jumping) goes blind
 * on paragraphs without these -- and paragraphs are most of a document.
 * Only these attributes are forwarded: the rest of the props (react-markdown's
 * `node`, hast leftovers) have no business on a DOM element.
 */
function extractSourceLineProps(props: Record<string, unknown>): Record<string, string> {
  const forwarded: Record<string, string> = {}
  for (const key of ['data-source-line', 'data-source-line-start', 'data-source-line-end']) {
    const value = props[key]
    if (typeof value === 'string') forwarded[key] = value
  }
  return forwarded
}

/** Only ever passed while the note being rendered is the auto-Open-Items chapter -- see OpenItemCheckbox's own doc comment for what clicking one does. */
export interface OpenItemsToggleHandlers {
  /** Whether `sourceLine`'s own checkbox has been toggled this viewing session -- state the CALLER owns (usePreviewMarkdownRendering.tsx's OpenItemsToggleStore), not this component: react-virtual unmounts/remounts blocks that scroll out of and back into view, so any state kept here in a per-checkbox useState would silently reset on scroll even though the real source-note edit had already gone through. */
  isChecked: (sourceLine: number) => boolean
  /** Subscribes to just `sourceLine`'s own checked-state changes, useSyncExternalStore-style -- lets one checkbox re-render on its own toggle without the caller's own memo (shared by every rendered block) needing to change identity for it. */
  subscribe: (sourceLine: number, listener: () => void) => () => void
  onToggle: (sourceLine: number) => void
}

// The checkbox glyph for one checklist item, interactive while either
// `toggle` (the auto-Open-Items chapter's own overlay-store mechanism) or
// `onToggleAtLine` (the direct, regular-preview mechanism -- see
// usePreviewMarkdownRendering.tsx's handleToggleChecklistAtLine) is
// provided; the two are mutually exclusive at the call site
// (createPreviewMarkdownComponents below only ever wires one or the other
// for a given note).
//
// Open Items' own generated markdown only ever contains UNCHECKED items to
// begin with (collectUncheckedItemsByHeading drops checked ones entirely),
// so the parsed-markdown `checked` prop is always false there --
// toggle.isChecked(sourceLine) is the only thing that can ever make the
// glyph look checked, and it's deliberately never synced back into the Open
// Items chapter's own text: the actual toggle write (toggle.onToggle) goes
// straight to the real source note and nowhere else, so the Open
// Items chapter stays exactly as it was while this view is open, letting
// the click be undone by clicking again. Only a real refresh (the
// manual-save button's, or opening the chapter again) drops a checked-off item
// from the list for real.
//
// A regular note's own preview has no such indirection: `onToggleAtLine`
// writes straight to this same note's live text (via
// applyProgrammaticEditorText), so the parsed-markdown `checked` prop is
// already correct and stays the single source of truth -- no overlay store
// needed, the glyph just re-parses along with the rest of the block the
// instant the underlying text changes, identically in edit mode too.
//
// Resolves its own `sourceLine` from the DOM (the nearest ancestor `<li
// data-source-line="N">`, tagged by createPreviewSourceAnchorRehypePlugin)
// rather than taking it as a prop computed from the checkbox's own hast
// node: remark-gfm's task-list checkbox `<input>` is *synthesized* during
// the mdast-to-hast conversion from the enclosing list item's own `checked`
// property, not parsed as its own node with source position -- so it never
// carries a `position`, and any attempt to tag it directly (as this once
// did) silently never fires. The parent `<li>` is a real parsed node and
// reliably has one.
function OpenItemCheckbox({
  checked,
  className,
  toggle,
  onToggleAtLine,
}: {
  checked?: boolean
  className?: string
  toggle?: OpenItemsToggleHandlers
  onToggleAtLine?: (sourceLine: number) => void
}) {
  const [sourceLine, setSourceLine] = useState<number | null>(null)

  // A callback ref (not useLayoutEffect) so this re-resolves every time the
  // span itself (re)mounts -- including after react-virtual remounts a
  // scrolled-back-into-view block -- always finding the same line, since
  // Open Items' own text never changes while this view stays open.
  const resolveSourceLineRef = useCallback((node: HTMLSpanElement | null) => {
    if (!node) return
    const li = node.closest('li[data-source-line]')
    const raw = li?.getAttribute('data-source-line')
    const parsed = raw !== null && raw !== undefined ? Number(raw) : NaN
    setSourceLine(Number.isNaN(parsed) ? null : parsed)
  }, [])

  // Whether this checkbox is toggleable AT ALL -- independent of sourceLine,
  // which only resolves via the ref attached in the interactive branch
  // below. Branching on sourceLine here instead (as `canToggle` briefly did)
  // is a deadlock: the non-interactive branch never attaches that ref, so
  // sourceLine would never resolve, so it could never become toggleable --
  // confirmed live. `toggle`/`onToggleAtLine` presence, decided by the
  // caller up front, is what has to gate the branch; sourceLine only gates
  // whether a click actually does anything yet.
  const hasToggleCapability = toggle !== undefined || onToggleAtLine !== undefined
  const canToggleViaStore = toggle !== undefined && sourceLine !== null

  // Subscribed rather than read directly: toggle.isChecked(sourceLine)'s own
  // underlying store never triggers a React re-render on its own (see
  // usePreviewMarkdownRendering.tsx's OpenItemsToggleStore) -- this is what
  // makes THIS ONE checkbox re-render on its own toggle without forcing
  // every other mounted block to. Always called (never behind
  // `canToggleViaStore`, which depends on state resolved after mount) to
  // keep this component's hook order unconditional; subscribe/getSnapshot
  // are no-ops until sourceLine resolves or when toggling directly instead.
  const storeChecked = useSyncExternalStore(
    useCallback((listener) => (
      canToggleViaStore ? toggle.subscribe(sourceLine, listener) : () => {}
    ), [canToggleViaStore, toggle, sourceLine]),
    useCallback(() => (
      canToggleViaStore ? toggle.isChecked(sourceLine) : false
    ), [canToggleViaStore, toggle, sourceLine]),
  )

  // Direct mode has no overlay to consult -- `checked` is already the real,
  // current state, parsed straight from this note's own text.
  const isChecked = canToggleViaStore ? storeChecked : Boolean(checked)

  const mergedClassName = [
    className,
    'markdown-task-checkbox-icon',
    isChecked ? 'markdown-task-checkbox-checked' : 'markdown-task-checkbox-unchecked',
    hasToggleCapability ? 'markdown-task-checkbox-interactive' : '',
  ]
    .filter((value) => typeof value === 'string' && value.length > 0)
    .join(' ')

  if (!hasToggleCapability) {
    return (
      <span className={mergedClassName} aria-hidden="true">
        {isChecked ? '☑' : '☐'}
      </span>
    )
  }

  const activate = () => {
    if (sourceLine === null) return
    if (toggle) {
      toggle.onToggle(sourceLine)
    } else {
      onToggleAtLine?.(sourceLine)
    }
  }

  return (
    <span
      ref={resolveSourceLineRef}
      className={mergedClassName}
      role="checkbox"
      aria-checked={isChecked}
      tabIndex={0}
      onClick={activate}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return
        event.preventDefault()
        activate()
      }}
    >
      {isChecked ? '☑' : '☐'}
    </span>
  )
}

export function createPreviewMarkdownComponents(
  navigateToInternalLink: (target: ParsedInternalPreviewLink) => void,
  navigateToInternalNoteLink: (target: ParsedInternalNoteLink) => void,
  /** Only ever passed while the note being rendered is the auto-Open-Items chapter -- see OpenItemCheckbox's own doc comment for what clicking one does. */
  openItemsToggle?: OpenItemsToggleHandlers,
  /** The regular-preview checkbox-click mechanism -- writes straight to the note currently on screen (usePreviewMarkdownRendering.tsx's handleToggleChecklistAtLine), never passed alongside `openItemsToggle` for the same note. Undefined while the active note isn't directly editable (a Time Machine snapshot preview, the timeless/auto-TOC/auto-Open-Items cases, a debug-tagged note), same as the real editor being read-only there. */
  onToggleChecklistAtLine?: (sourceLine: number) => void,
) {
  return {
    p: ({ children, ...props }: { children?: ReactNode }) => {
      if (isOpenItemsGroupMarkerText(extractPlainText(children))) {
        return null
      }
      return <p {...extractSourceLineProps(props as Record<string, unknown>)}>{children}</p>
    },
    // A table wider than the page scrolls in this box (scroll/sidewaysScroll.ts).
    table: ({ children, ...props }: { children?: ReactNode }) => (
      <div className="markdown-table-box">
        <table {...extractSourceLineProps(props as Record<string, unknown>)}>{children}</table>
      </div>
    ),
    a: ({ children, href }: { children?: ReactNode; href?: string }) => {
      const normalizedHref = typeof href === 'string' ? href : undefined

      // `@noteId[#fragment]` -- the app-authored addressing scheme
      // (internalNoteLinks.ts), used by the auto-TOC/Open-Items chapters and
      // by the shipped User Guide's own cross-references. Entirely separate
      // from the `$NOTE-ID§CHAPTER-ID` scheme below: never user-typed, never
      // gated on an assigned id. Checked first since its `@` sigil can
      // never collide with either of the user-facing forms.
      const internalNoteTarget = normalizedHref ? parseInternalNoteLink(normalizedHref) : null
      if (internalNoteTarget) {
        const handleInternalNoteLinkClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
          event.preventDefault()
          navigateToInternalNoteLink(internalNoteTarget)
        }
        return (
          <a href={normalizedHref} rel="noopener noreferrer" onClick={handleInternalNoteLinkClick}>
            {children}
          </a>
        )
      }

      const parsedHref = normalizedHref ? parseInternalPreviewHref(normalizedHref) : null

      // `[Anchor Text](#anchor-id)` — a definition, never clickable. Rendered
      // as a plain span carrying the id as a data attribute, the same shape
      // scrollToAnchorInPreview looks for.
      if (parsedHref?.kind === 'anchor-definition') {
        return (
          <span className="note-anchor-marker" data-anchor-id={parsedHref.anchorId}>
            {children}
          </span>
        )
      }

      const isLiteralHrefChild =
        normalizedHref !== undefined &&
        typeof children === 'string' &&
        children.trim() === normalizedHref.trim()

      const internalTarget = parsedHref?.kind === 'internal-link' ? parsedHref : null

      const handleExternalLinkClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
        event.preventDefault()
        if (!normalizedHref) return
        openWebLink(normalizedHref)
      }

      const handleInternalLinkClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
        event.preventDefault()
        if (internalTarget) navigateToInternalLink(internalTarget)
      }

      if (isLiteralHrefChild) {
        return <span>{children}</span>
      }

      if (internalTarget) {
        return (
          <a href={normalizedHref} rel="noopener noreferrer" onClick={handleInternalLinkClick}>
            {children}
          </a>
        )
      }

      if (isSafePreviewHref(normalizedHref)) {
        return (
          <a href={normalizedHref} rel="noopener noreferrer" onClick={handleExternalLinkClick}>
            {children}
          </a>
        )
      }

      const beside = besideAddress(normalizedHref)
      return beside ? <BesideLink address={beside}>{children}</BesideLink> : <span>{children}</span>
    },
    img: ({ src, alt, title, ...rest }: { src?: string; alt?: string; title?: string; 'data-image-line'?: string }) => (
      <PreviewImage src={src} alt={alt} title={title} sourceLine={rest['data-image-line']} />
    ),
    input: ({ checked, type, className }: { checked?: boolean; type?: string; className?: string }) => {
      if (type !== 'checkbox') {
        return null
      }

      return (
        <OpenItemCheckbox
          checked={checked}
          className={className}
          toggle={openItemsToggle}
          onToggleAtLine={openItemsToggle ? undefined : onToggleChecklistAtLine}
        />
      )
    },
  } as const
}

export function createPreviewSearchHighlightRehypePlugin(needle: string, matching: FindMatching) {
  if (!needle) {
    return () => () => {}
  }

  const scanner = createFindScanner(needle, matching)
  return () => {
    return (tree: RehypeAstNode) => {
      // Returns how many nodes now stand where `node` stood, so the walk over
      // a parent's children steps past what a split inserted rather than
      // searching the text it left after the last highlighted match again.
      const transformNode = (node: RehypeAstNode, parent: RehypeAstNode | null, index: number | null): number => {
        if (!node || typeof node !== 'object') return 1

        if (node.type === 'element') {
          const className = node.properties?.className
          const hasSearchHitClass = Array.isArray(className)
            ? className.includes('search-hit')
            : className === 'search-hit'
          if (hasSearchHitClass) return 1
        }

        if (node.type === 'text' && typeof node.value === 'string') {
          const textValue = node.value
          const haystack = scanner.fold(textValue)
          const needleLength = scanner.length

          // Every match is highlighted: the span is also what a jump marks,
          // so a match without one could be listed but never marked (a cap
          // of 32 per text node once left whole paragraphs of a search for
          // a space unhighlighted, and Next stuck at their first hit). The
          // markup is bounded by the hit list's own bound instead: no text
          // node gets more spans than the list can hold hits, and past that
          // it is the list that says matches were left out.
          let cursor = 0
          const replacements: RehypeAstNode[] = []
          let matchIndex = scanner.next(textValue, haystack, cursor)
          let matchCount = 0

          while (matchIndex >= 0) {
            if (matchCount >= MAX_FIND_HITS) break

            if (matchIndex > cursor) {
              replacements.push({ type: 'text', value: textValue.slice(cursor, matchIndex) })
            }
            replacements.push({
              type: 'element',
              tagName: 'span',
              properties: { className: ['search-hit'] },
              children: [{ type: 'text', value: textValue.slice(matchIndex, matchIndex + needleLength) }],
            })
            cursor = matchIndex + needleLength
            matchIndex = scanner.next(textValue, haystack, cursor)
            matchCount += 1
          }

          if (replacements.length > 0) {
            if (cursor < textValue.length) {
              replacements.push({ type: 'text', value: textValue.slice(cursor) })
            }
            if (parent && Array.isArray(parent.children) && typeof index === 'number') {
              parent.children.splice(index, 1, ...replacements)
              return replacements.length
            }
            return 1
          }
        }

        if (Array.isArray(node.children)) {
          for (let childIndex = 0; childIndex < node.children.length;) {
            childIndex += transformNode(node.children[childIndex], node, childIndex)
          }
        }
        return 1
      }

      transformNode(tree, null, null)
    }
  }
}

/**
 * `lineOffset` shifts every reported line by a fixed amount -- used when
 * this runs over a single block sliced out of a larger document (see
 * PreviewBlockSplit.ts), where remark's own line numbers are relative to
 * that slice, not the full document. Defaults to 0 for a whole-document
 * parse.
 */
export function createPreviewSourceAnchorRehypePlugin(lineOffset: number = 0) {
  return () => {
    return (tree: Root) => {
      const sourceAnchorTags = new Set([
        'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
        'p', 'blockquote', 'pre', 'table', 'hr', 'li',
      ])

      visit(tree, 'element', (node) => {
        if (typeof node.tagName !== 'string') return
        // An image is addressed by its own line (ImagePlacement.ts), under
        // an attribute of its own so nothing that looks for block anchors
        // ever finds an image.
        if (node.tagName === 'img') {
          const imageLine = node.position?.start?.line
          if (typeof imageLine === 'number') {
            node.properties = node.properties ?? {}
            node.properties['data-image-line'] = String(Math.max(0, imageLine - 1 + lineOffset))
          }
          return
        }
        if (!sourceAnchorTags.has(node.tagName)) return
        const startLine = node.position?.start?.line
        const endLine = node.position?.end?.line
        if (typeof startLine !== 'number' || Number.isNaN(startLine)) return

        const normalizedStartLine = Math.max(0, Math.round(startLine - 1) + lineOffset)
        const normalizedEndLine = typeof endLine === 'number' && !Number.isNaN(endLine)
          ? Math.max(normalizedStartLine, Math.round(endLine - 1) + lineOffset)
          : normalizedStartLine

        node.properties = node.properties ?? {}
        if (node.properties['data-source-line'] === undefined) {
          node.properties['data-source-line'] = String(normalizedStartLine)
        }
        if (node.properties['data-source-line-start'] === undefined) {
          node.properties['data-source-line-start'] = String(normalizedStartLine)
        }
        if (node.properties['data-source-line-end'] === undefined) {
          node.properties['data-source-line-end'] = String(normalizedEndLine)
        }
      })
    }
  }
}
