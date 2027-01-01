// verify: reads-temp (scripts/verify.mjs, "what a module reads from disk")
import { applyObjectDiff, buildObjectDiff, formatPresetLine, formatPresetScalar, parsePresetLines, stableStringify } from '@thockdown/soundscape/presetFile';
import { createHash, randomUUID } from 'node:crypto';
import { constants as fsConstants, promises as fs } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NoteStore, withProtectedTagsFirst, normalizeTagName, type NoteRecord } from '@thockdown/notes/store/noteStore';
import { normalizeText, titleFromText } from '@thockdown/notes/store/noteText';
import { sanitizeForeignText } from '@thockdown/visualizer/shared/textSanitization';
import { SEALED_ROOT_NOTE_IDS } from '../src/shared/helpGuide';
import { DEFAULT_EDITOR_SECTION_ID, type EditorSectionEntry } from '../src/shared/sections';
import type { NoteTabEntry } from '../src/shared/tabs';
import type { ChapterListChange } from '@thockdown/notes/store/chapters';
import { ensureHelpNote } from './help/helpNote';
import { isFileGone } from './fileGone';
import { notePlatform } from './notePlatform';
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

type ParsedLegacyNote = {
  tags: string[];
  bodyText: string;
  hasLegacyHeader: boolean;
};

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

/** The desktop's database: the notes (NoteStore), and with them its music, layouts, windows and textures. */
export class DatabaseService extends NoteStore<SqliteDatabase> {
  private readonly dataRoot: string;
  private readonly dbPath: string;
  /** Whether this launch has nothing left to back up (backUpAfterLaunch). */
  private isLaunchBackedUp = false;

  constructor(dataRoot: string) {
    super(notePlatform);
    this.dataRoot = dataRoot;
    this.dbPath = path.join(dataRoot, DB_FILE_NAME);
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
   * Repairs run once per launch, after retireNotesFolder() (see main.ts):
   * the notes' own (NoteStore.sanitizeNotes), the User Guide's seal, and a
   * VACUUM where there is enough dead space for one (shouldVacuumForBloat).
   * SQLite never shrinks its file after deletes on its own, and a VACUUM only
   * repacks how the rows are laid out on disk.
   */
  sanitizeDatabase(): { orphanedContentRows: number; backfilledNoteIds: number; backfilledChapterIds: number; repairedNoteIds: number; resealedFamilies: number; vacuumed: boolean; reclaimedBytes: number } {
    const db = this.requireDb();

    const resealedFamilies = this.resealSealedFamilies();
    const repaired = this.sanitizeNotes();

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

    return { ...repaired, resealedFamilies, vacuumed, reclaimedBytes };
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
    this.ensureNoteSchema();
    const db = this.requireDb();

    db.exec(`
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

    // Before the slots, which take the widths a section still holds.
    this.ensureColumn('editor_sections', 'lastActiveNoteId', 'TEXT REFERENCES notes(id) ON DELETE SET NULL');
    this.ensureColumn('editor_sections', 'fixedWidthPx', 'REAL');
    this.ensureColumn('editor_sections', 'noteSlotInitialized', 'INTEGER NOT NULL DEFAULT 0');
    this.ensureEditorSlotRows();

    // The factory sets always exist (ids 2..6, `FACTORY_MUSIC_SETS`).
    this.ensureFactoryMusicSets();
    // Older databases may not yet have these tag columns.
    this.ensureColumn('music_songs', 'album', "TEXT NOT NULL DEFAULT ''");
    this.ensureColumn('music_songs', 'tagsRead', 'INTEGER NOT NULL DEFAULT 0');
    // Thockdown Tags (shared/songTags.ts), a JSON list of names.
    this.ensureColumn('music_songs', 'customTags', "TEXT NOT NULL DEFAULT '[]'");
    this.ensureColumn('music_songs', 'embeddedTags', "TEXT NOT NULL DEFAULT '{}'");
    // The queue (`shared/musicPool.ts`) replaced the priority rotation: a song's
    // place is its due and its liking is likes, and the rotation's two columns
    // go, so nothing can start believing them again.
    this.ensureColumn('music_songs', 'due', 'REAL');
    this.ensureColumn('music_songs', 'likes', 'INTEGER NOT NULL DEFAULT 0');
    this.requireDb().exec('DROP INDEX IF EXISTS idx_music_songs_priority');
    this.dropColumn('music_songs', 'priority');
    this.dropColumn('music_songs', 'favorability');
    this.settleMusicQueue();
    this.ensureColumn('music_sets', 'icon', 'TEXT');
    this.ensureColumn('ui_loadout_entries', 'name', 'TEXT');
    this.ensureColumn('ui_loadout_entries', 'icon', 'TEXT');
    this.ensureColumn('ui_loadout_entries', 'edited', 'INTEGER NOT NULL DEFAULT 0');
    this.ensureColumn('note_tabs', 'lastActiveChapterNoteId', 'TEXT REFERENCES notes(id) ON DELETE SET NULL');
    db.exec('CREATE INDEX IF NOT EXISTS idx_note_tabs_note ON note_tabs(noteId)');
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






}
