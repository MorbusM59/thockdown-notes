// Asking the worker for a note's block map, with the main thread as the
// fallback rather than as the plan.
//
// ## One worker, kept
//
// The texture worker is created and terminated per image, which is right for
// something generated once on a settings change. This one is asked on every
// cold note open, and spinning up a module worker means parsing and
// instantiating remark again each time -- more than the parse it is there to
// move. So it is created on first use and kept.
//
// ## A reply is matched, not assumed
//
// Every request carries an id and every reply is matched against the request
// still outstanding for that text. Two large notes opened in quick succession
// otherwise resolve in whatever order the worker finishes them, and the
// second note gets the first note's block map -- which is not a slow note, it
// is a caret in the wrong place.
//
// ## The fallback is silent and correct
//
// Where a worker cannot be constructed at all -- an environment without them,
// a bundler that did not emit the chunk, a CSP that refuses it -- this runs
// the same pure function on the main thread. That is exactly today's
// behaviour, so the fallback is a slow path rather than a broken one, and it
// is what keeps this testable without a worker harness.

import { splitMarkdownIntoPreviewBlocksIncremental, splitPreviewBlockRangesProgressively, restorePreviewBlockSplitCacheFromRanges, type PreviewBlockSplitCache } from './PreviewBlockSplit'
import type {
  DocumentFactsRequest,
  DocumentFactsResponse,
  SplitRangesMessage,
  PreviewFindHitsMessage,
} from './documentFactsMessages'
import { buildPreviewVisibleDocumentFindHits, findVisibleMatches, type DocumentFindHit, type FindMatching, type SourceRange } from './FindReplaceEngine'
import type { PersistedPreviewBlockCache } from './persistedBlockMap'
import { documentImagesIn, type DocumentImage } from './DocumentImages'
import { beginBackgroundWork, type BackgroundWorkHandle } from '@thockdown/interaction/backgroundWork'

type PartialListener = (cache: PreviewBlockSplitCache) => void

type Pending = {
  resolve: (cache: PreviewBlockSplitCache) => void
  text: string
  /** Accumulated across this id's delta messages; tiles the document only at `done`. */
  ranges: PersistedPreviewBlockCache['ranges']
  /**
   * A SET, because the answer is shared by text (below) while the wish to
   * watch it arrive is per-caller: the background prewarm only wants the
   * finished map, the preview pane wants every instalment, and whichever of
   * them asked first must not decide that for the other.
   */
  listeners: Set<PartialListener>
  /**
   * Registered here rather than by the callers, so a future reason to ask the
   * worker for a block map is announced to the reader without its author
   * knowing the indicator exists -- the same argument that puts the hold
   * thresholds inside `armHold`.
   */
  work: BackgroundWorkHandle
  /** Total lines, for turning accumulated ranges into a real fraction. */
  totalLines: number
  id: number
  /** Askers that have not withdrawn. A request nobody wants is dropped while it is still queued. */
  askers: number
  /** Sent to the worker. A sent split runs to the end: the worker parses synchronously and cannot hear a withdrawal. */
  posted: boolean
}

/**
 * A find query awaiting its answer. Kept separately from split requests
 * because the two are not variants of one thing: a split has instalments and
 * is shared by text between callers, a find is one question with one answer
 * and is superseded by the next question rather than joined.
 */
type PendingFind = { resolve: (hits: DocumentFindHit[]) => void; work: BackgroundWorkHandle }

let worker: Worker | null | undefined
let nextRequestId = 1
const pending = new Map<number, Pending>()
const pendingFinds = new Map<number, PendingFind>()
const pendingMatches = new Map<number, { resolve: (matches: SourceRange[]) => void; work: BackgroundWorkHandle }>()
const pendingImages = new Map<number, { resolve: (images: DocumentImage[]) => void; text: string; work: BackgroundWorkHandle }>()
// One parse per TEXT, not per asker. Two independent callers now want the
// same map for the same note -- the background prewarm and the preview pane
// itself -- and parsing a 2MB document twice because two of them asked is
// the same waste whether it happens on a worker or here.
const inFlightByText = new Map<string, Promise<PreviewBlockSplitCache>>()
/** The same entries as `pending`, keyed the way a joining caller can find them. */
const pendingByText = new Map<string, Pending>()
/**
 * Splits not yet sent, oldest first. Only one split is in the worker at a
 * time, so that a request whose askers have all withdrawn (a typing pause's
 * prewarm overtaken by the next one, a pane that moved on to newer text) can
 * be dropped before it is parsed. Posting them all at once, as before, queued
 * them inside the worker where nothing can take them back: each held a copy
 * of its text and cost a full parse whose answer was then discarded.
 */
const splitQueue: Pending[] = []
let runningSplit: Pending | null = null

function countLines(text: string): number {
  let count = 1
  for (let at = text.indexOf('\n'); at !== -1; at = text.indexOf('\n', at + 1)) count += 1
  return count
}

function pumpSplits(active: Worker): void {
  if (runningSplit) return
  const next = splitQueue.shift()
  if (!next) return
  runningSplit = next
  next.posted = true
  const request: DocumentFactsRequest = { kind: 'split', id: next.id, text: next.text }
  active.postMessage(request)
}

function dropUnwanted(entry: Pending): void {
  if (entry.askers > 0 || entry.posted) return
  const at = splitQueue.indexOf(entry)
  if (at !== -1) splitQueue.splice(at, 1)
  pending.delete(entry.id)
  pendingByText.delete(entry.text)
  inFlightByText.delete(entry.text)
  entry.work.done()
}

/** Counts `signal`'s owner as an asker of `entry` until it aborts. */
function enlist(entry: Pending, signal: AbortSignal | undefined, onPartial: PartialListener | undefined): void {
  entry.askers += 1
  if (onPartial) entry.listeners.add(onPartial)
  if (!signal) return
  if (signal.aborted) {
    withdraw(entry, onPartial)
    return
  }
  signal.addEventListener('abort', () => withdraw(entry, onPartial), { once: true })
}

function withdraw(entry: Pending, onPartial: PartialListener | undefined): void {
  if (!pending.has(entry.id)) return
  entry.askers -= 1
  if (onPartial) entry.listeners.delete(onPartial)
  dropUnwanted(entry)
}

function ensureWorker(): Worker | null {
  if (worker !== undefined) return worker
  try {
    const created = new Worker(new URL('./documentFacts.worker.ts', import.meta.url), { type: 'module' })
    created.onmessage = (event: MessageEvent<DocumentFactsResponse>) => {
      if (event.data.kind === 'images') {
        const { id, images } = event.data
        const waiting = pendingImages.get(id)
        if (!waiting) return
        pendingImages.delete(id)
        waiting.work.done()
        waiting.resolve(images)
        return
      }
      if (event.data.kind === 'visible-matches') {
        const { id, matches } = event.data
        const waiting = pendingMatches.get(id)
        if (!waiting) return
        pendingMatches.delete(id)
        waiting.work.done()
        waiting.resolve(matches)
        return
      }
      if (event.data.kind === 'find') {
        const { id, hits } = event.data as PreviewFindHitsMessage
        const waiting = pendingFinds.get(id)
        if (!waiting) return
        pendingFinds.delete(id)
        waiting.work.done()
        waiting.resolve(hits)
        return
      }
      const { id, ranges, done } = event.data as SplitRangesMessage
      const request = pending.get(id)
      if (!request) return
      if (ranges.length > 0) request.ranges.push(...ranges)
      // The split is the one piece of background work that genuinely knows
      // how far along it is: instalments arrive in document order, so the
      // last range's end line against the document's total is a real
      // fraction rather than an animation pretending to be one.
      const reached = request.ranges.length > 0
        ? request.ranges[request.ranges.length - 1].rangeEndLine1
        : 0
      request.work.report(request.totalLines > 0 ? reached / request.totalLines : null)
      // Materializing the blocks slices the whole document, so an instalment
      // nobody watches (the background prewarm wants only the finished map)
      // is only added to the ranges.
      if (!done && request.listeners.size === 0) return
      const cache = restorePreviewBlockSplitCacheFromRanges(request.text, request.ranges)
      if (!done) {
        for (const listener of request.listeners) listener(cache)
        return
      }
      pending.delete(id)
      pendingByText.delete(request.text)
      inFlightByText.delete(request.text)
      request.work.done()
      request.resolve(cache)
      if (runningSplit === request) runningSplit = null
      pumpSplits(created)
    }
    created.onerror = () => {
      // One failure retires the worker for the session: whatever broke it is
      // not going to be better on the next note, and every request from here
      // takes the main-thread path rather than hanging on a dead port.
      //
      // Retired and emptied BEFORE anything is settled: settling means
      // parsing here, and a parse can throw -- the input that broke the
      // worker is the likeliest one to -- which would otherwise leave the
      // dead worker in place and every later request for the same text
      // handed a promise that never settles.
      worker = null
      const orphaned = [...pending.values()]
      const orphanedFinds = [...pendingFinds.values()]
      pending.clear()
      splitQueue.length = 0
      runningSplit = null
      pendingByText.clear()
      inFlightByText.clear()
      pendingFinds.clear()
      const orphanedImages = [...pendingImages.values()]
      pendingImages.clear()
      for (const waiting of orphanedImages) {
        waiting.work.done()
        waiting.resolve(documentImagesIn(waiting.text, splitPreviewBlockRangesProgressively))
      }
      const orphanedMatches = [...pendingMatches.values()]
      pendingMatches.clear()
      for (const waiting of [...orphanedFinds, ...orphanedMatches]) {
        waiting.work.done()
        waiting.resolve([])
      }
      for (const request of orphaned) {
        request.work.done()
        let cache: PreviewBlockSplitCache
        try {
          cache = splitMarkdownIntoPreviewBlocksIncremental(request.text, null)
        } catch {
          // Whatever the worker had delivered before it died is still a
          // true map of the top of the document.
          cache = restorePreviewBlockSplitCacheFromRanges(request.text, request.ranges)
        }
        request.resolve(cache)
      }
    }
    worker = created
  } catch {
    worker = null
  }
  return worker
}

/**
 * The full block map for `text`, parsed off the main thread where possible.
 *
 * Always resolves -- there is no error path a caller could do anything useful
 * with, since the answer is derivable here too, just slowly -- unless every
 * asker withdraws through `signal` before the split is sent to the worker:
 * then it is dropped and its promise never settles, since nobody is waiting.
 */
export function requestFullBlockSplit(
  text: string,
  /**
   * Called with every instalment as it lands -- ranges from the top of the
   * document down, each covering more of it than the last. Never called
   * after the promise resolves; the resolved value is the same cache the
   * final instalment would have carried.
   */
  onPartial?: PartialListener,
  /** Aborted when the asker no longer wants the answer. */
  signal?: AbortSignal,
): Promise<PreviewBlockSplitCache> {
  const active = ensureWorker()
  if (!active) return Promise.resolve(splitMarkdownIntoPreviewBlocksIncremental(text, null))

  const alreadyRunning = inFlightByText.get(text)
  const joined = pendingByText.get(text)
  if (alreadyRunning && joined) {
    enlist(joined, signal, onPartial)
    return alreadyRunning
  }

  const id = nextRequestId
  nextRequestId += 1
  const entry: Pending = {
    resolve: () => {},
    text,
    ranges: [],
    listeners: new Set(),
    work: beginBackgroundWork('document-split'),
    totalLines: text.length === 0 ? 0 : countLines(text),
    id,
    askers: 0,
    posted: false,
  }
  const answer = new Promise<PreviewBlockSplitCache>((resolve) => {
    entry.resolve = resolve
  })
  pending.set(id, entry)
  pendingByText.set(text, entry)
  inFlightByText.set(text, answer)
  splitQueue.push(entry)
  enlist(entry, signal, onPartial)
  if (pending.has(id)) pumpSplits(active)
  return answer
}

/**
 * Find hits against what the RENDERED pane shows, computed off the main
 * thread.
 *
 * This used to run inside a `useMemo` in `useDocumentFind` -- a full remark
 * parse of the document, synchronously, during React's render phase, which
 * is the third time that exact shape has been found in this codebase. On a
 * 2MB note it froze the app for a minute or more on the first search, went
 * instant for every later term (a single-entry memo on the projection), and
 * froze again the moment the reader switched notes and came back, because
 * that one entry then held the other note.
 *
 * Not deduplicated by query, and deliberately: a find is one question with
 * one answer, superseded by the next keystroke's question rather than joined
 * by it. The caller drops answers it no longer wants.
 */
export function requestPreviewFindHits(
  text: string,
  query: string,
  matching: FindMatching,
): Promise<DocumentFindHit[]> {
  const active = ensureWorker()
  if (!active) return Promise.resolve(buildPreviewVisibleDocumentFindHits(text, query, matching))

  const id = nextRequestId
  nextRequestId += 1
  return new Promise<DocumentFindHit[]>((resolve) => {
    pendingFinds.set(id, { resolve, work: beginBackgroundWork('document-find') })
    const request: DocumentFactsRequest = { kind: 'find', id, text, query, matching }
    active.postMessage(request)
  })
}

/** Every match in what the rendered pane shows of `text`, computed off the main thread as the hits are (FindReplaceEngine's `findVisibleMatches`). */
export function requestVisibleMatches(text: string, query: string, matching: FindMatching): Promise<SourceRange[]> {
  const active = ensureWorker()
  if (!active) return Promise.resolve(findVisibleMatches(text, query, matching))
  const id = nextRequestId
  nextRequestId += 1
  return new Promise<SourceRange[]>((resolve) => {
    pendingMatches.set(id, { resolve, work: beginBackgroundWork('document-find') })
    const request: DocumentFactsRequest = { kind: 'visible-matches', id, text, query, matching }
    active.postMessage(request)
  })
}

/**
 * The images `text` holds (DocumentImages.ts), computed off the main thread;
 * free for the note the last split was for, which the worker remembers.
 */
export function requestDocumentImages(text: string): Promise<DocumentImage[]> {
  if (!text.includes('![')) return Promise.resolve([])
  const active = ensureWorker()
  if (!active) return Promise.resolve(documentImagesIn(text, splitPreviewBlockRangesProgressively))
  const id = nextRequestId
  nextRequestId += 1
  return new Promise<DocumentImage[]>((resolve) => {
    pendingImages.set(id, { resolve, text, work: beginBackgroundWork('document-images') })
    const request: DocumentFactsRequest = { kind: 'images', id, text }
    active.postMessage(request)
  })
}
