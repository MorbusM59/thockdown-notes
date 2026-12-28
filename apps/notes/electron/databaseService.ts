// verify: reads-temp (scripts/verify.mjs, "what a module reads from disk")
import { applyObjectDiff, buildObjectDiff, formatPresetLine, formatPresetScalar, parsePresetLines, stableStringify } from '@thockdown/soundscape/presetFile';
import { createHash, randomUUID } from 'node:crypto';
import { constants as fsConstants, promises as fs } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sanitizeDocumentText, type CanonicalText, sanitizedFirstLine, sanitizeForeignText, truncateTitle } from '@thockdown/visualizer/shared/textSanitization';
import { buildNextAutoAssignedId, buildNextAutoChapterId, isAutoAssignedChapterId, isAutoAssignedId, isValidUserAssignedId, normalizeAssignedIdInput } from '../src/shared/assignedIds';
import { SEALED_ROOT_NOTE_IDS } from '../src/shared/helpGuide';
import { DEFAULT_EDITOR_SECTION_ID, type EditorSectionEntry } from '../src/shared/sections';
import type { NoteTabEntry } from '../src/shared/tabs';
import type { ChapterEntry, ChapterListChange } from '../src/shared/chapters';
import { ensureHelpNote } from './help/helpNote';
import { isFileGone } from './fileGone';
import { shouldVacuumForBloat } from './databaseSanitationPolicy';
import type { TextureCacheHit, TextureCacheRequest } from '../src/shared/textures';
import type {
  UiLayoutLoadout,
  UiLoadoutEntry,
  UiLoadoutListResult,
  UiLoadoutMode,
} from '@thockdown/look/loadouts';
import {
  idKind,
  idMode,
  modeSign,
  LOADOUT_FACTORY_PRESET_COUNT,
  LOADOUT_FIRST_CUSTOM_ID_ABS,
  LOADOUT_MAX_CUSTOM_SLOTS,
  FALLBACK_SPELL_CHECK_COLOR,
} from '@thockdown/look/loadouts';
import {
  LIGHT_FACTORY_PRESETS,
  DARK_FACTORY_PRESETS,
  NEUTRAL_BASE,
  NEUTRAL_LOADOUT,
  factoryLayoutIcon,
  factoryLayoutName,
} from '@thockdown/look/presets';
import { firstFreePresetName, PRESET_ICON_PATTERN, PRESET_NAME_MAX_LENGTH } from '@thockdown/interaction/presetList';
import { DEFAULT_GLAZE_SETTINGS, sanitizeGlazeSettings } from '@thockdown/look/glaze';
import { DEFAULT_BOX_BEVEL, sanitizeBoxBevel } from '@thockdown/look/boxBevel';
import { defaultVisualizerColors, sanitizeVisualizerColors } from '@thockdown/look/visualizer';
import {
  DEFAULT_CUSTOM_CURSOR_SETTINGS,
  CURSOR_DOT_COUNT_MIN, CURSOR_DOT_COUNT_MAX,
  CURSOR_RADIUS_MIN_PX, CURSOR_RADIUS_MAX_PX,
  CURSOR_SPIN_HZ_MIN, CURSOR_SPIN_HZ_MAX,
  CURSOR_TRAIL_THICKNESS_MIN_PX, CURSOR_TRAIL_THICKNESS_MAX_PX,
  CURSOR_TRAIL_FADE_MIN_MS, CURSOR_TRAIL_FADE_MAX_MS,
  CURSOR_DOT_SIZE_MIN_PX, CURSOR_DOT_SIZE_MAX_PX,
  CURSOR_CENTER_SIZE_MIN_PX, CURSOR_CENTER_SIZE_MAX_PX,
  CURSOR_HALO_RADIUS_MIN_PX, CURSOR_HALO_RADIUS_MAX_PX,
  CURSOR_HALO_FALLOFF_MIN, CURSOR_HALO_FALLOFF_MAX,
  CURSOR_PULSE_MAGNITUDE_MIN, CURSOR_PULSE_MAGNITUDE_MAX,
  CURSOR_PULSE_HZ_MIN, CURSOR_PULSE_HZ_MAX,
  CURSOR_CLICK_RAMP_MIN, CURSOR_CLICK_RAMP_MAX,
  CURSOR_CLICK_SKEW_MIN, CURSOR_CLICK_SKEW_MAX,
  CURSOR_CLICK_SPEED_X_MIN, CURSOR_CLICK_SPEED_X_MAX,
  CURSOR_CLICK_MAX_SPEED_MIN, CURSOR_CLICK_MAX_SPEED_MAX,
  CURSOR_CLICK_MIN_HOLD_MIN_MS, CURSOR_CLICK_MIN_HOLD_MAX_MS,
  CURSOR_CLICK_BALANCE_MIN, CURSOR_CLICK_BALANCE_MAX,
} from '@thockdown/look/cursorSettings';
import {
  DEFAULT_CARET_SETTINGS,
  CARET_SIZE_DEVIATION_MIN_PX, CARET_SIZE_DEVIATION_MAX_PX,
  CARET_OUTLINE_WIDTH_MIN_PX, CARET_OUTLINE_WIDTH_MAX_PX,
  CARET_HALO_SPREAD_MIN_PX, CARET_HALO_SPREAD_MAX_PX,
  CARET_HALO_BLUR_MIN_PX, CARET_HALO_BLUR_MAX_PX,
} from '@thockdown/look/caretSettings';
import { DEFAULT_TEXTURE_MATERIALS, TEXTURE_SURFACES, type TextureMaterialSettings, type TextureMaterialsBySurface } from '@thockdown/look/textureTypes';
import type {
  IndexedMusicFile,
  MusicPoolQuery,
  MusicSet,
  ListedSong,
  MusicSongEntry,
  PlaylistSlot,
  PlaylistCountsResult,
} from '@thockdown/visualizer/shared/audioPlayer';
import { autoImageNumber, buildNextAutoImageId, IMAGE_REFERENCE_SCANNER_VERSION, normalizeImageId, imageReferencesIn, MAX_STORED_IMAGE_BYTES, type ImageImportRequest, type ImageImportResult, type ImageRenameResult, type StoredImageSummary, renameImageReferences } from '@thockdown/notes/images/images';
import { sniffImage } from './imageSniff';
import { carriesPoolTags, sanitizeFileTags, sanitizePoolTags, sanitizeTags } from '@thockdown/visualizer/shared/songTags';

/** A stored `customTags` column as the song entry's field: absent when the song has none. */
function songTagsOf(stored: unknown): { customTags?: string[] } {
  if (typeof stored !== 'string' || stored === '[]' || stored === '') return {};
  let parsed: unknown = null;
  try { parsed = JSON.parse(stored); } catch { /* an unreadable list reads as none */ }
  const customTags = sanitizeTags(parsed);
  return customTags.length ? { customTags } : {};
}

/** A row of `music_songs`, its tags still as stored. */
type PoolRow = Omit<ListedSong, 'customTags' | 'embeddedTags'> & Record<string, unknown>

/** A stored `embeddedTags` column (the file's genre, subgenre, mood and grouping) as the song entry's field: absent when it has none. */
function fileTagsOf(stored: unknown): { embeddedTags?: MusicSongEntry['embeddedTags'] } {
  if (typeof stored !== 'string' || stored === '{}' || stored === '') return {};
  let parsed: unknown = null;
  try { parsed = JSON.parse(stored); } catch { /* an unreadable record reads as none */ }
  const embeddedTags = sanitizeFileTags(parsed);
  return embeddedTags ? { embeddedTags } : {};
}

/** A file's tags as the `embeddedTags` column stores them. */
function storedFileTags(tags: unknown): string {
  return JSON.stringify(sanitizeFileTags(tags) ?? {});
}
import { snapshotTextFacts } from '../src/shared/snapshotFacts';
import type { NoteSnapshotEntry } from '../src/shared/noteLifecycle';
import type { ReviewFlagEntry, ReviewFlagWrite, ReviewFlagRemap } from '@thockdown/notes/editor/reviewFlags';
import {
  advance,
  choose,
  oneEntryPerRecording,
  queueOrder,
  twinKeyOf,
  sanitizePlayMode,
  settleDues,
  stepBack,
  type DueChanges,
} from '@thockdown/visualizer/shared/musicPool';
import {
  AUDIO_EXTENSIONS,
  defaultMusicSetName,
  emptyPlaylistCounts,
  FACTORY_MUSIC_SETS,
  isFactoryMusicSet,
  isPlaylistSlot,
  poolFilterPassesAll,
  MUSIC_SET_ICON_PATTERN,
  createPoolFilterMatcher,
  libraryChoiceFitsPlayMode,
  matchesLibraryChoice,
  sanitizePoolFilter,
} from '@thockdown/visualizer/shared/audioPlayer';
import { sanitizeLibraryChoice } from '@thockdown/visualizer/shared/poolSources';

const require = createRequire(import.meta.url);
let BetterSqlite3: typeof import('better-sqlite3');
try {
  BetterSqlite3 = require('better-sqlite3') as typeof import('better-sqlite3');
} catch (error) {
  const detail = error instanceof Error ? error.message : String(error);
  throw new Error(
    `Failed to load the better-sqlite3 native module: ${detail}. ` +
    `This usually means the packaged build is missing the native binary for this platform, ` +
    `or it was compiled against a different Electron/Node ABI than the one this app is running.`,
    { cause: error },
  );
}

const DB_FILE_NAME = 'thockdown-notes.db';
// The folder every note was also written to as a `.md` file, until
// retireNotesFolder; it is read once more, then never again.
const LEGACY_NOTES_DIR_NAME = 'notes';
const IMAGE_REFS_SCANNER_KEY = 'imageRefsScannerVersion';
// The highest `&n` a deleted image had, so its number is never given again.
const LAST_RETIRED_IMAGE_NUMBER_KEY = 'lastRetiredImageNumber';

// How many notes use the image in the enclosing query's `images` row, by its
// name or by any name it used to have: a frozen note keeps an old name for
// good, and an open note a rename could not reach until it is next edited.
// Both still show the image (through its alias), so both still use it.
const IMAGE_USE_COUNT = `
  SELECT COUNT(DISTINCT image_refs.noteId) FROM image_refs
  WHERE image_refs.imageId = images.id
     OR image_refs.imageId IN (SELECT oldId FROM image_aliases WHERE image_aliases.imageId = images.id)
`;
// An image is in the trash when it carries the protected 'deleted' tag: the
// same rule as a note, so the trash is one tag everywhere.
const IMAGE_TRASHED = `
  EXISTS (SELECT 1 FROM image_tags JOIN tags ON tags.id = image_tags.tagId
          WHERE image_tags.imageId = images.id AND tags.name = 'deleted')
`;
const NOTES_FOLDER_RETIRED_KEY = 'notesFolderRetiredAt';
const BACKUPS_DIR_NAME = 'backups';
const LAUNCH_BACKUP_COUNT = 3;
/** app_meta: the build that last opened the database (`thisBuild`). */
const OPENED_BY_BUILD_KEY = 'openedByBuild';

/**
 * Names the build this code runs in by its own content, so that a changed
 * migration is a new build during development too, where the version stays.
 */
async function thisBuild(): Promise<string> {
  return createHash('sha256').update(await fs.readFile(fileURLToPath(import.meta.url))).digest('hex');
}
const EXTERNAL_TAG = 'EXTERNAL';
const PROTECTED_TAGS = ['deleted', 'archived', EXTERNAL_TAG] as const;
const META_PREFIX = '<!-- thockdown-meta:';
const META_SUFFIX = '-->';
const HOUR_MS = 1000 * 60 * 60;
const DAY_MS = 24 * HOUR_MS;
/** The rendered textures kept: the most recently used, and none unused for two weeks. */
const TEXTURE_CACHE_MAX_ENTRIES = 96;
const TEXTURE_CACHE_MAX_AGE_MS = 14 * DAY_MS;

const DEFAULT_UI_LAYOUT_LOADOUT: UiLayoutLoadout = {
  borderRadiusRegularPx: 6,
  spacingRegularPx: 4,
  borderAlphaPercent: 100,
  boxShadowAlphaPercent: 100,
  glaze: DEFAULT_GLAZE_SETTINGS,
  boxBevel: DEFAULT_BOX_BEVEL,
  darkMode: 'none',
  filterInvert: 0,
  filterSepia: 0,
  filterHueRotate: 0,
  filterBrightness: 1,
  filterContrast: 1,
  filterSaturate: 0.5,
  filterColorize: 0,
  filterColorizeHue: 0,
  highlightColors: {
    caret: 'rgba(120, 115, 112, 0.8)',
    search: 'rgba(255, 221, 105, 0.55)',
    selectionEdit: 'rgba(199, 94, 0, 0.49)',
    selectionRender: 'rgba(199, 94, 0, 0.49)',
    textBase: '#000000DD',
    textEmbossEdit: '#ffffff',
    textEmbossRender: '#ffffff',
    textEmbossUi: '#ffffff',
    background: '#e9e6e3',
    topBackground: 'rgba(196, 187, 182, 0.49)',
    bottomBackground: 'rgba(196, 187, 182, 0.49)',
    gridOutline: '#00000022',
    grid: '#f9f6f3',
    gutterBackground: 'rgba(196, 187, 182, 0.49)',
    immersiveScrollThumb: 'rgba(0, 0, 0, 0.333)',
    spellCheck: FALLBACK_SPELL_CHECK_COLOR,
    reviewLine: 'rgba(255, 230, 0, 0.6)',
    warningLine: 'rgba(255, 50, 0, 0.2)',
    lineNumber: 'rgba(0, 0, 0, 0.6)',
    base: '#f9f6f4',
    inputFields: '#ffffff',
    appButtons: '#FFFFFFBB',
    markdownHeadline: 'rgba(255, 0, 255, 1)',
    markdownList: 'rgba(0, 255, 255, 1)',
    markdownBlockquote: 'rgba(255, 255, 0, 1)',
    markdownCode: 'rgba(255, 0, 127, 1)',
    markdownChecked: 'rgba(0, 255, 0, 1)',
    markdownUnchecked: 'rgba(255, 0, 0, 1)',
  },
  textureMaterials: DEFAULT_TEXTURE_MATERIALS,
  editorTextColors: {
    editorEditText: '#000000DD',
    editorRenderText: '#000000DD',
  },
  cursorDotColor: DEFAULT_CUSTOM_CURSOR_SETTINGS.dotColor,
  cursorCenterColor: DEFAULT_CUSTOM_CURSOR_SETTINGS.centerColor,
  cursorTrailColor: DEFAULT_CUSTOM_CURSOR_SETTINGS.trailColor,
  cursorDotCount: DEFAULT_CUSTOM_CURSOR_SETTINGS.dotCount,
  cursorRadiusPx: DEFAULT_CUSTOM_CURSOR_SETTINGS.radiusPx,
  cursorSpinHz: DEFAULT_CUSTOM_CURSOR_SETTINGS.spinHz,
  cursorTrailThicknessPx: DEFAULT_CUSTOM_CURSOR_SETTINGS.trailThicknessPx,
  cursorTrailFadeMs: DEFAULT_CUSTOM_CURSOR_SETTINGS.trailFadeMs,
  cursorDotSizePx: DEFAULT_CUSTOM_CURSOR_SETTINGS.dotSizePx,
  cursorCenterSizePx: DEFAULT_CUSTOM_CURSOR_SETTINGS.centerSizePx,
  cursorHaloColor: DEFAULT_CUSTOM_CURSOR_SETTINGS.haloColor,
  cursorHaloRadiusPx: DEFAULT_CUSTOM_CURSOR_SETTINGS.haloRadiusPx,
  cursorHaloFalloff: DEFAULT_CUSTOM_CURSOR_SETTINGS.haloFalloff,
  cursorPulseMagnitude: DEFAULT_CUSTOM_CURSOR_SETTINGS.pulseMagnitude,
  cursorPulseHz: DEFAULT_CUSTOM_CURSOR_SETTINGS.pulseHz,
  cursorClickRamp: DEFAULT_CUSTOM_CURSOR_SETTINGS.clickRamp,
  cursorClickSkew: DEFAULT_CUSTOM_CURSOR_SETTINGS.clickSkew,
  cursorClickSpeedX: DEFAULT_CUSTOM_CURSOR_SETTINGS.clickSpeedX,
  cursorClickMaxSpeed: DEFAULT_CUSTOM_CURSOR_SETTINGS.clickMaxSpeed,
  cursorClickMinHoldMs: DEFAULT_CUSTOM_CURSOR_SETTINGS.clickMinHoldMs,
  cursorClickBalance: DEFAULT_CUSTOM_CURSOR_SETTINGS.clickBalance,
  caretSizeDeviationPx: DEFAULT_CARET_SETTINGS.sizeDeviationPx,
  caretOutlineWidthPx: DEFAULT_CARET_SETTINGS.outlineWidthPx,
  caretOutlineColor: DEFAULT_CARET_SETTINGS.outlineColor,
  caretHaloSpreadPx: DEFAULT_CARET_SETTINGS.haloSpreadPx,
  caretHaloBlurPx: DEFAULT_CARET_SETTINGS.haloBlurPx,
  caretHaloColor: DEFAULT_CARET_SETTINGS.haloColor,
  visualizerColors: defaultVisualizerColors(false),
};

type SqliteDatabase = import('better-sqlite3').Database;

type NoteSyncRow = {
  id: string;
  title: string;
  text: string;
  tags: string[];
  createdAtMs: number;
  updatedAtMs: number;
};

type NoteRecordRow = {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  contentChecksum: string | null;
  isTemp: number;
  externalPath: string | null;
  hasUnsavedChanges: number;
  syncMode: number;
  assignedId: string | null;
  chapterOnly: number;
  isAutoToc: number;
  isAutoOpenItems: number;
  isTimeless: number;
  chapterParentId: string | null;
  chapterId: string | null;
  detachedChapterParentId: string | null;
};

export type NoteRecord = {
  id: string;
  title: string;
  createdAtMs: number;
  updatedAtMs: number;
  contentChecksum: string | null;
  isTemp: boolean;
  externalPath: string | null;
  hasUnsavedChanges: boolean;
  syncMode: boolean;
  assignedId: string | null;
  chapterOnly: boolean;
  /** True for the one chapter (if any) that's the auto-generated table of contents for its parent's whole chapter family -- see the `isAutoToc` column doc comment in ensureSchema(). */
  isAutoToc: boolean;
  /** True for the one chapter (if any) that's the auto-generated Open Items chapter for its parent's whole chapter family -- see the `isAutoOpenItems` column doc comment in ensureSchema(). */
  isAutoOpenItems: boolean;
  /** True once this note has been frozen in time -- see freezeNoteFamily/the `isTimeless` column doc comment in ensureSchema(). Stamped on every member of a chapter family together (root, every real chapter, the auto-TOC chapter), not cascade-derived from a parent lookup. */
  isTimeless: boolean;
  /** The single note this note is a chapter of, or null when it isn't (any) chapter. DB-derived (see getChapterParent), not navigation state. */
  chapterParentId: string | null;
  /** This chapter's own user-assignable id (the `chapters.chapterId` column -- distinct from `assignedId`/`notes.assignedId`, which is a different, note-level `$id` field a chapterOnly note's own tag bar never exposes a way to set). Null when unset (or when this note isn't a chapter at all). See tabLabels.ts's resolveIdentityLabel for how this resolves to a display label alongside a derived-from-content fallback. */
  chapterId: string | null;
  /** See detachChapter's own doc comment: where a detached chapter was detached FROM, while it's sitting outside the `chapters` table (Trash or an Archive fold-out). `chapterParentId` above is null for a detached chapter (it has no `chapters` row any more), so this is the only way to recover its parent while it's there. Null except during that detached window. */
  detachedChapterParentId: string | null;
};

type ParsedLegacyNote = {
  tags: string[];
  bodyText: string;
  hasLegacyHeader: boolean;
};

function normalizeTagName(rawTag: string): string {
  const normalized = rawTag.trim().toLowerCase().replace(/\s+/g, '-');
  if (normalized === 'external') {
    return EXTERNAL_TAG;
  }
  return normalized;
}

function uniqueNormalizedTags(tags: string[]): string[] {
  return Array.from(new Set(tags.map(normalizeTagName).filter((tag) => tag.length > 0)));
}

function ensureProtectedTagConstraints(tags: string[]): string[] {
  const normalized = uniqueNormalizedTags(tags);
  const archived = normalized.includes('archived');
  const deleted = normalized.includes('deleted');

  if (archived && deleted) {
    return normalized.filter((tag) => tag !== 'archived');
  }

  return normalized;
}

function withProtectedTagsFirst(tags: string[]): string[] {
  const normalized = ensureProtectedTagConstraints(tags);
  const protectedTags = normalized.filter((tag) => PROTECTED_TAGS.includes(tag as typeof PROTECTED_TAGS[number]));
  const regularTags = normalized.filter((tag) => !PROTECTED_TAGS.includes(tag as typeof PROTECTED_TAGS[number]));
  return [...protectedTags, ...regularTags];
}

function hasExternalTag(tags: string[]): boolean {
  return tags.includes(EXTERNAL_TAG);
}

type NoteContentWrite = {
  id: string;
  title: string;
  text: CanonicalText;
  createdAtMs: number;
  updatedAtMs: number;
  isTemp?: boolean;
  externalPath?: string | null;
  hasUnsavedChanges?: boolean;
  syncMode?: boolean;
  // Piggybacked onto this same write (no extra query) whenever the caller
  // already has a fresh cursor/scroll position on hand -- e.g. the
  // debounced note-text save queue, which already fires ~350ms after
  // typing pauses regardless. Optional and left null by every other
  // caller (createNote, external sync, snapshot branching, ...), which
  // must NOT clobber whatever position is already persisted -- the
  // ON CONFLICT clause below COALESCEs against the existing row for
  // exactly that reason. See docs/cm6-parity-hardening-plan.md's
  // "Cursor/scroll persistence redesign" section. Scroll position itself
  // (anchorBlockIndex) is NOT piggybacked here -- per the scroll-sync
  // rewrite's policy, it's written only at explicit leave-editor
  // checkpoints (saveNoteUiState), never on every debounced text save.
  cursorPos?: number | null;
  // Persisted preview-block cache piggybacked onto the same text write.
  // Stored as a JSON blob keyed by the note text's contentChecksum; the
  // renderer validates the checksum/hash before trusting the cache.
  previewBlockCache?: string | null;
};

const SELECT_NOTE_RECORD = `
  SELECT n.id, n.title, n.createdAt, n.updatedAt, n.contentChecksum, n.isTemp, n.externalPath, n.hasUnsavedChanges, n.syncMode,
    n.assignedId, n.chapterOnly, n.isAutoToc, n.isAutoOpenItems, n.isTimeless, n.detachedChapterParentId,
    c.parentNoteId AS chapterParentId, c.chapterId
  FROM notes n
  LEFT JOIN chapters c ON c.chapterNoteId = n.id`;

function noteRecordOf(row: NoteRecordRow): NoteRecord {
  return {
    id: row.id,
    title: row.title,
    createdAtMs: parseIsoToMs(row.createdAt),
    updatedAtMs: parseIsoToMs(row.updatedAt),
    contentChecksum: row.contentChecksum,
    isTemp: Boolean(row.isTemp),
    externalPath: row.externalPath,
    hasUnsavedChanges: Boolean(row.hasUnsavedChanges),
    syncMode: Boolean(row.syncMode),
    assignedId: row.assignedId,
    chapterOnly: Boolean(row.chapterOnly),
    isAutoToc: Boolean(row.isAutoToc),
    isAutoOpenItems: Boolean(row.isAutoOpenItems),
    isTimeless: Boolean(row.isTimeless),
    chapterParentId: row.chapterParentId,
    chapterId: row.chapterId,
    detachedChapterParentId: row.detachedChapterParentId,
  };
}

function normalizeText(text: string): CanonicalText {
  return sanitizeDocumentText(text);
}

function checksumText(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function titleFromText(text: string): string {
  const firstLine = sanitizedFirstLine(text);
  if (firstLine.startsWith('# ')) {
    return truncateTitle(firstLine.slice(2).trim());
  }

  return 'Missing title';
}

function parseIsoToMs(value: string): number {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : Date.now();
}

function parseLegacyMetadata(rawText: string): ParsedLegacyNote {
  const normalized = normalizeText(rawText);
  const lines = normalized.split('\n');
  const firstLine = lines[0]?.trim() ?? '';

  if (!firstLine.startsWith(META_PREFIX) || !firstLine.endsWith(META_SUFFIX)) {
    return { tags: [], bodyText: normalized, hasLegacyHeader: false };
  }

  const jsonPayload = firstLine.slice(META_PREFIX.length, firstLine.length - META_SUFFIX.length).trim();

  try {
    const parsed = JSON.parse(jsonPayload) as { tags?: unknown };
    const tags = Array.isArray(parsed.tags)
      ? parsed.tags
        .filter((value): value is string => typeof value === 'string')
        .map(normalizeTagName)
        .filter((value) => value.length > 0)
      : [];

    return {
      tags,
      bodyText: lines.slice(1).join('\n'),
      hasLegacyHeader: true,
    };
  } catch {
    return { tags: [], bodyText: normalized, hasLegacyHeader: false };
  }
}

type NormalizedTextureCacheRequest = {
  surface: TextureCacheRequest['surface'];
  width: number;
  height: number;
  seed: number;
  textureStrength: number;
  granularity: number;
  vSteps: number;
  algorithmVersion: number;
};

type UiLoadoutEntryRow = {
  id: number;
  isActive: number;
  signature: string;
  payloadJson: string;
  updatedAt: number;
  /** Null on a factory row as shipped: its name and icon are presets.ts's. */
  name: string | null;
  icon: string | null;
  edited: number;
};

const LOADOUT_ROW_COLUMNS = 'id, isActive, signature, payloadJson, updatedAt, name, icon, edited';

function normalizeTextureCacheRequest(request: TextureCacheRequest): NormalizedTextureCacheRequest {
  return {
    surface: request.surface,
    width: Math.max(1, Math.round(request.width)),
    height: Math.max(1, Math.round(request.height)),
    seed: Math.max(0, Math.round(request.seed)),
    textureStrength: Number(request.textureStrength.toFixed(4)),
    granularity: Number(request.granularity.toFixed(4)),
    vSteps: Math.max(1, Math.round(request.vSteps)),
    algorithmVersion: Math.max(1, Math.round(request.algorithmVersion)),
  };
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, value));
}

function clampInteger(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, Math.round(value)));
}

function roundForSignature(value: number, decimals = 4): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function sanitizeString(value: unknown, fallback: string): string {
  if (typeof value !== 'string') {
    return fallback;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : fallback;
}

function normalizeTextureMaterialSettings(
  input: unknown,
  fallback: TextureMaterialSettings,
): TextureMaterialSettings {
  const source = input && typeof input === 'object'
    ? input as Partial<TextureMaterialSettings>
    : {};
  const color = source.color && typeof source.color === 'object'
    ? source.color as Partial<TextureMaterialSettings['color']>
    : {};

  return {
    seed: clampInteger(source.seed, 0, 0x7fffffff, fallback.seed),
    textureStrength: roundForSignature(clampNumber(source.textureStrength, 0, 1, fallback.textureStrength)),
    granularity: clampInteger(source.granularity, 1, 20, fallback.granularity),
    vSteps: clampInteger(source.vSteps, 1, 20, fallback.vSteps),
    color: {
      h: clampInteger(color.h, 0, 360, fallback.color.h),
      s: roundForSignature(clampNumber(color.s, 0, 1, fallback.color.s)),
      v: roundForSignature(clampNumber(color.v, 0, 1, fallback.color.v)),
      a: roundForSignature(clampNumber(color.a, 0, 1, fallback.color.a)),
    },
  };
}

function normalizeTextureMaterials(input: unknown): TextureMaterialsBySurface {
  const source = input && typeof input === 'object' ? input as Partial<TextureMaterialsBySurface> : {};
  const next = { ...DEFAULT_TEXTURE_MATERIALS } as TextureMaterialsBySurface;

  for (const surface of TEXTURE_SURFACES) {
    next[surface] = normalizeTextureMaterialSettings(source[surface], DEFAULT_TEXTURE_MATERIALS[surface]);
  }

  return next;
}

export function normalizeUiLayoutLoadout(input: unknown): UiLayoutLoadout | null {
  if (!input || typeof input !== 'object') {
    return null;
  }

  // `visualizer`: the visualizer a layout carried before it became global, read only for its colours and caret switch.
  const source = input as Partial<UiLayoutLoadout> & { visualizer?: unknown };
  const highlights = source.highlightColors && typeof source.highlightColors === 'object'
    ? source.highlightColors as Partial<UiLayoutLoadout['highlightColors']>
    : {};

  const darkMode = source.darkMode === 'none' || source.darkMode === 'mono' || source.darkMode === 'red' || source.darkMode === 'dusk' || source.darkMode === 'neon' || source.darkMode === 'matrix'
    ? source.darkMode
    : DEFAULT_UI_LAYOUT_LOADOUT.darkMode;

  const legacySelection = sanitizeString((highlights as Record<string, unknown>).selection, DEFAULT_UI_LAYOUT_LOADOUT.highlightColors.selectionEdit);
  const legacyTextEmboss = sanitizeString((highlights as Record<string, unknown>).textEmboss, DEFAULT_UI_LAYOUT_LOADOUT.highlightColors.textEmbossUi);

  return {
    borderRadiusRegularPx: clampInteger(source.borderRadiusRegularPx, 0, 20, DEFAULT_UI_LAYOUT_LOADOUT.borderRadiusRegularPx),
    spacingRegularPx: clampInteger(source.spacingRegularPx, 1, 8, DEFAULT_UI_LAYOUT_LOADOUT.spacingRegularPx),
    borderAlphaPercent: clampInteger(source.borderAlphaPercent, 0, 200, DEFAULT_UI_LAYOUT_LOADOUT.borderAlphaPercent),
    boxShadowAlphaPercent: clampInteger(source.boxShadowAlphaPercent, 0, 200, DEFAULT_UI_LAYOUT_LOADOUT.boxShadowAlphaPercent),
    glaze: sanitizeGlazeSettings(source.glaze, DEFAULT_UI_LAYOUT_LOADOUT.glaze),
    boxBevel: sanitizeBoxBevel(source.boxBevel, DEFAULT_UI_LAYOUT_LOADOUT.boxBevel),
    darkMode,
    filterInvert: Math.max(0, Math.min(1, source.filterInvert ?? 0)),
    filterSepia: Math.max(0, Math.min(1, source.filterSepia ?? 0)),
    filterHueRotate: Math.max(0, Math.min(360, source.filterHueRotate ?? 0)),
    filterBrightness: Math.max(0, Math.min(2, source.filterBrightness ?? 1)),
    filterContrast: Math.max(0, Math.min(2, source.filterContrast ?? 1)),
    filterSaturate: Math.max(0, Math.min(1, source.filterSaturate ?? 0.5)),
    filterColorize: Math.max(0, Math.min(1, source.filterColorize ?? 0)),
    filterColorizeHue: typeof source.filterColorizeHue === 'number' && Number.isFinite(source.filterColorizeHue)
      ? Math.max(0, Math.min(360, source.filterColorizeHue))
      : 0,
    highlightColors: {
      caret: sanitizeString(highlights.caret, DEFAULT_UI_LAYOUT_LOADOUT.highlightColors.caret),
      search: sanitizeString(highlights.search, DEFAULT_UI_LAYOUT_LOADOUT.highlightColors.search),
      selectionEdit: sanitizeString(highlights.selectionEdit, legacySelection),
      selectionRender: sanitizeString(highlights.selectionRender, legacySelection),
      textBase: sanitizeString(highlights.textBase, DEFAULT_UI_LAYOUT_LOADOUT.highlightColors.textBase),
      textEmbossEdit: sanitizeString(highlights.textEmbossEdit, legacyTextEmboss),
      textEmbossRender: sanitizeString(highlights.textEmbossRender, legacyTextEmboss),
      textEmbossUi: sanitizeString(highlights.textEmbossUi, legacyTextEmboss),
      background: sanitizeString(highlights.background, DEFAULT_UI_LAYOUT_LOADOUT.highlightColors.background),
      topBackground: sanitizeString(highlights.topBackground, DEFAULT_UI_LAYOUT_LOADOUT.highlightColors.topBackground),
      bottomBackground: sanitizeString(highlights.bottomBackground, DEFAULT_UI_LAYOUT_LOADOUT.highlightColors.bottomBackground),
      gridOutline: sanitizeString(highlights.gridOutline, DEFAULT_UI_LAYOUT_LOADOUT.highlightColors.gridOutline),
      grid: sanitizeString(highlights.grid, DEFAULT_UI_LAYOUT_LOADOUT.highlightColors.grid),
      gutterBackground: sanitizeString(highlights.gutterBackground, DEFAULT_UI_LAYOUT_LOADOUT.highlightColors.gutterBackground),
      immersiveScrollThumb: sanitizeString(highlights.immersiveScrollThumb, DEFAULT_UI_LAYOUT_LOADOUT.highlightColors.immersiveScrollThumb),
      ...(typeof highlights.flowTrail === 'string' ? { flowTrail: highlights.flowTrail } : {}),
      spellCheck: sanitizeString(highlights.spellCheck, DEFAULT_UI_LAYOUT_LOADOUT.highlightColors.spellCheck),
      reviewLine: sanitizeString(highlights.reviewLine, DEFAULT_UI_LAYOUT_LOADOUT.highlightColors.reviewLine),
      warningLine: sanitizeString(highlights.warningLine, DEFAULT_UI_LAYOUT_LOADOUT.highlightColors.warningLine),
      lineNumber: sanitizeString(highlights.lineNumber, DEFAULT_UI_LAYOUT_LOADOUT.highlightColors.lineNumber),
      base: sanitizeString(highlights.base, DEFAULT_UI_LAYOUT_LOADOUT.highlightColors.base),
      inputFields: sanitizeString(highlights.inputFields, DEFAULT_UI_LAYOUT_LOADOUT.highlightColors.inputFields),
      appButtons: sanitizeString(highlights.appButtons, DEFAULT_UI_LAYOUT_LOADOUT.highlightColors.appButtons),
      markdownHeadline: sanitizeString(highlights.markdownHeadline, DEFAULT_UI_LAYOUT_LOADOUT.highlightColors.markdownHeadline),
      markdownList: sanitizeString(highlights.markdownList, DEFAULT_UI_LAYOUT_LOADOUT.highlightColors.markdownList),
      markdownBlockquote: sanitizeString(highlights.markdownBlockquote, DEFAULT_UI_LAYOUT_LOADOUT.highlightColors.markdownBlockquote),
      markdownCode: sanitizeString(highlights.markdownCode, DEFAULT_UI_LAYOUT_LOADOUT.highlightColors.markdownCode),
      markdownChecked: sanitizeString(highlights.markdownChecked, DEFAULT_UI_LAYOUT_LOADOUT.highlightColors.markdownChecked),
      markdownUnchecked: sanitizeString(highlights.markdownUnchecked, DEFAULT_UI_LAYOUT_LOADOUT.highlightColors.markdownUnchecked),
    },
    textureMaterials: normalizeTextureMaterials(source.textureMaterials),
    editorTextColors: {
      editorEditText: typeof source.editorTextColors === 'object' && source.editorTextColors !== null && typeof (source.editorTextColors as Record<string, unknown>).editorEditText === 'string'
        ? String((source.editorTextColors as Record<string, unknown>).editorEditText)
        : DEFAULT_UI_LAYOUT_LOADOUT.editorTextColors.editorEditText,
      editorRenderText: typeof source.editorTextColors === 'object' && source.editorTextColors !== null && typeof (source.editorTextColors as Record<string, unknown>).editorRenderText === 'string'
        ? String((source.editorTextColors as Record<string, unknown>).editorRenderText)
        : DEFAULT_UI_LAYOUT_LOADOUT.editorTextColors.editorRenderText,
    },
    cursorDotColor: sanitizeString(source.cursorDotColor, DEFAULT_UI_LAYOUT_LOADOUT.cursorDotColor),
    cursorCenterColor: sanitizeString(source.cursorCenterColor, DEFAULT_UI_LAYOUT_LOADOUT.cursorCenterColor),
    cursorTrailColor: sanitizeString(source.cursorTrailColor, DEFAULT_UI_LAYOUT_LOADOUT.cursorTrailColor),
    cursorDotCount: clampInteger(source.cursorDotCount, CURSOR_DOT_COUNT_MIN, CURSOR_DOT_COUNT_MAX, DEFAULT_UI_LAYOUT_LOADOUT.cursorDotCount),
    cursorRadiusPx: clampNumber(source.cursorRadiusPx, CURSOR_RADIUS_MIN_PX, CURSOR_RADIUS_MAX_PX, DEFAULT_UI_LAYOUT_LOADOUT.cursorRadiusPx),
    cursorSpinHz: roundForSignature(clampNumber(source.cursorSpinHz, CURSOR_SPIN_HZ_MIN, CURSOR_SPIN_HZ_MAX, DEFAULT_UI_LAYOUT_LOADOUT.cursorSpinHz)),
    cursorTrailThicknessPx: clampNumber(source.cursorTrailThicknessPx, CURSOR_TRAIL_THICKNESS_MIN_PX, CURSOR_TRAIL_THICKNESS_MAX_PX, DEFAULT_UI_LAYOUT_LOADOUT.cursorTrailThicknessPx),
    cursorTrailFadeMs: clampNumber(source.cursorTrailFadeMs, CURSOR_TRAIL_FADE_MIN_MS, CURSOR_TRAIL_FADE_MAX_MS, DEFAULT_UI_LAYOUT_LOADOUT.cursorTrailFadeMs),
    cursorDotSizePx: clampNumber(source.cursorDotSizePx, CURSOR_DOT_SIZE_MIN_PX, CURSOR_DOT_SIZE_MAX_PX, DEFAULT_UI_LAYOUT_LOADOUT.cursorDotSizePx),
    cursorCenterSizePx: clampNumber(source.cursorCenterSizePx, CURSOR_CENTER_SIZE_MIN_PX, CURSOR_CENTER_SIZE_MAX_PX, DEFAULT_UI_LAYOUT_LOADOUT.cursorCenterSizePx),
    cursorHaloColor: sanitizeString(source.cursorHaloColor, DEFAULT_UI_LAYOUT_LOADOUT.cursorHaloColor),
    cursorHaloRadiusPx: clampNumber(source.cursorHaloRadiusPx, CURSOR_HALO_RADIUS_MIN_PX, CURSOR_HALO_RADIUS_MAX_PX, DEFAULT_UI_LAYOUT_LOADOUT.cursorHaloRadiusPx),
    cursorHaloFalloff: clampNumber(source.cursorHaloFalloff, CURSOR_HALO_FALLOFF_MIN, CURSOR_HALO_FALLOFF_MAX, DEFAULT_UI_LAYOUT_LOADOUT.cursorHaloFalloff),
    cursorPulseMagnitude: roundForSignature(clampNumber(source.cursorPulseMagnitude, CURSOR_PULSE_MAGNITUDE_MIN, CURSOR_PULSE_MAGNITUDE_MAX, DEFAULT_UI_LAYOUT_LOADOUT.cursorPulseMagnitude)),
    cursorPulseHz: roundForSignature(clampNumber(source.cursorPulseHz, CURSOR_PULSE_HZ_MIN, CURSOR_PULSE_HZ_MAX, DEFAULT_UI_LAYOUT_LOADOUT.cursorPulseHz)),
    cursorClickRamp: roundForSignature(clampNumber(source.cursorClickRamp, CURSOR_CLICK_RAMP_MIN, CURSOR_CLICK_RAMP_MAX, DEFAULT_UI_LAYOUT_LOADOUT.cursorClickRamp)),
    cursorClickSkew: roundForSignature(clampNumber(source.cursorClickSkew, CURSOR_CLICK_SKEW_MIN, CURSOR_CLICK_SKEW_MAX, DEFAULT_UI_LAYOUT_LOADOUT.cursorClickSkew)),
    cursorClickSpeedX: roundForSignature(clampNumber(source.cursorClickSpeedX, CURSOR_CLICK_SPEED_X_MIN, CURSOR_CLICK_SPEED_X_MAX, DEFAULT_UI_LAYOUT_LOADOUT.cursorClickSpeedX)),
    cursorClickMaxSpeed: roundForSignature(clampNumber(source.cursorClickMaxSpeed, CURSOR_CLICK_MAX_SPEED_MIN, CURSOR_CLICK_MAX_SPEED_MAX, DEFAULT_UI_LAYOUT_LOADOUT.cursorClickMaxSpeed)),
    cursorClickMinHoldMs: roundForSignature(clampNumber(source.cursorClickMinHoldMs, CURSOR_CLICK_MIN_HOLD_MIN_MS, CURSOR_CLICK_MIN_HOLD_MAX_MS, DEFAULT_UI_LAYOUT_LOADOUT.cursorClickMinHoldMs)),
    cursorClickBalance: roundForSignature(clampNumber(source.cursorClickBalance, CURSOR_CLICK_BALANCE_MIN, CURSOR_CLICK_BALANCE_MAX, DEFAULT_UI_LAYOUT_LOADOUT.cursorClickBalance)),
    caretSizeDeviationPx: clampInteger(source.caretSizeDeviationPx, CARET_SIZE_DEVIATION_MIN_PX, CARET_SIZE_DEVIATION_MAX_PX, DEFAULT_UI_LAYOUT_LOADOUT.caretSizeDeviationPx),
    caretOutlineWidthPx: clampInteger(source.caretOutlineWidthPx, CARET_OUTLINE_WIDTH_MIN_PX, CARET_OUTLINE_WIDTH_MAX_PX, DEFAULT_UI_LAYOUT_LOADOUT.caretOutlineWidthPx),
    caretOutlineColor: sanitizeString(source.caretOutlineColor, DEFAULT_UI_LAYOUT_LOADOUT.caretOutlineColor),
    caretHaloSpreadPx: clampInteger(source.caretHaloSpreadPx, CARET_HALO_SPREAD_MIN_PX, CARET_HALO_SPREAD_MAX_PX, DEFAULT_UI_LAYOUT_LOADOUT.caretHaloSpreadPx),
    caretHaloBlurPx: clampInteger(source.caretHaloBlurPx, CARET_HALO_BLUR_MIN_PX, CARET_HALO_BLUR_MAX_PX, DEFAULT_UI_LAYOUT_LOADOUT.caretHaloBlurPx),
    caretHaloColor: sanitizeString(source.caretHaloColor, DEFAULT_UI_LAYOUT_LOADOUT.caretHaloColor),
    // A free-form string here would reach the stylesheet as an animation name;
    // only the known preset keys are accepted, anything else falls back.
    // A layout saved while the visualizer was part of it (before 2026-11-07)
    // reads its colours from there; one saved before the
    // visualizer existed gets the defaults for its own inversion (its colours
    // are picked before the theme's invert).
    visualizerColors: sanitizeVisualizerColors(source.visualizerColors, (source.filterInvert ?? 0) > 0.5, source.visualizer),
  };
}

// ---------------------------------------------------------------------------
// TDL (Thockdown Layout) import/export helpers
// ---------------------------------------------------------------------------

// Ordered list of scalar UiLayoutLoadout keys used for diff lines.
const TDL_SCALAR_KEYS: ReadonlyArray<keyof UiLayoutLoadout> = [
  'borderRadiusRegularPx',
  'spacingRegularPx', 'borderAlphaPercent', 'boxShadowAlphaPercent',
  'darkMode',
  'filterInvert', 'filterSepia', 'filterHueRotate', 'filterBrightness',
  'filterContrast', 'filterSaturate', 'filterColorize', 'filterColorizeHue',
  'cursorDotColor', 'cursorCenterColor', 'cursorTrailColor', 'cursorDotCount',
  'cursorRadiusPx', 'cursorSpinHz', 'cursorTrailThicknessPx', 'cursorTrailFadeMs',
  'cursorDotSizePx', 'cursorCenterSizePx',
  'cursorHaloColor', 'cursorHaloRadiusPx', 'cursorHaloFalloff',
  'cursorPulseMagnitude', 'cursorPulseHz',
  'cursorClickRamp', 'cursorClickSkew', 'cursorClickSpeedX', 'cursorClickMaxSpeed',
  'cursorClickMinHoldMs', 'cursorClickBalance',
  'caretSizeDeviationPx', 'caretOutlineWidthPx', 'caretOutlineColor',
  'caretHaloSpreadPx', 'caretHaloBlurPx', 'caretHaloColor',
];

// Keys whose values are nested objects; they're emitted as inline JSON when
// they differ from NEUTRAL_BASE (NEUTRAL_LOADOUT).
const TDL_OBJECT_KEYS: ReadonlyArray<keyof UiLayoutLoadout> = [
  'glaze', 'boxBevel', 'highlightColors', 'editorTextColors', 'textureMaterials', 'visualizerColors',
];

/** Build the override fragment of one .tdl line against NEUTRAL_BASE. */
function buildNeutralBaseDiff(payload: Record<string, unknown>): string[] {
  const base = NEUTRAL_BASE as Record<string, unknown>;
  const parts: string[] = [];

  for (const key of TDL_SCALAR_KEYS) {
    const val = payload[key];
    const baseVal = base[key];
    if (val !== undefined && val !== baseVal) {
      parts.push(`${key}: ${formatPresetScalar(val)}`);
    }
  }

  for (const key of TDL_OBJECT_KEYS) {
    const val = payload[key];
    const baseVal = base[key];
    if (val === undefined) continue;

    const diff = buildObjectDiff(val, baseVal);
    if (diff !== undefined) {
      parts.push(`${key}: ${JSON.stringify(diff)}`);
    }
  }

  return parts;
}

/**
 * What a song row's `tagsRead` counts: which facts read from the file it
 * holds. 1 is its tags; 2 its tags and its duration (@thockdown/visualizer/shared/audioDuration.ts);
 * 3 also the file's genre, subgenre, mood and grouping (`embeddedTags`);
 * 4 the tags of an Ogg or Opus file behind a large cover, and the duration of
 * a WAV that was cut off.
 * A row below this is read again at start-up (`songsWithUnreadTags`).
 */
const MUSIC_FILE_FACTS_VERSION = 4

export class DatabaseService {
  /** The revision this run's record of note changes starts from (trackNoteChanges). */
  private firstNoteRevision = 0;
  private readonly dataRoot: string;
  private readonly dbPath: string;
  private db: SqliteDatabase | null = null;
  /** Whether this launch has nothing left to back up (backUpAfterLaunch). */
  private isLaunchBackedUp = false;

  constructor(dataRoot: string) {
    this.dataRoot = dataRoot;
    this.dbPath = path.join(dataRoot, DB_FILE_NAME);
  }

  /** Generic app-level key/value read -- see app_meta's own schema comment. Null when the key has never been set. */
  getAppMeta(key: string): string | null {
    const db = this.requireDb();
    const row = db.prepare('SELECT value FROM app_meta WHERE key = ?').get(key) as { value: string } | undefined;
    return row?.value ?? null;
  }

  /** Generic app-level key/value write -- see app_meta's own schema comment. Upsert (INSERT..ON CONFLICT UPDATE), so safe to call whether or not the key already exists. */
  setAppMeta(key: string, value: string): void {
    const db = this.requireDb();
    db.prepare('INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
  }

  async initialize(): Promise<void> {
    await fs.mkdir(this.dataRoot, { recursive: true });
    const isNewDatabase = !(await fs.stat(this.dbPath).then(() => true, () => false));

    const db = new BetterSqlite3(this.dbPath);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    // FULL: a commit is on disk when it returns, so a power cut cannot take
    // back a save that already reported success. NORMAL kept the database
    // consistent but could lose the last commits; saves are debounced, so
    // the extra sync per commit is not paid per keystroke.
    db.pragma('synchronous = FULL');

    this.db = db;
    const build = await thisBuild();
    const isOpenedByNewBuild = this.readOpenedByBuild() !== build;
    // Only another build can migrate it, and the copy is of before that.
    const hasLaunchCopy = isOpenedByNewBuild && !isNewDatabase && await this.copyForLaunchBackup();

    const reset = await this.resetIncompatibleTables();
    if (!reset) this.ensureSchema();
    this.ensureImageReferenceIndex();
    this.ensureProtectedTags();
    await ensureHelpNote(this);
    // Before seeding, which rewrites every row through the normalizer and so drops it.
    this.legacyVisualizerByMode = this.readActiveLegacyVisualizers();
    this.ensureLoadoutsSeeded();
    this.trackNoteChanges();
    if (isOpenedByNewBuild) this.setAppMeta(OPENED_BY_BUILD_KEY, build);
    if (hasLaunchCopy) await this.keepLaunchBackup();
    this.isLaunchBackedUp = isNewDatabase || hasLaunchCopy;
  }

  /** The build that last opened this database, read before its tables are known to exist. */
  private readOpenedByBuild(): string | null {
    const hasMeta = this.requireDb().prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'app_meta'").get();
    return hasMeta ? this.getAppMeta(OPENED_BY_BUILD_KEY) : null;
  }

  private async resetIncompatibleTables(): Promise<boolean> {
    const db = this.requireDb();
    const musicColumns = db.prepare('PRAGMA table_info(music_songs)').all() as Array<{ name: string }>;
    const setColumns = db.prepare('PRAGMA table_info(music_sets)').all() as Array<{ name: string }>;
    const textureColumns = db.prepare('PRAGMA table_info(texture_pattern_cache)').all() as Array<{ name: string; pk: number }>;
    const duplicateSetNames = setColumns.some((column) => column.name === 'name')
      && Boolean(db.prepare('SELECT 1 FROM music_sets GROUP BY name HAVING COUNT(*) > 1 LIMIT 1').get());
    const music = musicColumns.some((column) => column.name === 'playlistSlot') || duplicateSetNames;
    const texture = textureColumns.length > 0
      && !textureColumns.some((column) => column.name === 'textureStrength' && column.pk > 0);
    if (!music && !texture) return false;

    const backupsDir = path.join(this.dataRoot, BACKUPS_DIR_NAME);
    await fs.mkdir(backupsDir, { recursive: true });
    const backupPath = path.join(backupsDir, `before-schema-reset-${randomUUID()}.db`);
    await db.backup(backupPath);
    db.transaction(() => {
      if (music) db.exec('DROP TABLE IF EXISTS music_set_songs; DROP TABLE IF EXISTS music_songs; DROP TABLE IF EXISTS music_sets;');
      if (texture) db.exec('DROP TABLE texture_pattern_cache;');
      this.ensureSchema();
    })();
    console.info(`[db] reset incompatible ${[music && 'music library', texture && 'texture cache'].filter(Boolean).join(' and ')}; backup: ${backupPath}`);
    return true;
  }

  /**
   * The database is the only store of every note, so it is the thing backed
   * up: once a launch, into `backups/`, where the last LAUNCH_BACKUP_COUNT
   * copies are kept (`launch-1.db` the newest, `keepLaunchBackup`).
   *
   * A launch of ANOTHER BUILD than the one that last opened the database may
   * migrate it, so the copy is taken first, in `initialize`, and joins the
   * kept ones only once the migrations are through: a database that no longer
   * opens must not push out the copies of one that did, a launch at a time.
   * Any other launch has nothing to be copied ahead of, so it is copied here,
   * once the window is up, and the reader never waits for it.
   */
  async backUpAfterLaunch(): Promise<void> {
    if (this.isLaunchBackedUp) return;
    this.isLaunchBackedUp = true;
    if (await this.copyForLaunchBackup()) await this.keepLaunchBackup();
  }

  /**
   * Copies the open database file to `launch-pending.db`. False when there is
   * no copy to keep: the newest kept one already holds this very state (a
   * copy carries the modified time of the file it was taken from), the
   * database was closed meanwhile, or it could not be made (a full disk),
   * which is no reason to keep the reader from their notes.
   *
   * The file is copied off the main thread while the app goes on writing.
   * That is consistent because writes go to the write-ahead log and reach the
   * file only at a checkpoint: one is made first, and none until the copy is
   * done. Closing makes one, so a copy it interrupted is not kept.
   */
  private async copyForLaunchBackup(): Promise<boolean> {
    const db = this.requireDb();
    const copy = this.launchBackupPath('pending');
    try {
      const [{ busy }] = db.pragma('wal_checkpoint(TRUNCATE)') as Array<{ busy: number }>;
      if (busy) throw new Error('another program is using the database');
      const source = await fs.stat(this.dbPath);
      const newest = await fs.stat(this.launchBackupPath(1)).catch(() => null);
      if (newest && newest.size === source.size && Math.abs(newest.mtimeMs - source.mtimeMs) < 1) return false;

      await fs.mkdir(path.dirname(copy), { recursive: true });
      await fs.rm(`${copy}-wal`, { force: true });
      return await this.withoutCheckpoints(db, async () => {
        await fs.copyFile(this.dbPath, copy, fsConstants.COPYFILE_FICLONE);
        if (this.db !== db) return false;
        await fs.utimes(copy, source.atime, source.mtime);
        return true;
      });
    } catch (error) {
      console.error('[db] could not back up the database', error);
      await fs.rm(copy, { force: true }).catch(() => undefined);
      return false;
    }
  }

  /** Runs `work` while nothing is moved from the write-ahead log into the database file. */
  private async withoutCheckpoints<T>(db: SqliteDatabase, work: () => Promise<T>): Promise<T> {
    const [{ wal_autocheckpoint: usual }] = db.pragma('wal_autocheckpoint') as Array<{ wal_autocheckpoint: number }>;
    db.pragma('wal_autocheckpoint = 0');
    try {
      return await work();
    } finally {
      if (this.db === db) db.pragma(`wal_autocheckpoint = ${usual}`);
    }
  }

  private launchBackupPath(which: number | 'pending'): string {
    return path.join(this.dataRoot, BACKUPS_DIR_NAME, `launch-${which}.db`);
  }

  private async keepLaunchBackup(): Promise<void> {
    const moveIfPresent = async (from: string, to: string) => {
      await fs.rename(from, to).catch((error: unknown) => {
        if ((error as NodeJS.ErrnoException | null)?.code !== 'ENOENT') throw error;
      });
    };
    try {
      for (let n = LAUNCH_BACKUP_COUNT; n >= 1; n -= 1) {
        const from = this.launchBackupPath(n > 1 ? n - 1 : 'pending');
        // A copy taken by a build before 2026-12-25 may have its log beside
        // it, and a log belongs to its own copy: one left beside the copy
        // being replaced would be replayed into the wrong database.
        await fs.rm(`${this.launchBackupPath(n)}-wal`, { force: true });
        await moveIfPresent(from, this.launchBackupPath(n));
        await moveIfPresent(`${from}-wal`, `${this.launchBackupPath(n)}-wal`);
      }
    } catch (error) {
      console.error('[db] could not keep the launch backup', error);
    }
  }

  /**
   * A copy of the open database, taken now through SQLite's online backup
   * (consistent while the app keeps writing), into `backups/` under the
   * current time. Resolves to the copy's path.
   */
  async backupNow(): Promise<string> {
    const backupsDir = path.join(this.dataRoot, BACKUPS_DIR_NAME);
    await fs.mkdir(backupsDir, { recursive: true });
    const stamp = new Date().toISOString().slice(0, 19).replace('T', ' ').replace(/:/g, '-');
    const backupPath = path.join(backupsDir, `thockdown-notes ${stamp}.db`);
    await this.requireDb().backup(backupPath);
    return backupPath;
  }

  close(): void {
    if (!this.db) return;
    this.db.close();
    this.db = null;
  }

  getDatabasePath(): string {
    return this.dbPath;
  }

  /**
   * Retires the notes folder (`<dataRoot>/notes`), once.
   *
   * Every note used to be a `.md` file in that folder as well as its row and
   * stored copy here, and every launch re-read the folder as the truth: a
   * file edited outside the app replaced the note's text, and a file with no
   * row became a note. The database is now the only store, so the folder is
   * read one last time, by the same rules, and never again:
   * - a file whose stored copy says the same is done with;
   * - a file whose text differs replaces the stored text, the stored text
   *   being kept first as a manual snapshot so the change can be undone from
   *   the timeline;
   * - a file with no row becomes a note, taking its tags from a legacy
   *   metadata header when it has one;
   * - a file whose note is frozen is skipped, since a frozen note cannot change.
   * The folder is left where it is, unread and unwritten, for the reader to
   * delete. `app_meta`'s NOTES_FOLDER_RETIRED_KEY records that this ran.
   */
  async retireNotesFolder(): Promise<void> {
    if (this.getAppMeta(NOTES_FOLDER_RETIRED_KEY) !== null) return;
    const notesDir = path.join(this.dataRoot, LEGACY_NOTES_DIR_NAME);
    const entries = await fs.readdir(notesDir, { withFileTypes: true }).catch((error: unknown) => {
      if ((error as NodeJS.ErrnoException | null)?.code === 'ENOENT') return [];
      throw error;
    });
    const fileNames = entries
      .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.md'))
      .map((entry) => entry.name);

    const newRows: NoteSyncRow[] = [];
    const changedRows: Array<{ record: NoteRecord; text: string; updatedAtMs: number }> = [];

    for (const fileName of fileNames) {
      const filePath = path.join(notesDir, fileName);
      const [stat, rawText] = await Promise.all([
        fs.stat(filePath),
        fs.readFile(filePath, 'utf8'),
      ]);
      const parsed = parseLegacyMetadata(rawText);
      const id = fileName.replace(/\.md$/i, '');
      const record = this.getNoteRecord(id);
      if (!record) {
        newRows.push({
          id,
          title: titleFromText(parsed.bodyText),
          text: parsed.bodyText,
          tags: withProtectedTagsFirst(parsed.hasLegacyHeader ? parsed.tags : []),
          createdAtMs: stat.birthtimeMs || stat.mtimeMs,
          updatedAtMs: stat.mtimeMs,
        });
        continue;
      }
      if (record.isTemp || record.isTimeless) continue;
      if (this.readStoredNoteContent(id) === parsed.bodyText) continue;
      changedRows.push({ record, text: parsed.bodyText, updatedAtMs: stat.mtimeMs });
    }

    const db = this.requireDb();
    const insertNoteTagStmt = db.prepare('INSERT OR REPLACE INTO note_tags (noteId, tagId, position) VALUES (?, ?, ?)');
    db.transaction(() => {
      for (const row of newRows) {
        this.upsertNoteContent({
          id: row.id,
          title: row.title,
          text: row.text,
          createdAtMs: row.createdAtMs,
          updatedAtMs: row.updatedAtMs,
        });
        row.tags.forEach((tagName, position) => {
          insertNoteTagStmt.run(row.id, this.getOrCreateTagId(tagName), position);
        });
      }
      for (const { record, text, updatedAtMs } of changedRows) {
        const stored = this.readStoredNoteContent(record.id);
        if (stored !== null) this.saveNoteSnapshot(record.id, stored, true);
        this.upsertNoteContent({
          id: record.id,
          title: titleFromText(text),
          text,
          createdAtMs: record.createdAtMs,
          updatedAtMs,
        });
      }
      this.setAppMeta(NOTES_FOLDER_RETIRED_KEY, new Date().toISOString());
    })();

    if (newRows.length > 0) this.normalizeAllTagPositions();
    if (newRows.length > 0 || changedRows.length > 0) {
      console.log('[db] retired the notes folder', { adopted: newRows.length, replaced: changedRows.length });
    }
  }

  /**
   * Startup self-healing pass, run once per launch after
   * retireNotesFolder() (see main.ts). Two independent fixes, each
   * safe by construction and unable to lose real user data:
   *
   * 1. Drop stored content whose note no longer exists. Every deletion
   *    path removes it (removeStoredContent), so an orphan is a leftover
   *    from an older build or a future regression; note_content is only ever
   *    a copy of a note that exists, so this cannot lose a live note's text.
   * 2. Conditionally VACUUM (see shouldVacuumForBloat's own doc comment for
   *    the threshold reasoning): SQLite never shrinks its file after
   *    deletes on its own, so a database that once had this same
   *    duplicate-row bug can be carrying a large amount of dead space.
   *    VACUUM doesn't touch any row's content -- it only repacks how the
   *    existing, already-correct rows are laid out on disk.
   */
  sanitizeDatabase(): { orphanedContentRows: number; backfilledNoteIds: number; backfilledChapterIds: number; repairedNoteIds: number; resealedFamilies: number; vacuumed: boolean; reclaimedBytes: number } {
    const db = this.requireDb();

    const resealedFamilies = this.resealSealedFamilies();
    const repairedNoteIds = this.repairUnlinkableNoteAssignedIds();
    const backfilledNoteIds = this.backfillMissingNoteAssignedIds();
    const backfilledChapterIds = this.backfillMissingChapterIds();

    const orphanedContentRows = db.prepare(`
      DELETE FROM note_content WHERE noteId NOT IN (SELECT id FROM notes)
    `).run().changes;

    const pageCount = db.pragma('page_count', { simple: true }) as number;
    const freelistCount = db.pragma('freelist_count', { simple: true }) as number;
    const pageSizeBytes = db.pragma('page_size', { simple: true }) as number;

    let vacuumed = false;
    let reclaimedBytes = 0;
    if (shouldVacuumForBloat({ pageCount, freelistCount, pageSizeBytes })) {
      const sizeBeforeBytes = pageCount * pageSizeBytes;
      db.exec('VACUUM');
      const pageCountAfter = db.pragma('page_count', { simple: true }) as number;
      reclaimedBytes = sizeBeforeBytes - pageCountAfter * pageSizeBytes;
      vacuumed = true;
    }

    return { orphanedContentRows, backfilledNoteIds, backfilledChapterIds, repairedNoteIds, resealedFamilies, vacuumed, reclaimedBytes };
  }

  /**
   * Replaces note ids that the link grammar cannot express with provisional
   * ones.
   *
   * Two kinds exist in older databases: ids beginning with a digit (the old
   * title-derivation could produce them from a title like "2024 Budget"), and
   * the previous auto format. Both are unreachable now -- a link starting
   * `$2024...` reads as an auto id and finds nothing -- so leaving them alone
   * means silently broken links rather than a tidy migration.
   *
   * The name is lost in the digit-leading case, which is why this is limited
   * to ids that genuinely cannot be linked to: anything the grammar can still
   * express is left exactly as the user left it.
   */
  private repairUnlinkableNoteAssignedIds(): number {
    const db = this.requireDb();
    const rows = db.prepare('SELECT id, assignedId FROM notes WHERE assignedId IS NOT NULL')
      .all() as Array<{ id: string; assignedId: string }>;
    const broken = rows.filter((row) => {
      const value = row.assignedId.trim();
      if (value.length === 0) return true;
      if (isAutoAssignedId(value)) return false;
      return !isValidUserAssignedId(value);
    });
    if (broken.length === 0) return 0;

    const taken = this.listUsedAssignedIds();
    for (const row of broken) taken.delete(row.assignedId.trim());
    const update = db.prepare('UPDATE notes SET assignedId = ? WHERE id = ?');
    const tx = db.transaction(() => {
      for (const row of broken) {
        const replacement = buildNextAutoAssignedId(taken);
        update.run(replacement, row.id);
        taken.add(replacement);
        console.warn('[db] replaced a note id the link grammar cannot express', { noteId: row.id, was: row.assignedId, now: replacement });
      }
    });
    tx();
    return broken.length;
  }

  /**
   * Gives every chapter that still has no id a provisional one, numbered per
   * parent.
   *
   * Same reason as the note-side counterpart: ids are assigned at birth now,
   * so only chapters created BEFORE that shipped are id-less. Until they are
   * backfilled, chapter pills and the auto-TOC still fall back to a
   * content-derived snippet for them -- the last path that renders an unnamed
   * thing in italics for a reason unrelated to being provisional.
   *
   * A frozen (timeless) family is skipped rather than repaired: writing to one
   * is rejected outright (assertNotTimeless), and the sealed User Guide sets
   * its own chapter ids explicitly anyway.
   */
  private backfillMissingChapterIds(): number {
    const db = this.requireDb();
    const rows = db.prepare([
      'SELECT c.parentNoteId AS parentNoteId, c.chapterNoteId AS chapterNoteId',
      '  FROM chapters c',
      '  JOIN notes n ON n.id = c.parentNoteId',
      '  JOIN notes cn ON cn.id = c.chapterNoteId',
      ' WHERE c.chapterId IS NULL',
      '   AND COALESCE(n.isTimeless, 0) = 0',
      // The auto-TOC and Open Items chapters never get a number -- see
      // addChapter. Backfilling them would take §1 from the first real chapter
      // on every existing note, which is the same bug one launch later.
      '   AND COALESCE(cn.isAutoToc, 0) = 0',
      '   AND COALESCE(cn.isAutoOpenItems, 0) = 0',
      ' ORDER BY c.parentNoteId ASC, c.position ASC',
    ].join('\n')).all() as Array<{ parentNoteId: string; chapterNoteId: string }>;
    if (rows.length === 0) return 0;

    const takenByParent = new Map<string, Set<string>>();
    const update = db.prepare('UPDATE chapters SET chapterId = ? WHERE parentNoteId = ? AND chapterNoteId = ?');
    const tx = db.transaction(() => {
      for (const row of rows) {
        let taken = takenByParent.get(row.parentNoteId);
        if (!taken) {
          // Read once per parent, then fed forward: the ids written in this
          // loop are not in the snapshot the query above returned.
          taken = this.listUsedChapterIds(row.parentNoteId);
          takenByParent.set(row.parentNoteId, taken);
        }
        const provisional = buildNextAutoChapterId(taken);
        update.run(provisional, row.parentNoteId, row.chapterNoteId);
        taken.add(provisional);
      }
    });
    tx();
    return rows.length;
  }

  /**
   * Re-freezes any sealed family (the built-in User Guide) that isn't frozen.
   *
   * The seal makes unfreezing unreachable, but that only holds a document
   * that is already frozen. A database where the guide was unfrozen *before*
   * the seal existed would otherwise stay editable forever -- the guard
   * refuses to unfreeze it, and nothing ever puts it back. Found exactly that
   * way: a guide unfrozen during testing was permanently stuck open.
   *
   * Runs on every startup rather than as a migration, so it also repairs a
   * database that reaches this state any other way (a restore from an older
   * backup, a copy from another install, direct SQL).
   */
  private resealSealedFamilies(): number {
    let resealed = 0;
    for (const rootNoteId of SEALED_ROOT_NOTE_IDS) {
      const record = this.getNoteRecord(rootNoteId);
      if (!record || record.isTimeless) continue;
      this.freezeNoteFamily(rootNoteId);
      resealed += 1;
      console.warn('[db] re-sealed a document that was left unfrozen', { rootNoteId });
    }
    return resealed;
  }

  /**
   * Gives every real note that still has no id a provisional `NOTE-#n`.
   *
   * Notes created before ids were assigned at birth have `assignedId: NULL`,
   * and the UI used to paper over that by displaying a live-derived snippet of
   * the note's first line in italics. That fallback now collides visually with
   * the provisional-id styling (both italic, for different reasons), and more
   * importantly it means the invariant "no note is without some form of id"
   * would only hold for notes created after the feature shipped.
   *
   * Lives in sanitizeDatabase rather than a one-shot migration so it also
   * repairs databases that arrive from anywhere else (a restore, a copy from
   * an older install, a file synced in) instead of only the local upgrade
   * path. Idempotent: once every note has an id it selects nothing.
   *
   * Chapter-only notes are excluded -- a chapter has no tab identity of its
   * own and must not consume NOTE-#n numbers (see NoteLifecycleService's
   * newChapter).
   */
  private backfillMissingNoteAssignedIds(): number {
    const db = this.requireDb();
    const rows = db.prepare(`
      SELECT id FROM notes
      WHERE assignedId IS NULL
        AND COALESCE(chapterOnly, 0) = 0
      ORDER BY createdAt ASC
    `).all() as Array<{ id: string }>;
    if (rows.length === 0) return 0;

    const taken = this.listUsedAssignedIds();
    const update = db.prepare('UPDATE notes SET assignedId = ? WHERE id = ?');
    const tx = db.transaction(() => {
      for (const row of rows) {
        const provisional = buildNextAutoAssignedId(taken);
        update.run(provisional, row.id);
        // Feed each new id straight back in, so the next iteration sees it --
        // listUsedAssignedIds was read once, before any of these writes.
        taken.add(provisional);
      }
    });
    tx();
    return rows.length;
  }

  runSanityChecks(): {
    normalizedTagOrderCount: number;
    orphanedTagRows: number;
  } {
    const db = this.requireDb();

    const orphanedTagRows = Number((db.prepare(`
      SELECT COUNT(*) AS c
      FROM note_tags nt
      LEFT JOIN notes n ON n.id = nt.noteId
      LEFT JOIN tags t ON t.id = nt.tagId
      WHERE n.id IS NULL OR t.id IS NULL
    `).get() as { c: number }).c);

    const normalizedTagOrderCount = this.normalizeAllTagPositions();

    return {
      normalizedTagOrderCount,
      orphanedTagRows,
    };
  }

  /**
   * Throws if `noteId` is currently timeless -- the single guard called at
   * the top of every method that alters an existing note's content, tags,
   * chapters, id, or snapshots (see the `isTimeless` column doc comment
   * above). `freezeNoteFamily`/`unfreezeNoteFamily` themselves are the one
   * exempt path; clearing the flag is the only permitted alteration while
   * timeless. Real database-layer protection, not just a renderer-side
   * disabled affordance -- a bypassed or forgotten UI guard still can't get
   * a mutation through.
   */
  private assertNotTimeless(noteId: string): void {
    const record = this.getNoteRecord(noteId);
    if (record?.isTimeless) {
      throw new Error(`Note ${noteId} is timeless and cannot be altered until it's unfrozen`);
    }
  }

  /** Creates or updates a note, putting its text in canonical form first. */
  upsertNoteContent(input: Omit<NoteContentWrite, 'text'> & { text: string }): void {
    this.writeNoteContent({ ...input, text: normalizeText(input.text) });
  }

  /** Creates or updates a note whose text is already canonical. */
  writeNoteContent(input: NoteContentWrite): void {
    this.assertNotTimeless(input.id);
    const db = this.requireDb();
    const createdAtIso = new Date(input.createdAtMs).toISOString();
    const updatedAtIso = new Date(input.updatedAtMs).toISOString();
    const contentChecksum = checksumText(input.text);
    const isTemp = input.isTemp ? 1 : 0;
    const hasUnsavedChanges = input.hasUnsavedChanges ? 1 : 0;
    const syncMode = input.syncMode ? 1 : 0;
    const cursorPos = Number.isFinite(input.cursorPos) ? Math.max(0, Math.round(input.cursorPos as number)) : null;

    // The row carries the text's checksum and dates: both or neither.
    db.transaction(() => {
      db.prepare(`
        INSERT INTO notes (
          id,
          title,
          createdAt,
          updatedAt,
          lastEdited,
          contentChecksum,
          isTemp,
          externalPath,
          hasUnsavedChanges,
          syncMode,
          cursorPos
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          title = excluded.title,
          createdAt = excluded.createdAt,
          updatedAt = excluded.updatedAt,
          lastEdited = excluded.lastEdited,
          contentChecksum = excluded.contentChecksum,
          isTemp = excluded.isTemp,
          externalPath = excluded.externalPath,
          hasUnsavedChanges = excluded.hasUnsavedChanges,
          syncMode = excluded.syncMode,
          cursorPos = COALESCE(excluded.cursorPos, notes.cursorPos)
      `).run(
        input.id,
        input.title,
        createdAtIso,
        updatedAtIso,
        updatedAtIso,
        contentChecksum,
        isTemp,
        input.externalPath ?? null,
        hasUnsavedChanges,
        syncMode,
        cursorPos,
      );
      if (input.previewBlockCache) this.writeBlockMap(input.id, input.previewBlockCache);

      this.writeStoredContent(input.id, input.title, input.text);
    })();
  }

  listNoteRecords(): NoteRecord[] {
    const rows = this.requireDb().prepare(`${SELECT_NOTE_RECORD} ORDER BY n.updatedAt DESC`).all() as NoteRecordRow[];
    return rows.map(noteRecordOf);
  }

  hasNotesOtherThan(noteIds: ReadonlySet<string>): boolean {
    return this.requireDb().prepare('SELECT 1 FROM notes WHERE id NOT IN (SELECT value FROM json_each(?)) LIMIT 1').get(JSON.stringify([...noteIds])) !== undefined;
  }

  /**
   * What the notes list shows of every note, or, given the revision an
   * earlier listing ended with, of the notes changed since then and the ids
   * of the ones gone. See `trackNoteChanges` for how a change is noticed.
   */
  readNoteListing(since?: number): {
    revision: number;
    isWhole: boolean;
    notes: Array<{ record: NoteRecord; text: string; tags: string[] }>;
    deletedIds: string[];
  } {
    const db = this.requireDb();
    return db.transaction(() => {
      const revision = (db.prepare("SELECT seq FROM temp.sqlite_sequence WHERE name = 'note_changes'").get() as { seq: number }).seq;
      // A revision from before this database was opened says nothing about what changed since.
      const isWhole = since === undefined || since < this.firstNoteRevision || since > revision;
      const changed = isWhole ? '' : 'IN (SELECT noteId FROM note_changes WHERE revision > @since)';
      const args = isWhole ? {} : { since };

      const rows = db.prepare(`
        ${SELECT_NOTE_RECORD.replace('SELECT ', 'SELECT nc.content, ').replace('FROM notes n', 'FROM notes n LEFT JOIN note_content nc ON nc.noteId = n.id')}
        ${isWhole ? '' : `WHERE n.id ${changed}`}
        ORDER BY n.updatedAt DESC
      `).all(args) as Array<NoteRecordRow & { content: string | null }>;
      const tagsById = new Map<string, string[]>();
      const tagRows = db.prepare(`
        SELECT nt.noteId, t.name FROM note_tags nt JOIN tags t ON t.id = nt.tagId
        ${isWhole ? '' : `WHERE nt.noteId ${changed}`}
        ORDER BY nt.noteId, nt.position
      `).all(args) as Array<{ noteId: string; name: string }>;
      for (const { noteId, name } of tagRows) {
        const tags = tagsById.get(noteId);
        if (tags) tags.push(name);
        else tagsById.set(noteId, [name]);
      }
      return {
        revision,
        isWhole,
        notes: rows.map((row) => ({
          record: noteRecordOf(row),
          text: row.content ?? this.readStoredNoteContent(row.id) ?? '',
          tags: tagsById.get(row.id) ?? [],
        })),
        deletedIds: isWhole ? [] : (db.prepare('SELECT noteId FROM note_changes WHERE revision > @since AND noteId NOT IN (SELECT id FROM notes)')
          .all(args) as Array<{ noteId: string }>).map((row) => row.noteId),
      };
    })();
  }

  /**
   * Notices every change to what the notes list shows of a note, whichever
   * statement makes it: triggers write the note's id to a table of this
   * connection's own, under a revision that only goes up. So a listing can
   * ask for what changed instead of reading the library, and no code that
   * changes a note has to know about it. Not saved with the database; the
   * revisions start from the clock, so one from an earlier run is recognized.
   *
   * Each trigger deletes before it inserts rather than replacing: an OR
   * IGNORE on the statement that fired it would override an OR REPLACE.
   */
  private trackNoteChanges(): void {
    const db = this.requireDb();
    this.firstNoteRevision = Date.now() * 1000;
    const shown = 'title, createdAt, updatedAt, isTemp, externalPath, hasUnsavedChanges, syncMode, assignedId, chapterOnly, isAutoToc, isAutoOpenItems, isTimeless, detachedChapterParentId';
    const triggers = ([
      ['notes', 'id', shown],
      ['note_content', 'noteId', null],
      ['note_tags', 'noteId', null],
      ['chapters', 'chapterNoteId', 'parentNoteId, chapterNoteId, chapterId'],
    ] as const).flatMap(([table, idColumn, columns]) => (['INSERT', 'UPDATE', 'DELETE'] as const).map((event) => {
      const id = `${event === 'DELETE' ? 'OLD' : 'NEW'}.${idColumn}`;
      return `
        CREATE TEMP TRIGGER note_changed_${table}_${event} AFTER ${event}${event === 'UPDATE' && columns ? ` OF ${columns}` : ''} ON main.${table} BEGIN
          DELETE FROM note_changes WHERE noteId = ${id};
          INSERT INTO note_changes (noteId) VALUES (${id});
        END;
      `;
    }));
    db.exec(`
      CREATE TEMP TABLE note_changes (
        revision INTEGER PRIMARY KEY AUTOINCREMENT,
        noteId TEXT NOT NULL UNIQUE
      );
      INSERT INTO temp.sqlite_sequence (name, seq) VALUES ('note_changes', ${this.firstNoteRevision});
      ${triggers.join('')}
      CREATE TEMP TRIGGER note_changed_tag_name AFTER UPDATE OF name ON main.tags BEGIN
        DELETE FROM note_changes WHERE noteId IN (SELECT noteId FROM note_tags WHERE tagId = NEW.id);
        INSERT INTO note_changes (noteId) SELECT noteId FROM note_tags WHERE tagId = NEW.id;
      END;
    `);
  }

  getNoteRecord(noteId: string): NoteRecord | null {
    const row = this.requireDb().prepare(`${SELECT_NOTE_RECORD} WHERE n.id = ?`).get(noteId) as NoteRecordRow | undefined;
    return row ? noteRecordOf(row) : null;
  }

  /** Marks (or unmarks) a note as existing only to be shown as a chapter -- see the `chapterOnly` column doc comment in ensureSchema(). */
  setNoteChapterOnly(noteId: string, value: boolean): void {
    const db = this.requireDb();
    db.prepare('UPDATE notes SET chapterOnly = ? WHERE id = ?').run(value ? 1 : 0, noteId);
  }

  /** Marks (or unmarks) a note as the auto-generated table-of-contents chapter -- see the `isAutoToc` column doc comment in ensureSchema(). */
  setNoteAutoToc(noteId: string, value: boolean): void {
    const db = this.requireDb();
    db.prepare('UPDATE notes SET isAutoToc = ? WHERE id = ?').run(value ? 1 : 0, noteId);
  }

  /** The parent's current auto-TOC chapter, if it has one, or null. Scans its own chapters rather than a global lookup -- isAutoToc is only ever meaningful in the context of one parent's family. */
  getAutoTocChapterNoteId(parentNoteId: string): string | null {
    const db = this.requireDb();
    const row = db.prepare(`
      SELECT c.chapterNoteId AS chapterNoteId
      FROM chapters c
      JOIN notes n ON n.id = c.chapterNoteId
      WHERE c.parentNoteId = ? AND n.isAutoToc = 1
      LIMIT 1
    `).get(parentNoteId) as { chapterNoteId: string } | undefined;
    return row?.chapterNoteId ?? null;
  }

  /** Marks (or unmarks) a note as the auto-generated Open Items chapter -- see the `isAutoOpenItems` column doc comment in ensureSchema(). */
  setNoteAutoOpenItems(noteId: string, value: boolean): void {
    const db = this.requireDb();
    db.prepare('UPDATE notes SET isAutoOpenItems = ? WHERE id = ?').run(value ? 1 : 0, noteId);
  }

  /** The parent's current auto-Open-Items chapter, if it has one, or null. Mirrors getAutoTocChapterNoteId. */
  getAutoOpenItemsChapterNoteId(parentNoteId: string): string | null {
    const db = this.requireDb();
    const row = db.prepare(`
      SELECT c.chapterNoteId AS chapterNoteId
      FROM chapters c
      JOIN notes n ON n.id = c.chapterNoteId
      WHERE c.parentNoteId = ? AND n.isAutoOpenItems = 1
      LIMIT 1
    `).get(parentNoteId) as { chapterNoteId: string } | undefined;
    return row?.chapterNoteId ?? null;
  }

  /**
   * Freezes `rootNoteId` and its whole chapter family (every row
   * `listChaptersForNote` currently returns, which already includes the
   * auto-TOC/auto-Open-Items chapters if present -- they're ordinary
   * `chapters` rows like any other) in one transaction: stamps `isTimeless`
   * on each member and permanently clears each member's own snapshot
   * history. Deliberately re-reads membership fresh each call rather than
   * caching it anywhere -- a chapter detached before freezing was never a
   * live chapter at freeze time, so it's correctly left out (and left
   * mutable) by this same "current state" read.
   */
  freezeNoteFamily(rootNoteId: string): void {
    const db = this.requireDb();
    const memberIds = [rootNoteId, ...this.listChaptersForNote(rootNoteId).map((chapter) => chapter.chapterNoteId)];
    const tx = db.transaction(() => {
      for (const memberId of memberIds) {
        db.prepare('UPDATE notes SET isTimeless = 1 WHERE id = ?').run(memberId);
        db.prepare('DELETE FROM note_snapshots WHERE noteId = ?').run(memberId);
      }
    });
    tx();
  }

  /**
   * The other half of freezeNoteFamily: clears `isTimeless` on `rootNoteId`
   * and every one of its current chapters. History stays gone -- freezing
   * already deleted it, and there's nothing to restore.
   */
  unfreezeNoteFamily(rootNoteId: string): void {
    const db = this.requireDb();
    const memberIds = [rootNoteId, ...this.listChaptersForNote(rootNoteId).map((chapter) => chapter.chapterNoteId)];
    const tx = db.transaction(() => {
      for (const memberId of memberIds) {
        db.prepare('UPDATE notes SET isTimeless = 0 WHERE id = ?').run(memberId);
      }
    });
    tx();
  }

  // ── Note internal IDs (tab-bar labels) ──────────────────────────────────

  /**
   * All internal IDs currently in use, optionally excluding one note (so a
   * note can keep its own current ID without colliding with itself when
   * re-resolving uniqueness).
   */
  private listUsedAssignedIds(excludeNoteId?: string): Set<string> {
    const db = this.requireDb();
    const rows = excludeNoteId
      ? db.prepare('SELECT assignedId FROM notes WHERE assignedId IS NOT NULL AND id != ?').all(excludeNoteId) as Array<{ assignedId: string }>
      : db.prepare('SELECT assignedId FROM notes WHERE assignedId IS NOT NULL').all() as Array<{ assignedId: string }>;
    return new Set(rows.map((row) => row.assignedId));
  }

  /**
   * Resolves `requestedBase` to a value that isn't already taken by another
   * note. Collisions get an incremental "-2", "-3", ... suffix appended.
   */
  private resolveUniqueAssignedId(requestedBase: string, excludeNoteId?: string): string {
    const used = this.listUsedAssignedIds(excludeNoteId);
    if (!used.has(requestedBase)) return requestedBase;

    let attempt = 2;
    while (used.has(`${requestedBase}-${attempt}`)) {
      attempt += 1;
    }
    return `${requestedBase}-${attempt}`;
  }

  /**
   * Explicitly assigns an internal ID to a note (the `$id` entry path).
   * Always overwrites any existing value. Returns the final, collision-
   * resolved ID that was actually stored.
   */
  /**
   * Gives a note the lowest free provisional id (`NOTE-#n`, see
   * shared/assignedIds.ts). Every note gets one at creation so the tab bar and
   * tag bar always have something concrete to show, and so "has the user
   * committed to an id?" stays a question about the id's SHAPE rather than
   * about its presence -- no separate flag to keep in sync.
   */
  assignProvisionalNoteId(noteId: string): string {
    const db = this.requireDb();
    const provisional = buildNextAutoAssignedId(this.listUsedAssignedIds(noteId));
    db.prepare('UPDATE notes SET assignedId = ? WHERE id = ?').run(provisional, noteId);
    return provisional;
  }

  setNoteAssignedId(noteId: string, requestedRaw: string): string {
    this.assertNotTimeless(noteId);
    const db = this.requireDb();
    const normalized = normalizeAssignedIdInput(requestedRaw);
    // A user-chosen id may not begin with a digit or either sigil -- that is
    // what keeps `$12` from having two readings (see isValidUserAssignedId).
    // An auto-shaped request is allowed through deliberately: typing it is how
    // a user hands a note back to provisional state, and it still goes through
    // the collision resolution below like anything else.
    if (normalized.length > 0 && !isValidUserAssignedId(normalized) && !isAutoAssignedId(normalized)) {
      return this.getNoteRecord(noteId)?.assignedId ?? this.assignProvisionalNoteId(noteId);
    }
    // An empty request used to fall back to an id derived from the note's
    // TITLE -- the last living piece of the pre-provisional-id system, and a
    // silent third source of ids nobody asked for (a note cleared its id and
    // got named after its own first line). Every caller now sends either a
    // real id or a provisional one; an empty request means "hand it back", so
    // it resolves to the next free NOTE-#n instead.
    const base = normalized.length > 0 ? normalized : buildNextAutoAssignedId(this.listUsedAssignedIds(noteId));
    const resolved = this.resolveUniqueAssignedId(base, noteId);
    db.prepare('UPDATE notes SET assignedId = ? WHERE id = ?').run(resolved, noteId);
    return resolved;
  }

  // ── Editor sections (side-by-side panes) ────────────────────────────────

  listEditorSections(): EditorSectionEntry[] {
    const db = this.requireDb();
    // Parked (position IS NULL) sections sort after every visible one, rather
    // than SQLite's NULLS-first default scrambling the visible layout's order.
    // widthFraction/fixedWidthPx are joined in from the *slot* the section
    // occupies, never read off the section's own (legacy, no longer written)
    // columns -- so a parked section reads null geometry for free instead of
    // carrying the width of a slot it left.
    const rows = db.prepare(`
      SELECT s.id, s.name, s.position,
             slot.widthFraction AS widthFraction,
             slot.fixedWidthPx  AS fixedWidthPx,
             s.lastActiveNoteId, s.noteSlotInitialized
        FROM editor_sections s
        LEFT JOIN editor_slots slot ON slot.position = s.position
       ORDER BY s.position IS NULL, s.position ASC
    `)
      .all() as Array<Omit<EditorSectionEntry, 'noteSlotInitialized'> & { noteSlotInitialized: number }>;
    return rows.map((row) => ({ ...row, noteSlotInitialized: row.noteSlotInitialized === 1 }));
  }

  createEditorSection(name: string | null = null, afterPosition?: number): EditorSectionEntry[] {
    const db = this.requireDb();
    const id = randomUUID();
    const tx = db.transaction(() => {
      const { maxPosition } = db.prepare('SELECT MAX(position) AS maxPosition FROM editor_sections').get() as { maxPosition: number | null };
      const insertAt = afterPosition !== undefined ? afterPosition + 1 : (maxPosition ?? -1) + 1;
      // Two different situations share this call. If a section already sits
      // at insertAt, this is genuinely opening a *new* slot: sections and
      // slot rows both shift right in lockstep (so every existing pane keeps
      // its own geometry) and the new slot starts width-less. If insertAt is
      // vacant -- appending at the end, or backfilling the slot a section
      // just vacated by being swapped elsewhere -- no slot is being created,
      // so nothing shifts and the existing slot's geometry is reused as-is
      // by its new occupant.
      const { occupantCount } = db
        .prepare('SELECT COUNT(*) AS occupantCount FROM editor_sections WHERE position = ?')
        .get(insertAt) as { occupantCount: number };
      if (occupantCount > 0) {
        db.prepare('UPDATE editor_sections SET position = position + 1 WHERE position >= ?').run(insertAt);
        this.shiftEditorSlotsFrom(insertAt, 1);
      }
      db.prepare('INSERT INTO editor_sections (id, name, position, widthFraction) VALUES (?, ?, ?, NULL)').run(id, name, insertAt);
      db.prepare('INSERT OR IGNORE INTO editor_slots (position, widthFraction, fixedWidthPx) VALUES (?, NULL, NULL)').run(insertAt);
    });
    tx();
    return this.listEditorSections();
  }

  renameEditorSection(id: string, name: string | null): EditorSectionEntry[] {
    const db = this.requireDb();
    db.prepare('UPDATE editor_sections SET name = ? WHERE id = ?').run(name, id);
    return this.listEditorSections();
  }

  removeEditorSection(id: string): EditorSectionEntry[] {
    const db = this.requireDb();
    // Without a name, closing its slot deletes it, and takes the slot's row and position with it.
    db.transaction(() => {
      db.prepare('UPDATE editor_sections SET name = NULL WHERE id = ?').run(id);
      this.closeSectionSlot(id);
    })();
    return this.listEditorSections();
  }

  reorderEditorSections(orderedSectionIds: string[]): EditorSectionEntry[] {
    const db = this.requireDb();
    const tx = db.transaction(() => {
      orderedSectionIds.forEach((id, index) => {
        db.prepare('UPDATE editor_sections SET position = ? WHERE id = ?').run(index, id);
      });
    });
    tx();
    return this.listEditorSections();
  }

  /** Persists the divider layout (each *slot's* share of the split-view width) after a drag settles. */
  updateEditorSlotWidths(widths: Array<{ position: number; widthFraction: number | null }>): EditorSectionEntry[] {
    const db = this.requireDb();
    const tx = db.transaction(() => {
      widths.forEach(({ position, widthFraction }) => {
        db.prepare(`
          INSERT INTO editor_slots (position, widthFraction, fixedWidthPx) VALUES (?, ?, NULL)
          ON CONFLICT(position) DO UPDATE SET widthFraction = excluded.widthFraction
            WHERE editor_slots.widthFraction IS NOT excluded.widthFraction
        `).run(position, widthFraction);
      });
    });
    tx();
    return this.listEditorSections();
  }

  /** Persists the fixed/flexible pin state (fixedWidthPx; null = flexible) whenever the renderer's pin map changes. Keyed by slot, like every other piece of geometry. */
  updateEditorSlotFixedWidths(entries: Array<{ position: number; fixedWidthPx: number | null }>): EditorSectionEntry[] {
    const db = this.requireDb();
    const tx = db.transaction(() => {
      entries.forEach(({ position, fixedWidthPx }) => {
        db.prepare(`
          INSERT INTO editor_slots (position, widthFraction, fixedWidthPx) VALUES (?, NULL, ?)
          ON CONFLICT(position) DO UPDATE SET fixedWidthPx = excluded.fixedWidthPx
            WHERE editor_slots.fixedWidthPx IS NOT excluded.fixedWidthPx
        `).run(position, fixedWidthPx);
      });
    });
    tx();
    return this.listEditorSections();
  }

  /**
   * Slides slot rows at or past `fromPosition` by `delta`, so slot geometry
   * stays aligned with the section positions it keys against whenever a slot
   * is opened or closed. Moved in the order that avoids colliding with the
   * PRIMARY KEY mid-update.
   */
  private shiftEditorSlotsFrom(fromPosition: number, delta: number): void {
    const db = this.requireDb();
    const rows = db
      .prepare('SELECT position, widthFraction, fixedWidthPx FROM editor_slots WHERE position >= ? ORDER BY position ASC')
      .all(fromPosition) as Array<{ position: number; widthFraction: number | null; fixedWidthPx: number | null }>;
    if (rows.length === 0) return;

    db.prepare('DELETE FROM editor_slots WHERE position >= ?').run(fromPosition);
    for (const row of rows) {
      const next = row.position + delta;
      if (next < 0) continue;
      db.prepare('INSERT INTO editor_slots (position, widthFraction, fixedWidthPx) VALUES (?, ?, ?)')
        .run(next, row.widthFraction, row.fixedWidthPx);
    }
  }

  /** Records which note a section last showed -- independent of whether that note is pinned to its tab bar. */
  setEditorSectionActiveNote(sectionId: string, noteId: string | null): EditorSectionEntry[] {
    const db = this.requireDb();
    // Opening a note says this every time, mostly of what is already stored; the same goes for the tab's chapter and the note's place below.
    db.prepare('UPDATE editor_sections SET lastActiveNoteId = ?, noteSlotInitialized = 1 WHERE id = ? AND (lastActiveNoteId IS NOT ? OR noteSlotInitialized IS NOT 1)').run(noteId, sectionId, noteId);
    return this.listEditorSections();
  }

  /** Renumbers position 0..n-1 across every currently-visible (non-parked) section, in existing position order. */
  private renumberVisibleEditorSectionPositions(): void {
    const db = this.requireDb();
    const visible = db.prepare('SELECT id FROM editor_sections WHERE position IS NOT NULL ORDER BY position ASC').all() as Array<{ id: string }>;
    visible.forEach(({ id }, index) => {
      db.prepare('UPDATE editor_sections SET position = ? WHERE id = ?').run(index, id);
    });
  }

  /**
   * Closes a section's slot via its own close button or an adjacent
   * left-closing gesture. Unnamed sections are deleted outright (cascading
   * their pinned tabs); named sections are parked (`position` set to null)
   * and remain reachable via `swapSectionIntoSlot`. Remaining visible
   * positions stay contiguous.
   */
  closeSectionSlot(sectionId: string): EditorSectionEntry[] {
    const db = this.requireDb();
    const tx = db.transaction(() => {
      const section = db.prepare('SELECT name, position FROM editor_sections WHERE id = ?').get(sectionId) as { name: string | null; position: number | null } | undefined;
      if (!section) return;

      if (section.name === null) {
        db.prepare('DELETE FROM editor_sections WHERE id = ?').run(sectionId);
      } else {
        db.prepare('UPDATE editor_sections SET position = NULL WHERE id = ?').run(sectionId);
      }
      this.renumberVisibleEditorSectionPositions();
      // The slot itself is gone, not just vacated: drop its row and slide the
      // ones to its right down in lockstep with the renumbering above, so
      // each surviving pane keeps its own geometry rather than inheriting its
      // neighbour's.
      if (section.position !== null) {
        db.prepare('DELETE FROM editor_slots WHERE position = ?').run(section.position);
        this.shiftEditorSlotsFrom(section.position + 1, -1);
      }
    });
    tx();
    return this.listEditorSections();
  }

  /**
   * Recalls `incomingSectionId` into whatever slot `outgoingSectionId`
   * currently occupies. `outgoingSectionId` is closed the same way
   * `closeSectionSlot` would (deleted if unnamed, parked if named) but
   * in-place -- the slot itself isn't removed, just reassigned, so no
   * renumbering of other rows is needed. Runs as one transaction: a crash
   * mid-swap must never leave two sections at the same position or a
   * position with nothing in it.
   *
   * Deliberately touches no `editor_slots` row: the pane keeps its exact
   * geometry while its occupant changes, which is the whole point of slots
   * owning width. (This used to require the caller to hand-copy widths from
   * the outgoing section to the incoming one, and again to any backfilled
   * section -- see the width-fixup block deleted from App.tsx's
   * handleSwapSection.)
   */
  swapSectionIntoSlot(outgoingSectionId: string, incomingSectionId: string): EditorSectionEntry[] {
    const db = this.requireDb();
    const tx = db.transaction(() => {
      const outgoing = db.prepare('SELECT name, position FROM editor_sections WHERE id = ?').get(outgoingSectionId) as { name: string | null; position: number | null } | undefined;
      if (!outgoing || outgoing.position === null) return;

      const slotPosition = outgoing.position;
      if (outgoing.name === null) {
        db.prepare('DELETE FROM editor_sections WHERE id = ?').run(outgoingSectionId);
      } else {
        db.prepare('UPDATE editor_sections SET position = NULL WHERE id = ?').run(outgoingSectionId);
      }
      db.prepare('UPDATE editor_sections SET position = ? WHERE id = ?').run(slotPosition, incomingSectionId);
    });
    tx();
    return this.listEditorSections();
  }

  /**
   * Resets the visible workspace and active layouts without deleting the
   * user's named collections or pinned notes. Transient sections are folded
   * into the default collection; named collections are parked with their tabs.
   */
  resetToFactoryDefaults(): void {
    const db = this.requireDb();
    const tx = db.transaction(() => {
      db.prepare(`
        INSERT OR IGNORE INTO editor_sections (id, name, position, widthFraction, lastActiveNoteId)
        VALUES (?, NULL, NULL, NULL, NULL)
      `).run(DEFAULT_EDITOR_SECTION_ID);

      const defaultNoteIds = new Set(
        (db.prepare('SELECT noteId FROM note_tabs WHERE sectionId = ?')
          .all(DEFAULT_EDITOR_SECTION_ID) as Array<{ noteId: string }>)
          .map(({ noteId }) => noteId),
      );
      // Older note_tabs tables predate the explicit id column; rowid preserves
      // the same insertion order in both those tables and the current schema.
      const transientTabs = db.prepare(`
        SELECT nt.noteId, nt.addedAt, nt.lastActiveChapterNoteId
        FROM note_tabs nt
        JOIN editor_sections s ON s.id = nt.sectionId
        WHERE s.id != ? AND s.name IS NULL
        ORDER BY s.position IS NULL, s.position, nt.position, nt.rowid
      `).all(DEFAULT_EDITOR_SECTION_ID) as Array<{
        noteId: string;
        addedAt: number;
        lastActiveChapterNoteId: string | null;
      }>;
      const insertTab = db.prepare(`
        INSERT INTO note_tabs (sectionId, noteId, position, addedAt, lastActiveChapterNoteId)
        VALUES (?, ?, ?, ?, ?)
      `);
      let nextDefaultTabPosition = (db.prepare(
        'SELECT COALESCE(MAX(position), -1) + 1 AS nextPosition FROM note_tabs WHERE sectionId = ?',
      ).get(DEFAULT_EDITOR_SECTION_ID) as { nextPosition: number }).nextPosition;
      for (const tab of transientTabs) {
        if (defaultNoteIds.has(tab.noteId)) continue;
        insertTab.run(
          DEFAULT_EDITOR_SECTION_ID,
          tab.noteId,
          nextDefaultTabPosition++,
          tab.addedAt,
          tab.lastActiveChapterNoteId,
        );
        defaultNoteIds.add(tab.noteId);
      }

      const defaultTabs = db.prepare(
        'SELECT rowid FROM note_tabs WHERE sectionId = ? ORDER BY position, rowid',
      ).all(DEFAULT_EDITOR_SECTION_ID) as Array<{ rowid: number }>;
      const setTabPosition = db.prepare('UPDATE note_tabs SET position = ? WHERE rowid = ?');
      defaultTabs.forEach(({ rowid }, index) => setTabPosition.run(index, rowid));

      db.prepare('DELETE FROM editor_slots').run();
      db.prepare(`
        UPDATE editor_sections
        SET position = NULL, widthFraction = NULL, fixedWidthPx = NULL
        WHERE id != ? AND name IS NOT NULL
      `).run(DEFAULT_EDITOR_SECTION_ID);
      db.prepare('DELETE FROM editor_sections WHERE id != ? AND name IS NULL').run(DEFAULT_EDITOR_SECTION_ID);
      db.prepare(`
        UPDATE editor_sections
        SET name = NULL,
            position = 0,
            widthFraction = NULL,
            fixedWidthPx = NULL,
            lastActiveNoteId = NULL,
            noteSlotInitialized = 0
        WHERE id = ?
      `).run(DEFAULT_EDITOR_SECTION_ID);
      db.prepare('INSERT OR REPLACE INTO editor_slots (position, widthFraction, fixedWidthPx) VALUES (?, ?, ?)')
        .run(0, null, null);
    });
    tx();

    const timestamp = Date.now();
    const activateFactoryPreset = (mode: UiLoadoutMode, preset: UiLayoutLoadout, id: number): void => {
      const normalized = normalizeUiLayoutLoadout(preset) ?? DEFAULT_UI_LAYOUT_LOADOUT;
      const signature = stableStringify(normalized);
      const payloadJson = JSON.stringify(normalized);
      const sign = modeSign(mode);
      db.prepare(`UPDATE ui_loadout_entries SET isActive = 0 WHERE id * ? > 0`).run(sign);
      // The factory layouts go back to as shipped with everything else.
      db.prepare(`UPDATE ui_loadout_entries SET edited = 0, name = NULL, icon = NULL WHERE ABS(id) <= ?`)
        .run(LOADOUT_FACTORY_PRESET_COUNT);
      db.prepare(`
        UPDATE ui_loadout_entries
        SET isActive = 1, signature = ?, payloadJson = ?, updatedAt = ?
        WHERE id = ?
      `).run(signature, payloadJson, timestamp, id);
    };

    activateFactoryPreset('light', LIGHT_FACTORY_PRESETS[0], 1);
    activateFactoryPreset('dark', DARK_FACTORY_PRESETS[0], -1);
  }

  // ── Tab bar (pinned quick-access notes, scoped per section) ─────────────

  /**
   * Every pinned tab across every section -- callers group by `sectionId`
   * client-side. Excludes any note that's currently `chapterOnly` (a chapter
   * has no tab-bar identity of its own; only its parent's pill is
   * pinnable/tabbable) -- a single, root-cause filter here rather than
   * trusting every write path to keep note_tabs and a note's chapterOnly
   * status in sync.
   */
  listNoteTabs(): NoteTabEntry[] {
    const db = this.requireDb();
    // The LEFT JOIN to `chapters` re-validates lastActiveChapterNoteId on
    // every read, on top of the column's own ON DELETE SET NULL FK -- belt
    // and suspenders against it pointing at a note that still exists but
    // isn't (or is no longer) actually a chapter of this tab's noteId.
    // `c.chapterNoteId` is only non-null when that's still true, so it's
    // used as the emitted value instead of the raw column.
    const rows = db.prepare(`
      SELECT nt.sectionId AS sectionId, nt.noteId AS noteId, nt.position AS position, nt.addedAt AS addedAt,
             c.chapterNoteId AS lastActiveChapterNoteId
      FROM note_tabs nt
      JOIN notes n ON n.id = nt.noteId
      LEFT JOIN chapters c ON c.parentNoteId = nt.noteId AND c.chapterNoteId = nt.lastActiveChapterNoteId
      WHERE n.chapterOnly = 0
      ORDER BY nt.sectionId ASC, nt.position ASC
    `).all() as Array<{ sectionId: string; noteId: string; position: number; addedAt: number; lastActiveChapterNoteId: string | null }>;
    return rows.map((row) => ({
      sectionId: row.sectionId,
      noteId: row.noteId,
      position: row.position,
      addedAtMs: row.addedAt,
      lastActiveChapterNoteId: row.lastActiveChapterNoteId,
    }));
  }

  /** Records which chapter of `noteId` (or null, for the base note) this section's tab last showed -- called on every note activation, not just tab clicks, so switching tabs and back resumes wherever the user actually left off. A no-op if `noteId` isn't currently pinned as a tab in `sectionId` (no matching row to update). */
  setNoteTabLastActiveChapter(sectionId: string, noteId: string, chapterNoteId: string | null): NoteTabEntry[] {
    const db = this.requireDb();
    db.prepare('UPDATE note_tabs SET lastActiveChapterNoteId = ? WHERE sectionId = ? AND noteId = ? AND lastActiveChapterNoteId IS NOT ?').run(chapterNoteId, sectionId, noteId, chapterNoteId);
    return this.listNoteTabs();
  }

  /** Newly-pinned tabs join at the left edge, ahead of every existing tab -- not appended at the right. */
  addNoteTab(sectionId: string, noteId: string): NoteTabEntry[] {
    const db = this.requireDb();
    const existing = db.prepare('SELECT 1 FROM note_tabs WHERE sectionId = ? AND noteId = ?').get(sectionId, noteId);
    if (!existing) {
      const tx = db.transaction(() => {
        db.prepare('UPDATE note_tabs SET position = position + 1 WHERE sectionId = ?').run(sectionId);
        db.prepare('INSERT INTO note_tabs (sectionId, noteId, position, addedAt) VALUES (?, ?, 0, ?)')
          .run(sectionId, noteId, Date.now());
      });
      tx();
    }
    return this.listNoteTabs();
  }

  removeNoteTab(sectionId: string, noteId: string): NoteTabEntry[] {
    const db = this.requireDb();
    db.prepare('DELETE FROM note_tabs WHERE sectionId = ? AND noteId = ?').run(sectionId, noteId);
    return this.listNoteTabs();
  }

  reorderNoteTabs(sectionId: string, orderedNoteIds: string[]): NoteTabEntry[] {
    const db = this.requireDb();
    const tx = db.transaction(() => {
      orderedNoteIds.forEach((noteId, index) => {
        db.prepare('UPDATE note_tabs SET position = ? WHERE sectionId = ? AND noteId = ?').run(index, sectionId, noteId);
      });
    });
    tx();
    return this.listNoteTabs();
  }

  // ── Chapters (a note's ordered sub-notes) ────────────────────────────────

  /** This parent note's chapters, in order. Deliberately no UNIQUE(parentNoteId, position) constraint -- see reorderChapters's doc comment, same reasoning as note_tabs above. */
  listChaptersForNote(parentNoteId: string): ChapterEntry[] {
    const db = this.requireDb();
    const rows = db.prepare('SELECT parentNoteId, position, chapterNoteId, chapterId FROM chapters WHERE parentNoteId = ? ORDER BY position ASC').all(parentNoteId) as ChapterEntry[];
    return rows;
  }

  /** Every note's chapters, each note's in order. */
  listAllChapters(): ChapterEntry[] {
    return this.requireDb()
      .prepare('SELECT parentNoteId, position, chapterNoteId, chapterId FROM chapters ORDER BY parentNoteId, position ASC')
      .all() as ChapterEntry[];
  }

  /**
   * Tells `listener` each note's chapters after a change to them: once per
   * note for all the changes of one synchronous stretch. The database itself
   * reports the changed rows (temporary triggers, which live and end with
   * this connection), so nothing that writes the table, a cascading deletion
   * included, has to remember to say so.
   */
  watchChapterLists(listener: (change: ChapterListChange) => void): void {
    const db = this.requireDb();
    const changed = new Set<string>();
    db.function('chapter_list_changed', (parentNoteId: unknown) => {
      if (changed.size === 0) {
        queueMicrotask(() => {
          const parentNoteIds = [...changed];
          changed.clear();
          if (this.db !== db) return;
          for (const id of parentNoteIds) listener({ parentNoteId: id, chapters: this.listChaptersForNote(id) });
        });
      }
      changed.add(String(parentNoteId));
      return null;
    });
    db.exec(`
      CREATE TEMP TRIGGER chapter_list_insert AFTER INSERT ON main.chapters BEGIN SELECT chapter_list_changed(NEW.parentNoteId); END;
      CREATE TEMP TRIGGER chapter_list_update AFTER UPDATE ON main.chapters BEGIN SELECT chapter_list_changed(NEW.parentNoteId); END;
      CREATE TEMP TRIGGER chapter_list_delete AFTER DELETE ON main.chapters BEGIN SELECT chapter_list_changed(OLD.parentNoteId); END;
    `);
  }

  /** The single note this chapter belongs to, or null if `chapterNoteId` isn't currently anyone's chapter. */
  getChapterParent(chapterNoteId: string): string | null {
    const db = this.requireDb();
    const row = db.prepare('SELECT parentNoteId FROM chapters WHERE chapterNoteId = ?').get(chapterNoteId) as { parentNoteId: string } | undefined;
    return row?.parentNoteId ?? null;
  }

  /** Appends `chapterNoteId` as the new last chapter of `parentNoteId`. Used both for a brand-new empty chapter note (createChapterNote) and for a note cloned from a dragged-in note (cloneNoteAsChapter) -- either way this is the sole place a `chapters` row is inserted. Throws if `chapterNoteId` already belongs to a (any) parent -- see idx_chapters_chapterNoteId_unique. */
  addChapter(parentNoteId: string, chapterNoteId: string): ChapterEntry[] {
    this.assertNotTimeless(parentNoteId);
    const db = this.requireDb();
    const { maxPosition } = db.prepare('SELECT MAX(position) AS maxPosition FROM chapters WHERE parentNoteId = ?').get(parentNoteId) as { maxPosition: number | null };
    const nextPosition = maxPosition === null ? 0 : maxPosition + 1;
    // The auto-generated Table of Contents and Open Items chapters are not
    // chapters the reader wrote -- they have their own buttons rather than
    // pills in the strip, and they must not consume a number. Without this
    // the auto-TOC silently took §1 and the first REAL chapter came out as
    // §2, which is what the user sees.
    const chapterRecord = this.getNoteRecord(chapterNoteId);
    if (chapterRecord?.isAutoToc || chapterRecord?.isAutoOpenItems) {
      db.prepare('INSERT INTO chapters (parentNoteId, position, chapterNoteId) VALUES (?, ?, ?)').run(parentNoteId, nextPosition, chapterNoteId);
      return this.listChaptersForNote(parentNoteId);
    }

    // Chapters get a provisional id at birth for the same reason notes do:
    // every pill shows something concrete, and "has the user named this?"
    // stays a question about the id's SHAPE rather than about its presence.
    // Numbered per parent, so each note's chapters start again at §1.
    //
    // This does NOT change what the auto-TOC prints for a chapter that has a
    // `##` heading on its first line: that heading always wins there, and the
    // id is only the fallback for a chapter without one (see
    // buildAutoTocText's rootLabel).
    const provisionalChapterId = buildNextAutoChapterId(this.listUsedChapterIds(parentNoteId));
    db.prepare('INSERT INTO chapters (parentNoteId, position, chapterNoteId, chapterId) VALUES (?, ?, ?, ?)')
      .run(parentNoteId, nextPosition, chapterNoteId, provisionalChapterId);
    return this.listChaptersForNote(parentNoteId);
  }

  /**
   * All chapterIds currently in use among `parentNoteId`'s own chapters,
   * optionally excluding one chapter (so it can keep its current id without
   * colliding with itself when re-resolving uniqueness). Scoped per parent,
   * unlike notes.assignedId's global uniqueness -- the same chapterId text
   * can be reused across different parents' chapter lists.
   */
  private listUsedChapterIds(parentNoteId: string, excludeChapterNoteId?: string): Set<string> {
    const db = this.requireDb();
    const rows = excludeChapterNoteId
      ? db.prepare('SELECT chapterId FROM chapters WHERE parentNoteId = ? AND chapterId IS NOT NULL AND chapterNoteId != ?').all(parentNoteId, excludeChapterNoteId) as Array<{ chapterId: string }>
      : db.prepare('SELECT chapterId FROM chapters WHERE parentNoteId = ? AND chapterId IS NOT NULL').all(parentNoteId) as Array<{ chapterId: string }>;
    return new Set(rows.map((row) => row.chapterId));
  }

  /** Resolves `requestedBase` to a value not already taken by another of `parentNoteId`'s chapters. Collisions get an incremental "-2", "-3", ... suffix, same as resolveUniqueAssignedId. */
  private resolveUniqueChapterId(parentNoteId: string, requestedBase: string, excludeChapterNoteId?: string): string {
    const used = this.listUsedChapterIds(parentNoteId, excludeChapterNoteId);
    if (!used.has(requestedBase)) return requestedBase;

    let attempt = 2;
    while (used.has(`${requestedBase}-${attempt}`)) {
      attempt += 1;
    }
    return `${requestedBase}-${attempt}`;
  }

  /**
   * Explicitly assigns a chapterId to one of `parentNoteId`'s chapters (the
   * chapter bar's right-click-to-assign path). Same normalization as a note's
   * `$id` (normalizeAssignedIdInput), but uniqueness is resolved only against
   * this parent's own other chapters, not globally. An empty/whitespace-only
   * `requestedRaw` clears it back to unassigned (the chapter bar's "···"
   * placeholder) rather than falling back to a derived default -- unlike
   * notes.assignedId, a chapter has no title-derived default to fall back to
   * (its label is otherwise just "§<position>"). Returns the final,
   * collision-resolved id that was actually stored, or null if cleared.
   */
  setChapterId(parentNoteId: string, chapterNoteId: string, requestedRaw: string): string | null {
    this.assertNotTimeless(parentNoteId);
    const db = this.requireDb();
    const normalized = normalizeAssignedIdInput(requestedRaw);
    // Same rule as notes -- see setNoteAssignedId.
    if (normalized.length > 0 && !isValidUserAssignedId(normalized) && !isAutoAssignedChapterId(normalized)) {
      return db.prepare('SELECT chapterId FROM chapters WHERE parentNoteId = ? AND chapterNoteId = ?')
        .get(parentNoteId, chapterNoteId) as { chapterId: string | null } | undefined
        ? (db.prepare('SELECT chapterId FROM chapters WHERE parentNoteId = ? AND chapterNoteId = ?')
            .get(parentNoteId, chapterNoteId) as { chapterId: string | null }).chapterId
        : null;
    }
    // Clearing hands the chapter back a provisional §n rather than leaving it
    // id-less -- the same rule notes follow (setNoteAssignedId). A chapter
    // always has some id; whether the USER chose it is read from its shape.
    const resolved = normalized.length > 0
      ? this.resolveUniqueChapterId(parentNoteId, normalized, chapterNoteId)
      : buildNextAutoChapterId(this.listUsedChapterIds(parentNoteId, chapterNoteId));
    db.prepare('UPDATE chapters SET chapterId = ? WHERE parentNoteId = ? AND chapterNoteId = ?').run(resolved, parentNoteId, chapterNoteId);
    return resolved;
  }

  /** Removes a chapter and closes the gap so every later chapter's position shifts forward by one. */
  removeChapter(parentNoteId: string, chapterNoteId: string): ChapterEntry[] {
    this.assertNotTimeless(parentNoteId);
    const db = this.requireDb();
    const tx = db.transaction(() => {
      const removed = db.prepare('SELECT position FROM chapters WHERE parentNoteId = ? AND chapterNoteId = ?').get(parentNoteId, chapterNoteId) as { position: number } | undefined;
      if (!removed) return;
      db.prepare('DELETE FROM chapters WHERE parentNoteId = ? AND chapterNoteId = ?').run(parentNoteId, chapterNoteId);
      db.prepare('UPDATE chapters SET position = position - 1 WHERE parentNoteId = ? AND position > ?').run(parentNoteId, removed.position);
    });
    tx();
    return this.listChaptersForNote(parentNoteId);
  }

  /**
   * Detaches a chapter from its parent's chapter list -- closing the gap
   * exactly like removeChapter -- but, unlike removeChapter, doesn't touch
   * the note itself: records the parent, position, and chapterId being
   * left behind (detachedChapterParentId/Position/ChapterId, on the note
   * row) so restoreDetachedChapter can put it back exactly where it was,
   * assigned id and all. Tag-agnostic and shared by both of chapters' own
   * protected-tag mechanics: delete (the note keeps existing, tagged
   * 'deleted', reachable through trash) and archive (tagged 'archived',
   * reachable through its parent's fold-out row in the Archive tree, or
   * merged back into the chapter bar view-only when the parent itself is
   * archived -- see App.tsx's useNoteChapters.ts chapter-list assembly) --
   * never used for a genuinely permanent removal
   * (handleCollapseChapterIntoPrevious and friends still call plain
   * removeChapter, immediately followed by deleteNote). A no-op, returning
   * the unchanged chapter list, if `chapterNoteId` isn't currently attached
   * to `parentNoteId`. `rememberedId` is the id to remember instead of the one
   * it has: a backup's archived chapter may share its id with a live chapter,
   * which a chapter still in the list cannot.
   */
  detachChapter(parentNoteId: string, chapterNoteId: string, rememberedId?: string): ChapterEntry[] {
    this.assertNotTimeless(parentNoteId);
    const db = this.requireDb();
    const tx = db.transaction(() => {
      const removed = db.prepare('SELECT position, chapterId FROM chapters WHERE parentNoteId = ? AND chapterNoteId = ?').get(parentNoteId, chapterNoteId) as { position: number; chapterId: string | null } | undefined;
      if (!removed) return;
      db.prepare('DELETE FROM chapters WHERE parentNoteId = ? AND chapterNoteId = ?').run(parentNoteId, chapterNoteId);
      db.prepare('UPDATE chapters SET position = position - 1 WHERE parentNoteId = ? AND position > ?').run(parentNoteId, removed.position);
      // The sequence number is a single global counter (across every
      // parent, not per-parent) -- all that matters is that it strictly
      // increases with each detach, so listChaptersIncludingArchived can
      // sort a parent's own archived chapters back into chronological
      // (most-recently-detached-first) order for its reverse-replay merge.
      const { nextSequence } = db.prepare('SELECT COALESCE(MAX(detachedChapterSequence), 0) + 1 AS nextSequence FROM notes').get() as { nextSequence: number };
      db.prepare('UPDATE notes SET detachedChapterParentId = ?, detachedChapterPosition = ?, detachedChapterChapterId = ?, detachedChapterSequence = ? WHERE id = ?').run(parentNoteId, removed.position, rememberedId ?? removed.chapterId, nextSequence, chapterNoteId);
    });
    tx();
    return this.listChaptersForNote(parentNoteId);
  }

  /**
   * The other half of detachChapter: reattaches a chapter at its remembered
   * position (with its remembered chapterId, if it had one), shifting
   * every chapter at/after that position back by one to make room (same
   * "insert with shift" shape as pinChapterToFront/pinChapterAfterAutoToc,
   * just at an arbitrary position instead of a hardcoded one). The
   * remembered position is clamped to the parent's *current* chapter count
   * first, in case other chapters were added or removed while this one sat
   * detached -- otherwise a stale position past the current end would
   * leave a gap instead of cleanly appending. Tag-agnostic, same as
   * detachChapter -- the caller decides which protected tag (if any) to
   * clear alongside calling this.
   *
   * Returns null (a no-op) if this note has no recorded detachment, or if
   * its remembered parent no longer exists -- in the latter case the
   * dangling pointer is cleared but the note is left detached (still
   * `chapterOnly`, no `chapters` row); it's genuinely unreachable as a
   * chapter at that point, same as any other orphaned chapter
   * (purgeParentlessChapters cleans those up on the next boot).
   */
  restoreDetachedChapter(chapterNoteId: string): { parentNoteId: string; chapters: ChapterEntry[] } | null {
    const db = this.requireDb();
    const note = db.prepare('SELECT detachedChapterParentId, detachedChapterPosition, detachedChapterChapterId FROM notes WHERE id = ?').get(chapterNoteId) as { detachedChapterParentId: string | null; detachedChapterPosition: number | null; detachedChapterChapterId: string | null } | undefined;
    if (!note?.detachedChapterParentId || note.detachedChapterPosition === null) return null;

    const parentNoteId = note.detachedChapterParentId;
    this.assertNotTimeless(parentNoteId);
    const parentExists = db.prepare('SELECT 1 FROM notes WHERE id = ?').get(parentNoteId);
    if (!parentExists) {
      db.prepare('UPDATE notes SET detachedChapterParentId = NULL, detachedChapterPosition = NULL, detachedChapterChapterId = NULL, detachedChapterSequence = NULL WHERE id = ?').run(chapterNoteId);
      return null;
    }

    const chapters = db.transaction(() => {
      const { maxPosition } = db.prepare('SELECT MAX(position) AS maxPosition FROM chapters WHERE parentNoteId = ?').get(parentNoteId) as { maxPosition: number | null };
      const insertPosition = Math.min(note.detachedChapterPosition!, (maxPosition ?? -1) + 1);

      // Its id may have been given to another chapter while it was away. A
      // provisional one is then the next free one, as at birth; one the
      // reader chose is told apart as any other collision is.
      const remembered = note.detachedChapterChapterId;
      const used = this.listUsedChapterIds(parentNoteId);
      const chapterId = remembered !== null && used.has(remembered)
        ? (isAutoAssignedChapterId(remembered) ? buildNextAutoChapterId(used) : this.resolveUniqueChapterId(parentNoteId, remembered))
        : remembered;

      db.prepare('UPDATE chapters SET position = position + 1 WHERE parentNoteId = ? AND position >= ?').run(parentNoteId, insertPosition);
      db.prepare('INSERT INTO chapters (parentNoteId, position, chapterNoteId, chapterId) VALUES (?, ?, ?, ?)').run(parentNoteId, insertPosition, chapterNoteId, chapterId);
      db.prepare('UPDATE notes SET detachedChapterParentId = NULL, detachedChapterPosition = NULL, detachedChapterChapterId = NULL, detachedChapterSequence = NULL WHERE id = ?').run(chapterNoteId);

      return this.listChaptersForNote(parentNoteId);
    })();

    return { parentNoteId, chapters };
  }

  /**
   * The read-only "virtual merge" that lets an *archived* parent's own
   * chapter bar show every chapter, live or archived-and-detached, without
   * writing anything back to the `chapters` table (see detachChapter's own
   * doc comment for why a detached chapter has no row there at all). Takes
   * the parent's live chapters and splices its own archived-and-detached
   * ones back in, one at a time, at each one's own remembered position --
   * but processed in DESCENDING detachedChapterSequence order (the most
   * recently detached one first). That order matters: undoing a sequence
   * of removals in the exact reverse of the order they happened always
   * reconstructs the original list exactly, since each step's clamped
   * insert exactly reverses that step's own removal against the state that
   * existed at that moment -- unlike sorting by remembered position alone,
   * which only happens to be correct when there's just one archived
   * chapter to restore. Purely a rendering-time concern; nothing here
   * writes anything back, so leaving this view (or archiving/restoring
   * another chapter elsewhere) never has to undo it. Only meaningfully
   * different from listChaptersForNote when the parent itself is archived
   * (a non-archived parent's own archived chapters belong in the Archive
   * tree's fold-out instead, built client-side from NoteSummary fields --
   * see App.tsx -- since that ordering is cosmetic, not a reconstruction).
   */
  listChaptersIncludingArchived(parentNoteId: string): ChapterEntry[] {
    const db = this.requireDb();
    const live = this.listChaptersForNote(parentNoteId).sort((a, b) => a.position - b.position);

    const archivedRows = db.prepare(`
      SELECT n.id AS chapterNoteId, n.detachedChapterPosition AS position, n.detachedChapterChapterId AS chapterId
      FROM notes n
      WHERE n.chapterOnly = 1
        AND n.detachedChapterParentId = ?
        AND n.id IN (
          SELECT nt.noteId FROM note_tags nt
          JOIN tags t ON nt.tagId = t.id
          WHERE t.name = 'archived'
        )
      ORDER BY n.detachedChapterSequence DESC
    `).all(parentNoteId) as Array<{ chapterNoteId: string; position: number; chapterId: string | null }>;

    let merged = live;
    for (const row of archivedRows) {
      const insertAt = Math.min(row.position, merged.length);
      merged = [
        ...merged.slice(0, insertAt),
        { parentNoteId, position: row.position, chapterNoteId: row.chapterNoteId, chapterId: row.chapterId },
        ...merged.slice(insertAt),
      ];
    }

    return merged.map((chapter, index) => ({ ...chapter, position: index }));
  }

  /** Rewrites every chapter's position from an explicit final order -- used for drag-reorder. No UNIQUE(parentNoteId, position) constraint (mirroring reorderNoteTabs) since a straight per-row position rewrite can transiently collide mid-transaction otherwise. */
  reorderChapters(parentNoteId: string, orderedChapterNoteIds: string[]): ChapterEntry[] {
    this.assertNotTimeless(parentNoteId);
    const db = this.requireDb();
    const tx = db.transaction(() => {
      orderedChapterNoteIds.forEach((chapterNoteId, index) => {
        db.prepare('UPDATE chapters SET position = ? WHERE parentNoteId = ? AND chapterNoteId = ?').run(index, parentNoteId, chapterNoteId);
      });
    });
    tx();
    return this.listChaptersForNote(parentNoteId);
  }

  /**
   * Forces `chapterNoteId` to position 0 among `parentNoteId`'s chapters,
   * shifting every other chapter back by one -- used once, right after the
   * auto-TOC chapter is created, to pin it first. Ordinary drag-reorder
   * (useNoteChapters.ts) never moves it again after that: the chapter bar
   * excludes it from the draggable/droppable set entirely, so this method
   * only ever needs to run at creation time, not on every regeneration.
   */
  pinChapterToFront(parentNoteId: string, chapterNoteId: string): ChapterEntry[] {
    const db = this.requireDb();
    const tx = db.transaction(() => {
      db.prepare('UPDATE chapters SET position = position + 1 WHERE parentNoteId = ? AND chapterNoteId != ?').run(parentNoteId, chapterNoteId);
      db.prepare('UPDATE chapters SET position = 0 WHERE parentNoteId = ? AND chapterNoteId = ?').run(parentNoteId, chapterNoteId);
    });
    tx();
    return this.listChaptersForNote(parentNoteId);
  }

  /**
   * Forces `chapterNoteId` to position 1 -- right after the auto-TOC
   * chapter, which is guaranteed to already exist by the time an auto-Open-
   * Items chapter is ever created (Open Items requires at least one real
   * chapter to aggregate across, the exact same precondition regenerateAutoTocChapter
   * already requires, so TOC is always created first). Every other chapter
   * (positions 1+) shifts back by one; the auto-TOC chapter at position 0 is
   * untouched.
   */
  pinChapterAfterAutoToc(parentNoteId: string, chapterNoteId: string): ChapterEntry[] {
    const db = this.requireDb();
    const tx = db.transaction(() => {
      db.prepare('UPDATE chapters SET position = position + 1 WHERE parentNoteId = ? AND chapterNoteId != ? AND position >= 1').run(parentNoteId, chapterNoteId);
      db.prepare('UPDATE chapters SET position = 1 WHERE parentNoteId = ? AND chapterNoteId = ?').run(parentNoteId, chapterNoteId);
    });
    tx();
    return this.listChaptersForNote(parentNoteId);
  }

  /**
   * The stored text of a note whose content lives in the database rather than
   * in a file of its own (a temp/external note).
   *
   * ## The inversion this used to have
   *
   * It read the NEWEST SNAPSHOT first and fell back to the stored content.
   * That made an external note's current text a function of its own history:
   * `note_snapshots` is the timeline, and the timeline was deciding what the
   * document said. It mostly worked only because the save queue writes a
   * snapshot on every save, so the newest row usually happened to match --
   * but it meant that adding any snapshot could change the note's content,
   * and it left "the original" and "the current text" as two competing
   * guesses over one undifferentiated table.
   *
   * History is derived from content, never the reverse. So the stored content
   * (`note_content`, written by upsertNoteContent on every save) is the answer,
   * and snapshots are consulted only as a legacy fallback: a note last written
   * by an older build may have no stored content row yet, and returning null
   * for it would present an existing note as empty.
   */
  readStoredNoteContent(noteId: string): string | null {
    const db = this.requireDb();

    const contentRow = db.prepare('SELECT content FROM note_content WHERE noteId = ?').get(noteId) as { content: string } | undefined;
    if (contentRow?.content !== undefined && contentRow.content !== null) {
      return contentRow.content;
    }

    const snapshotRow = db.prepare(`
      SELECT content
      FROM note_snapshots
      WHERE noteId = ?
      ORDER BY timestamp DESC, id DESC
      LIMIT 1
    `).get(noteId) as { content: string } | undefined;

    return snapshotRow?.content ?? null;
  }

  /**
   * Permanently deletes a note. If it's a parent, every one of its chapters
   * cascade-deletes with it -- chapters have no life outside their parent
   * (see `chapters` table doc) -- regardless of that chapter's own
   * archived/deleted status: a plain attached (live, untagged) chapter is
   * swept via the `chapters` table; a chapter currently DETACHED (tagged
   * 'deleted' or 'archived' via detachChapter, no `chapters` row any more)
   * is swept via its own `detachedChapterParentId`, or it would otherwise
   * be left behind as an orphaned note nothing can ever reach again (no
   * `chapters` row to show it in a chapter bar, no live parent to restore
   * it to). `ON DELETE CASCADE` alone isn't enough for either case: it only
   * removes the `chapters` join row, not the chapter's own `notes` row, and
   * has no bearing on `detachedChapterParentId` at all (a plain column, not
   * a foreign key). One level only -- chapters can't have sub-chapters.
   * Returns the id of every note deleted.
   */
  deleteNote(id: string): string[] {
    this.assertNotTimeless(id);
    const db = this.requireDb();
    const attachedChapterNoteIds = (db.prepare('SELECT chapterNoteId FROM chapters WHERE parentNoteId = ?').all(id) as Array<{ chapterNoteId: string }>)
      .map((row) => row.chapterNoteId);
    const detachedChapterNoteIds = (db.prepare('SELECT id FROM notes WHERE chapterOnly = 1 AND detachedChapterParentId = ?').all(id) as Array<{ id: string }>)
      .map((row) => row.id);
    const chapterNoteIds = [...new Set([...attachedChapterNoteIds, ...detachedChapterNoteIds])];

    return db.transaction(() => (
      [...chapterNoteIds, id].filter((noteId) => {
        this.removeStoredContent(noteId);
        return db.prepare('DELETE FROM notes WHERE id = ?').run(noteId).changes > 0;
      })
    ))();
  }

  getNoteTags(noteId: string): string[] {
    const db = this.requireDb();
    const rows = db.prepare(`
      SELECT t.name
      FROM note_tags nt
      JOIN tags t ON nt.tagId = t.id
      WHERE nt.noteId = ?
      ORDER BY nt.position ASC
    `).all(noteId) as Array<{ name: string }>;

    return rows.map((row) => row.name);
  }

  addTagToNote(noteId: string, rawTagName: string, position: number): string[] {
    const normalizedTag = normalizeTagName(rawTagName);
    if (!normalizedTag) {
      return this.getNoteTags(noteId);
    }

    const current = this.getNoteTags(noteId);
    if (hasExternalTag(current) && normalizedTag !== EXTERNAL_TAG) {
      return current;
    }
    const withoutDup = current.filter((tag) => tag !== normalizedTag);
    const insertionIndex = Math.max(0, Math.min(Math.floor(position), withoutDup.length));
    withoutDup.splice(insertionIndex, 0, normalizedTag);

    let next = withoutDup;
    if (PROTECTED_TAGS.includes(normalizedTag as typeof PROTECTED_TAGS[number])) {
      next = [
        normalizedTag,
        ...withoutDup.filter((tag) => !PROTECTED_TAGS.includes(tag as typeof PROTECTED_TAGS[number])),
      ];
    }

    const finalTags = withProtectedTagsFirst(next);
    this.writeNoteTags(noteId, finalTags);
    return finalTags;
  }

  removeTagFromNote(noteId: string, rawTagName: string): string[] {
    const normalizedTag = normalizeTagName(rawTagName);
    const current = this.getNoteTags(noteId);
    if (hasExternalTag(current) && normalizedTag !== EXTERNAL_TAG) {
      return current;
    }
    const finalTags = withProtectedTagsFirst(current.filter((tag) => tag !== normalizedTag));
    this.writeNoteTags(noteId, finalTags);
    return finalTags;
  }

  reorderNoteTags(noteId: string, requestedTagNames: string[]): string[] {
    const current = this.getNoteTags(noteId);
    if (hasExternalTag(current)) {
      return current;
    }
    const requested = uniqueNormalizedTags(requestedTagNames);

    const merged: string[] = [];
    for (const tag of requested) {
      if (current.includes(tag)) {
        merged.push(tag);
      }
    }
    for (const tag of current) {
      if (!merged.includes(tag)) {
        merged.push(tag);
      }
    }

    const finalTags = withProtectedTagsFirst(merged);
    this.writeNoteTags(noteId, finalTags);
    return finalTags;
  }

  renameTag(input: { fromName: string; toName: string }): { updatedNoteIds: string[] } {
    const db = this.requireDb();
    const fromName = normalizeTagName(input.fromName);
    const toName = normalizeTagName(input.toName);

    if (!fromName || !toName || fromName === toName) {
      return { updatedNoteIds: [] };
    }

    // Neither from nor TO one: archived, deleted and external are states with
    // their own ways in and out, and renaming a tag to one put every note
    // carrying the tag in the trash at once.
    const isProtected = (name: string) => PROTECTED_TAGS.includes(name as typeof PROTECTED_TAGS[number]);
    if (isProtected(fromName) || isProtected(toName)) {
      throw new Error('This tag is protected and cannot be renamed');
    }

    const existingTag = db.prepare('SELECT id FROM tags WHERE name = ?').get(fromName) as { id: number } | undefined;
    if (!existingTag) {
      return { updatedNoteIds: [] };
    }

    const updatedNoteIds = db.prepare('SELECT noteId FROM note_tags WHERE tagId = ?').all(existingTag.id) as Array<{ noteId: string }>;
    const conflict = db.prepare('SELECT id FROM tags WHERE name = ?').get(toName) as { id: number } | undefined;

    const tx = db.transaction(() => {
      if (conflict && conflict.id !== existingTag.id) {
        db.prepare(`
          UPDATE note_tags
          SET tagId = ?
          WHERE tagId = ?
            AND NOT EXISTS (
              SELECT 1
              FROM note_tags nt2
              WHERE nt2.noteId = note_tags.noteId
                AND nt2.tagId = ?
            )
        `).run(conflict.id, existingTag.id, conflict.id);

        db.prepare('DELETE FROM note_tags WHERE tagId = ?').run(existingTag.id);
        db.prepare('DELETE FROM tags WHERE id = ?').run(existingTag.id);
      } else {
        db.prepare('UPDATE tags SET name = ? WHERE id = ?').run(toName, existingTag.id);
      }
    });

    tx();

    return { updatedNoteIds: updatedNoteIds.map((row) => row.noteId) };
  }

  // Per the scroll-sync rewrite's policy, this now persists exactly one
  // mode-agnostic scroll concept -- anchorBlockIndex, the canonical BLOCK
  // (an index into the note's current PreviewMarkdownBlock[] array, see
  // PreviewBlockIndex.ts) -- alongside cursorPos, an unrelated caret-position
  // concern that stays a first-class field. progressPreview/progressEdit/
  // scrollTop/sourceAnchorLine/sourceAnchorText remain as dead columns (see
  // schema init below) rather than being dropped, matching this table's
  // existing precedent for retiring columns without a drop-column migration.
  saveNoteUiState(noteId: string, payload: {
    anchorBlockIndex?: number | null;
    cursorPos?: number | null;
    previewBlockCache?: string | null;
  }): void {
    const db = this.requireDb();
    // A field left out keeps what is stored; a null clears it.
    const columns = (['anchorBlockIndex', 'cursorPos'] as const).filter((column) => payload[column] !== undefined);
    db.transaction(() => {
      if (columns.length > 0) {
        const values = columns.map((column) => payload[column]);
        db.prepare(`
          UPDATE notes SET ${columns.map((column) => `${column} = ?`).join(', ')}
          WHERE id = ? AND (${columns.map((column) => `${column} IS NOT ?`).join(' OR ')})
        `).run(...values, noteId, ...values);
      }
      if (payload.previewBlockCache) this.writeBlockMap(noteId, payload.previewBlockCache);
      else if (payload.previewBlockCache === null) db.prepare('DELETE FROM note_block_maps WHERE noteId = ?').run(noteId);
    })();
  }

  /** Stores a note's block map (see note_block_maps), unless the note is gone. */
  private writeBlockMap(noteId: string, record: string): void {
    this.requireDb().prepare(`
      INSERT INTO note_block_maps (noteId, record) SELECT id, ? FROM notes WHERE id = ?
      ON CONFLICT(noteId) DO UPDATE SET record = excluded.record WHERE record IS NOT excluded.record
    `).run(record, noteId);
  }

  getNoteUiState(noteId: string): {
    anchorBlockIndex: number;
    cursorPos: number | null;
    previewBlockCache: string | null;
  } {
    const db = this.requireDb();

    const row = db.prepare(`
      SELECT n.anchorBlockIndex, n.cursorPos, m.record AS previewBlockCache
      FROM notes n LEFT JOIN note_block_maps m ON m.noteId = n.id
      WHERE n.id = ?
    `).get(noteId) as {
      anchorBlockIndex?: number | null;
      cursorPos?: number | null;
      previewBlockCache?: string | null;
    } | undefined;

    // A note row can sit with these columns at SQL NULL from creation until
    // the first UI-state save fires (see saveNoteUiState) -- if the app
    // closes or the note is switched away from before that, NULL persists
    // indefinitely. A missing scroll anchor means the top of the note, so it
    // reads as 0. A missing CARET is not a position at all and stays null:
    // the restore path (EditRestoreMath's buildEditRestoreSnapshotFromUiState)
    // places a note that has none at its END, and reading null as 0 here
    // made that rule unreachable -- every never-edited note opened with the
    // caret in front of its first character.
    return {
      anchorBlockIndex: row?.anchorBlockIndex ?? 0,
      cursorPos: row?.cursorPos ?? null,
      previewBlockCache: row?.previewBlockCache ?? null,
    };
  }

  // Records a new snapshot. Automatic snapshots accumulate (the editor's
  // timeline thins them, computeSnapshotsToDelete, not this method); the only pruning done here is deduping unchanged content:
  //  - if content is identical to the immediately preceding snapshot, no new
  //    row is written (nothing changed, nothing to record).
  //  - if that preceding snapshot was automatic and this save is manual, the
  //    existing row is promoted to manual in place, rather than leaving a
  //    duplicate automatic snapshot sitting right next to a new manual one
  //    with the same content.
  /** Returns the resulting snapshot's ID -- either newly inserted, or the existing latest one if content is unchanged (see dedup below). */
  saveNoteSnapshot(
    noteId: string,
    content: string,
    isManual = false,
    options?: {
      /** Records what was on disk for an external note. See the column's own comment. */
      isFromDisk?: boolean;
      /** ISO timestamp to record instead of "now" -- for a from-disk snapshot, the FILE's own modified time. */
      timestamp?: string;
    },
  ): number {
    this.assertNotTimeless(noteId);
    const db = this.requireDb();
    const isFromDisk = options?.isFromDisk === true;
    const timestamp = options?.timestamp ?? new Date().toISOString();

    return db.transaction(() => {
      // A from-disk snapshot is never deduplicated or merged into an existing
      // row. It is a record that the file held this content at this time, and
      // two of those are two distinct events even when the bytes match --
      // whereas the dedup below exists to stop the ordinary save cadence from
      // filling the timeline with identical rows. It also carries the file's
      // own mtime, so "the latest row" is not necessarily where it belongs.
      if (!isFromDisk) {
        const latest = db.prepare(`
          SELECT id, isManual, content = ? AS isSame FROM note_snapshots
          WHERE noteId = ? AND isFromDisk = 0
          ORDER BY timestamp DESC, id DESC
          LIMIT 1
        `).get(content, noteId) as { id: number; isManual: number; isSame: number } | undefined;

        if (latest?.isSame) {
          if (isManual && latest.isManual === 0) {
            db.prepare('UPDATE note_snapshots SET isManual = 1, timestamp = ? WHERE id = ?')
              .run(timestamp, latest.id);
          }
          return latest.id;
        }
      }

      const result = db.prepare(`
        INSERT INTO note_snapshots (noteId, content, timestamp, isManual, isFromDisk, contentKey, wordCount)
        VALUES (@noteId, @content, @timestamp, @isManual, @isFromDisk, @contentKey, @wordCount)
      `).run({ noteId, content, timestamp, isManual: isManual ? 1 : 0, isFromDisk: isFromDisk ? 1 : 0, ...snapshotTextFacts(content) });

      return Number(result.lastInsertRowid);
    })();
  }

  /**
   * The snapshot an external note's "has unsaved changes" is judged against:
   * the most recent record of what the FILE held.
   *
   * Identified by its own column, never by scanning for a row that happens not
   * to be manual -- that older heuristic picked a different row as soon as a
   * second automatic snapshot existed, which is how "original" and "newest"
   * came to be two guesses over one undifferentiated pool.
   *
   * The most recently RECORDED, not the one with the latest timestamp: the
   * timestamp is the file's own modified time, which a copy that preserves
   * times (`cp -p`, rsync, an unzip, a sync client) sets into the past. Ordered
   * by it, a newer record of the file sorted below an older one and the
   * baseline stayed stale, so every later look at the file found it changed.
   */
  getLatestFromDiskSnapshot(noteId: string): { id: number; content: string; timestamp: string } | null {
    const db = this.requireDb();
    const row = db.prepare(`
      SELECT id, content, timestamp
      FROM note_snapshots
      WHERE noteId = ? AND isFromDisk = 1
      ORDER BY id DESC
      LIMIT 1
    `).get(noteId) as { id: number; content: string; timestamp: string } | undefined;
    return row ?? null;
  }

  /** A note's timeline, newest first, without the texts (getSnapshotById reads one). */
  listNoteSnapshots(noteId: string): NoteSnapshotEntry[] {
    const db = this.requireDb();
    const read = () => db.prepare(`
      SELECT id, noteId, timestamp, isManual, isFromDisk, contentKey, wordCount
      FROM note_snapshots
      WHERE noteId = ?
      ORDER BY timestamp DESC, id DESC
    `).all(noteId) as Array<Omit<NoteSnapshotEntry, 'isManual' | 'isFromDisk' | 'contentKey'> & { isManual: number; isFromDisk: number; contentKey: string | null }>;

    let rows = read();
    const unread = rows.filter((row) => row.contentKey === null);
    if (unread.length > 0) {
      const readText = db.prepare('SELECT content FROM note_snapshots WHERE id = ?').pluck();
      const update = db.prepare('UPDATE note_snapshots SET contentKey = @contentKey, wordCount = @wordCount WHERE id = @id');
      db.transaction(() => {
        for (const { id } of unread) update.run({ id, ...snapshotTextFacts(readText.get(id) as string) });
      })();
      rows = read();
    }
    return rows.map((row) => ({ ...row, contentKey: row.contentKey ?? '', isManual: Boolean(row.isManual), isFromDisk: Boolean(row.isFromDisk) }));
  }

  deleteNoteSnapshots(snapshotIds: readonly number[]): void {
    const db = this.requireDb();
    const remove = db.prepare('DELETE FROM note_snapshots WHERE id = ?');
    db.transaction(() => {
      for (const id of snapshotIds) remove.run(id);
    })();
  }

  listReviewFlags(noteId: string): ReviewFlagEntry[] {
    const db = this.requireDb();
    const rows = db.prepare(`
      SELECT id, noteId, lineNumber, severity, lineHash
      FROM review_flags
      WHERE noteId = ?
      ORDER BY lineNumber ASC
    `).all(noteId) as ReviewFlagEntry[];
    return rows;
  }

  /** Upserts the flag at `flag.lineNumber` -- one flag per line, click-cycle path. */
  setReviewFlag(noteId: string, flag: ReviewFlagWrite): ReviewFlagEntry[] {
    const db = this.requireDb();
    db.transaction(() => {
      const existing = db.prepare('SELECT id FROM review_flags WHERE noteId = ? AND lineNumber = ?')
        .get(noteId, flag.lineNumber) as { id: number } | undefined;
      if (existing) {
        db.prepare('UPDATE review_flags SET severity = ?, lineHash = ? WHERE id = ?')
          .run(flag.severity, flag.lineHash, existing.id);
      } else {
        db.prepare('INSERT INTO review_flags (noteId, lineNumber, severity, lineHash) VALUES (?, ?, ?, ?)')
          .run(noteId, flag.lineNumber, flag.severity, flag.lineHash);
      }
    })();
    return this.listReviewFlags(noteId);
  }

  /** Deletes the flag at `lineNumber`, if any -- the deliberate right-click-to-resolve path. */
  clearReviewFlag(noteId: string, lineNumber: number): ReviewFlagEntry[] {
    const db = this.requireDb();
    db.prepare('DELETE FROM review_flags WHERE noteId = ? AND lineNumber = ?').run(noteId, lineNumber);
    return this.listReviewFlags(noteId);
  }

  /**
   * Applies exact post-edit line-number/hash corrections (computed via CM6
   * ChangeSet.mapPos in the renderer) keyed by each flag's row id. Any
   * existing flag for this note whose id is absent from `remaps` is deleted
   * -- the caller already resolved a remap collision (two flags landing on
   * the same line) by dropping the less severe one before calling this.
   */
  syncReviewFlags(noteId: string, remaps: ReviewFlagRemap[]): ReviewFlagEntry[] {
    const db = this.requireDb();
    db.transaction(() => {
      const keepIds = new Set(remaps.map((remap) => remap.id));
      const existingIds = (db.prepare('SELECT id FROM review_flags WHERE noteId = ?').all(noteId) as Array<{ id: number }>)
        .map((row) => row.id);
      for (const id of existingIds) {
        if (!keepIds.has(id)) {
          db.prepare('DELETE FROM review_flags WHERE id = ?').run(id);
        }
      }
      const update = db.prepare('UPDATE review_flags SET lineNumber = ?, lineHash = ? WHERE id = ? AND noteId = ?');
      for (const remap of remaps) {
        update.run(remap.lineNumber, remap.lineHash, remap.id, noteId);
      }
    })();
    return this.listReviewFlags(noteId);
  }

  // Per-snapshot counterpart to saveNoteUiState/getNoteUiState -- a Timeline
  // snapshot tracks its own canonical BLOCK independently once loaded,
  // written when it's navigated away from (see useNoteSnapshotTimeline.ts's
  // handleNavigateSnapshot) rather than sharing the live note's position.
  saveSnapshotAnchor(snapshotId: number, anchorBlockIndex: number | null): void {
    const db = this.requireDb();
    db.prepare('UPDATE note_snapshots SET anchorBlockIndex = ? WHERE id = ?').run(anchorBlockIndex, snapshotId);
  }

  getSnapshotAnchor(snapshotId: number): number {
    const db = this.requireDb();
    const row = db.prepare('SELECT anchorBlockIndex FROM note_snapshots WHERE id = ?').get(snapshotId) as { anchorBlockIndex?: number | null } | undefined;
    return row?.anchorBlockIndex ?? 0;
  }

  getSnapshotById(snapshotId: number): {
    id: number;
    noteId: string;
    content: string;
    timestamp: string;
    isManual: boolean;
  } | undefined {
    const db = this.requireDb();
    const row = db.prepare(`
      SELECT id, noteId, content, timestamp, isManual
      FROM note_snapshots
      WHERE id = ?
    `).get(snapshotId) as {
      id: number;
      noteId: string;
      content: string;
      timestamp: string;
      isManual: number;
    } | undefined;

    if (!row) return undefined;

    return {
      id: row.id,
      noteId: row.noteId,
      content: row.content,
      timestamp: row.timestamp,
      isManual: Boolean(row.isManual),
    };
  }


  updateTempNoteState(noteId: string, hasUnsavedChanges: boolean, syncMode: boolean): void {
    const db = this.requireDb();
    db.prepare(`
      UPDATE notes
      SET hasUnsavedChanges = ?, syncMode = ?, updatedAt = ?
      WHERE id = ? AND isTemp = 1
    `).run(hasUnsavedChanges ? 1 : 0, syncMode ? 1 : 0, new Date().toISOString(), noteId);
  }

  convertTempNoteToRegular(noteId: string): void {
    const db = this.requireDb();
    db.prepare(`
      UPDATE notes
      SET
        isTemp = 0,
        externalPath = NULL,
        hasUnsavedChanges = 0,
        syncMode = 0,
        originalEncoding = NULL,
        updatedAt = ?
      WHERE id = ? AND isTemp = 1
    `).run(new Date().toISOString(), noteId);

    const tempTagId = this.findTagIdByName(EXTERNAL_TAG);
    if (tempTagId !== null) {
      const dbRows = db.prepare('SELECT tagId FROM note_tags WHERE noteId = ? ORDER BY position ASC').all(noteId) as Array<{ tagId: number }>;
      const filtered = dbRows.map((row) => row.tagId).filter((tagId) => tagId !== tempTagId);
      this.writeTagRelations(noteId, filtered);
    }
  }

  markExternalNoteSynced(noteId: string): void {
    const db = this.requireDb();
    db.prepare(`
      UPDATE notes
      SET hasUnsavedChanges = 0, syncMode = 1, updatedAt = ?
      WHERE id = ? AND isTemp = 1
    `).run(new Date().toISOString(), noteId);
  }

  /** The file behind an external note, or null for any other note. */
  getExternalPathOfNote(noteId: string): string | null {
    const row = this.requireDb().prepare('SELECT externalPath FROM notes WHERE id = ? AND isTemp = 1')
      .get(noteId) as { externalPath: string | null } | undefined;
    return row?.externalPath ?? null;
  }

  getTempNoteIdByExternalPath(externalPath: string): string | null {
    const db = this.requireDb();
    const row = db.prepare(`
      SELECT id
      FROM notes
      WHERE isTemp = 1 AND externalPath = ?
      ORDER BY updatedAt DESC
      LIMIT 1
    `).get(externalPath) as { id: string } | undefined;

    return row?.id ?? null;
  }

  getTextureCache(request: TextureCacheRequest): TextureCacheHit | null {
    const db = this.requireDb();
    const normalized = normalizeTextureCacheRequest(request);

    const row = db.prepare(`
      SELECT rowid, data, mimeType, createdAt
      FROM texture_pattern_cache
      WHERE surface = ?
        AND width = ?
        AND height = ?
        AND seed = ?
        AND textureStrength = ?
        AND granularity = ?
        AND vSteps = ?
        AND algorithmVersion = ?
      LIMIT 1
    `).get(
      normalized.surface,
      normalized.width,
      normalized.height,
      normalized.seed,
      normalized.textureStrength,
      normalized.granularity,
      normalized.vSteps,
      normalized.algorithmVersion,
    ) as { rowid: number; data: Buffer; mimeType: string; createdAt: number } | undefined;

    if (!row) {
      return null;
    }

    // To the hour: a read that writes is a flush to disk, and the textures in
    // use must still outlive the ones a drag of a slider leaves behind.
    const now = Date.now();
    if (now - row.createdAt > HOUR_MS) db.prepare('UPDATE texture_pattern_cache SET createdAt = ? WHERE rowid = ?').run(now, row.rowid);

    return {
      data: new Uint8Array(row.data),
      mimeType: row.mimeType,
    };
  }

  saveTextureCache(request: TextureCacheRequest, payload: TextureCacheHit): void {
    const db = this.requireDb();
    const normalized = normalizeTextureCacheRequest(request);

    this.transact(() => {
      db.prepare(`
        INSERT OR REPLACE INTO texture_pattern_cache (
          surface,
          width,
          height,
          seed,
          textureStrength,
          granularity,
          vSteps,
          algorithmVersion,
          data,
          mimeType,
          createdAt
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        normalized.surface,
        normalized.width,
        normalized.height,
        normalized.seed,
        normalized.textureStrength,
        normalized.granularity,
        normalized.vSteps,
        normalized.algorithmVersion,
        Buffer.from(payload.data),
        payload.mimeType || 'image/webp',
        Date.now(),
      );
      this.purgeTextureCache();
    });
  }

  /** `createdAt` is when a texture was last used, to the hour. */
  private purgeTextureCache(): void {
    const db = this.requireDb();
    db.prepare('DELETE FROM texture_pattern_cache WHERE createdAt < ?').run(Date.now() - TEXTURE_CACHE_MAX_AGE_MS);
    db.prepare(`
      DELETE FROM texture_pattern_cache
      WHERE rowid NOT IN (SELECT rowid FROM texture_pattern_cache ORDER BY createdAt DESC LIMIT ?)
    `).run(TEXTURE_CACHE_MAX_ENTRIES);
  }

  // -------------------------------------------------------------------------
  // UI Loadouts — see packages/look/loadouts.ts for the id/mode/kind scheme.
  // -------------------------------------------------------------------------

  private ensureLoadoutsSeeded(): void {
    const db = this.requireDb();
    const countRow = db.prepare('SELECT COUNT(*) as n FROM ui_loadout_entries').get() as { n: number };
    if (countRow.n > 0) {
      this.refreshHardcodedLoadoutRows();
      this.normalizeStoredLoadoutRows();
      return;
    }

    const timestamp = Date.now();
    const insertStmt = db.prepare(`
      INSERT OR IGNORE INTO ui_loadout_entries (id, isActive, signature, payloadJson, updatedAt)
      VALUES (?, ?, ?, ?, ?)
    `);

    const tx = db.transaction(() => {
      const seedRow = (id: number, payload: UiLayoutLoadout, isActive: boolean) => {
        const normalized = normalizeUiLayoutLoadout(payload) ?? DEFAULT_UI_LAYOUT_LOADOUT;
        insertStmt.run(id, isActive ? 1 : 0, stableStringify(normalized), JSON.stringify(normalized), timestamp);
      };

      LIGHT_FACTORY_PRESETS.forEach((preset, index) => seedRow(index + 1, preset, index === 0));
      DARK_FACTORY_PRESETS.forEach((preset, index) => seedRow(-(index + 1), preset, index === 0));
    });

    tx();
    this.normalizeStoredLoadoutRows();
  }

  private refreshHardcodedLoadoutRows(): void {
    const db = this.requireDb();
    const rows = db.prepare(`
      SELECT id, signature, payloadJson, edited
      FROM ui_loadout_entries
      WHERE ABS(id) <= ?
    `).all(LOADOUT_FACTORY_PRESET_COUNT) as Array<{ id: number; signature: string; payloadJson: string; edited: number }>;

    const existing = new Map<number, { signature: string; payloadJson: string; edited: number }>();
    for (const row of rows) {
      existing.set(row.id, { signature: row.signature, payloadJson: row.payloadJson, edited: row.edited });
    }

    const updateStmt = db.prepare(`
      UPDATE ui_loadout_entries
      SET signature = ?, payloadJson = ?, updatedAt = ?
      WHERE id = ?
    `);
    const insertStmt = db.prepare(`
      INSERT OR IGNORE INTO ui_loadout_entries (id, isActive, signature, payloadJson, updatedAt)
      VALUES (?, ?, ?, ?, ?)
    `);

    const timestamp = Date.now();
    const seedRows: Array<{ id: number; payload: UiLayoutLoadout }> = [];

    LIGHT_FACTORY_PRESETS.forEach((preset, index) => seedRows.push({ id: index + 1, payload: preset }));
    DARK_FACTORY_PRESETS.forEach((preset, index) => seedRows.push({ id: -(index + 1), payload: preset }));

    const upsert = db.transaction(() => {
      for (const { id, payload } of seedRows) {
        const normalized = normalizeUiLayoutLoadout(payload) ?? DEFAULT_UI_LAYOUT_LOADOUT;
        const signature = stableStringify(normalized);
        const payloadJson = JSON.stringify(normalized);

        const row = existing.get(id);
        if (row) {
          // An edited factory layout is the reader's until restored.
          if (row.edited !== 1 && (row.signature !== signature || row.payloadJson !== payloadJson)) {
            updateStmt.run(signature, payloadJson, timestamp, id);
          }
          continue;
        }

        insertStmt.run(id, 0, signature, payloadJson, timestamp);
      }
    });

    upsert();
    this.ensureOneActiveLoadout();
  }

  /** The first free custom id of a mode, or null when the list is full. */
  private nextCustomLoadoutId(sign: 1 | -1): number | null {
    const used = new Set((this.requireDb().prepare(`
      SELECT id FROM ui_loadout_entries WHERE id * ? > 0 AND ABS(id) >= ?
    `).all(sign, LOADOUT_FIRST_CUSTOM_ID_ABS) as { id: number }[]).map((row) => Math.abs(row.id)));
    if (used.size >= LOADOUT_MAX_CUSTOM_SLOTS) return null;
    let abs = LOADOUT_FIRST_CUSTOM_ID_ABS;
    while (used.has(abs)) abs += 1;
    return abs * sign;
  }

  /** Every layout name of a mode, as shown. */
  private loadoutNames(sign: 1 | -1, exceptId?: number): string[] {
    return this.buildListResult().entries
      .filter((entry) => entry.id * sign > 0 && entry.id !== exceptId)
      .map((entry) => entry.name);
  }

  /** The first free "Layout A", "Layout B", ... of a mode. */
  private defaultLoadoutName(sign: 1 | -1): string {
    return firstFreePresetName('Layout', this.loadoutNames(sign));
  }

  /**
   * Exactly one row of each mode is active, whatever the database held: with
   * none, no layout would be shown as chosen and no edit would be kept.
   *
   * Rows +/-6 and +/-7 are older versions' "default custom" layout and unsaved
   * changes, which the list has no place for. An active one becomes a layout
   * of the reader's own, so the screen does not change.
   */
  private ensureOneActiveLoadout(): void {
    const db = this.requireDb();
    const outside = `ABS(id) > ${LOADOUT_FACTORY_PRESET_COUNT} AND ABS(id) < ${LOADOUT_FIRST_CUSTOM_ID_ABS}`;
    db.transaction(() => {
      const shown = db.prepare(`SELECT id, signature, payloadJson FROM ui_loadout_entries WHERE isActive = 1 AND ${outside}`)
        .all() as Array<{ id: number; signature: string; payloadJson: string }>;
      for (const row of shown) {
        const sign = modeSign(idMode(row.id));
        const id = this.nextCustomLoadoutId(sign);
        if (id !== null) {
          db.prepare(`INSERT INTO ui_loadout_entries (id, isActive, signature, payloadJson, updatedAt, name) VALUES (?, 1, ?, ?, ?, ?)`)
            .run(id, row.signature, row.payloadJson, Date.now(), this.defaultLoadoutName(sign));
        }
      }
      db.prepare(`DELETE FROM ui_loadout_entries WHERE ${outside}`).run();
      for (const sign of [1, -1]) {
        db.prepare(`
          UPDATE ui_loadout_entries SET isActive = 1
          WHERE id = ? AND NOT EXISTS (SELECT 1 FROM ui_loadout_entries WHERE isActive = 1 AND id * ? > 0)
        `).run(sign, sign);
      }
    })();
  }

  private normalizeStoredLoadoutRows(): void {
    const db = this.requireDb();
    const rows = db.prepare(`
      SELECT id, signature, payloadJson
      FROM ui_loadout_entries
    `).all() as Array<{ id: number; signature: string; payloadJson: string }>;

    if (rows.length === 0) return;

    const updateStmt = db.prepare(`
      UPDATE ui_loadout_entries
      SET signature = ?, payloadJson = ?
      WHERE id = ?
    `);

    const tx = db.transaction(() => {
      for (const row of rows) {
        let normalized: UiLayoutLoadout;
        try {
          normalized = normalizeUiLayoutLoadout(JSON.parse(row.payloadJson)) ?? DEFAULT_UI_LAYOUT_LOADOUT;
        } catch {
          normalized = DEFAULT_UI_LAYOUT_LOADOUT;
        }

        const nextSignature = stableStringify(normalized);
        const nextPayloadJson = JSON.stringify(normalized);
        if (row.signature === nextSignature && row.payloadJson === nextPayloadJson) {
          continue;
        }

        updateStmt.run(nextSignature, nextPayloadJson, row.id);
      }
    });

    tx();
  }

  /**
   * The visualizer each mode's active layout was saved with while the
   * visualizer was part of a layout (before 2026-11-07), read raw from its
   * row when the database opened, before seeding rewrote the rows without
   * it; undefined where it had none. Read once, by
   * `visualizerTuningMigration.ts`, to make it the global visualizer.
   */
  private legacyVisualizerByMode: Record<UiLoadoutMode, unknown> = { light: undefined, dark: undefined };

  readActiveLegacyVisualizer(mode: UiLoadoutMode): unknown {
    return this.legacyVisualizerByMode[mode];
  }

  private readActiveLegacyVisualizers(): Record<UiLoadoutMode, unknown> {
    const rows = this.requireDb().prepare(`
      SELECT id, payloadJson FROM ui_loadout_entries WHERE isActive = 1
    `).all() as Array<{ id: number; payloadJson: string }>;
    const of = (sign: number): unknown => {
      const row = rows.find((candidate) => candidate.id * sign > 0);
      if (!row) return undefined;
      try {
        return (JSON.parse(row.payloadJson) as { visualizer?: unknown }).visualizer;
      } catch {
        return undefined;
      }
    };
    return { light: of(1), dark: of(-1) };
  }

  private readLoadoutRow(id: number): UiLoadoutEntry | null {
    const db = this.requireDb();
    const row = db.prepare(`
      SELECT ${LOADOUT_ROW_COLUMNS}
      FROM ui_loadout_entries WHERE id = ?
    `).get(id) as UiLoadoutEntryRow | undefined;
    if (!row) return null;
    return this.rowToEntry(row);
  }

  private rowToEntry(row: UiLoadoutEntryRow): UiLoadoutEntry {
    let payload: UiLayoutLoadout;
    try {
      payload = normalizeUiLayoutLoadout(JSON.parse(row.payloadJson)) ?? DEFAULT_UI_LAYOUT_LOADOUT;
    } catch {
      payload = DEFAULT_UI_LAYOUT_LOADOUT;
    }
    return {
      id: row.id,
      isActive: row.isActive === 1,
      signature: stableStringify(payload),
      payload,
      updatedAt: row.updatedAt,
      name: row.name ?? factoryLayoutName(row.id),
      icon: row.name === null && row.icon === null && idKind(row.id) === 'factory' ? factoryLayoutIcon(row.id) : row.icon,
      edited: idKind(row.id) === 'factory' && row.edited === 1,
    };
  }

  private buildListResult(): UiLoadoutListResult {
    const db = this.requireDb();
    const rows = db.prepare(`
      SELECT ${LOADOUT_ROW_COLUMNS}
      FROM ui_loadout_entries
      ORDER BY id ASC
    `).all() as UiLoadoutEntryRow[];

    return {
      entries: rows.map((row) => this.rowToEntry(row)),
    };
  }

  listUiLoadouts(): UiLoadoutListResult {
    this.ensureLoadoutsSeeded();
    return this.buildListResult();
  }

  setActiveUiLoadout(id: unknown): UiLoadoutListResult {
    this.ensureLoadoutsSeeded();
    const db = this.requireDb();
    const targetId = typeof id === 'number' && Number.isInteger(id) ? id : null;
    if (targetId === null || !this.readLoadoutRow(targetId)) return this.buildListResult();
    const sign = modeSign(idMode(targetId));
    const tx = db.transaction(() => {
      db.prepare(`UPDATE ui_loadout_entries SET isActive = 0 WHERE id * ? > 0`).run(sign);
      db.prepare(`UPDATE ui_loadout_entries SET isActive = 1, updatedAt = ? WHERE id = ?`).run(Date.now(), targetId);
    });
    tx();
    return this.buildListResult();
  }

  /** The active row of a mode (one always is; the first factory row otherwise). */
  private activeLoadoutId(sign: 1 | -1): number {
    const row = this.requireDb().prepare(`SELECT id FROM ui_loadout_entries WHERE isActive = 1 AND id * ? > 0 LIMIT 1`)
      .get(sign) as { id: number } | undefined;
    return row?.id ?? sign;
  }

  /** Marks a row changed by the reader: a factory row keeps its name and icon from now on. */
  private markLoadoutEdited(id: number): void {
    if (idKind(id) !== 'factory') return;
    const entry = this.readLoadoutRow(id);
    if (!entry || entry.edited) return;
    this.requireDb().prepare(`UPDATE ui_loadout_entries SET edited = 1, name = ?, icon = ? WHERE id = ?`)
      .run(entry.name, entry.icon, id);
  }

  editUiLoadout(id: unknown, loadout: unknown): UiLoadoutListResult {
    this.ensureLoadoutsSeeded();
    const normalized = normalizeUiLayoutLoadout(loadout);
    const row = typeof id === 'number' ? this.readLoadoutRow(id) : null;
    const signature = stableStringify(normalized);
    if (!normalized || !row || row.signature === signature) return this.buildListResult();
    const db = this.requireDb();
    const tx = db.transaction(() => {
      this.markLoadoutEdited(row.id);
      db.prepare(`UPDATE ui_loadout_entries SET signature = ?, payloadJson = ?, updatedAt = ? WHERE id = ?`)
        .run(signature, JSON.stringify(normalized), Date.now(), row.id);
    });
    tx();
    return this.buildListResult();
  }

  createUiLoadout(mode: unknown): UiLoadoutListResult {
    this.ensureLoadoutsSeeded();
    const sign = modeSign(mode === 'dark' ? 'dark' : 'light');
    const db = this.requireDb();
    const tx = db.transaction(() => {
      const id = this.nextCustomLoadoutId(sign);
      const active = this.readLoadoutRow(this.activeLoadoutId(sign));
      if (id === null || !active) return;
      const name = this.defaultLoadoutName(sign);
      db.prepare(`UPDATE ui_loadout_entries SET isActive = 0 WHERE id * ? > 0`).run(sign);
      db.prepare(`
        INSERT INTO ui_loadout_entries (id, isActive, signature, payloadJson, updatedAt, name)
        VALUES (?, 1, ?, ?, ?, ?)
      `).run(id, active.signature, JSON.stringify(active.payload), Date.now(), name);
    });
    tx();
    return this.buildListResult();
  }

  deleteCustomUiLoadout(id: unknown): UiLoadoutListResult {
    this.ensureLoadoutsSeeded();
    const db = this.requireDb();
    const targetId = typeof id === 'number' && Number.isInteger(id) ? id : null;
    if (targetId === null || idKind(targetId) !== 'custom') return this.buildListResult();
    const existing = this.readLoadoutRow(targetId);
    if (!existing) return this.buildListResult();
    const sign = modeSign(idMode(targetId));
    const targetAbs = Math.abs(targetId);

    const tx = db.transaction(() => {
      db.prepare(`DELETE FROM ui_loadout_entries WHERE id = ?`).run(targetId);
      // Deleting the active layout activates the mode's default (Light or Dark).
      if (existing.isActive) {
        db.prepare(`UPDATE ui_loadout_entries SET isActive = 1 WHERE id = ?`).run(sign);
      }
      // Close the gap: every remaining custom slot with a higher number in
      // this mode shifts down by one so the numbering stays contiguous.
      const shiftRows = (db.prepare(`
        SELECT id FROM ui_loadout_entries
        WHERE id * ? > 0 AND ABS(id) > ? AND ABS(id) >= ?
        ORDER BY ABS(id) ASC
      `).all(sign, targetAbs, LOADOUT_FIRST_CUSTOM_ID_ABS) as { id: number }[]);
      for (const row of shiftRows) {
        db.prepare(`UPDATE ui_loadout_entries SET id = ? WHERE id = ?`).run(row.id - sign, row.id);
      }
    });
    tx();
    return this.buildListResult();
  }

  restoreFactoryUiLoadout(id: unknown): UiLoadoutListResult {
    this.ensureLoadoutsSeeded();
    const targetId = typeof id === 'number' && Number.isInteger(id) ? id : null;
    if (targetId === null || idKind(targetId) !== 'factory') return this.buildListResult();
    const shipped = (targetId > 0 ? LIGHT_FACTORY_PRESETS : DARK_FACTORY_PRESETS)[Math.abs(targetId) - 1];
    if (!shipped) return this.buildListResult();
    const normalized = normalizeUiLayoutLoadout(shipped) ?? DEFAULT_UI_LAYOUT_LOADOUT;
    this.requireDb().prepare(`
      UPDATE ui_loadout_entries SET signature = ?, payloadJson = ?, updatedAt = ?, name = NULL, icon = NULL, edited = 0 WHERE id = ?
    `).run(stableStringify(normalized), JSON.stringify(normalized), Date.now(), targetId);
    return this.buildListResult();
  }

  renameUiLoadout(id: unknown, name: unknown): UiLoadoutListResult {
    this.ensureLoadoutsSeeded();
    const targetId = typeof id === 'number' && Number.isInteger(id) ? id : null;
    const next = typeof name === 'string' ? name.trim().slice(0, PRESET_NAME_MAX_LENGTH) : '';
    const entry = targetId === null ? null : this.readLoadoutRow(targetId);
    if (!entry || !next || next === entry.name) return this.buildListResult();
    const sign = modeSign(idMode(entry.id));
    if (this.loadoutNames(sign, entry.id).some((taken) => taken.toLowerCase() === next.toLowerCase())) return this.buildListResult();
    const db = this.requireDb();
    const tx = db.transaction(() => {
      this.markLoadoutEdited(entry.id);
      db.prepare(`UPDATE ui_loadout_entries SET name = ? WHERE id = ?`).run(next, entry.id);
    });
    tx();
    return this.buildListResult();
  }

  setUiLoadoutIcon(id: unknown, icon: unknown): UiLoadoutListResult {
    this.ensureLoadoutsSeeded();
    const targetId = typeof id === 'number' && Number.isInteger(id) ? id : null;
    const next = icon === null ? null : typeof icon === 'string' && PRESET_ICON_PATTERN.test(icon) ? icon : undefined;
    const entry = targetId === null ? null : this.readLoadoutRow(targetId);
    if (!entry || next === undefined || next === entry.icon) return this.buildListResult();
    const db = this.requireDb();
    const tx = db.transaction(() => {
      this.markLoadoutEdited(entry.id);
      db.prepare(`UPDATE ui_loadout_entries SET icon = ? WHERE id = ?`).run(next, entry.id);
    });
    tx();
    return this.buildListResult();
  }

  /**
   * Build the string content of a .tdl file containing all user custom and
   * saved loadouts (abs id >= 8), expressed as NEUTRAL_BASE diffs.
   */
  buildTdlContent(): string {
    this.ensureLoadoutsSeeded();
    const db = this.requireDb();

    const rows = db.prepare(`
      SELECT id, payloadJson FROM ui_loadout_entries
      WHERE ABS(id) >= ? ORDER BY id ASC
    `).all(LOADOUT_FIRST_CUSTOM_ID_ABS) as Array<{ id: number; payloadJson: string }>;

    const lines: string[] = [
      '// Thockdown Layout file',
      '// Generated by Thockdown Notes',
      '//',
      '// Each line: <id>: { ...NEUTRAL_BASE, <overrides> },',
      '// Positive IDs = light mode, negative IDs = dark mode',
      '',
    ];

    for (const row of rows) {
      let payload: Record<string, unknown>;
      try {
        payload = JSON.parse(row.payloadJson) as Record<string, unknown>;
      } catch {
        continue;
      }
      lines.push(formatPresetLine(row.id, 'NEUTRAL_BASE', buildNeutralBaseDiff(payload)));
    }

    return lines.join('\n');
  }

  buildTdlContentForEntry(id: number): string {
    this.ensureLoadoutsSeeded();
    const db = this.requireDb();

    const row = db.prepare(`
      SELECT id, payloadJson FROM ui_loadout_entries
      WHERE id = ? AND ABS(id) >= ?
      LIMIT 1
    `).get(id, LOADOUT_FIRST_CUSTOM_ID_ABS) as { id: number; payloadJson: string } | undefined;

    if (!row) {
      throw new Error(`Loadout entry ${id} cannot be exported because it does not exist or is not a saved custom slot.`);
    }

    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(row.payloadJson) as Record<string, unknown>;
    } catch {
      throw new Error(`Failed to parse payload for loadout entry ${id}.`);
    }

    const lines: string[] = [
      '// Thockdown Layout file',
      '// Generated by Thockdown Notes',
      '//',
      '// Each line: <id>: { ...NEUTRAL_BASE, <overrides> },',
      '// Positive IDs = light mode, negative IDs = dark mode',
      '',
    ];

    lines.push(formatPresetLine(row.id, 'NEUTRAL_BASE', buildNeutralBaseDiff(payload)));

    return lines.join('\n');
  }

  /**
   * Parse a .tdl file and insert any entries that don't already exist
   * (by signature) into the database as new custom slots.
   * Returns the updated list result.
   */
  importTdlLoadouts(fileContent: string): UiLoadoutListResult {
    this.ensureLoadoutsSeeded();
    const db = this.requireDb();

    const parsed = parsePresetLines(fileContent, 'NEUTRAL_BASE');
    if (parsed.length === 0) return this.buildListResult();

    const timestamp = Date.now();

    const tx = db.transaction(() => {
      for (const { id: originalId, overrides } of parsed) {
        const mode: UiLoadoutMode = originalId > 0 ? 'light' : 'dark';
        const sign = modeSign(mode);

        // The line holds only what differs from the base, nested objects included.
        const fullPayload = applyObjectDiff(NEUTRAL_LOADOUT, overrides);
        const normalized = normalizeUiLayoutLoadout(fullPayload);
        if (!normalized) continue;

        const signature = stableStringify(normalized);

        // Skip if this exact signature already exists for this mode
        const existing = db.prepare(`
          SELECT id FROM ui_loadout_entries WHERE signature = ? AND id * ? > 0 LIMIT 1
        `).get(signature, sign) as { id: number } | undefined;
        if (existing) continue;

        // Find the next free custom slot ID for this mode
        const usedAbs = (db.prepare(`
          SELECT id FROM ui_loadout_entries WHERE id * ? > 0 AND ABS(id) >= ?
        `).all(sign, LOADOUT_FIRST_CUSTOM_ID_ABS) as { id: number }[]).map((r) => Math.abs(r.id));

        let nextAbs = LOADOUT_FIRST_CUSTOM_ID_ABS;
        while (usedAbs.includes(nextAbs)) nextAbs++;
        usedAbs.push(nextAbs); // prevent duplicate alloc within the same transaction

        const newId = nextAbs * sign;

        db.prepare(`
          INSERT INTO ui_loadout_entries (id, isActive, signature, payloadJson, updatedAt, name)
          VALUES (?, 0, ?, ?, ?, ?)
        `).run(newId, signature, JSON.stringify(normalized), timestamp, this.defaultLoadoutName(sign));
      }
    });

    tx();
    return this.buildListResult();
  }

  // ---------------------------------------------------------------------------
  // Music player
  // ---------------------------------------------------------------------------

  /**
   * A song row as the renderer sees it. Never reads a file: tags are read on
   * import, off the main process (`musicIndexing.ts`), and a row written
   * before that existed is filled in the same way at start-up
   * (`songsWithUnreadTags` / `storeReadTags`), so listing or filtering the
   * pool costs no disk access on the main thread.
   */
  private rowToSongEntry(row: Record<string, unknown>): MusicSongEntry {
    const storedSetIds = row['setIds'];
    return {
      ...this.rowToListedSong(row),
      setIds:       typeof storedSetIds === 'string'
        ? storedSetIds.split(',').map(Number).filter(isPlaylistSlot)
        : [],
    };
  }

  private rowToListedSong(row: Record<string, unknown>): ListedSong {
    return {
      id:           row['id'] as number,
      filePath:     row['filePath'] as string,
      due:          row['due'] as number,
      likes:        row['likes'] as number,
      title:        row['title'] as string,
      artist:       row['artist'] as string,
      album:        (row['album'] as string | undefined) ?? '',
      durationSec:  row['durationSec'] as number,
      ...songTagsOf(row['customTags']),
      ...fileTagsOf(row['embeddedTags']),
    };
  }

  private musicSongSelectColumns(): string {
    return `music_songs.*,
      COALESCE((
        SELECT GROUP_CONCAT(setId)
        FROM (SELECT setId FROM music_set_songs WHERE songId = music_songs.id ORDER BY setId)
      ), '') AS setIds`;
  }

  /** Paths of the songs whose file facts are older than this build reads (`MUSIC_FILE_FACTS_VERSION`). */
  songsWithUnreadTags(): string[] {
    return (this.requireDb().prepare('SELECT filePath FROM music_songs WHERE tagsRead < ?').all(MUSIC_FILE_FACTS_VERSION) as Array<{ filePath: string }>)
      .map(({ filePath }) => filePath);
  }

  /**
   * Stores tags read off the main process (`musicIndexing.ts`) for songs
   * already in the library. A file that could not be read is left as it was:
   * the song keeps the tags it has and is read again on the next start.
   */
  storeReadTags(files: IndexedMusicFile[]): void {
    const db = this.requireDb();
    const update = db.prepare('UPDATE music_songs SET title = ?, artist = ?, album = ?, durationSec = ?, embeddedTags = ?, tagsRead = ? WHERE filePath = ?');
    db.transaction(() => {
      for (const file of files) {
        if (!file.unread) update.run(file.title, file.artist, file.album, file.durationSec, storedFileTags(file.embeddedTags), MUSIC_FILE_FACTS_VERSION, file.filePath);
      }
    })();
  }

  /** Every song's Thockdown Tags, for each song that has any (`AudioPlayerApi.getSongTags`). */
  getMusicSongTags(): Array<[number, string[]]> {
    const rows = this.requireDb().prepare("SELECT id, customTags FROM music_songs WHERE customTags != '[]'").all() as Array<{ id: number; customTags: string }>;
    return rows.flatMap(({ id, customTags }) => {
      const tags = songTagsOf(customTags).customTags;
      return tags ? [[id, tags] as [number, string[]]] : [];
    });
  }

  /** Gives a song exactly `tags`, cleaned (`sanitizeTags`). */
  setMusicSongTags(id: number, tags: unknown): Array<[number, string[]]> {
    this.requireDb().prepare('UPDATE music_songs SET customTags = ? WHERE id = ?').run(JSON.stringify(sanitizeTags(tags)), id);
    return this.getMusicSongTags();
  }

  getMusicSets(): MusicSet[] {
    const rows = this.requireDb().prepare(
      'SELECT id, name, icon FROM music_sets ORDER BY position ASC, id ASC'
    ).all() as Array<{ id: number; name: string; icon: string | null }>;
    return rows.map(({ id, name, icon }) => ({ slot: id, name, icon: icon || null }));
  }

  /** A malformed name is refused rather than stored; null restores the default. */
  setMusicSetIcon(slot: PlaylistSlot, icon: string | null): MusicSet[] {
    if (icon !== null && !MUSIC_SET_ICON_PATTERN.test(icon)) return this.getMusicSets();
    this.requireDb().prepare('UPDATE music_sets SET icon = ? WHERE id = ?').run(icon, slot);
    return this.getMusicSets();
  }

  createMusicSet(): MusicSet[] {
    const db = this.requireDb();
    // Past the highest position, not the count: a deleted set leaves a gap, and the count would then tie with the last set.
    db.prepare('INSERT INTO music_sets (name, position) SELECT ?, COALESCE(MAX(position), -1) + 1 FROM music_sets').run(defaultMusicSetName(this.getMusicSets()));
    return this.getMusicSets();
  }

  renameMusicSet(slot: PlaylistSlot, name: string): MusicSet[] {
    const nextName = sanitizeForeignText(name).trim().slice(0, 64);
    if (!nextName) return this.getMusicSets();
    const db = this.requireDb();
    const conflict = db.prepare('SELECT 1 FROM music_sets WHERE name = ? AND id != ?').get(nextName, slot);
    if (conflict) throw new Error('A set with that name already exists.');
    db.prepare('UPDATE music_sets SET name = ? WHERE id = ?').run(nextName, slot);
    return this.getMusicSets();
  }

  moveMusicSet(draggedSlot: PlaylistSlot, targetSlot: PlaylistSlot): MusicSet[] {
    const db = this.requireDb();
    const sets = this.getMusicSets();
    const from = sets.findIndex((set) => set.slot === draggedSlot);
    const to = sets.findIndex((set) => set.slot === targetSlot);
    if (from < 0 || to < 0 || from === to) return sets;
    const reordered = [...sets];
    const [dragged] = reordered.splice(from, 1);
    reordered.splice(to, 0, dragged);
    const update = db.prepare('UPDATE music_sets SET position = ? WHERE id = ?');
    db.transaction(() => reordered.forEach((set, position) => update.run(position, set.slot)))();
    return this.getMusicSets();
  }

  deleteMusicSet(slot: PlaylistSlot): MusicSet[] {
    const sets = this.getMusicSets();
    if (!isPlaylistSlot(slot) || isFactoryMusicSet(slot) || !sets.some((set) => set.slot === slot)) return sets;
    const db = this.requireDb();
    db.transaction(() => {
      db.prepare(`
        DELETE FROM music_songs
        WHERE id IN (SELECT songId FROM music_set_songs WHERE setId = ?)
          AND NOT EXISTS (
            SELECT 1 FROM music_set_songs
            WHERE songId = music_songs.id AND setId != ?
          )
      `).run(slot, slot);
      db.prepare('DELETE FROM music_sets WHERE id = ?').run(slot);
    })();
    return this.getMusicSets();
  }

  getMusicPlaylist(slot: PlaylistSlot): ListedSong[] {
    const db = this.requireDb();
    const rows = db.prepare(
      `SELECT *
       FROM music_songs
       WHERE id IN (SELECT songId FROM music_set_songs WHERE setId = ?)
       ORDER BY due ASC, id ASC`
    ).all(slot) as Record<string, unknown>[];
    return rows.map((r) => this.rowToListedSong(r));
  }

  getMusicSongById(id: number): MusicSongEntry | null {
    const db = this.requireDb();
    const row = db.prepare(
      `SELECT ${this.musicSongSelectColumns()} FROM music_songs WHERE id = ?`
    ).get(id) as Record<string, unknown> | undefined;
    return row ? this.rowToSongEntry(row) : null;
  }

  addMusicSongs(slot: PlaylistSlot, indexedFiles: IndexedMusicFile[]): void {
    const db = this.requireDb();
    const songs = indexedFiles.filter(({ filePath }) =>
      AUDIO_EXTENSIONS.has(path.extname(filePath).toLowerCase()),
    );
    const insertSong = db.prepare(`
      INSERT INTO music_songs (filePath, title, artist, album, durationSec, embeddedTags, tagsRead)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(filePath) DO NOTHING
    `);
    const findSong = db.prepare('SELECT id FROM music_songs WHERE filePath = ?');
    const addMembership = db.prepare(
      'INSERT INTO music_set_songs (setId, songId) VALUES (?, ?) ON CONFLICT(setId, songId) DO NOTHING'
    );
    const tx = db.transaction(() => {
      for (const song of songs) {
        insertSong.run(song.filePath, song.title, song.artist, song.album, song.durationSec, storedFileTags(song.embeddedTags), song.unread ? 0 : MUSIC_FILE_FACTS_VERSION);
        const row = findSong.get(song.filePath) as { id: number } | undefined;
        if (!row) throw new Error(`Music song insert did not produce a row for ${song.filePath}`);
        addMembership.run(slot, row.id);
      }
    });
    tx();
    this.settleMusicQueue();
  }

  clearMusicPlaylist(slot: PlaylistSlot): void {
    const db = this.requireDb();
    db.transaction(() => {
      db.prepare(`
        DELETE FROM music_songs
        WHERE id IN (SELECT songId FROM music_set_songs WHERE setId = ?)
          AND NOT EXISTS (
            SELECT 1 FROM music_set_songs
            WHERE songId = music_songs.id AND setId != ?
          )
      `).run(slot, slot);
      db.prepare('DELETE FROM music_set_songs WHERE setId = ?').run(slot);
    })();
  }

  /** Songs out of one set; a song that is then in no set leaves the library (the rule `clearMusicPlaylist` follows). */
  removeSongsFromMusicSet(slot: PlaylistSlot, songIds: number[]): void {
    const db = this.requireDb();
    const unlink = db.prepare('DELETE FROM music_set_songs WHERE setId = ? AND songId = ?');
    const drop = db.prepare('DELETE FROM music_songs WHERE id = ? AND NOT EXISTS (SELECT 1 FROM music_set_songs WHERE songId = ?)');
    db.transaction(() => {
      for (const songId of songIds) {
        unlink.run(slot, songId);
        drop.run(songId, songId);
      }
    })();
  }

  removeMusicSong(id: number): void {
    const db = this.requireDb();
    db.prepare('DELETE FROM music_songs WHERE id = ?').run(id);
  }

  /**
   * Removes the song only if its file is gone rather than out of reach
   * (`AudioPlayerApi.purgeSong`, `fileGone.ts`); true when it was removed.
   */
  async purgeMissingMusicSong(id: number): Promise<boolean> {
    const song = this.getMusicSongById(id);
    if (!song) return false;
    if (!await isFileGone(song.filePath)) return false;
    this.removeMusicSong(id);
    return true;
  }

  /**
   * THE POOL (`shared/musicPool.ts`): the songs of the active slots that pass
   * the filter and carry every Thockdown Tag the query names
   * (`shared/songTags.ts`), under the library choice it names when that fits
   * the play order. The ONE definition of which songs are in it: the next
   * song, the list the visualizer draws and a chosen song all read it. It
   * searches title, artist and album tags, so the filter is applied here
   * rather than in SQL; with no filter nothing is tested. Lowest due first;
   * the other play orders are `queueOrder`'s.
   */
  private *poolRows(query: MusicPoolQuery): Generator<PoolRow> {
    const slots = query.slots.filter(isPlaylistSlot);
    if (slots.length === 0) return;
    const filter = sanitizePoolFilter(query.filter);
    const matches = poolFilterPassesAll(filter) ? null : createPoolFilterMatcher(filter);
    const tags = sanitizePoolTags(query.tags);
    const named = sanitizeLibraryChoice(query.choice);
    const choice = named && libraryChoiceFitsPlayMode(named, sanitizePlayMode(query.mode)) ? named : null;
    const rows = this.requireDb().prepare(
      `SELECT *
       FROM music_songs
       WHERE id IN (
         SELECT songId FROM music_set_songs WHERE setId IN (${slots.map(() => '?').join(',')})
       )
       ORDER BY due ASC, id ASC`
    ).iterate(...slots) as IterableIterator<PoolRow>;
    for (const row of rows) {
      if (matches && !matches(row)) continue;
      if (choice && !matchesLibraryChoice(row, choice)) continue;
      if (tags.length > 0 && !carriesPoolTags(this.rowToListedSong(row), tags)) continue;
      yield row;
    }
  }

  /** The pool's songs for a move through the queue, which reads neither their tags nor their sets. */
  private queuedSongs(query: MusicPoolQuery): PoolRow[] {
    const songs = [...this.poolRows(query)];
    // One entry per recording, as on the phone; folder order plays every file where it lies.
    return sanitizePlayMode(query.mode) === 'folder' ? songs : oneEntryPerRecording(songs);
  }

  /** `songId` as `pool` holds it: a copy left out of the pool stands as the copy that is in (`twinKeyOf`). */
  private pooledId(pool: readonly PoolRow[], songId: number | null): number | null {
    if (songId === null || pool.some((song) => song.id === songId)) return songId;
    const row = this.requireDb().prepare('SELECT * FROM music_songs WHERE id = ?').get(songId) as PoolRow | undefined;
    const key = row ? twinKeyOf(row) : null;
    return (key !== null && pool.find((song) => twinKeyOf(song) === key)?.id) || songId;
  }

  /** The pool in the query's play order (`musicPool.ts`'s `queueOrder`), for the views that list it. */
  getMusicPool(query: MusicPoolQuery): ListedSong[] {
    const songs = Array.from(this.poolRows(query), (row) => this.rowToListedSong(row));
    const mode = sanitizePlayMode(query.mode);
    return queueOrder(mode === 'folder' || query.everyCopy ? songs : oneEntryPerRecording(songs), mode);
  }

  isMusicPoolEmpty(query: MusicPoolQuery): boolean {
    // A `for` rather than one `next()`: leaving it closes the statement, which would keep the database busy.
    for (const _ of this.poolRows(query)) return false;
    return true;
  }

  private writeDues(changes: DueChanges): void {
    if (changes.length === 0) return;
    const update = this.requireDb().prepare('UPDATE music_songs SET due = ? WHERE id = ?');
    for (const [songId, due] of changes) update.run(due, songId);
  }

  /** Dues for the songs that have none (`musicPool.ts`'s `settleDues`): run on open and after songs are added. */
  settleMusicQueue(): void {
    const db = this.requireDb();
    if (!db.prepare('SELECT 1 FROM music_songs WHERE due IS NULL LIMIT 1').get()) return;
    db.transaction(() => {
      const library = db.prepare('SELECT id, likes, due FROM music_songs').all() as Array<{ id: number; likes: number; due: number | null }>;
      this.writeDues(settleDues(library));
    })();
  }

  /** NEXT (`musicPool.ts`'s `advance`): `currentId` goes back in, and the head is returned. */
  nextMusicSong(query: MusicPoolQuery, currentId: number | null): MusicSongEntry | null {
    let song: MusicSongEntry | null = null;
    this.requireDb().transaction(() => {
      const pool = this.queuedSongs(query);
      const move = advance(pool, sanitizePlayMode(query.mode), this.pooledId(pool, currentId));
      this.writeDues(move.changes);
      song = move.song && this.getMusicSongById(move.song.id);
    })();
    return song;
  }

  /** A song chosen from the list (`musicPool.ts`'s `choose`). */
  chooseMusicSong(query: MusicPoolQuery, currentId: number | null, id: number): MusicSongEntry | null {
    let song: MusicSongEntry | null = null;
    this.requireDb().transaction(() => {
      const pool = this.queuedSongs(query);
      const move = choose(pool, sanitizePlayMode(query.mode), this.pooledId(pool, currentId), id);
      this.writeDues(move.changes);
      song = move.song && this.getMusicSongById(move.song.id);
    })();
    return song;
  }

  /** PREVIOUS (`musicPool.ts`'s `stepBack`). */
  stepBackMusicQueue(query: MusicPoolQuery, currentId: number | null, previousId: number): void {
    this.requireDb().transaction(() => {
      const pool = this.queuedSongs(query);
      this.writeDues(stepBack(pool, sanitizePlayMode(query.mode), this.pooledId(pool, currentId), previousId));
    })();
  }

  getMusicPlaylistCounts(): PlaylistCountsResult {
    const db = this.requireDb();
    const rows = db.prepare(
      `SELECT music_sets.id AS setId, COUNT(music_set_songs.songId) AS cnt
       FROM music_sets
       LEFT JOIN music_set_songs ON music_set_songs.setId = music_sets.id
       GROUP BY music_sets.id`
    ).all() as Array<{ setId: number; cnt: number }>;

    const result = emptyPlaylistCounts();
    for (const row of rows) {
      if (isPlaylistSlot(row.setId)) {
        result[row.setId] = row.cnt;
      }
    }
    return result;
  }

  private ensureFactoryMusicSets(): void {
    const db = this.requireDb();
    const insert = db.prepare(
      'INSERT OR IGNORE INTO music_sets (id, name, position) VALUES (?, ?, ?)'
    );
    FACTORY_MUSIC_SETS.forEach((set, position) => insert.run(set.slot, set.name, position));
  }

  private ensureSchema(): void {
    const db = this.requireDb();

    db.exec(`
      CREATE TABLE IF NOT EXISTS notes (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        createdAt TEXT NOT NULL,
        updatedAt TEXT NOT NULL,
        lastEdited TEXT,
        progressPreview REAL,
        progressEdit REAL,
        cursorPos INTEGER,
        scrollTop INTEGER,
        sourceAnchorLine INTEGER,
        sourceAnchorText TEXT,
        contentChecksum TEXT,
        isTemp INTEGER DEFAULT 0,
        externalPath TEXT,
        hasUnsavedChanges INTEGER DEFAULT 0,
        syncMode INTEGER DEFAULT 0,
        originalEncoding TEXT,
        fileToken TEXT UNIQUE
      );

      -- The parsed block map of a note's text, keyed to the text by its hash,
      -- so the note's next opening does not parse it again. Safe to lose (the
      -- note is parsed once more). Apart from the note's own row because it is
      -- as large as the text: in the row, every read and every save of the
      -- note's title or date went through it.
      CREATE TABLE IF NOT EXISTS note_block_maps (
        noteId TEXT PRIMARY KEY REFERENCES notes(id) ON DELETE CASCADE,
        record TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS tags (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT UNIQUE NOT NULL
      );

      CREATE TABLE IF NOT EXISTS note_tags (
        noteId TEXT NOT NULL,
        tagId INTEGER NOT NULL,
        position INTEGER NOT NULL,
        PRIMARY KEY (noteId, tagId),
        FOREIGN KEY (noteId) REFERENCES notes(id) ON DELETE CASCADE,
        FOREIGN KEY (tagId) REFERENCES tags(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_note_tags_tag ON note_tags(tagId);

      CREATE TABLE IF NOT EXISTS note_snapshots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        noteId TEXT NOT NULL,
        content TEXT NOT NULL,
        timestamp TEXT NOT NULL,
        isManual INTEGER NOT NULL DEFAULT 0,
        -- A snapshot of what was on DISK, for an external note. Its own kind
        -- rather than a flavor of isManual: the original an external note is
        -- compared against has to be identifiable outright, and code that
        -- looked for "the one that isn't manual" would find the wrong row the
        -- moment a second automatic snapshot existed. Carries the FILE's
        -- modified time as its timestamp, so it can legitimately sort older
        -- than snapshots already present.
        isFromDisk INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY (noteId) REFERENCES notes(id) ON DELETE CASCADE
      );


      -- Each note's stored text (see writeStoredContent). This is where an
      -- external note's content lives, and the copy readStoredNoteContent
      -- serves for every other note. A plain table keyed on the note id: it
      -- used to be an FTS5 table (notes_fts), which tokenised the whole
      -- document on every save for a full-text index nothing ever queried.
      CREATE TABLE IF NOT EXISTS note_content (
        noteId TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        content TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS texture_pattern_cache (
        surface TEXT NOT NULL,
        width INTEGER NOT NULL,
        height INTEGER NOT NULL,
        seed INTEGER NOT NULL,
        textureStrength REAL NOT NULL,
        granularity REAL NOT NULL,
        vSteps INTEGER NOT NULL,
        algorithmVersion INTEGER NOT NULL,
        data BLOB NOT NULL,
        mimeType TEXT NOT NULL,
        createdAt INTEGER NOT NULL,
        PRIMARY KEY (surface, width, height, seed, textureStrength, granularity, vSteps, algorithmVersion)
      );

      CREATE INDEX IF NOT EXISTS idx_texture_pattern_cache_created_at ON texture_pattern_cache(createdAt DESC);

      -- The keystroke sounds' per-key render cache, retired with the bounces it held.
      DROP TABLE IF EXISTS audio_bounce_cache;

      CREATE TABLE IF NOT EXISTS ui_loadout_entries (
        id INTEGER PRIMARY KEY,
        isActive INTEGER NOT NULL DEFAULT 0,
        signature TEXT NOT NULL,
        payloadJson TEXT NOT NULL,
        updatedAt INTEGER NOT NULL,
        name TEXT,
        icon TEXT,
        edited INTEGER NOT NULL DEFAULT 0
      );

      CREATE INDEX IF NOT EXISTS idx_ui_loadout_entries_signature ON ui_loadout_entries(signature);

      -- ui_loadout_meta held the old Custom button's target; gone with it.
      DROP TABLE IF EXISTS ui_loadout_meta;

      -- Generic app-level key/value store -- small, cross-cutting flags that
      -- don't belong to any one feature's own table. First user: helpGuideNote.ts's content-hash
      -- gate, so a startup with an unchanged guide can skip reseeding it
      -- entirely instead of unconditionally rewriting it every launch.
      CREATE TABLE IF NOT EXISTS app_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS music_songs (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        filePath    TEXT    NOT NULL UNIQUE,
        due         REAL,
        likes       INTEGER NOT NULL DEFAULT 0,
        title       TEXT    NOT NULL DEFAULT '',
        artist      TEXT    NOT NULL DEFAULT '',
        durationSec REAL    NOT NULL DEFAULT 0,
        album       TEXT    NOT NULL DEFAULT '',
        tagsRead    INTEGER NOT NULL DEFAULT 0,
        customTags  TEXT    NOT NULL DEFAULT '[]',
        embeddedTags TEXT   NOT NULL DEFAULT '{}'
      );

      CREATE TABLE IF NOT EXISTS music_sets (
        id        INTEGER PRIMARY KEY AUTOINCREMENT,
        name      TEXT NOT NULL,
        position  INTEGER NOT NULL,
        createdAt TEXT NOT NULL DEFAULT (datetime('now')),
        icon      TEXT
      );

      CREATE TABLE IF NOT EXISTS music_set_songs (
        setId  INTEGER NOT NULL REFERENCES music_sets(id) ON DELETE CASCADE,
        songId INTEGER NOT NULL REFERENCES music_songs(id) ON DELETE CASCADE,
        PRIMARY KEY (setId, songId)
      );

      CREATE INDEX IF NOT EXISTS idx_music_sets_position ON music_sets(position);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_music_sets_name ON music_sets(name);
      CREATE INDEX IF NOT EXISTS idx_music_set_songs_song ON music_set_songs(songId);

      CREATE TABLE IF NOT EXISTS editor_sections (
        id               TEXT PRIMARY KEY,
        name             TEXT,
        position         INTEGER,
        widthFraction    REAL,
        fixedWidthPx     REAL,
        lastActiveNoteId TEXT REFERENCES notes(id) ON DELETE SET NULL,
        noteSlotInitialized INTEGER NOT NULL DEFAULT 0
      );

      CREATE INDEX IF NOT EXISTS idx_editor_sections_position ON editor_sections(position);

      -- One row per open slot (the side-by-side containers themselves).
      -- Geometry lives here rather than on editor_sections because a slot is
      -- furniture and a section is what's loaded into it: panes keep their
      -- shape when their occupants are reordered or swapped, and a parked
      -- section carries no width at all. editor_sections.widthFraction /
      -- .fixedWidthPx are the legacy home of this data -- still present so
      -- older builds can read a downgraded database, but no longer written.
      CREATE TABLE IF NOT EXISTS editor_slots (
        position      INTEGER PRIMARY KEY,
        widthFraction REAL,
        fixedWidthPx  REAL
      );

      CREATE TABLE IF NOT EXISTS note_tabs (
        id        INTEGER PRIMARY KEY AUTOINCREMENT,
        sectionId TEXT    NOT NULL,
        noteId    TEXT    NOT NULL,
        position  INTEGER NOT NULL,
        addedAt   INTEGER NOT NULL,
        -- Which chapter of noteId this tab last showed, so switching back
        -- to it resumes that chapter instead of always landing on the base
        -- note -- see ensureNoteTabsColumn's call site below for why this is
        -- an ALTER TABLE migration rather than added here directly. Null
        -- means "last showed the base note itself".
        lastActiveChapterNoteId TEXT REFERENCES notes(id) ON DELETE SET NULL,
        UNIQUE (sectionId, noteId),
        FOREIGN KEY (sectionId) REFERENCES editor_sections(id) ON DELETE CASCADE,
        FOREIGN KEY (noteId)    REFERENCES notes(id)            ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_note_tabs_section_position ON note_tabs(sectionId, position);

      -- A note can be a chapter of at most one parent, ever -- enforced by
      -- idx_chapters_chapterNoteId_unique below (added via migration, since
      -- ALTER TABLE can't add a UNIQUE constraint directly on an existing
      -- table). The (parentNoteId, chapterNoteId) pair below is redundant
      -- with that global constraint but harmless to keep.
      CREATE TABLE IF NOT EXISTS chapters (
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        parentNoteId  TEXT    NOT NULL,
        position      INTEGER NOT NULL,
        chapterNoteId TEXT    NOT NULL,
        -- User-assignable label ($noteid section chapterId link syntax,
        -- chapter-bar right-click) -- same normalization/dedup rules as
        -- notes.assignedId, but scoped per parentNoteId instead of globally.
        -- Null until first assigned; displayed as the chapter bar's
        -- placeholder ("...") until then.
        chapterId     TEXT,
        UNIQUE (parentNoteId, chapterNoteId),
        CHECK (parentNoteId != chapterNoteId),
        FOREIGN KEY (parentNoteId)  REFERENCES notes(id) ON DELETE CASCADE,
        FOREIGN KEY (chapterNoteId) REFERENCES notes(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_chapters_parent_position ON chapters(parentNoteId, position);

      -- One row per flagged line. No UNIQUE(noteId, lineNumber): a live edit
      -- can transiently remap two flags onto the same line before collision
      -- resolution (keep-the-more-severe, done by the caller) runs and
      -- deletes the loser via syncReviewFlags. lineHash is a cold-load
      -- sanity check only -- see packages/notes/editor/reviewFlags.ts.
      CREATE TABLE IF NOT EXISTS review_flags (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        noteId     TEXT    NOT NULL,
        lineNumber INTEGER NOT NULL,
        severity   TEXT    NOT NULL CHECK (severity IN ('review', 'warning')),
        lineHash   TEXT    NOT NULL,
        FOREIGN KEY (noteId) REFERENCES notes(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_review_flags_note ON review_flags(noteId);

      -- Stored images (packages/notes/images/images.ts). The bytes are kept once per
      -- distinct image, addressed by their SHA-256; an id is a name a note
      -- uses for them, so two ids may share bytes. mime, width and height
      -- are read from the bytes (imageSniff.ts). origin is the file path or
      -- URL the image came from, which a restore writes back; NULL for a
      -- clipboard image.
      CREATE TABLE IF NOT EXISTS image_blobs (
        hash       TEXT    PRIMARY KEY,
        mime       TEXT    NOT NULL,
        width      INTEGER NOT NULL,
        height     INTEGER NOT NULL,
        byteLength INTEGER NOT NULL,
        data       BLOB    NOT NULL
      );

      CREATE TABLE IF NOT EXISTS images (
        id        TEXT PRIMARY KEY,
        blobHash  TEXT NOT NULL REFERENCES image_blobs(hash),
        origin    TEXT,
        createdAt TEXT NOT NULL
      );

      -- Which stored images each note's current text uses: a cache of the
      -- text, rewritten by writeStoredContent from imageReferencesIn and
      -- rebuilt for every note whenever that scanner's version changes
      -- (ensureImageReferenceIndex). Snapshots are history and not indexed.
      CREATE TABLE IF NOT EXISTS image_refs (
        noteId  TEXT NOT NULL,
        imageId TEXT NOT NULL,
        PRIMARY KEY (noteId, imageId)
      );

      CREATE INDEX IF NOT EXISTS idx_image_refs_image ON image_refs(imageId);

      -- An image's own tags, the library's categories (the same tags table
      -- notes use, so one name is one tag). The trash IS a tag, the
      -- protected 'deleted', as for a note. Archive is NOT a tag here: an
      -- image no note uses is archived, derived from image_refs.
      CREATE TABLE IF NOT EXISTS image_tags (
        imageId  TEXT    NOT NULL REFERENCES images(id) ON DELETE CASCADE,
        tagId    INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
        position INTEGER NOT NULL,
        PRIMARY KEY (imageId, tagId)
      );

      -- Names an image used to have (a rename records the old one), so a
      -- snapshot or a frozen note written before it still shows the image.
      -- A new image taking one of these names replaces the alias.
      CREATE TABLE IF NOT EXISTS image_aliases (
        oldId   TEXT PRIMARY KEY,
        imageId TEXT NOT NULL REFERENCES images(id) ON DELETE CASCADE
      );

      -- The trash used to be a table of its own; it is the 'deleted' tag now.
      DROP TABLE IF EXISTS image_trash;
    `);


    // A fresh install always starts with exactly one (default, unnamed)
    // section — the split-view UI grows the rest from there.
    const { sectionCount } = this.requireDb()
      .prepare('SELECT COUNT(*) AS sectionCount FROM editor_sections')
      .get() as { sectionCount: number };
    if (sectionCount === 0) {
      this.requireDb()
        .prepare('INSERT INTO editor_sections (id, name, position, widthFraction, lastActiveNoteId) VALUES (?, NULL, 0, NULL, NULL)')
        .run(DEFAULT_EDITOR_SECTION_ID);
    }

    this.ensureEditorSlotRows();

    // sourceAnchorLine/sourceAnchorText retained as dead columns (superseded
    // by anchorBlockIndex below, per the scroll-sync rewrite -- see
    // saveNoteUiState/getNoteUiState) rather than dropped, matching this
    // table's existing precedent (progressPreview/progressEdit/scrollTop)
    // for retiring columns without a drop-column migration.
    this.ensureNotesColumn('sourceAnchorLine', 'INTEGER');
    this.ensureNotesColumn('sourceAnchorText', 'TEXT');
    this.ensureNotesColumn('contentChecksum', 'TEXT');
    this.ensureNotesColumn('assignedId', 'TEXT');
    // The canonical mode-agnostic BLOCK: an index into the note's current
    // PreviewMarkdownBlock[] array (PreviewBlockIndex.ts), not a pixel
    // offset or a raw line number. See docs/editor-contract.md's Viewport
    // Model section.
    this.ensureNotesColumn('anchorBlockIndex', 'INTEGER');
    this.moveBlockMapsOutOfNotes();
    // A note created as a chapter of another note (via the chapter bar's "+"
    // button) -- excluded from every menu view (date/category/archive/trash)
    // since it only exists to be shown through its parent's chapter bar. See
    // the `chapters` table above for the parent/position/chapter linkage.
    this.ensureNotesColumn('chapterOnly', 'INTEGER NOT NULL DEFAULT 0');
    // Marks the one chapter (if any) that's the auto-generated table of
    // contents for its parent's whole chapter family -- see
    // regenerateAutoTocChapter, for what populates it. A dedicated flag
    // rather than reusing chapterId (e.g. a reserved "TOC" label) deliberately:
    // reserved "TOC" label) deliberately: chapterId is user-editable text
    // (right-click any chapter to retype it), so a reserved string could
    // collide with something a user typed themselves, silently reassigning
    // "the auto-TOC chapter" identity or getting quietly renamed out from
    // under it by resolveUniqueChapterId's own dedup suffixing. This flag
    // can't collide with anything.
    this.ensureNotesColumn('isAutoToc', 'INTEGER NOT NULL DEFAULT 0');
    // Marks the one chapter (if any) that's the auto-generated Open Items
    // (unchecked checklist items) chapter for its parent's whole chapter
    // family -- see noteLifecycleService.ts's refreshOpenItemsGroup and
    // neighbors. Same "dedicated flag, not a reserved chapterId" reasoning
    // as isAutoToc just above.
    this.ensureNotesColumn('isAutoOpenItems', 'INTEGER NOT NULL DEFAULT 0');
    // Marks a note as frozen in time -- see freezeNoteFamily/unfreezeNoteFamily
    // and assertNotTimeless. Stamped on every member of a chapter family
    // together (the root note, every real chapter, the auto-TOC chapter),
    // not cascade-derived from a parent lookup, since freezing already has
    // to enumerate every chapter (to clear its snapshot history) at the
    // moment it's set. assertNotTimeless rejects every other note-mutating
    // method in this class once this is true -- the only way to alter a
    // timeless note again is to unfreeze it first.
    this.ensureNotesColumn('isTimeless', 'INTEGER NOT NULL DEFAULT 0');
    // Where a chapter was detached FROM, while it's sitting outside the
    // `chapters` table entirely with its own 'deleted' or 'archived'
    // protected tag applied -- see detachChapter's own doc comment for why
    // this can't just live in the `chapters` table itself (a detached
    // chapter has no row there at all, by design: it needs to be invisible
    // to every single one of the many call sites that already treat "has a
    // chapters row" as "is a live chapter of this parent" --
    // getChapterParent, listChaptersForNote, TOC/Open-Items generation,
    // ... -- rather than requiring every one of them to also remember to
    // check a tag). ChapterId is remembered too, so restoring/reattaching
    // doesn't lose an assigned id along the way. Sequence is a single
    // global (not per-parent) monotonic counter, stamped fresh on every
    // detach -- listChaptersIncludingArchived needs it to know which of a
    // parent's own several archived chapters was detached most recently,
    // to replay them back in the right order (see that method's own doc
    // comment for why detach order, not remembered position, is what makes
    // its reconstruction exact). All four null except during that detached
    // window; restoreDetachedChapter clears them back to null once it
    // reattaches.
    this.ensureNotesColumn('detachedChapterParentId', 'TEXT');
    this.ensureNotesColumn('detachedChapterPosition', 'INTEGER');
    this.ensureNotesColumn('detachedChapterChapterId', 'TEXT');
    this.ensureNotesColumn('detachedChapterSequence', 'INTEGER');
    this.ensureChaptersColumn('chapterId', 'TEXT');
    // Deliberately after ensureChaptersColumn, not inside the CREATE TABLE
    // block above: on a database that already had a `chapters` table before
    // chapterId existed, CREATE TABLE IF NOT EXISTS is a no-op, so an index
    // referencing chapterId there would run before the ALTER TABLE that adds
    // it -- "no such column: chapterId", aborting ensureSchema (and startup)
    // entirely. Same reasoning, and same fix, as idx_notes_internal_id below.
    this.requireDb().exec(`
      CREATE INDEX IF NOT EXISTS idx_chapters_parent_chapterid ON chapters(parentNoteId, chapterId);
    `);
    // One-time (but idempotent -- safe to re-run every startup) migration
    // back to "a chapter belongs to at most one parent, ever", reverting the
    // multi-parent experiment. Order matters: dedupe before the unique index,
    // tag merge before the orphan purge (purge would otherwise silently drop
    // tags along with truly-orphaned notes, which is fine, but merge first
    // means only actually-orphaned notes lose anything).
    this.migrateChaptersToSingleParent();
    this.migrateChapterTagsToParent();
    // The factory sets always exist (ids 2..6, `FACTORY_MUSIC_SETS`).
    this.ensureFactoryMusicSets();
    // Older databases may not yet have these tag columns.
    this.ensureMusicSongsColumn('album', "TEXT NOT NULL DEFAULT ''");
    this.ensureMusicSongsColumn('tagsRead', 'INTEGER NOT NULL DEFAULT 0');
    // Thockdown Tags (shared/songTags.ts), a JSON list of names.
    this.ensureMusicSongsColumn('customTags', "TEXT NOT NULL DEFAULT '[]'");
    this.ensureMusicSongsColumn('embeddedTags', "TEXT NOT NULL DEFAULT '{}'");
    // The queue (`shared/musicPool.ts`) replaced the priority rotation: a song's
    // place is its due and its liking is likes, and the rotation's two columns
    // go, so nothing can start believing them again.
    this.ensureMusicSongsColumn('due', 'REAL');
    this.ensureMusicSongsColumn('likes', 'INTEGER NOT NULL DEFAULT 0');
    this.requireDb().exec('DROP INDEX IF EXISTS idx_music_songs_priority');
    this.dropMusicSongsColumn('priority');
    this.dropMusicSongsColumn('favorability');
    this.settleMusicQueue();
    this.ensureMusicSetsColumn('icon', 'TEXT');
    this.ensureLoadoutColumn('name', 'TEXT');
    this.ensureLoadoutColumn('icon', 'TEXT');
    this.ensureLoadoutColumn('edited', 'INTEGER NOT NULL DEFAULT 0');
    this.migrateStoredContentOutOfFts();
    this.purgeParentlessChapters();
    this.ensureNoteSnapshotsColumn('anchorBlockIndex', 'INTEGER');
    this.ensureNoteSnapshotsColumn('isFromDisk', 'INTEGER NOT NULL DEFAULT 0');
    // shared/snapshotFacts.ts; NULL for a snapshot from before they were
    // stored, until its note's timeline is first read (listNoteSnapshots).
    this.ensureNoteSnapshotsColumn('contentKey', 'TEXT');
    this.ensureNoteSnapshotsColumn('wordCount', 'INTEGER');
    this.requireDb().exec(`
      -- Holds everything a timeline shows, so listing one never opens the
      -- rows, whose texts stand in front of those columns.
      CREATE INDEX IF NOT EXISTS idx_note_snapshots_timeline
        ON note_snapshots(noteId, timestamp DESC, isManual, isFromDisk, contentKey, wordCount);
      DROP INDEX IF EXISTS idx_note_snapshots_note_timestamp;
      -- The primary key already starts with the note.
      DROP INDEX IF EXISTS idx_note_tags_note;
      -- What deleting a note, an image or a tag looks up, in this app or through a foreign key.
      CREATE INDEX IF NOT EXISTS idx_notes_external_path ON notes(externalPath) WHERE externalPath IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_notes_detached_parent ON notes(detachedChapterParentId) WHERE detachedChapterParentId IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_note_tabs_note ON note_tabs(noteId);
      CREATE INDEX IF NOT EXISTS idx_images_blob ON images(blobHash);
      CREATE INDEX IF NOT EXISTS idx_image_aliases_image ON image_aliases(imageId);
      CREATE INDEX IF NOT EXISTS idx_image_tags_tag ON image_tags(tagId);
    `);

    // Notes are inserted (both on creation and on filesystem-sync upsert)
    // without ever setting cursorPos/anchorBlockIndex/progress*, so they
    // start at SQL NULL until the first UI-state save. The scroll columns
    // are backfilled to their default; cursorPos is NOT, because NULL there
    // means "no caret recorded" and getNoteUiState passes it on as such.
    db.exec(`
      UPDATE notes SET progressPreview = 0 WHERE progressPreview IS NULL;
      UPDATE notes SET progressEdit = 0 WHERE progressEdit IS NULL;
      UPDATE notes SET anchorBlockIndex = 0 WHERE anchorBlockIndex IS NULL;
    `);
    this.ensureEditorSectionsColumn('lastActiveNoteId', 'TEXT REFERENCES notes(id) ON DELETE SET NULL');
    this.ensureEditorSectionsColumn('fixedWidthPx', 'REAL');
    this.ensureEditorSectionsColumn('noteSlotInitialized', 'INTEGER NOT NULL DEFAULT 0');
    this.ensureNoteTabsColumn('lastActiveChapterNoteId', 'TEXT REFERENCES notes(id) ON DELETE SET NULL');

    this.requireDb().exec(`
      CREATE INDEX IF NOT EXISTS idx_notes_internal_id ON notes(assignedId);
    `);

    // Where a note's `.md` file was. The database became the only store of
    // a note's text (retireNotesFolder), and nothing reads the column, so it
    // is removed rather than left for code to start believing again.
    this.dropNotesColumn('filePath');
  }

  private dropNotesColumn(columnName: string): void {
    const db = this.requireDb();
    const columns = db.prepare('PRAGMA table_info(notes)').all() as Array<{ name: string }>;
    if (!columns.some((column) => column.name === columnName)) return;
    db.exec(`ALTER TABLE notes DROP COLUMN ${columnName}`);
  }

  private ensureNotesColumn(columnName: string, columnDefinition: string): void {
    const db = this.requireDb();
    const columns = db.prepare('PRAGMA table_info(notes)').all() as Array<{ name: string }>;
    if (columns.some((column) => column.name === columnName)) {
      return;
    }

    db.exec(`ALTER TABLE notes ADD COLUMN ${columnName} ${columnDefinition}`);
  }

  /**
   * Guarantees exactly one `editor_slots` row per occupied position, and
   * none beyond them. Run once at startup: it both seeds the table on a
   * fresh install and performs the one-time migration off the old
   * `editor_sections.widthFraction`/`.fixedWidthPx` columns, where geometry
   * used to live on whichever section happened to occupy the slot.
   *
   * The migration reads each *occupying* section's legacy width into its
   * slot; a parked section's stale width is deliberately dropped, since
   * under the current model it never owned one. Idempotent -- once slot rows
   * exist, this only adds rows for positions that lack one and deletes rows
   * past the last occupied position (both of which the create/close paths
   * already maintain; this is the safety net for a database edited by an
   * older build).
   */
  private ensureEditorSlotRows(): void {
    const db = this.requireDb();
    const tx = db.transaction(() => {
      const occupied = db
        .prepare('SELECT position, widthFraction, fixedWidthPx FROM editor_sections WHERE position IS NOT NULL ORDER BY position ASC')
        .all() as Array<{ position: number; widthFraction: number | null; fixedWidthPx: number | null }>;
      const existing = new Set(
        (db.prepare('SELECT position FROM editor_slots').all() as Array<{ position: number }>)
          .map((row) => row.position),
      );

      for (const { position, widthFraction, fixedWidthPx } of occupied) {
        if (existing.has(position)) continue;
        db.prepare('INSERT INTO editor_slots (position, widthFraction, fixedWidthPx) VALUES (?, ?, ?)')
          .run(position, widthFraction, fixedWidthPx);
      }

      db.prepare('DELETE FROM editor_slots WHERE position >= ?').run(occupied.length);
    });
    tx();
  }

  private ensureEditorSectionsColumn(columnName: string, columnDefinition: string): void {
    const db = this.requireDb();
    const columns = db.prepare('PRAGMA table_info(editor_sections)').all() as Array<{ name: string }>;
    if (columns.some((column) => column.name === columnName)) {
      return;
    }

    db.exec(`ALTER TABLE editor_sections ADD COLUMN ${columnName} ${columnDefinition}`);
  }

  private ensureNoteTabsColumn(columnName: string, columnDefinition: string): void {
    const db = this.requireDb();
    const columns = db.prepare('PRAGMA table_info(note_tabs)').all() as Array<{ name: string }>;
    if (columns.some((column) => column.name === columnName)) {
      return;
    }

    db.exec(`ALTER TABLE note_tabs ADD COLUMN ${columnName} ${columnDefinition}`);
  }

  /** Block maps used to be a column of `notes`; see note_block_maps. */
  private moveBlockMapsOutOfNotes(): void {
    const db = this.requireDb();
    const columns = db.prepare('PRAGMA table_info(notes)').all() as Array<{ name: string }>;
    if (!columns.some((column) => column.name === 'previewBlockCache')) return;
    db.transaction(() => {
      db.exec(`
        INSERT OR IGNORE INTO note_block_maps (noteId, record)
          SELECT id, previewBlockCache FROM notes WHERE previewBlockCache IS NOT NULL;
        ALTER TABLE notes DROP COLUMN previewBlockCache;
      `);
    })();
  }

  private ensureNoteSnapshotsColumn(columnName: string, columnDefinition: string): void {
    const db = this.requireDb();
    const columns = db.prepare('PRAGMA table_info(note_snapshots)').all() as Array<{ name: string }>;
    if (columns.some((column) => column.name === columnName)) {
      return;
    }

    db.exec(`ALTER TABLE note_snapshots ADD COLUMN ${columnName} ${columnDefinition}`);
  }

  private dropMusicSongsColumn(columnName: string): void {
    const db = this.requireDb();
    const columns = db.prepare('PRAGMA table_info(music_songs)').all() as Array<{ name: string }>;
    if (!columns.some((column) => column.name === columnName)) return;
    db.exec(`ALTER TABLE music_songs DROP COLUMN ${columnName}`);
  }

  private ensureMusicSongsColumn(columnName: string, columnDefinition: string): void {
    const db = this.requireDb();
    const columns = db.prepare('PRAGMA table_info(music_songs)').all() as Array<{ name: string }>;
    if (columns.some((column) => column.name === columnName)) {
      return;
    }

    db.exec(`ALTER TABLE music_songs ADD COLUMN ${columnName} ${columnDefinition}`);
  }

  private ensureLoadoutColumn(columnName: string, columnDefinition: string): void {
    const db = this.requireDb();
    const columns = db.prepare('PRAGMA table_info(ui_loadout_entries)').all() as Array<{ name: string }>;
    if (columns.some((column) => column.name === columnName)) return;
    db.exec(`ALTER TABLE ui_loadout_entries ADD COLUMN ${columnName} ${columnDefinition}`);
  }

  private ensureMusicSetsColumn(columnName: string, columnDefinition: string): void {
    const db = this.requireDb();
    const columns = db.prepare('PRAGMA table_info(music_sets)').all() as Array<{ name: string }>;
    if (columns.some((column) => column.name === columnName)) {
      return;
    }

    db.exec(`ALTER TABLE music_sets ADD COLUMN ${columnName} ${columnDefinition}`);
  }

  private ensureChaptersColumn(columnName: string, columnDefinition: string): void {
    const db = this.requireDb();
    const columns = db.prepare('PRAGMA table_info(chapters)').all() as Array<{ name: string }>;
    if (columns.some((column) => column.name === columnName)) {
      return;
    }

    db.exec(`ALTER TABLE chapters ADD COLUMN ${columnName} ${columnDefinition}`);
  }

  /**
   * Reverts the multi-parent chapter experiment: a chapter note can only
   * ever belong to one parent. For any chapterNoteId still attached to more
   * than one parent (left over from before this migration), keeps the
   * oldest attachment (lowest `chapters.id`) and drops the rest, then adds a
   * unique index enforcing this going forward. ALTER TABLE can't add a
   * UNIQUE constraint to an existing table, hence the index rather than a
   * rewritten CREATE TABLE.
   */
  private migrateChaptersToSingleParent(): void {
    const db = this.requireDb();
    db.exec(`
      DELETE FROM chapters
      WHERE id NOT IN (SELECT MIN(id) FROM chapters GROUP BY chapterNoteId);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_chapters_chapterNoteId_unique ON chapters(chapterNoteId);
    `);
  }

  /**
   * Chapters have no *regular* tag life of their own -- tags always belong
   * to the parent note. Merges any regular tags still sitting on a
   * `chapterOnly` note (leftover from before chapters stopped exposing
   * their own tag bar) up onto that chapter's parent, then clears just
   * those rows.
   *
   * Protected tags ('archived'/'deleted'/the external-file tag) are
   * deliberately left untouched here -- unlike regular tags, a chapter's
   * own archived/deleted state is real per-chapter data (see
   * ChapterBar.tsx's archive/delete split pill), not a stray leftover to
   * fold into the parent. Getting this filter wrong would silently strip
   * that state back off the chapter on every single app boot, since this
   * migration re-runs idempotently on every startup -- exactly the kind of
   * bug this codebase has shipped more than once (see CLAUDE.md's state-
   * persistence contract for the general pattern).
   */
  private migrateChapterTagsToParent(): void {
    const db = this.requireDb();
    const orphanTagRows = db.prepare(`
      SELECT nt.noteId AS chapterNoteId, nt.tagId AS tagId, c.parentNoteId AS parentNoteId, t.name AS tagName
      FROM note_tags nt
      JOIN notes n ON n.id = nt.noteId AND n.chapterOnly = 1
      JOIN chapters c ON c.chapterNoteId = nt.noteId
      JOIN tags t ON t.id = nt.tagId
    `).all() as Array<{ chapterNoteId: string; tagId: number; parentNoteId: string; tagName: string }>;

    const regularTagRows = orphanTagRows.filter((row) => !PROTECTED_TAGS.includes(row.tagName as typeof PROTECTED_TAGS[number]));
    if (regularTagRows.length === 0) return;

    const insertOntoParentStmt = db.prepare(`
      INSERT OR IGNORE INTO note_tags (noteId, tagId, position)
      VALUES (?, ?, (SELECT COALESCE(MAX(position), -1) + 1 FROM note_tags WHERE noteId = ?))
    `);
    const clearChapterTagStmt = db.prepare('DELETE FROM note_tags WHERE noteId = ? AND tagId = ?');

    const tx = db.transaction(() => {
      for (const row of regularTagRows) {
        insertOntoParentStmt.run(row.parentNoteId, row.tagId, row.parentNoteId);
        clearChapterTagStmt.run(row.chapterNoteId, row.tagId);
      }
    });
    tx();
  }

  /**
   * A note's stored text, written or replaced (and removed, below).
   *
   * The only two writers of note_content. The text used to live in an FTS5
   * table addressed with `WHERE noteId = ?`, which FTS5 cannot index (every
   * lookup read every stored document), and whose every write tokenised the
   * whole text for a search index nothing queries -- measured on a 2MB
   * external note as ~200ms synchronous on import and ~90ms on each save,
   * plus a per-note scan of the whole index on every launch, since the
   * notes folder was then re-read into every note's row at startup.
   */
  private writeStoredContent(noteId: string, title: string, content: string): void {
    const db = this.requireDb();
    db.transaction(() => {
      db.prepare(`
        INSERT INTO note_content (noteId, title, content) VALUES (?, ?, ?)
        ON CONFLICT(noteId) DO UPDATE SET title = excluded.title, content = excluded.content
      `).run(noteId, title, content);
      this.indexImageReferences(noteId, content);
    })();
  }

  private removeStoredContent(noteId: string): void {
    const db = this.requireDb();
    db.prepare('DELETE FROM note_content WHERE noteId = ?').run(noteId);
    db.prepare('DELETE FROM image_refs WHERE noteId = ?').run(noteId);
  }

  // Stored images (packages/notes/images/images.ts) ----------------------------------

  private indexImageReferences(noteId: string, content: string): void {
    const db = this.requireDb();
    db.prepare('DELETE FROM image_refs WHERE noteId = ?').run(noteId);
    const insert = db.prepare('INSERT OR IGNORE INTO image_refs (noteId, imageId) VALUES (?, ?)');
    for (const imageId of imageReferencesIn(content)) insert.run(noteId, imageId);
  }

  /** Rebuilds image_refs for every note when the scanner that fills it has changed since it was last built. */
  private ensureImageReferenceIndex(): void {
    const version = String(IMAGE_REFERENCE_SCANNER_VERSION);
    if (this.getAppMeta(IMAGE_REFS_SCANNER_KEY) === version) return;
    const db = this.requireDb();
    db.transaction(() => {
      db.prepare('DELETE FROM image_refs').run();
      // Read in full first: better-sqlite3 refuses a write on a connection
      // while one of its statements is still iterating.
      for (const row of db.prepare('SELECT noteId, content FROM note_content').all() as Array<{ noteId: string; content: string }>) {
        this.indexImageReferences(row.noteId, row.content);
      }
      this.setAppMeta(IMAGE_REFS_SCANNER_KEY, version);
    })();
  }

  /**
   * Stores an image and names it. The same bytes from the same origin keep
   * the id they already have, so dropping one file twice makes one image;
   * anything else is a new id, `&n` (bytes already stored are shared). An
   * image stored again is wanted again, so it comes back out of the trash.
   */
  importImage(request: ImageImportRequest): ImageImportResult {
    const bytes = request.bytes;
    if (bytes.byteLength > MAX_STORED_IMAGE_BYTES) return { ok: false, reason: 'too-large' };
    const sniffed = sniffImage(bytes);
    if (!sniffed) return { ok: false, reason: 'not-an-image' };
    const hash = createHash('sha256').update(bytes).digest('hex');
    const db = this.requireDb();
    return db.transaction((): ImageImportResult => {
      const requested = request.requestedId ? normalizeImageId(request.requestedId) : null;
      const blobOf = (id: string) => (db.prepare('SELECT blobHash FROM images WHERE id = ?').get(id) as { blobHash: string } | undefined)?.blobHash;
      const stored = (id: string): ImageImportResult => {
        this.setImageTrashed(id, false);
        return { ok: true, id };
      };
      if (requested) {
        // The name already means these bytes: nothing to store.
        if (blobOf(requested) === hash) return stored(requested);
      } else {
        const existing = db.prepare('SELECT id FROM images WHERE blobHash = ? AND origin IS ? ORDER BY createdAt LIMIT 1')
          .get(hash, request.origin) as { id: string } | undefined;
        if (existing) return stored(existing.id);
      }
      db.prepare(`
        INSERT OR IGNORE INTO image_blobs (hash, mime, width, height, byteLength, data) VALUES (?, ?, ?, ?, ?, ?)
      `).run(hash, sniffed.mime, sniffed.width, sniffed.height, bytes.byteLength, Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
      let id: string;
      if (requested) {
        // Taken by other bytes: the next free -n, which may itself already
        // name these bytes from an earlier store.
        id = requested;
        for (let n = 2; blobOf(id) !== undefined && blobOf(id) !== hash; n += 1) id = `${requested}-${n}`;
        if (blobOf(id) === hash) return stored(id);
      } else {
        id = buildNextAutoImageId([...this.listImageNames().keys()], this.lastRetiredImageNumber());
      }
      db.prepare('INSERT INTO images (id, blobHash, origin, createdAt) VALUES (?, ?, ?, ?)')
        .run(id, hash, request.origin, new Date().toISOString());
      // A new image takes its name back from an old one's alias.
      db.prepare('DELETE FROM image_aliases WHERE oldId = ?').run(id);
      return { ok: true, id };
    })();
  }

  /** The stored image each id names: the hash its bytes are served under, and its size. */
  resolveImages(ids: string[]): Record<string, { hash: string; width: number; height: number; origin: string | null; trashed: number } | null> {
    const lookup = this.requireDb().prepare(`
      SELECT images.blobHash AS hash, image_blobs.width AS width, image_blobs.height AS height, images.origin AS origin,
             (${IMAGE_TRASHED}) AS trashed
      FROM images JOIN image_blobs ON image_blobs.hash = images.blobHash WHERE images.id = ?
    `);
    const alias = this.requireDb().prepare('SELECT imageId FROM image_aliases WHERE oldId = ?');
    const resolved: Record<string, { hash: string; width: number; height: number; origin: string | null; trashed: number } | null> = {};
    for (const id of ids) {
      const canonical = normalizeImageId(id);
      // A name in use wins; one an image used to have finds it through its alias.
      const name = canonical && (lookup.get(canonical) ? canonical : (alias.get(canonical) as { imageId: string } | undefined)?.imageId);
      resolved[id] = (name ? lookup.get(name) as { hash: string; width: number; height: number; origin: string | null; trashed: number } | undefined : undefined) ?? null;
    }
    return resolved;
  }

  /** An image's bytes and type by the hash it is served under; null when nothing is stored there. */
  readImageBlob(hash: string): { mime: string; data: Buffer } | null {
    return (this.requireDb().prepare('SELECT mime, data FROM image_blobs WHERE hash = ?').get(hash) as { mime: string; data: Buffer } | undefined) ?? null;
  }

  /** Every stored image with its tags, use count and trash state, newest first (packages/notes/images/images.ts StoredImageSummary, minus src). */
  listImages(): Array<Omit<StoredImageSummary, 'src'> & { hash: string }> {
    const db = this.requireDb();
    const rows = db.prepare(`
      SELECT images.id AS id, images.blobHash AS hash, image_blobs.width AS width, image_blobs.height AS height,
             image_blobs.mime AS mime, image_blobs.byteLength AS byteLength, images.origin AS origin,
             images.createdAt AS createdAt, (${IMAGE_USE_COUNT}) AS useCount
      FROM images
      JOIN image_blobs ON image_blobs.hash = images.blobHash
      ORDER BY images.createdAt DESC, images.id ASC
    `).all() as Array<Omit<StoredImageSummary, 'src' | 'tags'> & { hash: string }>;
    const tags = new Map<string, string[]>();
    for (const row of db.prepare(`
      SELECT image_tags.imageId AS imageId, tags.name AS name FROM image_tags
      JOIN tags ON tags.id = image_tags.tagId ORDER BY image_tags.imageId, image_tags.position
    `).all() as Array<{ imageId: string; name: string }>) {
      const list = tags.get(row.imageId) ?? [];
      list.push(row.name);
      tags.set(row.imageId, list);
    }
    return rows.map((row) => ({ ...row, tags: tags.get(row.id) ?? [] }));
  }

  /** An image's tags in order; empty when it has none or does not exist. */
  imageTagNames(id: string): string[] {
    const imageId = normalizeImageId(id);
    if (!imageId) return [];
    return (this.requireDb().prepare(`
      SELECT tags.name AS name FROM image_tags JOIN tags ON tags.id = image_tags.tagId
      WHERE image_tags.imageId = ? ORDER BY image_tags.position
    `).all(imageId) as Array<{ name: string }>).map((row) => row.name);
  }

  /**
   * Replaces an image's regular tags; answers its tags afterwards (normalized,
   * de-duplicated). The protected ones are not the tag bar's to give or take:
   * those it already carries ('deleted', the trash) are kept, in front, and
   * any passed in are ignored -- only setImageTrashed moves an image in or out.
   */
  setImageTags(id: string, rawTags: string[]): string[] {
    const imageId = normalizeImageId(id);
    const db = this.requireDb();
    if (!imageId || !db.prepare('SELECT 1 FROM images WHERE id = ?').get(imageId)) return [];
    const isProtected = (tag: string) => PROTECTED_TAGS.includes(tag as typeof PROTECTED_TAGS[number]);
    const tags = [
      ...this.imageTagNames(imageId).filter(isProtected),
      ...uniqueNormalizedTags(rawTags).filter((tag) => !isProtected(tag)),
    ];
    const findTag = db.prepare('SELECT id FROM tags WHERE name = ?');
    const insertTag = db.prepare('INSERT INTO tags (name) VALUES (?)');
    db.transaction(() => {
      db.prepare('DELETE FROM image_tags WHERE imageId = ?').run(imageId);
      const insert = db.prepare('INSERT INTO image_tags (imageId, tagId, position) VALUES (?, ?, ?)');
      tags.forEach((tag, position) => {
        const tagId = (findTag.get(tag) as { id: number } | undefined)?.id ?? Number(insertTag.run(tag).lastInsertRowid);
        insert.run(imageId, tagId, position);
      });
    })();
    return tags;
  }

  setImageTrashed(id: string, trashed: boolean): void {
    const imageId = normalizeImageId(id);
    if (!imageId) return;
    const db = this.requireDb();
    db.transaction(() => {
      if (!db.prepare('SELECT 1 FROM images WHERE id = ?').get(imageId)) return;
      const tagId = (db.prepare("SELECT id FROM tags WHERE name = 'deleted'").get() as { id: number } | undefined)?.id
        ?? Number(db.prepare("INSERT INTO tags (name) VALUES ('deleted')").run().lastInsertRowid);
      if (trashed) {
        // In front of the image's own tags, where a note's protected tag sits.
        db.prepare(`
          INSERT OR IGNORE INTO image_tags (imageId, tagId, position)
          VALUES (?, ?, (SELECT COALESCE(MIN(position), 0) - 1 FROM image_tags WHERE imageId = ?))
        `).run(imageId, tagId, imageId);
      } else {
        db.prepare('DELETE FROM image_tags WHERE imageId = ? AND tagId = ?').run(imageId, tagId);
      }
    })();
  }

  /** Removes a trashed image no note uses for good; its bytes go too when no other name uses them. */
  purgeImage(id: string): boolean {
    const imageId = normalizeImageId(id);
    if (!imageId) return false;
    const db = this.requireDb();
    return db.transaction(() => {
      if (!db.prepare(`SELECT 1 FROM images WHERE id = ? AND ${IMAGE_TRASHED}`).get(imageId)) return false;
      // A note still uses it: deleting it would break that note, so it waits
      // until the reader has taken it out of them.
      if ((db.prepare(`SELECT (${IMAGE_USE_COUNT}) AS uses FROM images WHERE id = ?`).get(imageId) as { uses: number }).uses > 0) return false;
      const hash = (db.prepare('SELECT blobHash FROM images WHERE id = ?').get(imageId) as { blobHash: string } | undefined)?.blobHash;
      const names = [imageId, ...(this.listImageAliases().get(imageId) ?? [])];
      this.setAppMeta(LAST_RETIRED_IMAGE_NUMBER_KEY, String(Math.max(this.lastRetiredImageNumber(), ...names.map(autoImageNumber))));
      db.prepare('DELETE FROM images WHERE id = ?').run(imageId);
      if (hash && !db.prepare('SELECT 1 FROM images WHERE blobHash = ?').get(hash)) {
        db.prepare('DELETE FROM image_blobs WHERE hash = ?').run(hash);
      }
      return true;
    })();
  }

  /**
   * Renames an image (ImagesApi.renameImage): the row and everything keyed by
   * it, an alias from the old name, and the stored text of every note the
   * reference index lists -- except open notes (the renderer edits those) and
   * frozen ones (history keeps the old name and resolves it by the alias).
   */
  renameImage(request: { id: string; newId: string; openNoteIds: string[] }): ImageRenameResult {
    const from = normalizeImageId(request.id);
    const to = normalizeImageId(request.newId);
    if (!from || !to) return { ok: false, reason: 'invalid' };
    const db = this.requireDb();
    return db.transaction((): ImageRenameResult => {
      if (!db.prepare('SELECT 1 FROM images WHERE id = ?').get(from)) return { ok: false, reason: 'missing' };
      if (to === from) return { ok: true, id: to, rewrittenNoteIds: [] };
      if (db.prepare('SELECT 1 FROM images WHERE id = ?').get(to)) return { ok: false, reason: 'taken' };
      // The rows keyed by the id move together; the foreign keys are checked
      // when the transaction commits rather than between the updates.
      db.pragma('defer_foreign_keys = ON');
      db.prepare('UPDATE images SET id = ? WHERE id = ?').run(to, from);
      db.prepare('UPDATE image_tags SET imageId = ? WHERE imageId = ?').run(to, from);
      db.prepare('UPDATE image_aliases SET imageId = ? WHERE imageId = ?').run(to, from);
      db.prepare('DELETE FROM image_aliases WHERE oldId = ?').run(to);
      db.prepare('INSERT OR REPLACE INTO image_aliases (oldId, imageId) VALUES (?, ?)').run(from, to);

      const open = new Set(request.openNoteIds);
      const rewritten: string[] = [];
      const users = db.prepare(`
        SELECT note_content.noteId AS noteId, note_content.title AS title, note_content.content AS content, notes.isTimeless AS isTimeless
        FROM image_refs JOIN note_content ON note_content.noteId = image_refs.noteId
        JOIN notes ON notes.id = image_refs.noteId
        WHERE image_refs.imageId = ?
      `).all(from) as Array<{ noteId: string; title: string; content: string; isTimeless: number }>;
      for (const user of users) {
        if (open.has(user.noteId) || user.isTimeless) continue;
        const next = renameImageReferences(user.content, from, to);
        if (next === null) continue;
        this.writeStoredContent(user.noteId, user.title, next);
        // An external note's file still says the old name.
        db.prepare('UPDATE notes SET hasUnsavedChanges = 1 WHERE id = ? AND isTemp = 1').run(user.noteId);
        rewritten.push(user.noteId);
      }
      return { ok: true, id: to, rewrittenNoteIds: rewritten };
    })();
  }

  /** Every name that finds an image, in use or former, and the image it finds. */
  listImageNames(): Map<string, string> {
    const db = this.requireDb();
    const names = new Map((db.prepare('SELECT oldId, imageId FROM image_aliases').all() as Array<{ oldId: string; imageId: string }>)
      .map((row) => [row.oldId, row.imageId]));
    for (const { id } of db.prepare('SELECT id FROM images').all() as Array<{ id: string }>) names.set(id, id);
    return names;
  }

  /** The highest `&n` a deleted image had, 0 when none was deleted. */
  lastRetiredImageNumber(): number {
    return Number(this.getAppMeta(LAST_RETIRED_IMAGE_NUMBER_KEY) ?? 0) || 0;
  }

  /** Every image's former names (image_aliases), by the image they now lead to. */
  listImageAliases(): Map<string, string[]> {
    const aliases = new Map<string, string[]>();
    for (const row of this.requireDb().prepare('SELECT oldId, imageId FROM image_aliases ORDER BY oldId').all() as Array<{ oldId: string; imageId: string }>) {
      const list = aliases.get(row.imageId) ?? [];
      list.push(row.oldId);
      aliases.set(row.imageId, list);
    }
    return aliases;
  }

  /** Gives an image former names back (a restored backup); a name another image now has, or an alias already has, is left alone. */
  addImageAliases(id: string, oldIds: readonly string[]): void {
    const imageId = normalizeImageId(id);
    const db = this.requireDb();
    if (!imageId || !db.prepare('SELECT 1 FROM images WHERE id = ?').get(imageId)) return;
    const insert = db.prepare('INSERT OR IGNORE INTO image_aliases (oldId, imageId) SELECT ?, ? WHERE NOT EXISTS (SELECT 1 FROM images WHERE id = ?)');
    for (const raw of oldIds) {
      const oldId = normalizeImageId(raw);
      if (oldId && oldId !== imageId) insert.run(oldId, imageId, oldId);
    }
  }

  /** The ids of stored images a note's current text uses (the reference index). */
  listImageReferences(noteId: string): string[] {
    return (this.requireDb().prepare('SELECT imageId FROM image_refs WHERE noteId = ? ORDER BY imageId').all(noteId) as Array<{ imageId: string }>)
      .map((row) => row.imageId);
  }

  /**
   * Moves the stored text out of the FTS5 table an older build kept it in,
   * the newest row per note winning (that table accumulated duplicates, see
   * sanitizeDatabase's history), then drops it. Idempotent: it does nothing
   * once notes_fts is gone.
   */
  private migrateStoredContentOutOfFts(): void {
    const db = this.requireDb();
    const hasFts = db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'notes_fts'").get();
    db.transaction(() => {
      if (hasFts) {
        db.prepare(`
          INSERT INTO note_content (noteId, title, content)
          SELECT noteId, title, content FROM notes_fts
          WHERE rowid IN (SELECT MAX(rowid) FROM notes_fts GROUP BY noteId)
          ON CONFLICT(noteId) DO NOTHING
        `).run();
        db.exec('DROP TABLE notes_fts');
      }
      db.exec('DROP TABLE IF EXISTS notes_fts_map');
    })();
  }

  /**
   * A `chapterOnly` note with no `chapters` row and no live remembered
   * parent can't be reached from anywhere -- it isn't shown in any menu
   * view, it isn't anyone's chapter, and nothing can ever restore it.
   * Cleans up leftovers from prior states/bugs rather than leaving them
   * permanently invisible. A chapter currently DETACHED (via detachChapter,
   * sitting in Trash or an Archive fold-out) also has no `chapters` row, by design --
   * but that's a legitimate, restorable state, not orphan garbage, as long
   * as `detachedChapterParentId` still points at a note that exists
   * (deleteNote purges a parent's detached chapters right alongside its
   * attached ones, so this should be rare -- but old data, or a bug
   * elsewhere leaving a stale pointer, are exactly what this sweep exists
   * to catch).
   */
  private purgeParentlessChapters(): void {
    const db = this.requireDb();
    const parentless = db.prepare(`
      SELECT id FROM notes WHERE chapterOnly = 1
        AND id NOT IN (SELECT chapterNoteId FROM chapters)
        AND (detachedChapterParentId IS NULL OR detachedChapterParentId NOT IN (SELECT id FROM notes))
    `).all() as Array<{ id: string }>;
    db.transaction(() => {
      for (const { id } of parentless) {
        this.removeStoredContent(id);
        db.prepare('DELETE FROM notes WHERE id = ?').run(id);
      }
    })();
  }

  private ensureProtectedTags(): void {
    const db = this.requireDb();
    const findTagStmt = db.prepare('SELECT id FROM tags WHERE name = ?');
    const insertTagStmt = db.prepare('INSERT INTO tags (name) VALUES (?)');

    const tx = db.transaction(() => {
      for (const tagName of PROTECTED_TAGS) {
        const existing = findTagStmt.get(tagName) as { id: number } | undefined;
        if (existing) continue;
        insertTagStmt.run(tagName);
      }
    });

    tx();
  }

  /** Closes the gaps in each note's tag positions; how many tags that moved. */
  private normalizeAllTagPositions(): number {
    return this.requireDb().prepare(`
      UPDATE note_tags SET position = placed.place
      FROM (
        SELECT noteId, tagId, ROW_NUMBER() OVER (PARTITION BY noteId ORDER BY position, tagId) - 1 AS place FROM note_tags
      ) AS placed
      WHERE note_tags.noteId = placed.noteId AND note_tags.tagId = placed.tagId AND note_tags.position <> placed.place
    `).run().changes;
  }

  private writeNoteTags(noteId: string, orderedTags: string[]): void {
    this.assertNotTimeless(noteId);
    const db = this.requireDb();
    const findTagStmt = db.prepare('SELECT id FROM tags WHERE name = ?');
    const insertTagStmt = db.prepare('INSERT INTO tags (name) VALUES (?)');
    const deleteNoteTagsStmt = db.prepare('DELETE FROM note_tags WHERE noteId = ?');
    const insertNoteTagStmt = db.prepare('INSERT OR REPLACE INTO note_tags (noteId, tagId, position) VALUES (?, ?, ?)');

    const getOrCreateTagId = (tagNameRaw: string): number => {
      const tagName = normalizeTagName(tagNameRaw);
      const existing = findTagStmt.get(tagName) as { id: number } | undefined;
      if (existing) return existing.id;
      const created = insertTagStmt.run(tagName);
      return Number(created.lastInsertRowid);
    };

    const tx = db.transaction(() => {
      deleteNoteTagsStmt.run(noteId);
      orderedTags.forEach((tagName, position) => {
        const tagId = getOrCreateTagId(tagName);
        insertNoteTagStmt.run(noteId, tagId, position);
      });
    });

    tx();
  }

  private findTagIdByName(tagNameRaw: string): number | null {
    const db = this.requireDb();
    const tagName = normalizeTagName(tagNameRaw);
    const row = db.prepare('SELECT id FROM tags WHERE name = ?').get(tagName) as { id: number } | undefined;
    return row?.id ?? null;
  }

  private getOrCreateTagId(tagNameRaw: string): number {
    const db = this.requireDb();
    const tagName = normalizeTagName(tagNameRaw);
    const existing = db.prepare('SELECT id FROM tags WHERE name = ?').get(tagName) as { id: number } | undefined;
    if (existing) return existing.id;
    const created = db.prepare('INSERT INTO tags (name) VALUES (?)').run(tagName);
    return Number(created.lastInsertRowid);
  }

  private writeTagRelations(noteId: string, orderedTagIds: number[]): void {
    const db = this.requireDb();
    const deleteStmt = db.prepare('DELETE FROM note_tags WHERE noteId = ?');
    const insertStmt = db.prepare('INSERT OR REPLACE INTO note_tags (noteId, tagId, position) VALUES (?, ?, ?)');

    const tx = db.transaction(() => {
      deleteStmt.run(noteId);
      orderedTagIds.forEach((tagId, position) => {
        insertStmt.run(noteId, tagId, position);
      });
    });

    tx();
  }

  /** Runs `work`, whose writes are stored together or not at all. */
  transact<T>(work: () => T): T {
    return this.requireDb().transaction(work)();
  }

  private requireDb(): SqliteDatabase {
    if (!this.db) {
      throw new Error('DatabaseService is not initialized');
    }
    return this.db;
  }
}
