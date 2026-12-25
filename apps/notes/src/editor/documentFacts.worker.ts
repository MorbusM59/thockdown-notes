/// <reference lib="webworker" />

// Facts derived from a note's whole text, computed off the main thread.
//
// Every one of these is a full remark parse of the document -- 1.6 seconds on
// a 320KB note, sixteen on a 2MB one. On the main thread that is a frozen
// app: no scroll, no sidebar, no window controls. That is the moment a reader
// decides whether an app is solid, so it is the one place a spinner would be
// an admission rather than a courtesy.
//
// They are an unusually clean fit for a worker: text in, small answers out,
// no DOM, no state, no clock. Everything here is already pure -- see
// PreviewBlockSplit.ts and PreviewVisibleText.ts -- so nothing had to be made
// safe to move it.
//
// The INCREMENTAL split deliberately stays on the main thread. It reparses
// the changed span plus one neighbouring block, which is small by
// construction and needs to be synchronous to keep a keystroke's result in
// the same frame as the keystroke. Only whole-document work comes here.

import type { PreviewBlockRange } from './PreviewBlockSplit'
import { buildPreviewVisibleDocumentFindHits, findVisibleMatches, type FindMatching } from './FindReplaceEngine'
import type { DocumentImage } from './DocumentImages'
import { readDocumentFactsInWindows } from './documentFactsWindows'
import {
  finishPreviewVisibleTextProjection,
  getPreviewVisibleTextProjection,
  hasPreviewVisibleTextProjection,
  projectionNeedsWholeDocumentParse,
  rememberPreviewVisibleTextProjection,
} from './PreviewVisibleText'
import type {
  DocumentFactsRequest,
  DocumentFactsResponse,
} from './documentFactsMessages'

const workerScope = self as DedicatedWorkerGlobalScope

/**
 * ONE parse, TWO facts.
 *
 * The block map and the visible-text projection are both derived from a whole
 * document, with the same processor and the same configuration, and until now
 * each did its own parse: opening a note paid for one, and the reader's first
 * find paid for the other. Measured on a 2MB note, the projection cost
 * 30,437ms of parse against 1,170ms of actual walking -- so deriving it from
 * the split's existing pass does not shave the cost, it removes essentially
 * all of it.
 *
 * It also moves WHEN the work happens, which matters more to a reader than
 * how much of it there is: the projection is now finished by the time a note
 * has opened, so the first find is a string scan rather than a wait.
 *
 * The projection is only ever useful whole -- a find that searched a prefix
 * would miss matches below it and report a wrong count -- so it is handed to
 * the memo at the end, not streamed. The ranges are streamed, because a
 * reader can read the top of a document while the rest arrives.
 */
function handleSplit(id: number, text: string): void {
  // Ranges only. The blocks are text slices, and shipping a second copy of
  // the whole document back across the boundary would cost more than the
  // line split that reconstitutes them on the other side.
  //
  // Sent in order and in pieces, smallest first: a reader waiting on a 2MB
  // note should get the top of it in a few milliseconds rather than the
  // whole of it in seconds. See splitPreviewBlockRangesProgressively for why
  // a chunk discards its own last range and why the windows grow and then stop, and why deliveries are batched.
  //
  // Windows are parsed at a bounded size, but each delivery costs the main
  // thread a pass over the whole document, so they are delivered in batches
  // that double: the first window at once, then whenever the undelivered
  // lines reach the size of everything delivered so far.
  let batch: PreviewBlockRange[] = []
  let deliveredLines = 0
  readFacts(text, (ranges) => {
    batch = batch.length === 0 ? ranges : batch.concat(ranges)
    const reached = batch[batch.length - 1].rangeEndLine1
    if (deliveredLines === 0 || reached - deliveredLines >= deliveredLines) {
      const partial: DocumentFactsResponse = { kind: 'split', id, ranges: batch, done: false }
      workerScope.postMessage(partial)
      deliveredLines = reached
      batch = []
    }
  })

  // A separate terminal message rather than a flag on the last chunk: the
  // generator cannot know which chunk is last until it has tried to produce
  // another. It carries whatever the last batch held, which no partial
  // delivered.
  const complete: DocumentFactsResponse = { kind: 'split', id, ranges: batch, done: true }
  workerScope.postMessage(complete)

  // A document carrying reference definitions is projected by a whole parse
  // of its own (projectionNeedsWholeDocumentParse), which the block map does
  // not wait for: this builds it for the first find.
  getPreviewVisibleTextProjection(text)
}

/** The one parse behind every fact: hands out the block ranges as they come and remembers the images and, where the windows can give it, the projection. */
function readFacts(text: string, onRanges: (ranges: PreviewBlockRange[]) => void): void {
  const facts = readDocumentFactsInWindows(text, onRanges)
  rememberedImages = { text, images: facts.images }
  if (projectionNeedsWholeDocumentParse(text)) return
  rememberPreviewVisibleTextProjection(text, finishPreviewVisibleTextProjection(facts.projection))
}

/**
 * Has the projection a search reads built from the windows. A note opened from
 * its stored block map was never split here, and its first find would
 * otherwise parse the document whole, which costs several times the same lines
 * in windows (PROGRESSIVE_MAX_CHUNK_LINES).
 */
function ensureProjection(text: string): void {
  if (hasPreviewVisibleTextProjection(text) || projectionNeedsWholeDocumentParse(text)) return
  readFacts(text, () => {})
}

function handleFind(id: number, text: string, query: string, matching: FindMatching): void {
  // The projection this builds is memoized inside PreviewVisibleText, so a
  // second query against the same note is a string scan rather than a parse.
  // That memo is the reason searching feels instant after the first term --
  // and, when it lived on the main thread and held exactly one document, the
  // reason switching notes and coming back froze the app all over again.
  ensureProjection(text)
  const hits = buildPreviewVisibleDocumentFindHits(text, query, matching)
  const response: DocumentFactsResponse = { kind: 'find', id, hits }
  workerScope.postMessage(response)
}

// The images the last split found, so asking about the note that was just
// opened costs nothing. One entry, like the projection's memo.
let rememberedImages: { text: string; images: DocumentImage[] } | null = null

function handleImages(id: number, text: string): void {
  if (rememberedImages?.text !== text) readFacts(text, () => {})
  const response: DocumentFactsResponse = { kind: 'images', id, images: rememberedImages?.images ?? [] }
  workerScope.postMessage(response)
}

workerScope.onmessage = (event: MessageEvent<DocumentFactsRequest>) => {
  const request = event.data
  if (request.kind === 'split') {
    handleSplit(request.id, request.text)
    return
  }
  if (request.kind === 'images') {
    handleImages(request.id, request.text)
    return
  }
  if (request.kind === 'visible-matches') {
    // The same projection as a find's, so already built by the search that led here.
    ensureProjection(request.text)
    const matches = findVisibleMatches(request.text, request.query, request.matching)
    workerScope.postMessage({ kind: 'visible-matches', id: request.id, matches } satisfies DocumentFactsResponse)
    return
  }
  handleFind(request.id, request.text, request.query, request.matching)
}
