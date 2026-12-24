import { buildNextAutoImageId, isImageTrashed, normalizeImageId, MAX_STORED_IMAGE_BYTES, type ImagesApi, type ResolvedImage } from '../shared/images'
import type { AppState, AppStateApi, WindowState } from '../shared/appState'
import type { UiLayoutLoadout, UiLoadoutApi, UiLoadoutEntry, UiLoadoutListResult, UiLoadoutMode } from '@thockdown/look/loadouts'
import {
  idKind,
  idMode,
  modeSign,
  LOADOUT_FIRST_CUSTOM_ID_ABS,
  LOADOUT_MAX_CUSTOM_SLOTS,
} from '@thockdown/look/loadouts'
import {
  LIGHT_FACTORY_PRESETS,
  DARK_FACTORY_PRESETS,
  factoryLayoutIcon,
  factoryLayoutName,
} from '@thockdown/look/presets'
import { firstFreePresetName } from '@thockdown/interaction/presetList'
import type { TextureCacheApi, TextureCacheHit, TextureCachePurgeRequest, TextureCacheRequest } from '../shared/textures'
import type { FileSyncApi } from '../shared/fileSync'
import type {
  AddTagInput,
  CreateNoteInput,
  DeleteNoteInput,
  LoadNoteInput,
  NoteDocument,
  NoteSummary,
  NoteSummaryWithContent,
  NoteLifecycleApi,
  NoteTagsInput,
  NoteUiState,
  NoteUiStatePayload,
  RemoveTagInput,
  RenameTagInput,
  ReorderTagsInput,
  SaveNoteInput,
  TagSummary,
} from '../shared/noteLifecycle'
import type { NoteTabEntry, NoteTabsApi } from '../shared/tabs'
import type { EditorSectionEntry, EditorSectionsApi, EditorSlotEntry } from '../shared/sections'
import { DEFAULT_EDITOR_SECTION_ID } from '../shared/sections'
import type { ChapterEntry, ChapterListChange, ChaptersApi } from '../shared/chapters'
import type { ReviewFlagEntry, ReviewFlagsApi } from '../shared/reviewFlags'
import { normalizeChapterHeadings } from '../shared/markdownHeadings'
import { leadLineOf, resolveIdentityLabel } from '../shared/tabLabels'
import { computeHeadingAnchors, formatHeadingAnchorFragment, formatOutlineEntryLine, formatOutlineRootTitleLine, parseMarkdownHeading, stripMarkdownInlineFormatting } from '../shared/tableOfContentsText'
import { formatInternalNoteLink } from '../shared/internalNoteLinks'
import {
  HELP_GUIDE_CHAPTER_IDS,
  HELP_GUIDE_ROOT_ID,
} from '../shared/helpGuide'
import { buildNextAutoAssignedId, normalizeAssignedIdInput } from '../shared/assignedIds'
import { assembleOpenItemsText, buildOpenItemsGroupMarkdown, checklistStateChanged, type OpenItemSource, parseOpenItemsGroups, toggleChecklistItem } from '../shared/openItemsText'
import { stableStringify } from '../shared/stableStringify'
import { resetMenuWithPreservedPresets } from '../shared/appStateReset'

const MOCK_STORAGE_KEY = 'thockdown-notes:browser-mock:v1'

type BrowserMockStore = {
  notes: MockNote[]
  noteUiStates: Record<string, NoteUiState>
  /** Mirrors databaseService.ts's note_snapshots.anchorBlockIndex -- keyed by the synthetic snapshot id saveNoteSnapshot returns (see its own doc comment: the browser mock doesn't persist snapshot history, so this is a best-effort mirror only). */
  snapshotAnchors: Record<number, number>
  appState: AppState
  windowState: WindowState
  uiLoadoutEntries: UiLoadoutEntry[]
  textureCache: Record<string, { mimeType: string; dataBase64: string; createdAt: number }>
  noteTabs: NoteTabEntry[]
  editorSections: EditorSectionEntry[]
  /** Slot geometry, keyed by position -- the mock mirror of the editor_slots table. */
  editorSlots: EditorSlotEntry[]
  chapters: ChapterEntry[]
  /** Mirrors databaseService.ts's notes.detachedChapterParentId/Position/ChapterId/Sequence columns -- where a chapter was detached from while it's sitting outside the chapters table (Trash or an Archive fold-out). Keyed by chapterNoteId. MockNote.detachedChapterParentId itself is kept in sync on the note object too (same duplicated-cache convention as chapterParentId), but `position`/`chapterId`/`sequence` have no renderer-facing use, so they live here only. */
  detachedChapters: Record<string, { parentNoteId: string; position: number; chapterId: string | null; sequence: number }>
  /** Mirrors the real DB's single global (not per-parent) monotonic detach counter -- see detachChapter's own doc comment. */
  nextDetachSequence: number
  reviewFlags: ReviewFlagEntry[]
  nextReviewFlagId: number
}

type BrowserMockWindow = Window & {
  __thockdownBrowserMockInstalled?: boolean
  thockdownFileSync?: FileSyncApi
}

const DEFAULT_WINDOW_STATE: WindowState = {
  width: 1200,
  height: 800,
  isMaximized: false,
}

const DEFAULT_APP_STATE: AppState = {
  selectedNoteId: null,
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function deriveTitle(text: string): string {
  const firstLine = (text.split('\n')[0] ?? '').trim()
  if (!firstLine) return 'Untitled'
  return firstLine.replace(/^#+\s*/, '').trim() || 'Untitled'
}

/**
 * A note as this mock stores it: a NoteDocument without the fields derived
 * from its text (`contentText`, `leadLine`), which are rebuilt on the way out
 * (toDocument, toSummary) rather than persisted -- the whole store is
 * re-serialised on every write, and the content twice over would double that.
 */
type MockNote = Omit<NoteDocument, 'contentText' | 'leadLine'>

function toDocument(note: MockNote): NoteDocument {
  return { ...note, contentText: note.text, leadLine: leadLineOf(note.text) }
}

function normalizeDocument(note: MockNote): MockNote {
  const text = typeof note.text === 'string' ? note.text : ''
  const createdAtMs = Number.isFinite(note.createdAtMs) ? note.createdAtMs : Date.now()
  const updatedAtMs = Number.isFinite(note.updatedAtMs) ? note.updatedAtMs : createdAtMs
  const tags = Array.isArray(note.tags)
    ? note.tags.map((tag) => String(tag).trim()).filter((tag) => tag.length > 0)
    : []
  return {
    id: String(note.id),
    fileName: note.externalPath?.split('/').pop() || note.fileName || `${String(note.id)}.md`,
    title: deriveTitle(text),
    tags,
    createdAtMs,
    updatedAtMs,
    sizeBytes: text.length,
    text,
    chapterOnly: Boolean(note.chapterOnly),
    isAutoToc: Boolean(note.isAutoToc),
    isAutoOpenItems: Boolean(note.isAutoOpenItems),
    isTimeless: Boolean(note.isTimeless),
    chapterParentId: note.chapterParentId ?? null,
    chapterId: note.chapterId ?? null,
    detachedChapterParentId: note.detachedChapterParentId ?? null,
  }
}

function toSummary(note: MockNote): NoteSummaryWithContent {
  return {
    id: note.id,
    fileName: note.fileName,
    title: note.title,
    tags: [...note.tags],
    createdAtMs: note.createdAtMs,
    updatedAtMs: note.updatedAtMs,
    sizeBytes: note.sizeBytes,
    assignedId: note.assignedId ?? null,
    chapterOnly: Boolean(note.chapterOnly),
    isAutoToc: Boolean(note.isAutoToc),
    isAutoOpenItems: Boolean(note.isAutoOpenItems),
    isTimeless: Boolean(note.isTimeless),
    chapterParentId: note.chapterParentId ?? null,
    chapterId: note.chapterId ?? null,
    detachedChapterParentId: note.detachedChapterParentId ?? null,
    // The real app derives this from the on-disk file minus any legacy
    // metadata header (readSummary in noteLifecycleService.ts); the mock has
    // no such header, so the live text itself already is the content text.
    // Needed for internal `$id#anchor-id` link navigation (and now
    // `§chapter-id`) to find anchor definitions -- without this, every such
    // link silently no-ops in the browser mock regardless of whether the
    // anchor actually exists.
    contentText: note.text,
    leadLine: leadLineOf(note.text),
  }
}

/** A fresh install always starts with exactly one slot, holding no geometry of its own yet. */
function createDefaultEditorSlots(): EditorSlotEntry[] {
  return [{ position: 0, widthFraction: null, fixedWidthPx: null }]
}

/** A fresh install always starts with exactly one (default, unnamed) section. */
function createDefaultEditorSections(): EditorSectionEntry[] {
  return [{ id: DEFAULT_EDITOR_SECTION_ID, name: null, position: 0, widthFraction: null, fixedWidthPx: null, lastActiveNoteId: null, noteSlotInitialized: false }]
}

function sortNotesDesc(notes: MockNote[]): MockNote[] {
  return notes
    .slice()
    .sort((a, b) => b.updatedAtMs - a.updatedAtMs || b.createdAtMs - a.createdAtMs || a.id.localeCompare(b.id))
}

function resolveUniqueAssignedId(notes: MockNote[], requestedBase: string, excludeNoteId: string): string {
  const used = new Set(
    notes.filter((note) => note.id !== excludeNoteId && note.assignedId).map((note) => note.assignedId as string),
  )
  if (!used.has(requestedBase)) return requestedBase

  let attempt = 2
  while (used.has(`${requestedBase}-${attempt}`)) {
    attempt += 1
  }
  return `${requestedBase}-${attempt}`
}

function createId(): string {
  const now = Date.now()
  const stamp = new Date(now).toISOString().slice(2, 16).replace(/[-:T]/g, '').replace(/\./g, '')
  const rand = Math.random().toString(36).slice(2, 10)
  return `${stamp}_${rand}`
}

function toBase64(data: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < data.length; i += 1) {
    binary += String.fromCharCode(data[i])
  }
  return btoa(binary)
}

function fromBase64(value: string): Uint8Array {
  const binary = atob(value)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i)
  }
  return out
}

function serializeTextureKey(request: TextureCacheRequest): string {
  return JSON.stringify(request)
}

/**
 * A stand-in User Guide family, so `dev:browser` can exercise the paths that
 * involve it at all.
 *
 * The real guide is seeded by the main process (electron/help/helpGuideNote.ts)
 * and so has never existed in browser mode -- which meant every guide
 * behaviour (the window control's toggle, the tab bar's guide chrome, the
 * slot-overlay derivation in shared/slotOverlay.ts) could
 * only ever be reasoned about here, never run. This is deliberately the
 * SHAPE and not the content: the same fixed ids, sealed and timeless, one
 * chapter rather than seventeen, and placeholder prose. Anything that reads
 * the guide's actual text still needs the real app.
 */
function seedHelpGuideNotes(): MockNote[] {
  // A fixed timestamp, like the real seed's: the guide must not sort into
  // "today" and must be stable across reloads.
  const seededAtMs = Date.UTC(2026, 6, 4)
  const chapter = HELP_GUIDE_CHAPTER_IDS[0]

  const root = normalizeDocument({
    id: HELP_GUIDE_ROOT_ID,
    fileName: `${HELP_GUIDE_ROOT_ID}.md`,
    title: 'User Guide',
    tags: [],
    createdAtMs: seededAtMs,
    updatedAtMs: seededAtMs,
    sizeBytes: 0,
    text: '# User Guide\n\nPlaceholder guide root for browser mode.\n',
    chapterOnly: false,
    isAutoToc: false,
    isAutoOpenItems: false,
    isTimeless: true,
    chapterParentId: null,
    chapterId: null,
    detachedChapterParentId: null,
  })
  // No assigned id, matching the real seed: the guide is not addressable by
  // name -- see electron/help/helpGuideNote.ts.

  const first = normalizeDocument({
    id: chapter.noteId,
    fileName: `${chapter.noteId}.md`,
    title: 'A chapter',
    tags: [],
    createdAtMs: seededAtMs,
    updatedAtMs: seededAtMs,
    sizeBytes: 0,
    text: '# A chapter\n\nPlaceholder guide chapter for browser mode.\n',
    chapterOnly: true,
    isAutoToc: false,
    isAutoOpenItems: false,
    isTimeless: true,
    chapterParentId: HELP_GUIDE_ROOT_ID,
    chapterId: chapter.chapterId,
    detachedChapterParentId: null,
  })

  // One ordinary note alongside it, because a real install always has the
  // welcome note: with only the guide present the app opens the guide as its
  // initial note, which is an artefact of the seed rather than of the app.
  const ordinary = normalizeDocument({
    id: '26-07-05_00-00_MOCKNOTE1',
    fileName: '26-07-05_00-00_MOCKNOTE1.md',
    title: 'A note',
    tags: [],
    createdAtMs: seededAtMs + 86_400_000,
    updatedAtMs: seededAtMs + 86_400_000,
    sizeBytes: 0,
    text: '# A note\n\nAn ordinary note, so the guide is not the only thing to open.\n',
    chapterOnly: false,
    isAutoToc: false,
    isAutoOpenItems: false,
    isTimeless: false,
    chapterParentId: null,
    chapterId: null,
    detachedChapterParentId: null,
  })

  return [root, first, ordinary]
}

function seedUiLoadoutEntries(): { entries: UiLoadoutEntry[] } {
  const now = Date.now()
  const entries: UiLoadoutEntry[] = []

  const push = (id: number, payload: UiLayoutLoadout, isActive: boolean) => {
    entries.push({ id, isActive, signature: stableStringify(payload), payload: clone(payload), updatedAt: now, name: factoryLayoutName(id), icon: factoryLayoutIcon(id), edited: false })
  }

  LIGHT_FACTORY_PRESETS.forEach((preset, index) => push(index + 1, preset, index === 0))
  DARK_FACTORY_PRESETS.forEach((preset, index) => push(-(index + 1), preset, index === 0))

  return { entries }
}

function loadStore(): BrowserMockStore {
  try {
    const raw = window.localStorage.getItem(MOCK_STORAGE_KEY)
    if (!raw) {
      const seeded = seedUiLoadoutEntries()
      return {
        notes: seedHelpGuideNotes(),
        noteUiStates: {},
        snapshotAnchors: {},
        appState: clone(DEFAULT_APP_STATE),
        windowState: clone(DEFAULT_WINDOW_STATE),
        uiLoadoutEntries: seeded.entries,
        textureCache: {},
        noteTabs: [],
        editorSections: createDefaultEditorSections(),
        editorSlots: createDefaultEditorSlots(),
        chapters: [],
        detachedChapters: {},
        nextDetachSequence: 1,
        reviewFlags: [],
        nextReviewFlagId: 1,
      }
    }

    const parsed = JSON.parse(raw) as Partial<BrowserMockStore>
    const notes = Array.isArray(parsed.notes)
      ? parsed.notes.map((note) => normalizeDocument(note as MockNote))
      : []

    const noteUiStates = typeof parsed.noteUiStates === 'object' && parsed.noteUiStates !== null
      ? Object.fromEntries(
          Object.entries(parsed.noteUiStates as Record<string, NoteUiState>)
            .map(([key, value]) => [key, {
              anchorBlockIndex: value?.anchorBlockIndex ?? 0,
              cursorPos: value?.cursorPos ?? null,
              previewBlockCache: value?.previewBlockCache ?? null,
            }]),
        )
      : {}

    const snapshotAnchors = typeof parsed.snapshotAnchors === 'object' && parsed.snapshotAnchors !== null
      ? Object.fromEntries(
          Object.entries(parsed.snapshotAnchors as Record<string, number>)
            .map(([key, value]) => [key, Number.isFinite(value) ? Number(value) : 0]),
        )
      : {}

    return {
      notes,
      noteUiStates,
      snapshotAnchors,
      appState: parsed.appState && typeof parsed.appState === 'object'
        ? clone(parsed.appState as AppState)
        : clone(DEFAULT_APP_STATE),
      windowState: parsed.windowState && typeof parsed.windowState === 'object'
        ? {
            ...DEFAULT_WINDOW_STATE,
            ...(parsed.windowState as WindowState),
          }
        : clone(DEFAULT_WINDOW_STATE),
      uiLoadoutEntries: Array.isArray(parsed.uiLoadoutEntries) && parsed.uiLoadoutEntries.length > 0
        ? clone(parsed.uiLoadoutEntries as UiLoadoutEntry[])
        : seedUiLoadoutEntries().entries,
      textureCache: parsed.textureCache && typeof parsed.textureCache === 'object'
        ? Object.entries(parsed.textureCache as Record<string, { mimeType: string; dataBase64: string; createdAt?: number }>).reduce((acc, [key, value]) => {
            if (!value || typeof value !== 'object') return acc
            acc[key] = {
              mimeType: typeof value.mimeType === 'string' ? value.mimeType : 'image/webp',
              dataBase64: typeof value.dataBase64 === 'string' ? value.dataBase64 : '',
              createdAt: Number.isFinite(value.createdAt) ? Number(value.createdAt) : Date.now(),
            }
            return acc
          }, {} as Record<string, { mimeType: string; dataBase64: string; createdAt: number }>)
        : {},
      noteTabs: Array.isArray(parsed.noteTabs)
        ? (parsed.noteTabs as NoteTabEntry[])
            .filter((entry) => typeof entry?.noteId === 'string')
            .map((entry, index) => ({
              sectionId: typeof entry.sectionId === 'string' ? entry.sectionId : DEFAULT_EDITOR_SECTION_ID,
              noteId: entry.noteId,
              position: Number.isFinite(entry.position) ? entry.position : index,
              addedAtMs: Number.isFinite(entry.addedAtMs) ? entry.addedAtMs : Date.now(),
              lastActiveChapterNoteId: typeof entry.lastActiveChapterNoteId === 'string' ? entry.lastActiveChapterNoteId : null,
            }))
        : [],
      editorSections: Array.isArray(parsed.editorSections) && parsed.editorSections.length > 0
        ? (parsed.editorSections as EditorSectionEntry[])
            .filter((entry) => typeof entry?.id === 'string')
            .map((entry, index) => ({
              id: entry.id,
              name: typeof entry.name === 'string' ? entry.name : null,
              // Distinguish "genuinely parked" (null) from malformed/missing
              // data (fall back to index) -- Number.isFinite(null) is false,
              // so a naive fallback would force every parked section back
              // into a visible slot on every reload.
              position: entry.position === null ? null : (Number.isFinite(entry.position) ? entry.position : index),
              widthFraction: Number.isFinite(entry.widthFraction) ? entry.widthFraction : null,
              fixedWidthPx: Number.isFinite(entry.fixedWidthPx) ? entry.fixedWidthPx : null,
              lastActiveNoteId: typeof entry.lastActiveNoteId === 'string' ? entry.lastActiveNoteId : null,
              noteSlotInitialized: entry.noteSlotInitialized === true,
            }))
        : createDefaultEditorSections(),
      // Stores written before slots existed carry no editorSlots array; the
      // geometry they kept on their sections is migrated across here, exactly
      // as ensureEditorSlotRows does for a real database.
      editorSlots: Array.isArray(parsed.editorSlots)
        ? (parsed.editorSlots as EditorSlotEntry[])
            .filter((entry) => Number.isFinite(entry?.position))
            .map((entry) => ({
              position: entry.position,
              widthFraction: Number.isFinite(entry.widthFraction) ? entry.widthFraction : null,
              fixedWidthPx: Number.isFinite(entry.fixedWidthPx) ? entry.fixedWidthPx : null,
            }))
        : (Array.isArray(parsed.editorSections) ? (parsed.editorSections as EditorSectionEntry[]) : [])
            .filter((entry) => Number.isFinite(entry?.position))
            .map((entry) => ({
              position: entry.position as number,
              widthFraction: Number.isFinite(entry.widthFraction) ? entry.widthFraction : null,
              fixedWidthPx: Number.isFinite(entry.fixedWidthPx) ? entry.fixedWidthPx : null,
            })),
      chapters: Array.isArray(parsed.chapters)
        ? (parsed.chapters as ChapterEntry[])
            .filter((entry) => typeof entry?.parentNoteId === 'string' && typeof entry?.chapterNoteId === 'string')
            .map((entry, index) => ({
              parentNoteId: entry.parentNoteId,
              chapterNoteId: entry.chapterNoteId,
              position: Number.isFinite(entry.position) ? entry.position : index,
              chapterId: typeof entry.chapterId === 'string' ? entry.chapterId : null,
            }))
        : [],
      detachedChapters: parsed.detachedChapters && typeof parsed.detachedChapters === 'object'
        ? Object.fromEntries(
            Object.entries(parsed.detachedChapters as Record<string, { parentNoteId?: string; position?: number; chapterId?: string | null; sequence?: number }>)
              .filter(([, value]) => typeof value?.parentNoteId === 'string' && Number.isFinite(value?.position))
              .map(([key, value]) => [key, { parentNoteId: value.parentNoteId as string, position: Number(value.position), chapterId: typeof value.chapterId === 'string' ? value.chapterId : null, sequence: Number.isFinite(value.sequence) ? Number(value.sequence) : 0 }]),
          )
        : {},
      nextDetachSequence: Number.isFinite(parsed.nextDetachSequence) ? Number(parsed.nextDetachSequence) : 1,
      reviewFlags: Array.isArray(parsed.reviewFlags)
        ? (parsed.reviewFlags as ReviewFlagEntry[])
            .filter((entry) => typeof entry?.noteId === 'string' && Number.isFinite(entry?.id))
            .map((entry) => ({
              id: entry.id,
              noteId: entry.noteId,
              lineNumber: Number.isFinite(entry.lineNumber) ? entry.lineNumber : 1,
              severity: entry.severity === 'warning' ? 'warning' : 'review',
              lineHash: typeof entry.lineHash === 'string' ? entry.lineHash : '',
            }))
        : [],
      nextReviewFlagId: Number.isFinite(parsed.nextReviewFlagId) ? Number(parsed.nextReviewFlagId) : 1,
    }
  } catch {
    const seeded = seedUiLoadoutEntries()
    return {
      notes: seedHelpGuideNotes(),
      noteUiStates: {},
      snapshotAnchors: {},
      appState: clone(DEFAULT_APP_STATE),
      windowState: clone(DEFAULT_WINDOW_STATE),
      uiLoadoutEntries: seeded.entries,
      textureCache: {},
      noteTabs: [],
      editorSections: createDefaultEditorSections(),
      editorSlots: createDefaultEditorSlots(),
      chapters: [],
      detachedChapters: {},
      nextDetachSequence: 1,
      reviewFlags: [],
      nextReviewFlagId: 1,
    }
  }
}

function persistStore(store: BrowserMockStore): void {
  window.localStorage.setItem(MOCK_STORAGE_KEY, JSON.stringify(store))
  tellChapterChanges(store)
}

const chapterListeners = new Set<(change: ChapterListChange) => void>()
let toldChapterLists = new Map<string, string>()

/** Every note's chapters, each note's in order, as databaseService.ts's `listAllChapters` gives them. */
const allChapters = (store: BrowserMockStore): ChapterEntry[] => (
  [...store.chapters].sort((a, b) => a.parentNoteId.localeCompare(b.parentNoteId) || a.position - b.position)
)

/** As the database's watch does (`watchChapterLists`), by comparing the lists after each write. */
function tellChapterChanges(store: BrowserMockStore): void {
  const lists = new Map<string, ChapterEntry[]>()
  for (const chapter of allChapters(store)) lists.set(chapter.parentNoteId, [...lists.get(chapter.parentNoteId) ?? [], chapter])
  const told = toldChapterLists
  toldChapterLists = new Map([...lists].map(([parentNoteId, chapters]) => [parentNoteId, JSON.stringify(chapters)]))
  for (const parentNoteId of new Set([...told.keys(), ...lists.keys()])) {
    if (told.get(parentNoteId) === toldChapterLists.get(parentNoteId)) continue
    const change = { parentNoteId, chapters: clone(lists.get(parentNoteId) ?? []) }
    for (const listener of chapterListeners) listener(change)
  }
}

function resetBrowserMockWorkspaceToFactoryDefaults(store: BrowserMockStore): void {
  const defaultSection = store.editorSections.find((section) => section.id === DEFAULT_EDITOR_SECTION_ID)
    ?? createDefaultEditorSections()[0]
  const transientSections = store.editorSections.filter((section) => (
    section.id !== DEFAULT_EDITOR_SECTION_ID && section.name === null
  ))
  const transientIds = new Set(transientSections.map((section) => section.id))
  const sectionOrder = new Map(store.editorSections.map((section) => [section.id, section.position]))
  const compareTabs = (a: NoteTabEntry, b: NoteTabEntry) => (
    (sectionOrder.get(a.sectionId) ?? Number.MAX_SAFE_INTEGER)
      - (sectionOrder.get(b.sectionId) ?? Number.MAX_SAFE_INTEGER)
    || a.position - b.position
    || a.addedAtMs - b.addedAtMs
  )
  const tabsToKeepInDefault = [
    ...store.noteTabs.filter((tab) => tab.sectionId === DEFAULT_EDITOR_SECTION_ID).sort(compareTabs),
    ...store.noteTabs.filter((tab) => transientIds.has(tab.sectionId)).sort(compareTabs),
  ]
  const seenNotes = new Set<string>()
  const defaultTabs = tabsToKeepInDefault.flatMap((tab, position) => {
    if (seenNotes.has(tab.noteId)) return []
    seenNotes.add(tab.noteId)
    return [{ ...tab, sectionId: DEFAULT_EDITOR_SECTION_ID, position }]
  })

  store.noteTabs = [
    ...store.noteTabs.filter((tab) => (
      tab.sectionId !== DEFAULT_EDITOR_SECTION_ID && !transientIds.has(tab.sectionId)
    )),
    ...defaultTabs,
  ]
  store.editorSections = [
    {
      ...defaultSection,
      name: null,
      position: 0,
      widthFraction: null,
      fixedWidthPx: null,
      lastActiveNoteId: null,
      noteSlotInitialized: false,
    },
    ...store.editorSections
      .filter((section) => section.id !== DEFAULT_EDITOR_SECTION_ID && section.name !== null)
      .map((section) => ({
        ...section,
        position: null,
        widthFraction: null,
        fixedWidthPx: null,
      })),
  ]
  store.editorSlots = createDefaultEditorSlots()

  const now = Date.now()
  store.uiLoadoutEntries = store.uiLoadoutEntries.map((entry) => {
    const preset = entry.id === 1
      ? LIGHT_FACTORY_PRESETS[0]
      : entry.id === -1
        ? DARK_FACTORY_PRESETS[0]
        : undefined
    return {
      ...entry,
      isActive: entry.id === 1 || entry.id === -1,
      ...(preset ? { signature: stableStringify(preset), payload: clone(preset), updatedAt: now } : {}),
    }
  })
}

function buildNotesBridge(storeRef: { current: BrowserMockStore }): NoteLifecycleApi {
  /** External notes' from-disk baselines, in memory only (see saveNoteSnapshot below). */
  const fromDiskBaselineById = new Map<string, { content: string; timestamp: string }>()
  const getById = (id: string): MockNote | undefined => storeRef.current.notes.find((note) => note.id === id)
  const deletedListeners = new Set<(payload: { id: string }) => void>()

  const mutate = <T,>(transform: (store: BrowserMockStore) => T): T => {
    const result = transform(storeRef.current)
    persistStore(storeRef.current)
    return result
  }

  return {
    async listNotes(): Promise<NoteSummaryWithContent[]> {
      return sortNotesDesc(storeRef.current.notes).map((note) => toSummary(note))
    },

    async loadNote(input: LoadNoteInput): Promise<NoteDocument> {
      const note = getById(input.id)
      if (!note) {
        throw new Error(`Note not found: ${input.id}`)
      }
      return toDocument(clone(note))
    },

    async createNote(input?: CreateNoteInput): Promise<NoteDocument> {
      return mutate((store) => {
        const now = Date.now()
        const id = createId()
        const text = typeof input?.initialText === 'string' ? input.initialText : '# '
        const created: MockNote = normalizeDocument({
          id,
          fileName: `${id}.md`,
          title: '',
          tags: [],
          createdAtMs: now,
          updatedAtMs: now,
          sizeBytes: 0,
          text,
          chapterOnly: false,
          isAutoToc: false,
          isAutoOpenItems: false,
          isTimeless: false,
          chapterParentId: null,
          chapterId: null,
          detachedChapterParentId: null,
        })
        // Mirrors noteLifecycleService.ts's createNote: a genuine standalone
        // note is born with a provisional $n id (shared/assignedIds.ts).
        // An external file's temp note, as noteLifecycleService.ts's createNote
        // makes it: tagged `external`, carrying its path, and with no
        // provisional id (the external branch returns before assigning one).
        // Without this, a dropped file imported as an ordinary note here, so
        // the reopen and close paths could not be exercised in the browser.
        if (input?.externalPath) {
          created.tags = ['external']
          created.externalPath = input.externalPath
          if (input.title) created.title = input.title
        } else {
          created.assignedId = buildNextAutoAssignedId(store.notes.map((note) => note.assignedId))
        }
        store.notes.push(created)
        // Mirrors noteLifecycleService.ts's createNote: every genuine new
        // standalone note gets its own auto-TOC chapter from birth. No
        // skip-flag needed here the way the real backend needs one -- none
        // of this file's other note-creation paths (createChapterNote,
        // createAutoTocChapter itself, the auto-Open-Items chapter, cloneNoteAsChapter)
        // route through this bridge method at all, so there's no
        // ToC-for-a-ToC recursion risk to guard against.
        try {
          createAutoTocChapterInStore(store, id)
        } catch (error) {
          console.error(`Failed to create auto-TOC chapter for new note ${id}`, error)
        }
        return toDocument(clone(store.notes.find((note) => note.id === id) ?? created))
      })
    },

    async saveNote(input: SaveNoteInput): Promise<NoteSummary> {
      return mutate((store) => {
        const note = store.notes.find((entry) => entry.id === input.id)
        if (!note) {
          throw new Error(`Note not found: ${input.id}`)
        }
        const oldText = note.text
        note.text = input.text
        note.updatedAtMs = Date.now()
        note.sizeBytes = input.text.length
        note.title = deriveTitle(input.text)

        // Mirrors noteLifecycleService.ts's saveNote checklist-diff hook --
        // only ever regenerates the auto-Open-Items chapter's affected group
        // on the two events it's meant to update on (see
        // checklistStateChanged's own doc comment), never on a plain text
        // edit. Auto-generated chapters are excluded: the Open Items
        // chapter's own text is made of literal `- [ ] ...` lines, and
        // diffing those against themselves would regenerate the very group
        // that was just written.
        if (!note.isAutoToc && !note.isAutoOpenItems && checklistStateChanged(oldText, input.text)) {
          const familyParentId = note.chapterParentId
            ?? (store.chapters.some((chapter) => chapter.parentNoteId === note.id) ? note.id : null)
          if (familyParentId) {
            regenerateOpenItemsGroupInStore(store, familyParentId, note.id)
          }
        }

        // Mirrors databaseService.ts's upsertNoteContent COALESCE semantics:
        // piggybacked cursor position, only written when the caller actually
        // provided one, never clobbered by callers that don't. Scroll
        // position (anchorBlockIndex) is not piggybacked here -- see
        // saveNoteUiState.
        if (input.cursorPos != null || input.previewBlockCache != null) {
          const previousState = store.noteUiStates[input.id] ?? {
            anchorBlockIndex: 0,
            cursorPos: null,
            previewBlockCache: null,
          }
          store.noteUiStates[input.id] = {
            ...previousState,
            cursorPos: input.cursorPos != null ? input.cursorPos : previousState.cursorPos,
            previewBlockCache: input.previewBlockCache != null ? input.previewBlockCache : previousState.previewBlockCache,
          }
        }

        // No content, as the real saveNote (noteLifecycleService.ts's
        // withoutContent): the renderer holds the text it saved.
        const { contentText: _contentText, ...summary } = clone(toSummary(note))
        return summary
      })
    },

    async saveNoteUiState(input: { id: string; payload: NoteUiStatePayload }): Promise<void> {
      return mutate((store) => {
        const previousState = store.noteUiStates[input.id] ?? {
          anchorBlockIndex: 0,
          cursorPos: null,
          previewBlockCache: null,
        }

        const nextState: NoteUiState = {
          ...previousState,
          anchorBlockIndex: Object.prototype.hasOwnProperty.call(input.payload, 'anchorBlockIndex') ? input.payload.anchorBlockIndex ?? 0 : previousState.anchorBlockIndex,
          cursorPos: Object.prototype.hasOwnProperty.call(input.payload, 'cursorPos') ? input.payload.cursorPos ?? null : previousState.cursorPos,
          previewBlockCache: Object.prototype.hasOwnProperty.call(input.payload, 'previewBlockCache') ? input.payload.previewBlockCache ?? null : previousState.previewBlockCache,
        }

        store.noteUiStates[input.id] = nextState
      })
    },

    async getNoteUiState(input: LoadNoteInput): Promise<NoteUiState> {
      return storeRef.current.noteUiStates[input.id] ?? {
        anchorBlockIndex: 0,
        cursorPos: null,
        previewBlockCache: null,
      }
    },

    async updateExternalNoteState(input: { id: string; hasUnsavedChanges: boolean; syncMode: boolean }): Promise<NoteSummaryWithContent> {
      const note = getById(input.id)
      if (!note) {
        throw new Error(`Note not found: ${input.id}`)
      }
      return clone(toSummary(note))
    },

    async syncExternalNoteToFile(_input: { id: string; content: string }): Promise<boolean> {
      return true
    },

    async getNoteIdByExternalPath(input: { externalPath: string }): Promise<string | null> {
      const note = storeRef.current.notes.find((note) => note.externalPath === input.externalPath)
      return note?.id ?? null
    },

    async saveNoteSnapshot(input: { id: string; content: string; isManual?: boolean; isFromDisk?: boolean; timestamp?: string }): Promise<number> {
      // Browser mock does not persist snapshot history; synthesize an ID so
      // callers that need one still get a valid contract. The one exception is an external note's from-disk
      // baseline, kept in memory so activation finds it the way the real
      // app does instead of taking the legacy backfill path every time.
      if (input.isFromDisk) {
        fromDiskBaselineById.set(input.id, { content: input.content, timestamp: input.timestamp ?? new Date().toISOString() })
      }
      return Date.now()
    },

    async getFromDiskBaseline(input: LoadNoteInput): Promise<{ content: string; timestamp: string } | null> {
      return fromDiskBaselineById.get(input.id) ?? null
    },

    async getNoteSnapshots(_input: LoadNoteInput): Promise<Array<{ id: number; noteId: string; content: string; timestamp: string; isManual: boolean; isFromDisk: boolean }>> {
      return []
    },

    async deleteNoteSnapshot(_input: { snapshotId: number }): Promise<void> {
      // Browser mock does not persist snapshots.
      return
    },

    async saveSnapshotAnchor(input: { snapshotId: number; anchorBlockIndex: number | null }): Promise<void> {
      // Browser mock has no real snapshot rows to attach this to (see
      // saveNoteSnapshot above), but still tracks it in-memory by the
      // synthetic id so a same-session round trip behaves consistently.
      return mutate((store) => {
        store.snapshotAnchors[input.snapshotId] = input.anchorBlockIndex ?? 0
      })
    },

    async getSnapshotAnchor(input: { snapshotId: number }): Promise<number> {
      return storeRef.current.snapshotAnchors[input.snapshotId] ?? 0
    },

    async branchNoteFromSnapshot(_input: { sourceNoteId: string; snapshotId: number }): Promise<NoteDocument> {
      // Browser mock has no real snapshot history to branch from (see getNoteSnapshots above).
      throw new Error('Branching from a snapshot is only available in the desktop app.')
    },

    async setNoteAssignedId(input: { id: string; requestedId: string }): Promise<NoteSummaryWithContent | null> {
      return mutate((store) => {
        const note = store.notes.find((entry) => entry.id === input.id)
        if (!note) return null
        // Mirrors databaseService.setNoteAssignedId: an emptied id hands the
        // note back a provisional $n, never a title-derived one.
        const base = normalizeAssignedIdInput(input.requestedId)
          || buildNextAutoAssignedId(store.notes.filter((entry) => entry.id !== note.id).map((entry) => entry.assignedId))
        note.assignedId = resolveUniqueAssignedId(store.notes, base, note.id)
        return clone(toSummary(note))
      })
    },

    // Mirrors databaseService.ts's freezeNoteFamily/unfreezeNoteFamily --
    // stamps isTimeless on the family root + its live chapters. Clearing
    // snapshot history has nothing to do here: the browser mock never
    // persists real snapshot history to begin with (see getNoteSnapshots).
    async setNoteTimeless(input: { id: string; value: boolean }): Promise<NoteSummaryWithContent | null> {
      return mutate((store) => {
        const note = store.notes.find((entry) => entry.id === input.id)
        if (!note) return null
        const rootNoteId = note.chapterParentId ?? note.id
        const memberIds = [
          rootNoteId,
          ...store.chapters
            .filter((chapter) => chapter.parentNoteId === rootNoteId)
            .map((chapter) => chapter.chapterNoteId),
        ]
        for (const memberId of memberIds) {
          const member = store.notes.find((entry) => entry.id === memberId)
          if (member) member.isTimeless = input.value
        }
        return clone(toSummary(note))
      })
    },

    onNoteDeleted(callback) {
      deletedListeners.add(callback)
      return () => { deletedListeners.delete(callback) }
    },

    async deleteNote(input: DeleteNoteInput): Promise<void> {
      const deleted = mutate((store) => {
        // Chapters have no life outside their parent -- deleting a parent
        // note deletes its chapters with it (one level only; chapters can't
        // have sub-chapters). Mirrors databaseService.ts's deleteNote.
        const chapterNoteIds = store.chapters
          .filter((chapter) => chapter.parentNoteId === input.id)
          .map((chapter) => chapter.chapterNoteId)
        const idsToDelete = new Set([input.id, ...chapterNoteIds])

        store.notes = store.notes.filter((note) => !idsToDelete.has(note.id))
        store.chapters = store.chapters.filter((chapter) => !idsToDelete.has(chapter.parentNoteId) && !idsToDelete.has(chapter.chapterNoteId))
        if (store.appState.selectedNoteId && idsToDelete.has(store.appState.selectedNoteId)) {
          store.appState.selectedNoteId = null
        }
        store.noteTabs = store.noteTabs.filter((tab) => !idsToDelete.has(tab.noteId))
        return idsToDelete
      })
      // As the main process does: every deleted note, chapters included.
      for (const id of deleted) for (const listener of deletedListeners) listener({ id })
    },

    async getNoteTags(input: NoteTagsInput): Promise<string[]> {
      const note = getById(input.id)
      if (!note) {
        throw new Error(`Note not found: ${input.id}`)
      }
      return [...note.tags]
    },

    async addTagToNote(input: AddTagInput): Promise<string[]> {
      return mutate((store) => {
        const note = store.notes.find((entry) => entry.id === input.id)
        if (!note) {
          throw new Error(`Note not found: ${input.id}`)
        }
        const tag = input.tagName.trim()
        if (!tag) {
          return [...note.tags]
        }
        const next = note.tags.filter((entry) => entry !== tag)
        const desiredPosition = Number.isFinite(input.position) ? Math.floor(input.position) : next.length
        const position = Math.max(0, Math.min(next.length, desiredPosition))
        next.splice(position, 0, tag)
        note.tags = next
        note.updatedAtMs = Date.now()
        return [...note.tags]
      })
    },

    async removeTagFromNote(input: RemoveTagInput): Promise<string[]> {
      return mutate((store) => {
        const note = store.notes.find((entry) => entry.id === input.id)
        if (!note) {
          throw new Error(`Note not found: ${input.id}`)
        }
        note.tags = note.tags.filter((tag) => tag !== input.tagName)
        note.updatedAtMs = Date.now()
        return [...note.tags]
      })
    },

    async reorderNoteTags(input: ReorderTagsInput): Promise<string[]> {
      return mutate((store) => {
        const note = store.notes.find((entry) => entry.id === input.id)
        if (!note) {
          throw new Error(`Note not found: ${input.id}`)
        }
        note.tags = [...new Set(input.tagNames.map((tag) => tag.trim()).filter((tag) => tag.length > 0))]
        note.updatedAtMs = Date.now()
        return [...note.tags]
      })
    },

    async renameTag(input: RenameTagInput): Promise<{ updatedNoteIds: string[] }> {
      return mutate((store) => {
        const fromName = input.fromName.trim()
        const toName = input.toName.trim()
        if (!fromName || !toName || fromName === toName) {
          return { updatedNoteIds: [] }
        }

        const updatedNoteIds: string[] = []
        for (const note of store.notes) {
          if (!note.tags.includes(fromName)) {
            continue
          }
          note.tags = [...new Set(note.tags.map((tag) => (tag === fromName ? toName : tag)))]
          note.updatedAtMs = Date.now()
          updatedNoteIds.push(note.id)
        }
        return { updatedNoteIds }
      })
    },

    async listTags(): Promise<TagSummary[]> {
      const usage = new Map<string, number>()
      for (const note of storeRef.current.notes) {
        for (const tag of note.tags) {
          usage.set(tag, (usage.get(tag) ?? 0) + 1)
        }
      }
      return Array.from(usage.entries())
        .map(([name, usageCount]) => ({ name, usageCount }))
        .sort((a, b) => b.usageCount - a.usageCount || a.name.localeCompare(b.name))
    },
  }
}

function buildStateBridge(storeRef: { current: BrowserMockStore }): AppStateApi {
  const mutate = <T,>(transform: (store: BrowserMockStore) => T): T => {
    const result = transform(storeRef.current)
    persistStore(storeRef.current)
    return result
  }

  return {
    async loadAppState(): Promise<AppState> {
      return clone(storeRef.current.appState)
    },

    async saveAppState(state: AppState): Promise<void> {
      mutate((store) => {
        store.appState = clone(state)
      })
    },

    async clearAppState(currentMenu): Promise<void> {
      mutate((store) => {
        store.appState = {
          selectedNoteId: null,
          menu: resetMenuWithPreservedPresets(undefined, currentMenu ?? store.appState.menu),
        }
        resetBrowserMockWorkspaceToFactoryDefaults(store)
      })
    },

    async loadWindowState(): Promise<WindowState> {
      return clone(storeRef.current.windowState)
    },

    async saveWindowState(state: WindowState): Promise<void> {
      mutate((store) => {
        store.windowState = {
          ...DEFAULT_WINDOW_STATE,
          ...clone(state),
        }
      })
    },
  }
}

function buildTextureBridge(storeRef: { current: BrowserMockStore }): TextureCacheApi {
  const mutate = <T,>(transform: (store: BrowserMockStore) => T): T => {
    const result = transform(storeRef.current)
    persistStore(storeRef.current)
    return result
  }

  return {
    async getCachedTexture(request: TextureCacheRequest): Promise<TextureCacheHit | null> {
      const key = serializeTextureKey(request)
      const entry = storeRef.current.textureCache[key]
      if (!entry) return null
      entry.createdAt = Date.now()
      persistStore(storeRef.current)
      return {
        mimeType: entry.mimeType,
        data: fromBase64(entry.dataBase64),
      }
    },

    async saveCachedTexture(request: TextureCacheRequest, payload: TextureCacheHit): Promise<void> {
      mutate((store) => {
        const key = serializeTextureKey(request)
        store.textureCache[key] = {
          mimeType: payload.mimeType,
          dataBase64: toBase64(payload.data),
          createdAt: Date.now(),
        }
      })
    },

    async purgeCachedTextures(request?: TextureCachePurgeRequest): Promise<number> {
      return mutate((store) => {
        const keepSet = new Set((request?.keep ?? []).map((item) => serializeTextureKey(item)))
        const maxEntries = Math.max(0, Math.floor(request?.maxEntries ?? 96))
        const maxAgeMs = Math.max(0, Math.floor(request?.maxAgeMs ?? 1000 * 60 * 60 * 24 * 14))
        const cutoff = Date.now() - maxAgeMs

        const entries = Object.entries(store.textureCache)
          .map(([key, value]) => ({ key, ...value }))
          .sort((a, b) => b.createdAt - a.createdAt)

        let retained = 0
        let deleted = 0
        for (const entry of entries) {
          const isProtected = keepSet.has(entry.key)
          const isExpired = entry.createdAt < cutoff
          const exceedsCap = maxEntries > 0 && retained >= maxEntries
          if (!isProtected && (isExpired || exceedsCap)) {
            delete store.textureCache[entry.key]
            deleted += 1
            continue
          }
          retained += 1
        }

        return deleted
      })
    },
  }
}

function buildLoadoutBridge(storeRef: { current: BrowserMockStore }): UiLoadoutApi {
  const mutate = <T,>(transform: (store: BrowserMockStore) => T): T => {
    const result = transform(storeRef.current)
    persistStore(storeRef.current)
    return result
  }

  const snapshot = (store: BrowserMockStore): UiLoadoutListResult => ({
    entries: clone(store.uiLoadoutEntries),
  })

  const findEntry = (store: BrowserMockStore, id: number) =>
    store.uiLoadoutEntries.find((entry) => entry.id === id)

  const deactivateMode = (store: BrowserMockStore, sign: 1 | -1) => {
    store.uiLoadoutEntries.forEach((entry) => {
      if (entry.id * sign > 0) entry.isActive = false
    })
  }

  return {
    async list(): Promise<UiLoadoutListResult> {
      return snapshot(storeRef.current)
    },

    async setActive(id: number): Promise<UiLoadoutListResult> {
      return mutate((store) => {
        const target = findEntry(store, id)
        if (!target) return snapshot(store)

        const mode: UiLoadoutMode = idMode(id)
        const sign = modeSign(mode)
        deactivateMode(store, sign)
        target.isActive = true
        target.updatedAt = Date.now()

        return snapshot(store)
      })
    },

    async edit(id: number, loadout: UiLayoutLoadout): Promise<UiLoadoutListResult> {
      return mutate((store) => {
        const target = findEntry(store, id)
        const signature = stableStringify(loadout)
        if (!target || target.signature === signature) return snapshot(store)
        target.signature = signature
        target.payload = clone(loadout)
        target.updatedAt = Date.now()
        if (idKind(id) === 'factory') target.edited = true
        return snapshot(store)
      })
    },

    async create(mode: UiLoadoutMode): Promise<UiLoadoutListResult> {
      return mutate((store) => {
        const sign = modeSign(mode)
        const active = store.uiLoadoutEntries.find((entry) => entry.id * sign > 0 && entry.isActive)
        const ofMode = store.uiLoadoutEntries.filter((entry) => entry.id * sign > 0)
        const usedAbs = ofMode.filter((entry) => idKind(entry.id) === 'custom').map((entry) => Math.abs(entry.id))
        if (!active || usedAbs.length >= LOADOUT_MAX_CUSTOM_SLOTS) return snapshot(store)
        let nextAbs = LOADOUT_FIRST_CUSTOM_ID_ABS
        while (usedAbs.includes(nextAbs)) nextAbs += 1
        deactivateMode(store, sign)
        store.uiLoadoutEntries.push({
          id: nextAbs * sign,
          isActive: true,
          signature: active.signature,
          payload: clone(active.payload),
          updatedAt: Date.now(),
          name: firstFreePresetName('Layout', ofMode.map((entry) => entry.name)),
          icon: null,
          edited: false,
        })
        return snapshot(store)
      })
    },

    async deleteCustom(id: number): Promise<UiLoadoutListResult> {
      return mutate((store) => {
        if (idKind(id) !== 'custom') return snapshot(store)
        const index = store.uiLoadoutEntries.findIndex((entry) => entry.id === id)
        if (index < 0) return snapshot(store)
        const [removed] = store.uiLoadoutEntries.splice(index, 1)
        const sign = modeSign(idMode(id))
        if (removed?.isActive) {
          const fallback = findEntry(store, sign)
          if (fallback) fallback.isActive = true
        }
        // Close the gap, as the database does.
        for (const entry of store.uiLoadoutEntries) {
          if (entry.id * sign > 0 && Math.abs(entry.id) > Math.abs(id)) entry.id -= sign
        }
        return snapshot(store)
      })
    },

    async restoreFactory(id: number): Promise<UiLoadoutListResult> {
      return mutate((store) => {
        const target = findEntry(store, id)
        const shipped = (id > 0 ? LIGHT_FACTORY_PRESETS : DARK_FACTORY_PRESETS)[Math.abs(id) - 1]
        if (!target || idKind(id) !== 'factory' || !shipped) return snapshot(store)
        Object.assign(target, { signature: stableStringify(shipped), payload: clone(shipped), name: factoryLayoutName(id), icon: factoryLayoutIcon(id), edited: false })
        return snapshot(store)
      })
    },

    async rename(id: number, name: string): Promise<UiLoadoutListResult> {
      return mutate((store) => {
        const target = findEntry(store, id)
        const next = name.trim()
        const sign = modeSign(idMode(id))
        if (!target || !next || store.uiLoadoutEntries.some((entry) => entry.id !== id && entry.id * sign > 0 && entry.name.toLowerCase() === next.toLowerCase())) return snapshot(store)
        target.name = next
        if (idKind(id) === 'factory') target.edited = true
        return snapshot(store)
      })
    },

    async setIcon(id: number, icon: string | null): Promise<UiLoadoutListResult> {
      return mutate((store) => {
        const target = findEntry(store, id)
        if (!target) return snapshot(store)
        target.icon = icon
        if (idKind(id) === 'factory') target.edited = true
        return snapshot(store)
      })
    },

    async exportTdl(): Promise<void> {
      // No-op in browser dev mode
    },
    async exportTdlEntry(_id: number): Promise<void> {
      // No-op in browser dev mode
    },
    async importTdl(): Promise<UiLoadoutListResult> {
      return mutate((store) => snapshot(store))
    },
  }
}

function buildFileSyncBridge(): FileSyncApi {
  return {
    async importNotes() {
      return { imported: 0, createdNoteIds: [], errors: ['File sync is not available in browser dev.'] }
    },
    async backupDatabase() {
      throw new Error('There is no database to back up in browser dev.')
    },
  }
}

function buildTabsBridge(storeRef: { current: BrowserMockStore }): NoteTabsApi {
  const mutate = <T,>(transform: (store: BrowserMockStore) => T): T => {
    const result = transform(storeRef.current)
    persistStore(storeRef.current)
    return result
  }

  // Excludes any note that's currently chapterOnly -- mirrors the real
  // backend's listNoteTabs doc comment: a chapter has no tab-bar identity of
  // its own, so this is the root-cause filter, not just a display nicety.
  // Also re-validates lastActiveChapterNoteId against the live chapters list
  // on every read, same as the real backend's LEFT JOIN -- a stale/foreign
  // reference reads back as null rather than trusted as-is.
  const sorted = (store: BrowserMockStore): NoteTabEntry[] => {
    const chapterOnlyNoteIds = new Set(store.notes.filter((note) => note.chapterOnly).map((note) => note.id))
    return store.noteTabs
      .filter((tab) => !chapterOnlyNoteIds.has(tab.noteId))
      .map((tab) => {
        const stillValid = tab.lastActiveChapterNoteId
          ? store.chapters.some((chapter) => chapter.parentNoteId === tab.noteId && chapter.chapterNoteId === tab.lastActiveChapterNoteId)
          : false
        return stillValid ? tab : { ...tab, lastActiveChapterNoteId: null }
      })
      .sort((a, b) => a.sectionId.localeCompare(b.sectionId) || a.position - b.position)
  }

  return {
    async listTabs(): Promise<NoteTabEntry[]> {
      return sorted(storeRef.current)
    },

    // Newly-pinned tabs join at the left edge, ahead of every existing tab.
    async addTab(sectionId: string, noteId: string): Promise<NoteTabEntry[]> {
      return mutate((store) => {
        if (!store.noteTabs.some((tab) => tab.sectionId === sectionId && tab.noteId === noteId)) {
          store.noteTabs = store.noteTabs.map((tab) => (
            tab.sectionId === sectionId ? { ...tab, position: tab.position + 1 } : tab
          ))
          store.noteTabs.push({ sectionId, noteId, position: 0, addedAtMs: Date.now(), lastActiveChapterNoteId: null })
        }
        return sorted(store)
      })
    },

    async removeTab(sectionId: string, noteId: string): Promise<NoteTabEntry[]> {
      return mutate((store) => {
        store.noteTabs = store.noteTabs.filter((tab) => !(tab.sectionId === sectionId && tab.noteId === noteId))
        return sorted(store)
      })
    },

    async reorderTabs(sectionId: string, orderedNoteIds: string[]): Promise<NoteTabEntry[]> {
      return mutate((store) => {
        const positionByNoteId = new Map(orderedNoteIds.map((noteId, index) => [noteId, index]))
        store.noteTabs = store.noteTabs.map((tab) => (
          tab.sectionId === sectionId
            ? { ...tab, position: positionByNoteId.get(tab.noteId) ?? tab.position }
            : tab
        ))
        return sorted(store)
      })
    },

    async setLastActiveChapter(sectionId: string, noteId: string, chapterNoteId: string | null): Promise<NoteTabEntry[]> {
      return mutate((store) => {
        store.noteTabs = store.noteTabs.map((tab) => (
          tab.sectionId === sectionId && tab.noteId === noteId
            ? { ...tab, lastActiveChapterNoteId: chapterNoteId }
            : tab
        ))
        return sorted(store)
      })
    },
  }
}

/**
 * Dev-mode mirror of noteLifecycleService.ts's `getRealChapterRows` -- the
 * one canonical place in this file that decides "real chapter" for
 * parentNoteId, by each chapter note's own isAutoToc/isAutoOpenItems flag
 * and nothing else. Every store-mutating function below that needs "every
 * real chapter, in bar order" (TOC regeneration, Open-Items family
 * ordering, ...) MUST call this rather than re-deriving its own filter --
 * that duplication (only excluding the TOC chapter, not also Open Items)
 * is exactly the bug this replaces; see noteLifecycleService.ts's own doc
 * comment on getRealChapterRows for the real-backend incident this mirrors.
 */
function getRealChapterRowsInStore(store: BrowserMockStore, parentNoteId: string): ChapterEntry[] {
  return store.chapters
    .filter((chapter) => chapter.parentNoteId === parentNoteId)
    .sort((a, b) => a.position - b.position)
    .filter((chapter) => {
      const chapterNote = store.notes.find((note) => note.id === chapter.chapterNoteId)
      return chapterNote ? !chapterNote.isAutoToc && !chapterNote.isAutoOpenItems : false
    })
}

/**
 * Dev-mode mirror of noteLifecycleService.ts's regenerateAutoTocChapter --
 * see that method's own doc comment for what this actually does and why,
 * including why every link is built with the internal-only `@noteId` scheme
 * (formatInternalNoteLink) rather than the user-facing assignedId-based one.
 * A no-op if `parentNoteId` has no auto-TOC chapter. Mutates `store` directly
 * rather than round-tripping through this file's own loadNote/saveNote
 * bridge methods (unlike the real backend, which has to, since chapters are
 * file-backed there) -- the mock store has no such file layer, so a direct
 * in-place update is both sufficient and faithful to what those calls would
 * produce.
 */
/**
 * Dev-mode mirror of NoteLifecycleService.createAutoTocChapter -- see that
 * method's own doc comment for the real backend's shape and callers (every
 * genuine new standalone note, by default, from createNote below; plus
 * useNoteChapters.ts's own reactive backfill for notes that predate that).
 * Extracted as a standalone helper (rather than inlined separately in both
 * `createNote` and the `createAutoTocChapter` bridge method below) so the
 * two can't drift apart -- unlike the real backend, this can call it
 * directly on an already-open `store` from within createNote's own
 * `mutate()` callback instead of a second round-trip. Throws if one already
 * exists for this parent, same as the real backend.
 */
function createAutoTocChapterInStore(store: BrowserMockStore, parentNoteId: string): MockNote {
  const alreadyExists = store.chapters.some((chapter) => (
    chapter.parentNoteId === parentNoteId && store.notes.find((note) => note.id === chapter.chapterNoteId)?.isAutoToc
  ))
  if (alreadyExists) {
    throw new Error(`Parent ${parentNoteId} already has an auto-TOC chapter`)
  }

  const now = Date.now()
  const id = createId()
  const created: MockNote = normalizeDocument({
    id,
    fileName: `${id}.md`,
    title: '',
    tags: [],
    createdAtMs: now,
    updatedAtMs: now,
    sizeBytes: 0,
    text: '',
    chapterOnly: true,
    isAutoToc: true,
    isAutoOpenItems: false,
    isTimeless: false,
    chapterParentId: parentNoteId,
    chapterId: null,
    detachedChapterParentId: null,
  })
  store.notes.push(created)

  store.chapters = store.chapters.map((chapter) => (
    chapter.parentNoteId === parentNoteId
      ? { ...chapter, position: chapter.position + 1 }
      : chapter
  ))
  store.chapters.push({ parentNoteId, chapterNoteId: id, position: 0, chapterId: null })

  regenerateAutoTocInStore(store, parentNoteId)

  return store.notes.find((note) => note.id === id) ?? created
}

function regenerateAutoTocInStore(store: BrowserMockStore, parentNoteId: string): void {
  const parentNote = store.notes.find((note) => note.id === parentNoteId)
  const tocChapter = store.chapters.find((chapter) => (
    chapter.parentNoteId === parentNoteId && store.notes.find((note) => note.id === chapter.chapterNoteId)?.isAutoToc
  ))
  if (!parentNote || !tocChapter) return

  const parentHeadings = computeHeadingAnchors(parentNote.text)
  const parentHref = formatInternalNoteLink(parentNoteId)

  const lines = ['# Table of Contents', '', formatOutlineRootTitleLine(parentNote.title || 'Untitled', parentHref)]
  // Nested by level relative to the shallowest heading present -- mirrors
  // noteLifecycleService.ts's regenerateAutoTocChapter exactly, see its own
  // comment for why a hardcoded flat depth was the bug.
  const parentRootLevel = parentHeadings.length > 0 ? Math.min(...parentHeadings.map((heading) => heading.level)) : 2
  for (const heading of parentHeadings) {
    const depth = Math.max(0, heading.level - parentRootLevel)
    lines.push(formatOutlineEntryLine(depth, heading.label, formatInternalNoteLink(parentNoteId, formatHeadingAnchorFragment(heading.anchorId))))
  }

  const chapterRows = getRealChapterRowsInStore(store, parentNoteId)

  for (const row of chapterRows) {
    const chapterNote = store.notes.find((note) => note.id === row.chapterNoteId)
    if (!chapterNote) continue

    const [rootHeading, ...restHeadings] = computeHeadingAnchors(chapterNote.text)
    const rootHref = formatInternalNoteLink(row.chapterNoteId)
    const rootLabel = rootHeading ? rootHeading.label : resolveIdentityLabel(row.chapterId, leadLineOf(chapterNote.text)).text
    lines.push(formatOutlineEntryLine(0, rootLabel, rootHref))
    for (const heading of restHeadings) {
      const depth = rootHeading ? Math.max(1, heading.level - rootHeading.level) : 1
      lines.push(formatOutlineEntryLine(depth, heading.label, formatInternalNoteLink(row.chapterNoteId, formatHeadingAnchorFragment(heading.anchorId))))
    }
  }

  const tocText = lines.join('\n')
  const tocNote = store.notes.find((note) => note.id === tocChapter.chapterNoteId)
  if (tocNote && tocNote.text !== tocText) {
    tocNote.text = tocText
    tocNote.updatedAtMs = Date.now()
    tocNote.sizeBytes = tocText.length
    tocNote.title = deriveTitle(tocText)
  }
}

/** Dev-mode mirror of noteLifecycleService.ts's private openItemsFamilyOrder. */
function openItemsFamilyOrderInStore(store: BrowserMockStore, parentNoteId: string): string[] {
  const realChapterIds = getRealChapterRowsInStore(store, parentNoteId).map((chapter) => chapter.chapterNoteId)
  return [parentNoteId, ...realChapterIds]
}

function findOpenItemsChapterInStore(store: BrowserMockStore, parentNoteId: string): ChapterEntry | undefined {
  return store.chapters.find((chapter) => (
    chapter.parentNoteId === parentNoteId && store.notes.find((note) => note.id === chapter.chapterNoteId)?.isAutoOpenItems
  ))
}

/** Dev-mode mirror of noteLifecycleService.ts's private dropOpenItemsGroup. */
function dropOpenItemsGroupInStore(store: BrowserMockStore, parentNoteId: string, openItemsChapterNoteId: string, noteIdToRemove: string): void {
  const openItemsNote = store.notes.find((note) => note.id === openItemsChapterNoteId)
  if (!openItemsNote) return

  const remainingGroups = parseOpenItemsGroups(openItemsNote.text).filter((group) => group.noteId !== noteIdToRemove)
  const nextText = assembleOpenItemsText(remainingGroups)

  if (nextText === null) {
    const removed = store.chapters.find((chapter) => chapter.parentNoteId === parentNoteId && chapter.chapterNoteId === openItemsChapterNoteId)
    store.chapters = store.chapters
      .filter((chapter) => !(chapter.parentNoteId === parentNoteId && chapter.chapterNoteId === openItemsChapterNoteId))
      .map((chapter) => (
        chapter.parentNoteId === parentNoteId && removed && chapter.position > removed.position
          ? { ...chapter, position: chapter.position - 1 }
          : chapter
      ))
    store.notes = store.notes.filter((note) => note.id !== openItemsChapterNoteId)
    return
  }

  if (nextText !== openItemsNote.text) {
    openItemsNote.text = nextText
    openItemsNote.updatedAtMs = Date.now()
    openItemsNote.sizeBytes = nextText.length
    openItemsNote.title = deriveTitle(nextText)
  }
}

/**
 * Dev-mode mirror of noteLifecycleService.ts's regenerateOpenItemsGroup --
 * see that method's own doc comment for the full reasoning. Requires the
 * auto-TOC chapter to already exist, same precondition as the real backend.
 */
function regenerateOpenItemsGroupInStore(store: BrowserMockStore, parentNoteId: string, changedNoteId: string): void {
  const tocChapter = store.chapters.find((chapter) => (
    chapter.parentNoteId === parentNoteId && store.notes.find((note) => note.id === chapter.chapterNoteId)?.isAutoToc
  ))
  if (!tocChapter) return

  const changedNote = store.notes.find((note) => note.id === changedNoteId)
  const parentNote = store.notes.find((note) => note.id === parentNoteId)
  if (!changedNote || !parentNote) return

  // Same internal-only `@noteId` addressing regenerateAutoTocInStore uses --
  // see the real backend's regenerateOpenItemsGroup for the full rationale.
  // The label shown is a separate, purely cosmetic concern: a chapter's own
  // title -- its literal first line, heading markers stripped -- never the
  // chapterId. Deliberately reads the first line directly rather than going
  // through computeHeadingAnchors' root-heading resolution (the TOC's own
  // approach), which treats a lone leading h1 as the note's own excluded
  // "title" and would skip to a body heading below it instead. Only falls
  // back to the chapterId/derived-snippet label for a chapter with no
  // heading at all yet.
  const linkPrefix = formatInternalNoteLink(changedNoteId)
  let groupLabel: string
  if (changedNoteId === parentNoteId) {
    groupLabel = changedNote.title || 'Untitled'
  } else {
    const firstLineHeading = parseMarkdownHeading(changedNote.text.split('\n', 1)[0] ?? '')
    if (firstLineHeading) {
      groupLabel = stripMarkdownInlineFormatting(firstLineHeading.text)
    } else {
      const chapterRow = store.chapters.find((chapter) => chapter.parentNoteId === parentNoteId && chapter.chapterNoteId === changedNoteId)
      if (!chapterRow) return
      groupLabel = resolveIdentityLabel(chapterRow.chapterId, leadLineOf(changedNote.text)).text
    }
  }

  const newGroupMarkdown = buildOpenItemsGroupMarkdown(changedNote.text, linkPrefix, groupLabel)

  let openItemsChapter = findOpenItemsChapterInStore(store, parentNoteId)

  if (newGroupMarkdown === null) {
    if (openItemsChapter) {
      dropOpenItemsGroupInStore(store, parentNoteId, openItemsChapter.chapterNoteId, changedNoteId)
    }
    return
  }

  if (!openItemsChapter) {
    const now = Date.now()
    const id = createId()
    const created: MockNote = normalizeDocument({
      id,
      fileName: `${id}.md`,
      title: '',
      tags: [],
      createdAtMs: now,
      updatedAtMs: now,
      sizeBytes: 0,
      text: '',
      chapterOnly: true,
      isAutoToc: false,
      isAutoOpenItems: true,
      isTimeless: false,
      chapterParentId: parentNoteId,
      chapterId: null,
      detachedChapterParentId: null,
    })
    store.notes.push(created)

    // Pin to position 1, right after the auto-TOC chapter -- mirrors
    // databaseService.ts's pinChapterAfterAutoToc.
    store.chapters = store.chapters.map((chapter) => (
      chapter.parentNoteId === parentNoteId && chapter.position >= 1
        ? { ...chapter, position: chapter.position + 1 }
        : chapter
    ))
    store.chapters.push({ parentNoteId, chapterNoteId: id, position: 1, chapterId: null })
    openItemsChapter = { parentNoteId, chapterNoteId: id, position: 1, chapterId: null }
  }

  const openItemsNote = store.notes.find((note) => note.id === openItemsChapter!.chapterNoteId)
  if (!openItemsNote) return

  const existingGroups = parseOpenItemsGroups(openItemsNote.text).filter((group) => group.noteId !== changedNoteId)
  const familyOrder = openItemsFamilyOrderInStore(store, parentNoteId)
  const orderIndex = new Map(familyOrder.map((id, index) => [id, index]))
  const nextGroups = [...existingGroups, { noteId: changedNoteId, markdown: newGroupMarkdown }]
    .sort((a, b) => (orderIndex.get(a.noteId) ?? Number.MAX_SAFE_INTEGER) - (orderIndex.get(b.noteId) ?? Number.MAX_SAFE_INTEGER))

  const nextText = assembleOpenItemsText(nextGroups)
  if (nextText !== null && nextText !== openItemsNote.text) {
    openItemsNote.text = nextText
    openItemsNote.updatedAtMs = Date.now()
    openItemsNote.sizeBytes = nextText.length
    openItemsNote.title = deriveTitle(nextText)
  }
}

/** Dev-mode mirror of noteLifecycleService.ts's private resyncOpenItemsOrder. */
function resyncOpenItemsOrderInStore(store: BrowserMockStore, parentNoteId: string): void {
  const openItemsChapter = findOpenItemsChapterInStore(store, parentNoteId)
  if (!openItemsChapter) return
  const openItemsNote = store.notes.find((note) => note.id === openItemsChapter.chapterNoteId)
  if (!openItemsNote) return

  const groups = parseOpenItemsGroups(openItemsNote.text)
  if (groups.length === 0) return

  const familyOrder = openItemsFamilyOrderInStore(store, parentNoteId)
  const orderIndex = new Map(familyOrder.map((id, index) => [id, index]))
  const sortedGroups = [...groups].sort((a, b) => (orderIndex.get(a.noteId) ?? Number.MAX_SAFE_INTEGER) - (orderIndex.get(b.noteId) ?? Number.MAX_SAFE_INTEGER))
  if (sortedGroups.every((group, index) => group.noteId === groups[index].noteId)) return

  const nextText = assembleOpenItemsText(sortedGroups)
  if (nextText !== null && nextText !== openItemsNote.text) {
    openItemsNote.text = nextText
    openItemsNote.updatedAtMs = Date.now()
    openItemsNote.sizeBytes = nextText.length
    openItemsNote.title = deriveTitle(nextText)
  }
}

function buildChaptersBridge(storeRef: { current: BrowserMockStore }): ChaptersApi {
  const mutate = <T,>(transform: (store: BrowserMockStore) => T): T => {
    const result = transform(storeRef.current)
    persistStore(storeRef.current)
    return result
  }

  const sorted = (store: BrowserMockStore, parentNoteId: string): ChapterEntry[] =>
    store.chapters.filter((chapter) => chapter.parentNoteId === parentNoteId).sort((a, b) => a.position - b.position)

  return {
    async listChapters(parentNoteId: string): Promise<ChapterEntry[]> {
      return sorted(storeRef.current, parentNoteId)
    },

    async listAllChapters(): Promise<ChapterEntry[]> {
      return clone(allChapters(storeRef.current))
    },

    onChaptersChanged(callback) {
      chapterListeners.add(callback)
      return () => { chapterListeners.delete(callback) }
    },

    async createChapter(parentNoteId: string): Promise<{ chapters: ChapterEntry[]; created: NoteDocument }> {
      return mutate((store) => {
        const now = Date.now()
        const id = createId()
        const created: MockNote = normalizeDocument({
          id,
          fileName: `${id}.md`,
          title: '',
          tags: [],
          createdAtMs: now,
          updatedAtMs: now,
          sizeBytes: 0,
          text: '',
          chapterOnly: true,
          isAutoToc: false,
          isAutoOpenItems: false,
          isTimeless: false,
          chapterParentId: parentNoteId,
          chapterId: null,
          detachedChapterParentId: null,
        })
        store.notes.push(created)

        const maxPosition = store.chapters
          .filter((chapter) => chapter.parentNoteId === parentNoteId)
          .reduce((max, chapter) => Math.max(max, chapter.position), -1)
        store.chapters.push({ parentNoteId, chapterNoteId: id, position: maxPosition + 1, chapterId: null })

        return { chapters: sorted(store, parentNoteId), created: toDocument(clone(created)) }
      })
    },

    // Dragging a note onto a chapter bar: clones its content into a brand-new
    // chapterOnly note appended as parentNoteId's last chapter. The dragged
    // note itself is never touched or linked -- a note can be a chapter of at
    // most one parent, ever, and only already-chapterOnly notes can be
    // chapters, so a regular note's content can only ever reach a chapter bar
    // by being copied, never by being attached directly.
    async cloneNoteAsChapter(parentNoteId: string, sourceNoteId: string): Promise<{ chapters: ChapterEntry[]; created: NoteDocument }> {
      return mutate((store) => {
        const source = store.notes.find((note) => note.id === sourceNoteId)
        if (!source || source.chapterOnly || sourceNoteId === parentNoteId) {
          throw new Error(`Cannot clone note ${sourceNoteId} as a chapter of ${parentNoteId}`)
        }

        const now = Date.now()
        const id = createId()
        const clonedText = normalizeChapterHeadings(source.text)
        const created: MockNote = normalizeDocument({
          id,
          fileName: `${id}.md`,
          title: source.title,
          tags: [],
          createdAtMs: now,
          updatedAtMs: now,
          sizeBytes: clonedText.length,
          text: clonedText,
          chapterOnly: true,
          isAutoToc: false,
          isAutoOpenItems: false,
          isTimeless: false,
          chapterParentId: parentNoteId,
          chapterId: null,
          detachedChapterParentId: null,
        })
        store.notes.push(created)

        const maxPosition = store.chapters
          .filter((chapter) => chapter.parentNoteId === parentNoteId)
          .reduce((max, chapter) => Math.max(max, chapter.position), -1)
        store.chapters.push({ parentNoteId, chapterNoteId: id, position: maxPosition + 1, chapterId: null })

        return { chapters: sorted(store, parentNoteId), created: toDocument(clone(created)) }
      })
    },

    async setChapterId(parentNoteId: string, chapterNoteId: string, requestedId: string): Promise<string | null> {
      return mutate((store) => {
        // Kept in sync on the note object itself too (not just store.chapters),
        // mirroring chapterParentId's own duplicated-cache convention in this
        // file -- toSummary/normalizeDocument read chapterId straight off the
        // note, not via a store.chapters lookup (see their own doc comments).
        const syncNoteChapterId = (value: string | null) => {
          const note = store.notes.find((entry) => entry.id === chapterNoteId)
          if (note) note.chapterId = value
        }

        const normalized = normalizeAssignedIdInput(requestedId)
        if (normalized.length === 0) {
          store.chapters = store.chapters.map((chapter) => (
            chapter.parentNoteId === parentNoteId && chapter.chapterNoteId === chapterNoteId
              ? { ...chapter, chapterId: null }
              : chapter
          ))
          syncNoteChapterId(null)
          return null
        }

        const used = new Set(
          store.chapters
            .filter((chapter) => chapter.parentNoteId === parentNoteId && chapter.chapterNoteId !== chapterNoteId && chapter.chapterId)
            .map((chapter) => chapter.chapterId as string),
        )
        let resolved = normalized
        let attempt = 2
        while (used.has(resolved)) {
          resolved = `${normalized}-${attempt}`
          attempt += 1
        }

        store.chapters = store.chapters.map((chapter) => (
          chapter.parentNoteId === parentNoteId && chapter.chapterNoteId === chapterNoteId
            ? { ...chapter, chapterId: resolved }
            : chapter
        ))
        syncNoteChapterId(resolved)
        return resolved
      })
    },

    async reorderChapters(parentNoteId: string, orderedChapterNoteIds: string[]): Promise<ChapterEntry[]> {
      return mutate((store) => {
        const positionByChapterNoteId = new Map(orderedChapterNoteIds.map((chapterNoteId, index) => [chapterNoteId, index]))
        store.chapters = store.chapters.map((chapter) => (
          chapter.parentNoteId === parentNoteId
            ? { ...chapter, position: positionByChapterNoteId.get(chapter.chapterNoteId) ?? chapter.position }
            : chapter
        ))
        resyncOpenItemsOrderInStore(store, parentNoteId)
        return sorted(store, parentNoteId)
      })
    },

    async removeChapter(parentNoteId: string, chapterNoteId: string): Promise<ChapterEntry[]> {
      return mutate((store) => {
        const openItemsChapter = findOpenItemsChapterInStore(store, parentNoteId)
        if (openItemsChapter && openItemsChapter.chapterNoteId !== chapterNoteId) {
          dropOpenItemsGroupInStore(store, parentNoteId, openItemsChapter.chapterNoteId, chapterNoteId)
        }

        const removed = store.chapters.find((chapter) => chapter.parentNoteId === parentNoteId && chapter.chapterNoteId === chapterNoteId)
        if (removed) {
          store.chapters = store.chapters
            .filter((chapter) => !(chapter.parentNoteId === parentNoteId && chapter.chapterNoteId === chapterNoteId))
            .map((chapter) => (
              chapter.parentNoteId === parentNoteId && chapter.position > removed.position
                ? { ...chapter, position: chapter.position - 1 }
                : chapter
            ))
          const note = store.notes.find((entry) => entry.id === chapterNoteId)
          if (note) {
            note.chapterParentId = null
            note.chapterId = null
          }
        }
        return sorted(store, parentNoteId)
      })
    },

    async detachChapter(parentNoteId: string, chapterNoteId: string): Promise<ChapterEntry[]> {
      return mutate((store) => {
        const openItemsChapter = findOpenItemsChapterInStore(store, parentNoteId)
        if (openItemsChapter && openItemsChapter.chapterNoteId !== chapterNoteId) {
          dropOpenItemsGroupInStore(store, parentNoteId, openItemsChapter.chapterNoteId, chapterNoteId)
        }

        const removed = store.chapters.find((chapter) => chapter.parentNoteId === parentNoteId && chapter.chapterNoteId === chapterNoteId)
        if (removed) {
          store.chapters = store.chapters
            .filter((chapter) => !(chapter.parentNoteId === parentNoteId && chapter.chapterNoteId === chapterNoteId))
            .map((chapter) => (
              chapter.parentNoteId === parentNoteId && chapter.position > removed.position
                ? { ...chapter, position: chapter.position - 1 }
                : chapter
            ))
          store.detachedChapters[chapterNoteId] = { parentNoteId, position: removed.position, chapterId: removed.chapterId, sequence: store.nextDetachSequence }
          store.nextDetachSequence += 1

          // Mirrors the real DB exactly: chapterParentId is derived from a
          // LEFT JOIN against the `chapters` table, so it goes null the
          // instant that row is gone -- detachedChapterParentId is the only
          // place a detached chapter's parent survives while it's in Trash
          // (see NoteSummary.detachedChapterParentId's own doc comment).
          const note = store.notes.find((entry) => entry.id === chapterNoteId)
          if (note) {
            note.chapterParentId = null
            note.detachedChapterParentId = parentNoteId
          }
        }
        return sorted(store, parentNoteId)
      })
    },

    async restoreDetachedChapter(chapterNoteId: string): Promise<{ parentNoteId: string; chapters: ChapterEntry[] } | null> {
      return mutate((store) => {
        const detached = store.detachedChapters[chapterNoteId]
        if (!detached) return null

        const parentExists = store.notes.some((note) => note.id === detached.parentNoteId)
        if (!parentExists) {
          delete store.detachedChapters[chapterNoteId]
          return null
        }

        const parentNoteId = detached.parentNoteId
        const maxPosition = store.chapters
          .filter((chapter) => chapter.parentNoteId === parentNoteId)
          .reduce((max, chapter) => Math.max(max, chapter.position), -1)
        const insertPosition = Math.min(detached.position, maxPosition + 1)

        store.chapters = store.chapters.map((chapter) => (
          chapter.parentNoteId === parentNoteId && chapter.position >= insertPosition
            ? { ...chapter, position: chapter.position + 1 }
            : chapter
        ))
        store.chapters.push({ parentNoteId, chapterNoteId, position: insertPosition, chapterId: detached.chapterId })
        delete store.detachedChapters[chapterNoteId]

        const note = store.notes.find((entry) => entry.id === chapterNoteId)
        if (note) {
          note.chapterParentId = parentNoteId
          note.detachedChapterParentId = null
        }

        const familyOrder = openItemsFamilyOrderInStore(store, parentNoteId)
        for (const noteId of familyOrder) {
          regenerateOpenItemsGroupInStore(store, parentNoteId, noteId)
        }

        return { parentNoteId, chapters: sorted(store, parentNoteId) }
      })
    },

    // Mirrors databaseService.ts's listChaptersIncludingArchived exactly:
    // splices the parent's own archived-and-detached chapters back into
    // its live ones, most-recently-detached first, each at its own
    // remembered position -- see that method's own doc comment for why
    // that specific order is what makes the reconstruction exact rather
    // than a best-effort approximation.
    async listChaptersIncludingArchived(parentNoteId: string): Promise<ChapterEntry[]> {
      const store = storeRef.current
      const live = sorted(store, parentNoteId)

      const archivedEntries = Object.entries(store.detachedChapters)
        .filter(([, detached]) => detached.parentNoteId === parentNoteId)
        .filter(([chapterNoteId]) => store.notes.find((note) => note.id === chapterNoteId)?.tags.includes('archived'))
        .sort(([, a], [, b]) => b.sequence - a.sequence)

      let merged = live
      for (const [chapterNoteId, detached] of archivedEntries) {
        const insertAt = Math.min(detached.position, merged.length)
        merged = [
          ...merged.slice(0, insertAt),
          { parentNoteId, position: detached.position, chapterNoteId, chapterId: detached.chapterId },
          ...merged.slice(insertAt),
        ]
      }

      return merged.map((chapter, index) => ({ ...chapter, position: index }))
    },

    async createAutoTocChapter(parentNoteId: string): Promise<{ chapters: ChapterEntry[]; created: NoteDocument }> {
      return mutate((store) => {
        const created = createAutoTocChapterInStore(store, parentNoteId)
        return { chapters: sorted(store, parentNoteId), created: toDocument(clone(created)) }
      })
    },

    async regenerateAutoTocChapter(parentNoteId: string): Promise<{ chapters: ChapterEntry[]; created: NoteDocument }> {
      return mutate((store) => {
        const tocChapter = store.chapters.find((chapter) => (
          chapter.parentNoteId === parentNoteId && store.notes.find((note) => note.id === chapter.chapterNoteId)?.isAutoToc
        ))
        if (!tocChapter) {
          throw new Error(`Parent ${parentNoteId} has no auto-TOC chapter to regenerate`)
        }

        regenerateAutoTocInStore(store, parentNoteId)

        const refreshed = store.notes.find((note) => note.id === tocChapter.chapterNoteId)
        if (!refreshed) {
          throw new Error(`Auto-TOC chapter note ${tocChapter.chapterNoteId} missing from store`)
        }
        return { chapters: sorted(store, parentNoteId), created: toDocument(clone(refreshed)) }
      })
    },

    async regenerateAllOpenItems(parentNoteId: string): Promise<void> {
      return mutate((store) => {
        const familyOrder = openItemsFamilyOrderInStore(store, parentNoteId)
        for (const noteId of familyOrder) {
          regenerateOpenItemsGroupInStore(store, parentNoteId, noteId)
        }
      })
    },

    async toggleOpenItem(item: OpenItemSource): Promise<number | null> {
      return mutate((store) => {
        const sourceNote = store.notes.find((note) => note.id === item.noteId)
        if (!sourceNote) return null

        const toggled = toggleChecklistItem(sourceNote.text, item)
        if (toggled === null) return null

        // Deliberately skip regenerateOpenItemsGroupInStore -- same
        // skipAutoChapterHooks behavior as the real backend, so the Open
        // Items chapter currently on screen doesn't change out from under
        // the click.
        sourceNote.text = toggled.text
        sourceNote.updatedAtMs = Date.now()
        sourceNote.sizeBytes = toggled.text.length
        sourceNote.title = deriveTitle(toggled.text)
        return toggled.index
      })
    },
  }
}

function buildReviewFlagsBridge(storeRef: { current: BrowserMockStore }): ReviewFlagsApi {
  const mutate = <T,>(transform: (store: BrowserMockStore) => T): T => {
    const result = transform(storeRef.current)
    persistStore(storeRef.current)
    return result
  }

  const sorted = (store: BrowserMockStore, noteId: string): ReviewFlagEntry[] =>
    store.reviewFlags.filter((flag) => flag.noteId === noteId).sort((a, b) => a.lineNumber - b.lineNumber)

  return {
    async listReviewFlags(noteId: string): Promise<ReviewFlagEntry[]> {
      return sorted(storeRef.current, noteId)
    },

    async setReviewFlag(noteId: string, flag): Promise<ReviewFlagEntry[]> {
      return mutate((store) => {
        const existing = store.reviewFlags.find((entry) => entry.noteId === noteId && entry.lineNumber === flag.lineNumber)
        if (existing) {
          existing.severity = flag.severity
          existing.lineHash = flag.lineHash
        } else {
          store.reviewFlags.push({
            id: store.nextReviewFlagId,
            noteId,
            lineNumber: flag.lineNumber,
            severity: flag.severity,
            lineHash: flag.lineHash,
          })
          store.nextReviewFlagId += 1
        }
        return sorted(store, noteId)
      })
    },

    async clearReviewFlag(noteId: string, lineNumber: number): Promise<ReviewFlagEntry[]> {
      return mutate((store) => {
        store.reviewFlags = store.reviewFlags.filter((entry) => !(entry.noteId === noteId && entry.lineNumber === lineNumber))
        return sorted(store, noteId)
      })
    },

    async syncReviewFlags(noteId: string, remaps): Promise<ReviewFlagEntry[]> {
      return mutate((store) => {
        const keepIds = new Set(remaps.map((remap) => remap.id))
        store.reviewFlags = store.reviewFlags.filter((entry) => entry.noteId !== noteId || keepIds.has(entry.id))
        for (const remap of remaps) {
          const existing = store.reviewFlags.find((entry) => entry.id === remap.id && entry.noteId === noteId)
          if (existing) {
            existing.lineNumber = remap.lineNumber
            existing.lineHash = remap.lineHash
          }
        }
        return sorted(store, noteId)
      })
    },
  }
}

function buildSectionsBridge(storeRef: { current: BrowserMockStore }): EditorSectionsApi {
  const mutate = <T,>(transform: (store: BrowserMockStore) => T): T => {
    const result = transform(storeRef.current)
    persistStore(storeRef.current)
    return result
  }

  // Parked (position === null) sections sort after every visible one, same
  // as the real DB's `ORDER BY position IS NULL, position ASC`.
  /** Mirrors databaseService's LEFT JOIN of editor_slots onto editor_sections: geometry is read off the *slot* a section occupies, so a parked section always reads null. */
  const withSlotGeometry = (store: BrowserMockStore, section: EditorSectionEntry): EditorSectionEntry => {
    const slot = section.position === null
      ? undefined
      : store.editorSlots.find((entry) => entry.position === section.position)
    return { ...section, widthFraction: slot?.widthFraction ?? null, fixedWidthPx: slot?.fixedWidthPx ?? null }
  }

  const slotAt = (store: BrowserMockStore, position: number): EditorSlotEntry => {
    const existing = store.editorSlots.find((entry) => entry.position === position)
    if (existing) return existing
    const created: EditorSlotEntry = { position, widthFraction: null, fixedWidthPx: null }
    store.editorSlots.push(created)
    return created
  }

  /** Slides slot rows at or past `fromPosition` by `delta`, so slot geometry stays aligned with the section positions it keys against. */
  const shiftSlotsFrom = (store: BrowserMockStore, fromPosition: number, delta: number): void => {
    store.editorSlots = store.editorSlots.map((entry) => (
      entry.position >= fromPosition ? { ...entry, position: entry.position + delta } : entry
    )).filter((entry) => entry.position >= 0)
  }

  const sorted = (store: BrowserMockStore): EditorSectionEntry[] =>
    store.editorSections.slice().sort((a, b) => {
      if (a.position === null && b.position === null) return 0
      if (a.position === null) return 1
      if (b.position === null) return -1
      return a.position - b.position
    }).map((section) => withSlotGeometry(store, section))

  const renumberVisible = (store: BrowserMockStore): void => {
    const visible = store.editorSections
      .filter((section) => section.position !== null)
      .sort((a, b) => (a.position as number) - (b.position as number))
    const positionById = new Map(visible.map((section, index) => [section.id, index]))
    store.editorSections = store.editorSections.map((section) => (
      section.position === null ? section : { ...section, position: positionById.get(section.id) ?? section.position }
    ))
  }

  return {
    async listSections(): Promise<EditorSectionEntry[]> {
      return sorted(storeRef.current)
    },

    async createSection(name = null, afterPosition): Promise<EditorSectionEntry[]> {
      return mutate((store) => {
        const id = `section-${Math.random().toString(36).slice(2, 10)}`
        const maxPosition = store.editorSections.reduce((max, section) => (
          section.position === null ? max : Math.max(max, section.position)
        ), -1)
        const insertAt = afterPosition !== undefined ? afterPosition + 1 : maxPosition + 1
        // Only shift when insertAt is actually occupied -- otherwise this is
        // filling an existing empty slot (append, or a backfill after a swap
        // vacated one), which must reuse that slot's geometry rather than
        // open a new one. Mirrors createEditorSection in databaseService.ts.
        if (store.editorSections.some((section) => section.position === insertAt)) {
          store.editorSections = store.editorSections.map((section) => (
            section.position !== null && section.position >= insertAt ? { ...section, position: section.position + 1 } : section
          ))
          shiftSlotsFrom(store, insertAt, 1)
        }
        slotAt(store, insertAt)
        store.editorSections.push({ id, name: name ?? null, position: insertAt, widthFraction: null, fixedWidthPx: null, lastActiveNoteId: null, noteSlotInitialized: false })
        return sorted(store)
      })
    },

    async renameSection(id: string, name: string | null): Promise<EditorSectionEntry[]> {
      return mutate((store) => {
        store.editorSections = store.editorSections.map((section) => (
          section.id === id ? { ...section, name } : section
        ))
        return sorted(store)
      })
    },

    async removeSection(id: string): Promise<EditorSectionEntry[]> {
      mutate((store) => {
        store.editorSections = store.editorSections.map((section) => (section.id === id ? { ...section, name: null } : section))
      })
      return this.closeSlot(id)
    },

    async reorderSections(orderedSectionIds: string[]): Promise<EditorSectionEntry[]> {
      return mutate((store) => {
        const positionById = new Map(orderedSectionIds.map((id, index) => [id, index]))
        store.editorSections = store.editorSections.map((section) => ({
          ...section,
          position: positionById.get(section.id) ?? section.position,
        }))
        return sorted(store)
      })
    },

    async updateSlotWidths(widths): Promise<EditorSectionEntry[]> {
      return mutate((store) => {
        for (const { position, widthFraction } of widths) {
          slotAt(store, position).widthFraction = widthFraction
        }
        return sorted(store)
      })
    },

    async updateSlotFixedWidths(entries): Promise<EditorSectionEntry[]> {
      return mutate((store) => {
        for (const { position, fixedWidthPx } of entries) {
          slotAt(store, position).fixedWidthPx = fixedWidthPx
        }
        return sorted(store)
      })
    },

    async setActiveNote(sectionId: string, noteId: string | null): Promise<EditorSectionEntry[]> {
      return mutate((store) => {
        store.editorSections = store.editorSections.map((section) => (
          section.id === sectionId ? { ...section, lastActiveNoteId: noteId, noteSlotInitialized: true } : section
        ))
        return sorted(store)
      })
    },

    async closeSlot(sectionId: string): Promise<EditorSectionEntry[]> {
      return mutate((store) => {
        const section = store.editorSections.find((entry) => entry.id === sectionId)
        if (!section) return sorted(store)

        if (section.name === null) {
          store.editorSections = store.editorSections.filter((entry) => entry.id !== sectionId)
          store.noteTabs = store.noteTabs.filter((tab) => tab.sectionId !== sectionId)
        } else {
          store.editorSections = store.editorSections.map((entry) => (
            entry.id === sectionId ? { ...entry, position: null } : entry
          ))
        }
        renumberVisible(store)
        // The slot is gone, not just vacated -- drop it and slide the ones to
        // its right down, in lockstep with the renumbering above.
        if (section.position !== null) {
          store.editorSlots = store.editorSlots.filter((entry) => entry.position !== section.position)
          shiftSlotsFrom(store, section.position + 1, -1)
        }
        return sorted(store)
      })
    },

    async swapIntoSlot(outgoingSectionId: string, incomingSectionId: string): Promise<EditorSectionEntry[]> {
      return mutate((store) => {
        const outgoing = store.editorSections.find((entry) => entry.id === outgoingSectionId)
        if (!outgoing || outgoing.position === null) return sorted(store)

        const slotPosition = outgoing.position
        if (outgoing.name === null) {
          store.editorSections = store.editorSections.filter((entry) => entry.id !== outgoingSectionId)
          store.noteTabs = store.noteTabs.filter((tab) => tab.sectionId !== outgoingSectionId)
        } else {
          store.editorSections = store.editorSections.map((entry) => (
            entry.id === outgoingSectionId ? { ...entry, position: null } : entry
          ))
        }
        store.editorSections = store.editorSections.map((entry) => (
          entry.id === incomingSectionId ? { ...entry, position: slotPosition } : entry
        ))
        return sorted(store)
      })
    },
  }
}

// Stored images, in memory only: a page reload forgets them. The store is
// serialized to localStorage on every write, which cannot hold image bytes.
// Served as blob: URLs, which the real app's scheme stands in for; neither
// the size cap nor the format check is the real one (electron/imageSniff.ts).
function buildImagesBridge(): ImagesApi {
  const images = new Map<string, ResolvedImage>()
  const meta = new Map<string, { tags: string[]; createdAt: string; byteLength: number }>()
  return {
    importImage: async ({ bytes }) => {
      if (bytes.byteLength > MAX_STORED_IMAGE_BYTES) return { ok: false, reason: 'too-large' }
      const blob = new Blob([bytes.slice()])
      const bitmap = await createImageBitmap(blob).catch(() => null)
      if (!bitmap) return { ok: false, reason: 'not-an-image' }
      const { width, height } = bitmap
      bitmap.close()
      const id = buildNextAutoImageId(images.keys())
      images.set(id, { src: URL.createObjectURL(blob), width, height, origin: null, trashed: false })
      meta.set(id, { tags: [], createdAt: new Date().toISOString(), byteLength: bytes.byteLength })
      return { ok: true, id }
    },
    // useCount is always 0 here: the mock keeps no reference index.
    listImages: async () => [...images].map(([id, { src, width, height, origin }]) => ({ id, src, width, height, origin, mime: '', useCount: 0, ...meta.get(id)! })).reverse(),
    setImageTags: async (id, tags) => {
      const entry = meta.get(id)
      if (!entry) return []
      const regular = [...new Set(tags.map((tag) => tag.trim().toLowerCase().replace(/\s+/g, '-')).filter((tag) => tag && tag !== 'deleted'))]
      entry.tags = [...(isImageTrashed(entry) ? ['deleted'] : []), ...regular]
      return entry.tags
    },
    setImageTrashed: async (id, trashed) => {
      const entry = meta.get(id)
      if (entry) entry.tags = [...(trashed ? ['deleted'] : []), ...entry.tags.filter((tag) => tag !== 'deleted')]
    },
    // The mock keeps no note index, so a rename reaches only open notes.
    renameImage: async ({ id, newId }) => {
      const to = normalizeImageId(newId)
      if (!to) return { ok: false, reason: 'invalid' }
      if (images.has(to)) return { ok: false, reason: 'taken' }
      const image = images.get(id)
      const entry = meta.get(id)
      if (!image || !entry) return { ok: false, reason: 'missing' }
      images.delete(id)
      meta.delete(id)
      images.set(to, image)
      meta.set(to, entry)
      return { ok: true, id: to, rewrittenNoteIds: [] }
    },
    purgeImage: async (id) => {
      if (!isImageTrashed(meta.get(id) ?? { tags: [] })) return false
      meta.delete(id)
      images.delete(id)
      return true
    },
    resolveImages: async (ids) => Object.fromEntries(ids.map((id) => {
      const image = images.get(id)
      return [id, image ? { ...image, trashed: isImageTrashed(meta.get(id) ?? { tags: [] }) } : null]
    })),
    // The mock has no main process to download through.
    storeImageSources: async (requests) => Object.fromEntries(requests.map(({ source }) => [source, { ok: false, reason: 'unsupported' }])),
    // A browser page has no file paths to read.
    importImagePaths: async (paths) => ({ imported: 0, failed: paths.length }),
  }
}

export function installBrowserMockBridges(): void {
  // Dev, or an explicit `--mode browser` build.
  //
  // The mode clause exists so the performance harness can measure a
  // PRODUCTION renderer bundle (`startPreviewServer` in
  // scripts/perf/perfHarness.mjs). Every number this repo's performance work
  // has produced came from the dev server, i.e. React's development build --
  // fine for A/B comparisons, but it inflates absolute figures like the
  // small-note keystroke floor, where `jsxDEV` and `validateProperty$1` were
  // among the largest named entries and neither exists in production.
  //
  // It cannot leak into a shipped build: releases go through `npm run build`,
  // which uses the default mode and packages Electron, where MODE is
  // 'production' and never 'browser'. The real-bridges check immediately
  // below is the second, independent guard -- in a genuine Electron renderer
  // preload has already provided them, so this returns without installing
  // anything regardless of mode.
  if (!import.meta.env.DEV && import.meta.env.MODE !== 'browser') return

  const scopedWindow = window as BrowserMockWindow
  if (scopedWindow.__thockdownBrowserMockInstalled) return

  // Electron renderer already owns bridge provisioning through preload.
  if (window.thockdownNotes && window.thockdownState && window.thockdownTextures && window.thockdownLoadouts && window.thockdownTabs && window.thockdownSections && window.thockdownChapters && window.thockdownReviewFlags) {
    scopedWindow.__thockdownBrowserMockInstalled = true
    return
  }

  const storeRef = { current: loadStore() }

  if (!window.thockdownNotes) {
    window.thockdownNotes = buildNotesBridge(storeRef)
  }
  if (!window.thockdownState) {
    window.thockdownState = buildStateBridge(storeRef)
  }
  if (!window.thockdownTextures) {
    window.thockdownTextures = buildTextureBridge(storeRef)
  }
  if (!window.thockdownSoundscapeFiles) {
    // Browser dev mode has no file dialogs: export does nothing, import finds no file.
    window.thockdownSoundscapeFiles = {
      async save() {},
      async open() { return null },
    }
  }
  if (!window.thockdownLoadouts) {
    window.thockdownLoadouts = buildLoadoutBridge(storeRef)
  }
  if (!window.thockdownFileSync) {
    window.thockdownFileSync = buildFileSyncBridge()
  }
  if (!window.thockdownTabs) {
    window.thockdownTabs = buildTabsBridge(storeRef)
  }
  if (!window.thockdownSections) {
    window.thockdownSections = buildSectionsBridge(storeRef)
  }
  if (!window.thockdownChapters) {
    window.thockdownChapters = buildChaptersBridge(storeRef)
  }
  if (!window.thockdownReviewFlags) {
    window.thockdownReviewFlags = buildReviewFlagsBridge(storeRef)
  }
  if (!window.thockdownImages) {
    window.thockdownImages = buildImagesBridge()
  }

  scopedWindow.__thockdownBrowserMockInstalled = true
}
