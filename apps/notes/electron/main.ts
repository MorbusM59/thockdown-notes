// verify: reads-repository (scripts/verify.mjs, "what a module reads from disk")
import { installHangLog } from './hangLog'
import { SOUNDSCAPE_FILE_CHANNELS, type SoundscapeFileApi, SOUNDSCAPE_FILE_EXTENSION } from '@thockdown/soundscape/soundscapeFile';
import { app, BrowserWindow, Menu, ipcMain, dialog, globalShortcut, powerMonitor, protocol, shell, screen } from 'electron'
import type { IpcMainEvent, IpcMainInvokeEvent, OpenDialogOptions, PrintToPDFOptions } from 'electron'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { createReadStream, existsSync, promises as fsPromises } from 'node:fs'
import { Readable } from 'node:stream'
import { moveLegacyDevData } from './legacyDevDataMove'
import { NoteLifecycleService } from './noteLifecycleService'
import { ExternalFileWatcher } from './externalFileWatcher'
import { writeFileDurably } from './durableWrite'
import { createQuitRoutine, createRequestTracker, within } from './quitRoutine'
import { FILE_SYNC_CHANNELS, type FileSyncApi } from '../src/shared/fileSync'
import { BACKUP_MANIFEST_NAME } from '../src/shared/notesBackup'
import { readBackup, writeBackup } from './notesBackupIo'
import { NOTE_LIFECYCLE_CHANNELS, NOTE_LIFECYCLE_EVENTS, type NoteLifecycleApi, type NoteLifecycleEvents } from '../src/shared/noteLifecycle'
import { APP_STATE_CHANNELS, type AppStateApi, type WindowState } from '../src/shared/appState'
import { StateService } from './stateService'
import { DatabaseService } from './databaseService'
import { migrateVisualizerTuning } from './visualizerTuningMigration'
import { EXTERNAL_FILE_CHANNELS, EXTERNAL_FILE_EVENTS, type ExternalFileEvents, type ExternalFilesApi } from '../src/shared/externalFiles'
import { TEXTURE_CHANNELS, type TextureCacheApi } from '../src/shared/textures'
import { SPELL_CHECK_CHANNELS, type SpellCheckApi } from '../src/shared/spellCheck'
import { DICTIONARY_FILE_EXTENSIONS, SpellCheckDictionaries } from './spellCheckDictionaries'
import { LOADOUT_CHANNELS, type UiLoadoutApi } from '@thockdown/look/loadouts'
import { AUDIO_PLAYER_CHANNELS, type AudioPlayerApi, AUDIO_EXTENSIONS } from '@thockdown/visualizer/shared/audioPlayer'
import type { MusicPoolQuery, PlaylistSlot } from '@thockdown/visualizer/shared/audioPlayer'
import { NOTE_TABS_CHANNELS, type NoteTabsApi } from '../src/shared/tabs'
import { doubleSizeFits } from './doubleSizeFits'
import { eventEmitter, registerInvokeHandlers, registerSendHandlers } from '@thockdown/visualizer/shared/ipcContract'
import { MEDIA_KEYS_RELEASE_MS, WINDOW_CONTROL_INVOKE_CHANNELS, WINDOW_CONTROL_SEND_CHANNELS, WINDOW_EVENT_CHANNELS, type WindowControlsApi, type WindowEvents } from '../src/shared/windowControls'
import { computeWindowControlsWidthPx, DEFAULT_SPACING_REGULAR_PX } from '../src/shared/windowChromeMetrics'
import { EDITOR_SECTIONS_CHANNELS, type EditorSectionsApi } from '../src/shared/sections'
import { CHAPTER_CHANNELS, type ChaptersApi } from '../src/shared/chapters'
import { REVIEW_FLAG_CHANNELS, type ReviewFlagsApi } from '../src/shared/reviewFlags'
import { IMAGE_CHANNELS, IMAGE_SCHEME, imageTagsFromFolders, type ImageImportRequest, type ImageSourceRequest, type ImageSourceResult, type ImagesApi, type ResolvedImage } from '../src/shared/images'
import { fetchImageSource } from './imageFetch'
import { EXPORT_CHANNELS, type ExportApi } from '../src/shared/exportApi'
import type { ReviewFlagWrite, ReviewFlagRemap } from '../src/shared/reviewFlags'
import { ensureHelpGuide } from './help/helpGuideNote'
import { installedUserDataPath } from './installedUserData'
import { installNetworkIsolation, openExternalIfAllowed, setRemoteImagesAllowed } from './networkIsolation'
import { indexMusicPaths } from './musicIndexing'
import { imageFilesIn } from './imageDrop'

// Typed senders for the events the main process pushes to the window.
const emitWindowEvent = eventEmitter<WindowEvents>(WINDOW_EVENT_CHANNELS)

// The media keys work while another app has focus: registered globally and
// sent to the window, whose one handler also takes the focused keydown and
// drops a second route answering the same press. Held only from the first
// play until a pause of MEDIA_KEYS_RELEASE_MS, so the app does not take the
// keys from other players before it is used. A key another app already holds
// fails to register (macOS without accessibility permission too); the
// focused keydown still works then.
const MEDIA_KEYS = [
  ['MediaPlayPause', 'playPause'], ['MediaNextTrack', 'next'],
  ['MediaPreviousTrack', 'previous'], ['MediaStop', 'stop'],
] as const
let mediaKeysHeld = false
let mediaKeysReleaseTimer: ReturnType<typeof setTimeout> | null = null
function releaseMediaKeys() {
  if (mediaKeysReleaseTimer) clearTimeout(mediaKeysReleaseTimer)
  mediaKeysReleaseTimer = null
  if (!mediaKeysHeld) return
  for (const [accelerator] of MEDIA_KEYS) globalShortcut.unregister(accelerator)
  mediaKeysHeld = false
}
function onMixHeard(heard: boolean) {
  if (!heard) {
    if (mediaKeysHeld && !mediaKeysReleaseTimer) mediaKeysReleaseTimer = setTimeout(releaseMediaKeys, MEDIA_KEYS_RELEASE_MS)
    return
  }
  if (mediaKeysReleaseTimer) clearTimeout(mediaKeysReleaseTimer)
  mediaKeysReleaseTimer = null
  if (mediaKeysHeld) return
  mediaKeysHeld = true
  for (const [accelerator, key] of MEDIA_KEYS) {
    globalShortcut.register(accelerator, () => {
      const target = BrowserWindow.getAllWindows()[0]
      if (target && !target.isDestroyed()) emitWindowEvent(target.webContents, 'mediaKey', key)
    })
  }
}
const emitExternalFileEvent = eventEmitter<ExternalFileEvents>(EXTERNAL_FILE_EVENTS)
const emitNoteEvent = eventEmitter<NoteLifecycleEvents>(NOTE_LIFECYCLE_EVENTS)

// Defense in depth: if something throws outside of a path we've explicitly
// wrapped (e.g. during startup, before a window exists to show an in-app
// error), make sure it's at least visible to the user instead of the app
// just quitting/hanging with nothing on screen and nothing but a
// console.error nobody will ever read.
process.on('uncaughtException', (error) => {
  console.error('[main] uncaught exception', error)
  // Once the window is up, an error here belongs to one request or one
  // event, and the app carries on: stopping would lose more than it saves,
  // and a dialog is not how this app talks to its reader.
  if (startupComplete) return
  dialog.showErrorBox(
    'Thockdown Notes failed to start',
    `An unexpected error occurred:\n\n${error?.stack ?? String(error)}`,
  )
  app.quit()
})

/** The window has been created: from here on the app is running, not starting. */
let startupComplete = false

process.on('unhandledRejection', (reason) => {
  console.error('[main] unhandled rejection', reason)
})

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// Note titles (used as export filenames) come from a note's first line, which
// can be arbitrarily long pasted text. Cap the base name so the result stays
// well under filesystem path-length limits even after a de-dup suffix is added.
const MAX_EXPORT_FILENAME_BASE_LENGTH = 80

function sanitizeExportFileName(input: string): string {
  const cleaned = input.replace(/[<>:"/\\|?*]+/g, '_')
  const ext = path.extname(cleaned)
  const nameOnly = cleaned.slice(0, cleaned.length - ext.length)
  const truncated = nameOnly.slice(0, MAX_EXPORT_FILENAME_BASE_LENGTH).trim()
  return `${truncated || 'Untitled'}${ext}`
}

// The built directory structure
//
// ├─┬─┬ dist
// │ │ └── index.html
// │ │
// │ ├─┬ dist-electron
// │ │ ├── main.js
// │ │ └── preload.mjs
// │
process.env.APP_ROOT = path.join(__dirname, '..')

// 🚧 Use ['ENV_NAME'] avoid vite:define plugin - Vite@2.x
export const VITE_DEV_SERVER_URL = process.env['VITE_DEV_SERVER_URL']
export const MAIN_DIST = path.join(process.env.APP_ROOT, 'dist-electron')
export const RENDERER_DIST = path.join(process.env.APP_ROOT, 'dist')

process.env.VITE_PUBLIC = VITE_DEV_SERVER_URL ? path.join(process.env.APP_ROOT, 'public') : RENDERER_DIST

function resolveWindowIconPath(): string {
  if (process.platform === 'win32') {
    return path.join(process.env.APP_ROOT, 'assets', 'icon.ico')
  }

  if (process.platform === 'darwin') {
    return path.join(process.env.APP_ROOT, 'assets', 'icon.icns')
  }

  return path.join(process.env.APP_ROOT, 'assets', 'icon.png')
}

let win: BrowserWindow | null
let noteLifecycleService: NoteLifecycleService | null = null;
let stateService: StateService | null = null;
let databaseService: DatabaseService | null = null;
// Every request the window makes is counted while it is handled, so the quit
// routine can wait for them to finish before the database closes. Every
// invoke handler is registered through this.
const requestTracker = createRequestTracker()
const handleTracked = (channel: string, listener: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown) => {
  ipcMain.handle(channel, requestTracker.track(listener))
}

/** How long the window's bounds wait after a move or resize before they are written. */
const WINDOW_STATE_SAVE_DEBOUNCE_MS = 500
/** How long the window may take to write what it holds before the app quits without it. */
const WINDOW_SETTLE_TIMEOUT_MS = 3000
/** How long requests still being handled may take before the database closes under them. */
const REQUEST_DRAIN_TIMEOUT_MS = 2000

let nextQuitToken = 0
const quitAnswers = new Map<number, () => void>()

/**
 * Asks the window to write everything it holds and waits for its answer
 * (src/shared/quitParticipants.ts), bounded by WINDOW_SETTLE_TIMEOUT_MS.
 */
function settleWindow(): Promise<void> {
  // Before start-up completed, the page may not be listening yet, and would
  // only cost the whole timeout.
  if (!startupComplete || !win || win.isDestroyed() || win.webContents.isCrashed()) return Promise.resolve()
  const token = ++nextQuitToken
  const answered = new Promise<void>((resolve) => { quitAnswers.set(token, resolve) })
  emitWindowEvent(win.webContents, 'prepareToQuit', token)
  return within(answered, WINDOW_SETTLE_TIMEOUT_MS, 'the window').finally(() => quitAnswers.delete(token))
}

const quitRoutine = createQuitRoutine({
  settleWindow,
  drainRequests: () => {
    // The window has settled; anything it sends from now on (a late timer)
    // is refused rather than let in behind the drain to find the database
    // closing under it.
    requestTracker.refuseNew()
    return within(requestTracker.whenIdle(), REQUEST_DRAIN_TIMEOUT_MS, 'requests in flight')
  },
  shutdown: async () => {
    // First, straight after the drain, with nothing awaited in between.
    // Closing checkpoints the write-ahead log into the database file.
    databaseService?.close()
    externalFileWatcher.dispose()
    if (win && !win.isDestroyed() && stateService) {
      await stateService.saveWindowState(readPersistableWindowState(win))
    }
  },
  // Not app.quit(): that would raise before-quit again, and every window is
  // already settled.
  exit: () => app.exit(0),
})

const externalFileWatcher = new ExternalFileWatcher((noteId) => {
  if (win && !win.isDestroyed()) emitExternalFileEvent(win.webContents, 'noteFileChanged', noteId);
});
let pendingExternalFilePaths: string[] = [];
let windowIsUtilityCollapsed = false;
let utilityCollapseRestoreState: WindowState | null = null;
// The ordinary window's state from just before immersive mode took it full
// screen -- saved in place of the full-screen bounds while that lasts, the
// same way utilityCollapseRestoreState stands in for mini mode's. Without it
// every resize during full screen saved the screen's size as the window's
// own, and the next launch opened at screen size.
let preFullScreenWindowState: WindowState | null = null;
let windowDragState: { startCursorX: number; startCursorY: number; startWinX: number; startWinY: number } | null = null;

const UTILITY_COLLAPSE_MIN_WIDTH_PX = 96;
const UTILITY_COLLAPSE_MIN_HEIGHT_PX = 40;
// The chrome floor, mirroring the renderer's appShellMinWidthPx at the default
// spacing setting (src/App.tsx): sidebar + divider + the toolbar column's own
// content floor + the window-controls panel. The toolbar column now only has to
// fit three groups of three compact formatting buttons beside the display-modes
// panel, and the window-controls panel is sized to its contents rather than a
// round number, so this is a good deal lower than the 873 it used to be.
const TOOLBAR_MIN_WIDTH_PX = 283;
// Derived from the same function the renderer uses, at the default spacing
// setting -- the only term this process cannot know, since the user's actual
// spacing lives in renderer state. Was a hand-copied literal that read 239
// (one playlist bucket short, and missing the panel's own border) while the
// renderer had moved on; deriving it means a bucket or a border added later
// reaches the window minimum without anyone remembering to update this line.
// Still only the floor used until the renderer reports its measured figure a
// moment after startup.
const WINDOW_CONTROLS_WIDTH_PX = computeWindowControlsWidthPx(DEFAULT_SPACING_REGULAR_PX);
// Mirrors the renderer's appShellMinHeightPx at the default spacing setting:
// enough for the Date-view sidebar to show four note cards with the pagination
// bar showing (see src/App.tsx). Only a stand-in until the renderer reports its
// own measured figure a moment after startup -- which is the authority, because
// this one can't see the spacing setting, the display's sub-pixel rounding, or
// the pixel the packaged window keeps for itself between its frame and the
// sidebar. Not a round number for exactly those reasons.
const APP_WINDOW_MIN_HEIGHT_PX = 418;
// Fallback "restored" size used when launching into a saved maximized state
// -- see the createWindow() comment on why the saved x/y/width/height can't
// be trusted for the initial (pre-maximize) bounds in that case.
const APP_WINDOW_DEFAULT_WIDTH_PX = 1200;
const APP_WINDOW_DEFAULT_HEIGHT_PX = 900;
// Mirror renderer constants for sidebar sizing so main can compute effective
// minima. This is the renderer's own derived sidebarWidthPx at the default
// spacing setting (src/App.tsx): a 6-column grid of --btn-square-regular-size
// buttons (6*32 + 7*4 + 2), the content gutters (4*4), .sidebar-content's
// border, the scrollbar slot (4 + 16), and the sidebar's right padding (8).
// It read 288 for a long time, which was 21px more than the renderer actually
// uses -- invisible while the toolbar column had slack to absorb it, but once
// that column was given an exact content floor the difference showed up as a
// permanent gap beside the formatting buttons at minimum width, and only with
// the sidebar visible (hidden, both sides subtract the same figure and it
// cancels out).
const SIDEBAR_WIDTH_PX = 267;
const GRID_DIVIDER_PX = 8;
// Mirrors the renderer's per-section minimum width (src/App.tsx) -- the
// window's minimum width grows just enough that every open section can sit
// at this width (see computeAppWindowMinWidthPx), so a section can never be
// forced narrower than it's allowed to be just by resizing the window.
const EDITOR_SLOT_MIN_WIDTH_PX = 300;
const APP_WINDOW_MIN_WIDTH_PX = SIDEBAR_WIDTH_PX + GRID_DIVIDER_PX + TOOLBAR_MIN_WIDTH_PX + WINDOW_CONTROLS_WIDTH_PX;

// Both figures above (and APP_WINDOW_MIN_HEIGHT_PX) are the renderer's own
// derivation at the *default* spacing setting -- but every term in them scales
// with that setting, which only the renderer knows. So they're just the floor
// used until the renderer reports its actual computed minimum
// ('window-control:chrome-min-size', sent whenever it changes); from then on
// that reported size is what the window minimum is built from, and dragging the
// spacing slider moves the window's real minimum with it.
//
// Kept PER SIZE MODE, because the two modes have their own interface font
// scale and so their own chrome: double size's fit is judged against what the
// renderer reported while double size was on screen, never against regular
// size's figures doubled. Judged against whichever mode happens to be on
// screen, a fit could flip with the mode it switches to -- regular says it
// fits, double reports a larger chrome and says it does not -- and the two
// would chase each other.
type ChromeMinSize = { width: number; widthWithoutSidebar: number; height: number };
const reportedChromeMinSizeByMode: { regular: ChromeMinSize | null; double: ChromeMinSize | null } = { regular: null, double: null };

/** The chrome minimum of one size mode: its own report, else the other's, else the default-spacing constants. */
function chromeMinSizeOf(double: boolean): ChromeMinSize | null {
  return double
    ? reportedChromeMinSizeByMode.double ?? reportedChromeMinSizeByMode.regular
    : reportedChromeMinSizeByMode.regular ?? reportedChromeMinSizeByMode.double;
}

// Tracked here (not just derived per-call) because the sidebar-visibility and
// section-count constraints compose -- each handler needs to know the other's
// current value, not just its own, or one would silently clobber the other's
// effect on the next resize event.
let currentSidebarVisible = true;
let currentSectionCount = 1;
// "Double size" mode: 2x Chromium page zoom (webContents.setZoomFactor) paired
// with a doubled window minimum, so content renders twice as big without
// squeezing sections/sidebar into less room than they'd get at 1x. See
// 'window-control:double-size-mode' below.
//
// Double size is limited ONLY WHILE THE WINDOW IS BOUND TO ITS DISPLAY --
// maximized (the work area) or full screen (the whole display), see
// DisplayBinding -- and only by that display (doubleSizeAvailable, see
// doubleSizeFits.ts). A free window has unlimited room: it can run off screen
// and be dragged, across monitors too, so it never refuses double size. Bound,
// there is no more room than the display: entering a binding on a display too
// small for double size (a portrait monitor, above all) turns the mode OFF in
// the same step, exactly as the button would, and the renderer saves that;
// while the binding stays too small, the button refuses. There is ONE mode and
// no remembered wish: nothing turns it back on but the reader.
let currentDoubleSizeMode = false;
let doubleSizeAvailable = true;

function computeAppWindowMinWidthPx(reportedChromeMinSize: ChromeMinSize | null, sidebarVisible: boolean, sectionCount: number): number {
  // Two independent constraints; the window minimum is whichever is larger:
  // 1. The chrome floor -- the base minimum the toolbar/window-controls row
  //    needs (minus the sidebar columns when it's hidden).
  // 2. The sections row -- sidebar columns plus every section at its minimum
  //    width plus the dividers between them.
  // At the chrome floor the sections row is already wider than one minimum
  // section (the chrome, not the section, dictates the base), so extra
  // sections consume that slack before the minimum needs to grow at all.
  // Naively adding (min + divider) per extra section on top of the base would
  // carry that slack forever, leaving a constant buffer that stops the user
  // from ever shrinking all sections down to their minimum.
  const withSidebarPx = reportedChromeMinSize?.width ?? APP_WINDOW_MIN_WIDTH_PX;
  const withoutSidebarPx = reportedChromeMinSize?.widthWithoutSidebar
    ?? (APP_WINDOW_MIN_WIDTH_PX - (SIDEBAR_WIDTH_PX + GRID_DIVIDER_PX));
  const chromeMinWidth = sidebarVisible ? withSidebarPx : Math.max(200, withoutSidebarPx);
  const sections = Math.max(1, sectionCount);
  const sidebarColumnsPx = sidebarVisible ? withSidebarPx - withoutSidebarPx : 0;
  const sectionsRowMinWidthPx = sections * EDITOR_SLOT_MIN_WIDTH_PX + (sections - 1) * GRID_DIVIDER_PX;
  return Math.max(chromeMinWidth, sidebarColumnsPx + sectionsRowMinWidthPx);
}

/**
 * The window's minimum size, factoring in the sidebar/section-count floor
 * (computeAppWindowMinWidthPx) and, on top of that, double-size mode --
 * which doubles both dimensions so 2x-zoomed content never gets squeezed
 * into less visual room than it had at 1x.
 */
function computeEffectiveMinSize(): { width: number; height: number } {
  return computeMinSizeAt(currentDoubleSizeMode);
}

function computeMinSizeAt(double: boolean): { width: number; height: number } {
  const multiplier = double ? 2 : 1;
  const reportedChromeMinSize = chromeMinSizeOf(double);
  return {
    width: computeAppWindowMinWidthPx(reportedChromeMinSize, currentSidebarVisible, currentSectionCount) * multiplier,
    height: (reportedChromeMinSize?.height ?? APP_WINDOW_MIN_HEIGHT_PX) * multiplier,
  };
}

/**
 * How the window is held by its display: FREE (it may be any size and run off
 * screen), or bound to it -- MAXIMIZED to its work area, or FULL SCREEN on the
 * whole of it. The OS's half-screen snaps are free here: Electron reports them
 * as ordinary bounds, and the window's minimum still applies to them.
 */
type DisplayBinding = 'free' | 'maximized' | 'fullscreen';

function displayBindingOf(windowRef: BrowserWindow): DisplayBinding {
  if (windowRef.isFullScreen()) return 'fullscreen';
  if (windowRef.isMaximized()) return 'maximized';
  return 'free';
}

/**
 * Whether double size is possible for the window under `binding` (passed so a
 * binding about to be entered can be judged before it is): always when free,
 * and when bound only where its doubled minimum fits the space the display
 * gives that binding.
 */
function doubleSizePossible(windowRef: BrowserWindow, binding: DisplayBinding): boolean {
  if (binding === 'free') return true;
  const display = screen.getDisplayMatching(windowRef.getBounds());
  return doubleSizeFits(computeMinSizeAt(true), binding === 'fullscreen' ? display.bounds : display.workArea);
}

/**
 * The one way the app binds its window to the display: double size is judged
 * against the binding FIRST, so where it does not fit it goes off in the same
 * step as the window is maximized or goes full screen rather than after.
 * Bindings the OS makes itself (a title-bar double-click, a keyboard shortcut)
 * are caught by the 'maximize' and 'enter-full-screen' events, a step late.
 */
function bindWindowToDisplay(windowRef: BrowserWindow, binding: 'maximized' | 'fullscreen'): void {
  reconcileDoubleSize(windowRef, binding);
  if (binding === 'fullscreen') windowRef.setFullScreen(true);
  else windowRef.maximize();
}

/**
 * Judges whether double size is possible now (doubleSizePossible), tells the
 * renderer when that changes (it turns the mode off and saves that, and the
 * button refuses), turns double size off where it no longer fits (the
 * renderer commits its sizes in the frame the zoom lands, App.tsx's
 * isDoubleSizeApplied), and sets the window minimum. Mini mode
 * is left alone: its window is deliberately smaller than any minimum, and
 * leaving it runs this again (applyNormalWindowConstraints).
 */
function reconcileDoubleSize(windowRef: BrowserWindow, binding: DisplayBinding = displayBindingOf(windowRef)): void {
  if (windowIsUtilityCollapsed) return;
  const available = doubleSizePossible(windowRef, binding);
  if (available !== doubleSizeAvailable) {
    doubleSizeAvailable = available;
    emitWindowEvent(windowRef.webContents, 'doubleSizeAvailable', available);
  }
  if (currentDoubleSizeMode && !available) {
    currentDoubleSizeMode = false;
    windowRef.webContents.setZoomFactor(1);
  }
  const { width: minWidth, height: minHeight } = computeEffectiveMinSize();
  windowRef.setMinimumSize(minWidth, minHeight);
}

/** Grows the window's current bounds if they're now smaller than minWidth/minHeight -- never shrinks it. */
function growWindowToMinimumSizeIfNeeded(windowRef: BrowserWindow, minWidth: number, minHeight: number): void {
  const bounds = windowRef.getBounds();
  const nextWidth = Math.max(bounds.width, minWidth);
  const nextHeight = Math.max(bounds.height, minHeight);
  if (nextWidth === bounds.width && nextHeight === bounds.height) return;
  const nextX = bounds.x - (nextWidth - bounds.width);
  const nextY = bounds.y - (nextHeight - bounds.height);
  windowRef.setBounds({ x: Math.max(0, nextX), y: Math.max(0, nextY), width: nextWidth, height: nextHeight });
}

// Matches the renderer's DEFAULT_BASE_PALETTE_COLOR (src/App.tsx). Used as the
// BrowserWindow's native backing-store fill until the renderer reports the
// active theme's resolved background color (see 'window-control:report-
// background-color' below). Without this, Chromium falls back to opaque
// white for any window surface it hasn't painted content into yet, which is
// visible as a white flash whenever the OS-level window grows faster than
// the renderer can repaint (e.g. expanding out of utility/mini mode).
const DEFAULT_ROOT_BACKGROUND_COLOR_HEX = '#F9F6F4';
const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
let currentRootBackgroundColorHex = DEFAULT_ROOT_BACKGROUND_COLOR_HEX;

const OPENABLE_EXTENSIONS = new Set(['.md', '.txt']);

// A portable build ships with an extra `portable.flag` resource (see
// electron-builder.portable.json5) that an installed build never has --
// its presence is the only thing distinguishing the two at runtime, since
// they're otherwise identical app bundles.
const isPortableBuild = app.isPackaged && existsSync(path.join(process.resourcesPath, 'portable.flag'));

// The folder a portable build keeps its "data" folder in: the one holding
// what the reader launched. On Linux that is the AppImage file, whose path
// the AppImage runtime publishes as APPIMAGE; the executable itself runs
// from a read-only mount under /tmp that disappears when the app exits.
const portableDataDir = path.join(path.dirname(process.env.APPIMAGE || app.getPath('exe')), 'data');

if (isPortableBuild) {
  // Redirect every persistent Electron path (settings, cookies, local
  // storage, GPU/disk cache, etc.) into the folder next to the executable
  // *before* app 'ready' fires, so nothing gets written to %APPDATA% before
  // we get a chance to move it. Everything lives under a single top-level
  // "data" folder so the whole unpacked directory can be zipped or deleted
  // with no trace left on the host system.
  const portableElectronDir = path.join(portableDataDir, 'electron');
  app.setPath('userData', portableElectronDir);
  app.setPath('sessionData', portableElectronDir);
  app.setPath('cache', path.join(portableElectronDir, 'Cache'));
}

if (app.isPackaged && !isPortableBuild) {
  // Pinned rather than derived from the package name (installedUserData.ts).
  app.setPath('userData', installedUserDataPath(app.getPath('appData')));
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

// Register the thockdown-music:// protocol BEFORE app.ready so Electron treats it
// as a privileged scheme.  The handler (registered after ready) reads the file
// from the main process, which works regardless of whether the renderer loaded
// from http://localhost (dev) or file:// (production).
//
// The scheme is a different origin from the page in both cases, and the music
// player routes the <audio> element through Web Audio (createMediaElementSource).
// Chromium silences cross-origin media in that graph unless it was fetched with
// CORS, and since Electron 44 that applies to this scheme too: the song plays
// (its time advances) but reaches the output as zeros. So the scheme is
// CORS-enabled, every response carries Access-Control-Allow-Origin, and the
// element asks for the file in CORS mode (MusicPlayerService's crossOrigin).
//
// thockdown-image:// serves stored images from the database by the SHA-256
// of their bytes (`thockdown-image://stored/<hash>`; src/shared/images.ts).
// Unlike the music scheme it does NOT bypass the page's CSP: the policy's
// img-src names it (contentSecurityPolicy.ts), so the policy stays the gate.
// The bytes behind a hash never change, so a response may be cached forever.
protocol.registerSchemesAsPrivileged([
  { scheme: IMAGE_SCHEME, privileges: { standard: true, secure: true } },
  { scheme: 'thockdown-music', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, bypassCSP: true, corsEnabled: true } },
]);

function normalizeExternalFilePath(value: string): string {
  const trimmed = value.trim().replace(/^"|"$/g, '');
  const normalized = path.normalize(trimmed);
  if (path.isAbsolute(normalized)) {
    return normalized;
  }
  return path.resolve(process.cwd(), normalized);
}

async function readExternalFileSnapshot(normalizedPath: string): Promise<{ content: string; modifiedAtMs: number } | null> {
  try {
    // stat AFTER the read: if a write lands between the two, the mtime then
    // describes a file at least as new as the bytes returned, so the
    // mismatch is detectable. The other order can report an mtime older
    // than the content, which reads as "unchanged" and is not.
    const content = await fsPromises.readFile(normalizedPath, 'utf8');
    const stat = await fsPromises.stat(normalizedPath);
    return { content, modifiedAtMs: stat.mtimeMs };
  } catch {
    return null;
  }
}

function isOpenableExternalFile(filePath: string): boolean {
  const normalizedPath = normalizeExternalFilePath(filePath);
  const ext = path.extname(normalizedPath).toLowerCase();
  return OPENABLE_EXTENSIONS.has(ext) && existsSync(normalizedPath);
}

function extractOpenablePaths(argv: string[]): string[] {
  return argv
    .map((value) => normalizeExternalFilePath(value))
    .filter((value) => value.length > 0)
    .filter((value) => path.isAbsolute(value))
    .filter((value) => isOpenableExternalFile(value));
}

function enqueueExternalFilePaths(filePaths: string[]): void {
  const seen = new Set(pendingExternalFilePaths);
  for (const filePath of filePaths) {
    if (seen.has(filePath)) continue;
    seen.add(filePath);
    pendingExternalFilePaths.push(filePath);
  }
}

async function importNotesFromPaths(filePaths: string[]): Promise<{ imported: number; createdNoteIds: string[]; errors: string[] }> {
  const createdNoteIds: string[] = []
  const errors: string[] = []

  if (!noteLifecycleService) {
    return { imported: 0, createdNoteIds, errors: ['Note lifecycle service is unavailable'] }
  }

  for (const filePath of filePaths) {
    try {
      const normalizedPath = normalizeExternalFilePath(filePath)
      const content = await fsPromises.readFile(normalizedPath, 'utf8')
      const note = await noteLifecycleService.createNote({ initialText: content, initialTags: ['import'] })
      createdNoteIds.push(note.id)
    } catch (error) {
      errors.push(String(error instanceof Error ? error.message : error))
    }
  }

  return { imported: createdNoteIds.length, createdNoteIds, errors }
}

async function importNotesFromFolder(folderPath: string): Promise<{ imported: number; createdNoteIds: string[]; errors: string[] }> {
  try {
    const entries = await fsPromises.readdir(folderPath, { withFileTypes: true })
    const filePaths = entries
      .filter((entry) => entry.isFile())
      .map((entry) => path.join(folderPath, entry.name))
      .filter((candidate) => ['.md', '.txt'].includes(path.extname(candidate).toLowerCase()))

    return importNotesFromPaths(filePaths)
  } catch (error) {
    return {
      imported: 0,
      createdNoteIds: [],
      errors: [String(error instanceof Error ? error.message : error)],
    }
  }
}

function flushPendingExternalPathsToRenderer(): void {
  if (!win || win.isDestroyed()) return;
  if (pendingExternalFilePaths.length === 0) return;

  const paths = [...pendingExternalFilePaths];
  pendingExternalFilePaths = [];
  for (const filePath of paths) {
    emitExternalFileEvent(win.webContents, 'opened', filePath);
  }
}

function resolveDataRoot(): string {
  // A harness that launches the app for a measurement or a playthrough names
  // a throwaway folder here, so it never reads, moves or deletes anybody's
  // notes (apps/notes/scripts). It wins over every other rule, the move of
  // legacy development data included.
  const overridden = process.env.THOCKDOWN_DATA_ROOT
  if (overridden) return overridden
  if (isPortableBuild) {
    return path.join(portableDataDir, 'app');
  }
  if (app.isPackaged) {
    return path.join(app.getPath('userData'), 'data');
  }
  return devDataRoot();
}

// An unpackaged run keeps its data in the app's own folder, `apps/notes/data`.
// The first run after the app moved there brings the data along from the
// repository root, where it was kept before (legacyDevDataMove.ts); resolved
// once, because the move must happen before any service opens a file.
let resolvedDevDataRoot: string | null = null
function devDataRoot(): string {
  if (resolvedDevDataRoot) return resolvedDevDataRoot
  const dataDir = path.join(process.env.APP_ROOT, 'data')
  const legacyDir = path.join(process.env.APP_ROOT, '..', '..', 'data')
  const result = moveLegacyDevData(legacyDir, dataDir)
  if (result.kind === 'moved') {
    console.log(`[data] moved ${result.entries.length} entries from ${legacyDir} to ${dataDir}`)
  } else if (result.kind === 'both-hold-data') {
    console.warn(`[data] ${legacyDir} still holds data, but ${dataDir} is in use and was left as it is; nothing was moved or merged`)
  }
  resolvedDevDataRoot = dataDir
  return dataDir
}

async function createHiddenExportWindow(htmlContent: string): Promise<BrowserWindow> {
  const exportWindow = new BrowserWindow({
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      sandbox: true,
      webSecurity: true,
      backgroundThrottling: false,
    },
  })

  const tempHtmlPath = path.join(app.getPath('temp'), `thockdown-notes-export-${Date.now()}.html`)
  await fsPromises.writeFile(tempHtmlPath, htmlContent, 'utf8')

  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error('Export page load timeout'))
    }, 15000)

    const cleanup = () => {
      clearTimeout(timeout)
      exportWindow.webContents.removeAllListeners('did-finish-load')
      exportWindow.webContents.removeAllListeners('did-fail-load')
    }

    exportWindow.webContents.once('did-finish-load', async () => {
      cleanup()
      try {
        await exportWindow!.webContents.executeJavaScript('document.fonts.ready')
      } catch {
        // Continue even if fonts.ready is unavailable or fails.
      }
      resolve()
    })
    exportWindow.webContents.once('did-fail-load', (_event, errorCode, errorDescription) => {
      cleanup()
      reject(new Error(`Export page failed to load: ${errorCode} ${errorDescription}`))
    })

    exportWindow.loadFile(tempHtmlPath).catch((error) => {
      cleanup()
      reject(error)
    })
  })

  exportWindow.once('closed', () => {
    fsPromises.unlink(tempHtmlPath).catch(() => {})
  })

  return exportWindow
}

function registerIpcHandlers() {
  if (!databaseService) {
    databaseService = new DatabaseService(resolveDataRoot())
  }
  if (!noteLifecycleService) {
    noteLifecycleService = new NoteLifecycleService(databaseService, {
      onNoteDeleted: (id) => {
        if (win && !win.isDestroyed()) emitNoteEvent(win.webContents, 'deleted', { id })
      },
    });
  }
  if (!stateService) {
    stateService = new StateService(resolveDataRoot());
  }

  registerInvokeHandlers<NoteLifecycleApi, IpcMainInvokeEvent>(NOTE_LIFECYCLE_CHANNELS, {
    listNotes: async () => noteLifecycleService!.listNotes(),
    loadNote: async (_event, input) => noteLifecycleService!.loadNote(input),
    createNote: async (_event, input) => noteLifecycleService!.createNote(input),
    saveNote: async (_event, input) => noteLifecycleService!.saveNote(input),
    deleteNote: async (_event, input) => noteLifecycleService!.deleteNote(input),
    getNoteTags: async (_event, input) => noteLifecycleService!.getNoteTags(input),
    addTagToNote: async (_event, input) => noteLifecycleService!.addTagToNote(input),
    removeTagFromNote: async (_event, input) => noteLifecycleService!.removeTagFromNote(input),
    reorderNoteTags: async (_event, input) => noteLifecycleService!.reorderNoteTags(input),
    renameTag: async (_event, input) => noteLifecycleService!.renameTag(input),
    listTags: async () => noteLifecycleService!.listTags(),
    saveNoteUiState: async (_event, input) => noteLifecycleService!.saveNoteUiState(input),
    getNoteUiState: async (_event, input) => noteLifecycleService!.getNoteUiState(input),
    updateExternalNoteState: async (_event, input) => noteLifecycleService!.updateExternalNoteState(input),
    saveNoteSnapshot: async (_event, input) => noteLifecycleService!.saveNoteSnapshot(input),
    getNoteSnapshots: async (_event, input) => noteLifecycleService!.getNoteSnapshots(input),
    getFromDiskBaseline: async (_event, input) => noteLifecycleService!.getFromDiskBaseline(input),
    deleteNoteSnapshot: async (_event, input) => noteLifecycleService!.deleteNoteSnapshot(input),
    saveSnapshotAnchor: async (_event, input) => noteLifecycleService!.saveSnapshotAnchor(input),
    getSnapshotAnchor: async (_event, input) => noteLifecycleService!.getSnapshotAnchor(input),
    branchNoteFromSnapshot: async (_event, input) => noteLifecycleService!.branchNoteFromSnapshot(input),
    syncExternalNoteToFile: async (_event, input) => noteLifecycleService!.syncExternalNoteToFile(input),
    getNoteIdByExternalPath: async (_event, input) => noteLifecycleService!.getNoteIdByExternalPath(input),
    setNoteAssignedId: async (_event, input) => noteLifecycleService!.setNoteAssignedId(input),
    setNoteTimeless: async (_event, input) => noteLifecycleService!.setNoteTimeless(input),
  }, handleTracked);

  registerInvokeHandlers<AppStateApi, IpcMainInvokeEvent>(APP_STATE_CHANNELS, {
    loadAppState: async () => stateService!.loadAppState(),
    saveAppState: async (_event, payload) => {
      await stateService!.saveAppState(payload)
      // The request filter follows the setting as SAVED, read back through
      // the same sanitizer the next launch will read it through.
      const saved = await stateService!.loadAppState().catch(() => null)
      setRemoteImagesAllowed(saved?.menu?.allowRemoteImages === true)
    },
    clearAppState: async (_event, currentMenu) => {
      databaseService?.resetToFactoryDefaults();
      await stateService!.clearAppState(currentMenu);
      setRemoteImagesAllowed(false);
    },
    loadWindowState: async () => stateService!.loadWindowState(),
    saveWindowState: async (_event, payload) => stateService!.saveWindowState(payload),
  }, handleTracked);

  registerInvokeHandlers<FileSyncApi, IpcMainInvokeEvent>(FILE_SYNC_CHANNELS, {
    importNotes: async (event, request) => {
      const winRef = BrowserWindow.fromWebContents(event.sender) ?? win
      if (!winRef) {
        return { imported: 0, createdNoteIds: [], errors: ['No active window available'] }
      }

      try {
        const result = await dialog.showOpenDialog(winRef, {
          properties: ['openFile', 'multiSelections'],
          filters: [
            { name: `Markdown and Text Files, or a backup's ${BACKUP_MANIFEST_NAME}`, extensions: ['md', 'txt', 'json'] },
          ],
          title: `Select files to import, or a backup's ${BACKUP_MANIFEST_NAME}`,
        })

        if (result.canceled || result.filePaths.length === 0) {
          return { imported: 0, createdNoteIds: [] }
        }

        // A backup's manifest reads the whole backup back.
        const manifestPath = result.filePaths.find((candidate) => path.basename(candidate).toLowerCase() === BACKUP_MANIFEST_NAME)
        if (manifestPath) {
          return await readBackup(manifestPath, {
            mode: request?.renameExisting ? 'rename-existing' : 'rename-incoming',
            openNoteIds: Array.isArray(request?.openNoteIds) ? request.openNoteIds : [],
          }, databaseService!, noteLifecycleService!)
        }

        let imported = 0
        const createdNoteIds: string[] = []
        const errors: string[] = []

        for (const selectedPath of result.filePaths) {
          try {
            const stats = await fsPromises.stat(selectedPath)
            if (stats.isDirectory()) {
              const folderResult = await importNotesFromFolder(selectedPath)
              imported += folderResult.imported
              createdNoteIds.push(...folderResult.createdNoteIds)
              if (folderResult.errors) errors.push(...folderResult.errors)
            } else if (stats.isFile()) {
              const fileResult = await importNotesFromPaths([selectedPath])
              imported += fileResult.imported
              createdNoteIds.push(...fileResult.createdNoteIds)
              if (fileResult.errors) errors.push(...fileResult.errors)
            }
          } catch (error) {
            errors.push(String(error instanceof Error ? error.message : error))
          }
        }

        return { imported, createdNoteIds, errors }
      } catch (error) {
        return { imported: 0, createdNoteIds: [], errors: [String(error instanceof Error ? error.message : error)] }
      }
    },
    backupDatabase: async () => {
      const backupPath = await databaseService!.backupNow()
      shell.showItemInFolder(backupPath)
      return backupPath
    },
  }, handleTracked);

  registerSendHandlers<WindowControlsApi, IpcMainEvent>(WINDOW_CONTROL_SEND_CHANNELS, {
    setMixHeard: (_event, heard) => onMixHeard(heard),
    minimize: () => {
      if (!win || win.isDestroyed()) return
      win.minimize()
    },
    toggleMaximize: () => {
      if (!win || win.isDestroyed()) return
      if (windowIsUtilityCollapsed) {
        restoreWindowFromUtilityCollapse()
      }
      if (win.isMaximized()) {
        win.unmaximize()
      } else {
        bindWindowToDisplay(win, 'maximized')
      }
    },
    close: () => {
      if (!win || win.isDestroyed()) return
      win.close()
    },
    quitPrepared: (_event, token) => {
      quitAnswers.get(token)?.()
    },
    toggleDevTools: () => {
      if (!win || win.isDestroyed()) return
      if (win.webContents.isDevToolsOpened()) {
        win.webContents.closeDevTools()
      } else {
        win.webContents.openDevTools({ mode: 'detach' })
      }
    },

    // Custom (JS-driven) window dragging -- replaces `-webkit-app-region: drag`
    // so pointer tracking in the renderer (the custom cursor overlay) never
    // gets swallowed by a native Chromium drag region. See src/shared/windowDrag.ts
    // and src/window/useWindowDragRegion.ts for the renderer side.
    //
    // A maximized window is never moved through this path -- Windows won't
    // apply setBounds()/unmaximize() while the mouse button is still held
    // down, so there's no way to make it live-follow the cursor. Restoring a
    // maximized window via drag is instead handled by the restoreMaximized
    // channel below, fired once on the actual mouseup. See
    // useWindowDragRegion.ts's doc comment for the full story.
    startWindowDrag: (_event, screenX, screenY) => {
      if (!win || win.isDestroyed() || win.isMaximized()) {
        windowDragState = null
        return
      }

      const bounds = win.getBounds()
      windowDragState = {
        startCursorX: screenX,
        startCursorY: screenY,
        startWinX: bounds.x,
        startWinY: bounds.y,
      }
    },

    moveWindowDrag: (_event, screenX, screenY) => {
      if (!win || win.isDestroyed() || !windowDragState) return
      const dx = screenX - windowDragState.startCursorX
      const dy = screenY - windowDragState.startCursorY
      win.setPosition(
        Math.round(windowDragState.startWinX + dx),
        Math.round(windowDragState.startWinY + dy),
      )
    },

    endWindowDrag: () => {
      windowDragState = null
      // The app moves its own window (setPosition), which does not reliably
      // fire 'moved', so the end of a drag is where it may have changed display.
      if (win && !win.isDestroyed()) reconcileDoubleSize(win)
    },

    // Fired on genuine mouseup after a drag started on a maximized window's
    // title-bar chrome (see useWindowDragRegion.ts). Restores the window and
    // places it as if the drag had been live-followed the whole time: the
    // point under the cursor at mousedown (originX/Y, while still maximized)
    // stays under the cursor at release (releaseX/Y, after restoring).
    // getNormalBounds() (not getBounds()) is used for the restored size --
    // see readCurrentWindowState()'s comment on why getBounds() can't be
    // trusted while maximized.
    restoreMaximizedWindow: (_event, originX, _originY, releaseX, releaseY) => {
      if (!win || win.isDestroyed() || !win.isMaximized()) return

      const maximizedBounds = win.getBounds()
      const normalBounds = win.getNormalBounds()
      const relativeX = maximizedBounds.width > 0
        ? (originX - maximizedBounds.x) / maximizedBounds.width
        : 0.5
      const targetX = Math.round(releaseX - relativeX * normalBounds.width)
      const targetY = Math.max(0, Math.round(releaseY - 10))
      const winRef = win
      winRef.once('unmaximize', () => {
        if (winRef.isDestroyed()) return
        winRef.setBounds({ x: targetX, y: targetY, width: normalBounds.width, height: normalBounds.height })
      })
      winRef.unmaximize()
    },

    // The renderer reports the active theme's resolved root background color
    // (opaque #RRGGBB) whenever it changes, so the native window's own paint
    // fallback stays in sync with the current preset. This closes the white-
    // flash gap during native bounds changes (see restoreWindowFromUtilityCollapse)
    // where Chromium has to fill screen area the renderer hasn't painted yet.
    reportBackgroundColor: (_event, hex: unknown) => {
      if (typeof hex !== 'string' || !HEX_COLOR_PATTERN.test(hex)) return
      currentRootBackgroundColorHex = hex
      if (win && !win.isDestroyed()) {
        win.setBackgroundColor(hex)
      }
    },

    // Adjust minimum size / bounds when the renderer reports the sidebar visibility
    setSidebarVisible: (_event, visible: unknown) => {
      try {
        if (!win || win.isDestroyed()) return
        currentSidebarVisible = Boolean(visible)
        reconcileDoubleSize(win)
        const { width: minWidth, height: minHeight } = computeEffectiveMinSize()

        // If enabling the sidebar and the current width is smaller than the new minimum,
        // expand the window so the toolbar and other content meet the min width.
        if (currentSidebarVisible) {
          growWindowToMinimumSizeIfNeeded(win, minWidth, minHeight)
        }
      } catch (error) {
        console.warn('Failed to apply sidebar-visibility window constraints', error)
      }
    },

    // Adjust minimum size / bounds when the renderer reports how many editor
    // sections are currently open -- the minimum width tracks whatever the
    // open sections need to all sit at their own minimum (or the chrome floor
    // if that's larger), so a section can never be squeezed narrower than its
    // own minimum just by resizing the window.
    setSectionCount: (_event, sectionCount: unknown) => {
      try {
        if (!win || win.isDestroyed()) return
        const parsedCount = Number(sectionCount)
        currentSectionCount = Number.isFinite(parsedCount) ? Math.max(1, Math.round(parsedCount)) : 1
        reconcileDoubleSize(win)
        const { width: minWidth, height: minHeight } = computeEffectiveMinSize()
        growWindowToMinimumSizeIfNeeded(win, minWidth, minHeight)
      } catch (error) {
        console.warn('Failed to apply section-count window constraints', error)
      }
    },

    // The renderer's own computed chrome minimum, sent whenever it changes --
    // which in practice means whenever the user moves the spacing slider, since
    // every term in it scales with that setting (see src/App.tsx's
    // appShellMinWidthPx / appShellMinHeightPx). Until the first of these
    // arrives, the constants above stand in at default spacing.
    //
    // Deliberately never grows the window: unlike enabling the sidebar or double
    // size, nudging the spacing slider isn't a request to resize anything, and a
    // window that crept larger on every tick of the slider would be obnoxious.
    // The new minimum still applies from the next manual resize on.
    setChromeMinSize: (_event, size: unknown) => {
      try {
        if (!win || win.isDestroyed()) return
        const candidate = size as { width?: unknown; widthWithoutSidebar?: unknown; height?: unknown; doubleSize?: unknown } | null
        const width = Number(candidate?.width)
        const widthWithoutSidebar = Number(candidate?.widthWithoutSidebar)
        const height = Number(candidate?.height)
        if (![width, widthWithoutSidebar, height].every((value) => Number.isFinite(value) && value > 0)) return
        reportedChromeMinSizeByMode[candidate?.doubleSize === true ? 'double' : 'regular'] = {
          width: Math.ceil(width),
          widthWithoutSidebar: Math.ceil(widthWithoutSidebar),
          height: Math.ceil(height),
        }
        reconcileDoubleSize(win)
      } catch (error) {
        console.warn('Failed to apply reported chrome minimum size', error)
      }
    },

    // Toggles "double size" mode: 2x Chromium page zoom paired with a doubled
    // window minimum (see computeEffectiveMinSize), so 2x content gets 2x room
    // instead of being squeezed the way plain browser zoom would squeeze it.
    // Disabling relaxes the minimum back down but -- consistent with the
    // sidebar/section-count handlers above -- never shrinks the window itself.
    // Refused where double size does not fit (the renderer refuses first,
    // from the availability it was told).
    setDoubleSizeMode: (_event, enabled: unknown) => {
      try {
        if (!win || win.isDestroyed()) return
        currentDoubleSizeMode = Boolean(enabled) && doubleSizeAvailable
        win.webContents.setZoomFactor(currentDoubleSizeMode ? 2 : 1)
        reconcileDoubleSize(win)
        if (currentDoubleSizeMode) {
          const { width: minWidth, height: minHeight } = computeEffectiveMinSize()
          growWindowToMinimumSizeIfNeeded(win, minWidth, minHeight)
        }
      } catch (error) {
        console.warn('Failed to apply double-size-mode window constraints', error)
      }
    },

    // Immersive mode (the renderer's isImmersiveMode) takes the window full
    // screen and back. The ordinary window's state is kept aside first, so what
    // is saved while full screen is that, not the screen -- see
    // readPersistableWindowState. A request the window will not honour (mini
    // mode) is answered with the state it actually has, so the renderer never
    // believes the window is full screen when it is not.
    setFullScreen: (_event, enabled: unknown) => {
      try {
        if (!win || win.isDestroyed()) return
        const next = Boolean(enabled)
        if (next === win.isFullScreen()) return
        if (next && windowIsUtilityCollapsed) {
          emitWindowEvent(win.webContents, 'fullScreenState', false)
          return
        }
        if (next) preFullScreenWindowState = readCurrentWindowState(win)
        if (next) bindWindowToDisplay(win, 'fullscreen')
        else win.setFullScreen(false)
      } catch (error) {
        console.warn('Failed to toggle full screen', error)
      }
    },
  }, ipcMain.on.bind(ipcMain))

  registerInvokeHandlers<WindowControlsApi, IpcMainInvokeEvent>(WINDOW_CONTROL_INVOKE_CHANNELS, {
    toggleUtilityCollapse: (_event, payload: unknown) => {
      if (!win || win.isDestroyed()) return false

      if (windowIsUtilityCollapsed) {
        const restored = restoreWindowFromUtilityCollapse()
        // Leaving mini mode maximizes, matching the glyph on the button that
        // does it (the expand-to-corners arrows, not a restore-down box). Mini
        // mode is the app at its smallest, so the way out of it is the app at
        // its largest -- and the previous windowed size is not lost, because
        // restore ran first: it is what unmaximize will hand back.
        //
        // Deliberately here rather than inside restoreWindowFromUtilityCollapse,
        // which `toggleMaximize` also calls on its way to deciding
        // maximize-vs-unmaximize itself; maximizing in there would fight it.
        if (restored && !win.isMaximized()) {
          bindWindowToDisplay(win, 'maximized')
        }
        return restored
      }

      const targetSize = resolveUtilityCollapseSize(payload)
      return collapseWindowToUtilityGrid(targetSize)
    },
  }, handleTracked)

  registerInvokeHandlers<ExternalFilesApi, IpcMainInvokeEvent>(EXTERNAL_FILE_CHANNELS, {
    getPendingFilePaths: async () => {
      const paths = [...pendingExternalFilePaths];
      pendingExternalFilePaths = [];
      return paths;
    },
    readFileContent: async (_event, filePath: unknown) => {
      if (typeof filePath !== 'string' || !isOpenableExternalFile(filePath)) return null;
      const normalizedPath = normalizeExternalFilePath(filePath);
      try {
        return await fsPromises.readFile(normalizedPath, 'utf8');
      } catch {
        return null;
      }
    },
    readFileSnapshot: async (_event, filePath: unknown) => {
      if (typeof filePath !== 'string' || !isOpenableExternalFile(filePath)) return null;
      return readExternalFileSnapshot(normalizeExternalFilePath(filePath));
    },
    readNoteFile: async (_event, noteId: unknown) => {
      if (typeof noteId !== 'string' || !databaseService) return null;
      const record = databaseService.getNoteRecord(noteId);
      if (!record?.isTemp || !record.externalPath || !isOpenableExternalFile(record.externalPath)) return null;
      return readExternalFileSnapshot(normalizeExternalFilePath(record.externalPath));
    },
    writeFileContent: async (_event, filePath: unknown, content: unknown) => {
      if (typeof filePath !== 'string' || typeof content !== 'string') return false;
      if (!isOpenableExternalFile(filePath)) return false;
      const normalizedPath = normalizeExternalFilePath(filePath);
      try {
        await writeFileDurably(normalizedPath, content);
        return true;
      } catch {
        return false;
      }
    },
    watchNoteFiles: async (_event, noteIds: unknown) => {
      if (!Array.isArray(noteIds) || !databaseService) return;
      const entries: Array<{ noteId: string; filePath: string }> = [];
      for (const noteId of noteIds) {
        if (typeof noteId !== 'string') continue;
        const record = databaseService.getNoteRecord(noteId);
        if (!record?.isTemp || !record.externalPath || !isOpenableExternalFile(record.externalPath)) continue;
        entries.push({ noteId, filePath: normalizeExternalFilePath(record.externalPath) });
      }
      externalFileWatcher.setWatched(entries);
    },
    getFileBasename: async (_event, filePath: unknown) => {
      if (typeof filePath !== 'string') return '';
      try {
        return path.basename(normalizeExternalFilePath(filePath));
      } catch {
        return '';
      }
    },
  }, handleTracked);

  registerInvokeHandlers<ExportApi, IpcMainInvokeEvent>(EXPORT_CHANNELS, {
    openExternalUrl: async (_event, url: string) => {
      await openExternalIfAllowed(url)
    },
    selectExportFolder: async (event) => {
      try {
        const winRef = BrowserWindow.fromWebContents(event.sender) ?? win
        if (!winRef) return null
        const result = await dialog.showOpenDialog(winRef, {
          properties: ['openDirectory', 'createDirectory'],
          title: 'Select export destination',
        })
        if (result.canceled || result.filePaths.length === 0) return null
        return result.filePaths[0]
      } catch (error) {
        console.warn('[main] select-export-folder failed', error)
        return null
      }
    },
    exportPdf: async (_event, folderPath: string, fileName: string, htmlContent?: string) => {
      let exportWindow: BrowserWindow | null = null
      try {
        if (!folderPath || !fileName || typeof htmlContent !== 'string') {
          return { ok: false, error: 'Invalid export arguments' }
        }
        await fsPromises.mkdir(folderPath, { recursive: true })

        const base = sanitizeExportFileName(fileName)
        let outPath = path.join(folderPath, base)
        const exists = await fsPromises.stat(outPath).then(() => true).catch(() => false)
        if (exists) {
          const now = new Date()
          const hh = String(now.getHours()).padStart(2, '0')
          const mm = String(now.getMinutes()).padStart(2, '0')
          const timeSuffix = ` (${hh}-${mm})`
          const ext = path.extname(base)
          const nameOnly = base.substring(0, base.length - ext.length)
          let candidate = `${nameOnly}${timeSuffix}${ext}`
          let candidatePath = path.join(folderPath, candidate)
          let counter = 1
          while (await fsPromises.stat(candidatePath).then(() => true).catch(() => false)) {
            counter += 1
            candidate = `${nameOnly}${timeSuffix} v${counter}${ext}`
            candidatePath = path.join(folderPath, candidate)
          }
          outPath = candidatePath
        }

        exportWindow = await createHiddenExportWindow(htmlContent)

        const pdfOpts: PrintToPDFOptions = {
          printBackground: true,
          pageSize: 'A4',
        }

        const data = await exportWindow.webContents.printToPDF(pdfOpts)
        await fsPromises.writeFile(outPath, data)

        return { ok: true, path: outPath }
      } catch (error) {
        console.warn('[main] export-pdf failed', error)
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      } finally {
        if (exportWindow && !exportWindow.isDestroyed()) {
          exportWindow.destroy()
        }
      }
    },
    // The Markdown backup (src/shared/notesBackup.ts, electron/notesBackupIo.ts).
    exportAllNotesMarkdown: async () => {
      try {
        const owner = win && !win.isDestroyed() ? win : null
        const options: OpenDialogOptions = { title: 'Export all notes as Markdown', properties: ['openDirectory', 'createDirectory'] }
        const { filePaths, canceled } = owner ? await dialog.showOpenDialog(owner, options) : await dialog.showOpenDialog(options)
        if (canceled || filePaths.length === 0) return { ok: false }
        // Local time, to the second, so a second export never mixes into the first.
        const now = new Date()
        const two = (value: number) => String(value).padStart(2, '0')
        const stamp = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`
        const root = path.join(filePaths[0], `Thockdown notes ${stamp}`)
        await writeBackup(root, databaseService!)
        shell.showItemInFolder(root)
        return { ok: true, path: root }
      } catch (error) {
        console.warn('[main] export-all-notes-md failed', error)
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
    },
    // Writes the markdown the renderer assembled rather than copying a note's
    // file off disk: an "Export All" is the parent plus every chapter joined
    // in order, which exists as no single file -- and the renderer is the one
    // that holds the live, not-yet-autosaved text of whatever is open.
    exportMarkdown: async (_event, folderPath: string, fileName: string, markdownText: string) => {
      try {
        if (!folderPath || !fileName || typeof markdownText !== 'string') {
          return { ok: false, error: 'Invalid export arguments' }
        }
        await fsPromises.mkdir(folderPath, { recursive: true })
        const outPath = path.join(folderPath, sanitizeExportFileName(fileName))
        await fsPromises.writeFile(outPath, markdownText, 'utf8')
        return { ok: true, path: outPath }
      } catch (error) {
        console.warn('[main] export-md failed', error)
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
    },
  }, handleTracked);

  const spellCheckDictionaries = new SpellCheckDictionaries(path.join(resolveDataRoot(), 'dictionaries'))
  registerInvokeHandlers<SpellCheckApi, IpcMainInvokeEvent>(SPELL_CHECK_CHANNELS, {
    listDictionaries: async () => spellCheckDictionaries.list(),
    readDictionary: async (_event, id) => spellCheckDictionaries.read(id),
    listWords: async (_event, id) => spellCheckDictionaries.listWords(id),
    addWords: async (_event, id, words) => spellCheckDictionaries.addWords(id, words),
    removeWords: async (_event, id, words) => spellCheckDictionaries.removeWords(id, words),
    createDictionary: async () => spellCheckDictionaries.create(),
    installDictionary: async (event) => {
      const owner = BrowserWindow.fromWebContents(event.sender) ?? win
      const options = {
        title: 'Install Hunspell dictionaries: a .dic with its .aff, or an .oxt, .xpi or .zip holding them',
        filters: [{ name: 'Hunspell dictionary', extensions: DICTIONARY_FILE_EXTENSIONS }],
        properties: ['openFile' as const, 'multiSelections' as const],
      }
      const { filePaths, canceled } = owner ? await dialog.showOpenDialog(owner, options) : await dialog.showOpenDialog(options)
      if (canceled || filePaths.length === 0) return []
      return spellCheckDictionaries.install(filePaths)
    },
    renameDictionary: async (_event, id, label) => spellCheckDictionaries.rename(id, label),
    setDictionaryIcon: async (_event, id, icon) => spellCheckDictionaries.setIcon(id, icon),
    resetDictionary: async (_event, id) => spellCheckDictionaries.reset(id),
  }, handleTracked);

  registerInvokeHandlers<TextureCacheApi, IpcMainInvokeEvent>(TEXTURE_CHANNELS, {
    getCachedTexture: async (_event, request) => {
      return databaseService!.getTextureCache(request);
    },
    saveCachedTexture: async (_event, request, payload) => {
      databaseService!.saveTextureCache(request, payload);
    },
    purgeCachedTextures: async (_event, request) => {
      return databaseService!.purgeTextureCache(request);
    },
  }, handleTracked);

  registerInvokeHandlers<UiLoadoutApi, IpcMainInvokeEvent>(LOADOUT_CHANNELS, {
    list: async () => {
      return databaseService!.listUiLoadouts();
    },
    setActive: async (_event, id) => {
      return databaseService!.setActiveUiLoadout(id);
    },
    editActive: async (_event, mode, loadout) => databaseService!.editActiveUiLoadout(mode, loadout),
    create: async (_event, mode) => databaseService!.createUiLoadout(mode),
    deleteCustom: async (_event, id) => databaseService!.deleteCustomUiLoadout(id),
    restoreFactory: async (_event, id) => databaseService!.restoreFactoryUiLoadout(id),
    rename: async (_event, id, name) => databaseService!.renameUiLoadout(id, name),
    setIcon: async (_event, id, icon) => databaseService!.setUiLoadoutIcon(id, icon),
    exportTdl: async () => {
      const content = databaseService!.buildTdlContent();
      const { filePath, canceled } = await dialog.showSaveDialog({
        title: 'Export layouts',
        defaultPath: 'my-layouts.tdl',
        filters: [{ name: 'Thockdown Layout', extensions: ['tdl'] }],
      });
      if (canceled || !filePath) return;
      await fsPromises.writeFile(filePath, content, 'utf-8');
    },
    exportTdlEntry: async (_event, id: number) => {
      const content = databaseService!.buildTdlContentForEntry(id);
      const defaultName = `layout-${Math.abs(id)}.tdl`;
      const { filePath, canceled } = await dialog.showSaveDialog({
        title: 'Export layout',
        defaultPath: defaultName,
        filters: [{ name: 'Thockdown Layout', extensions: ['tdl'] }],
      });
      if (canceled || !filePath) return;
      await fsPromises.writeFile(filePath, content, 'utf-8');
    },
    importTdl: async () => {
      const { filePaths, canceled } = await dialog.showOpenDialog({
        title: 'Import layouts',
        filters: [{ name: 'Thockdown Layout', extensions: ['tdl'] }],
        properties: ['openFile'],
      });
      if (canceled || filePaths.length === 0) return databaseService!.listUiLoadouts();
      const content = await fsPromises.readFile(filePaths[0], 'utf-8');
      return databaseService!.importTdlLoadouts(content);
    },
  }, handleTracked);

  // ---- Soundscape files ----------------------------------------------------
  // Only the dialogs and the file: soundscapes live in the renderer's state
  // (see packages/soundscape/soundscapeFile.ts).

  registerInvokeHandlers<SoundscapeFileApi, IpcMainInvokeEvent>(SOUNDSCAPE_FILE_CHANNELS, {
    save: async (_event, content: unknown, defaultName: unknown) => {
      if (typeof content !== 'string') return;
      const { filePath, canceled } = await dialog.showSaveDialog({
        title: 'Export soundscapes',
        defaultPath: typeof defaultName === 'string' && defaultName ? defaultName : `my-soundscapes.${SOUNDSCAPE_FILE_EXTENSION}`,
        filters: [{ name: 'Thockdown Soundscape', extensions: [SOUNDSCAPE_FILE_EXTENSION] }],
      });
      if (canceled || !filePath) return;
      await fsPromises.writeFile(filePath, content, 'utf-8');
    },
    open: async () => {
      const { filePaths, canceled } = await dialog.showOpenDialog({
        title: 'Import soundscapes',
        filters: [{ name: 'Thockdown Soundscape', extensions: [SOUNDSCAPE_FILE_EXTENSION] }],
        properties: ['openFile'],
      });
      if (canceled || filePaths.length === 0) return null;
      return fsPromises.readFile(filePaths[0], 'utf-8');
    },
  }, handleTracked);

  // ---- Music player --------------------------------------------------------

  const AUDIO_FILTER = [{
    name: 'Audio Files',
    extensions: [...AUDIO_EXTENSIONS].map((ext) => ext.slice(1)), // strip leading dot
  }];

  registerInvokeHandlers<AudioPlayerApi, IpcMainInvokeEvent>(AUDIO_PLAYER_CHANNELS, {
    getMusicSets: async () => databaseService!.getMusicSets(),
    createMusicSet: async () => databaseService!.createMusicSet(),
    renameMusicSet: async (_event, slot, name) => databaseService!.renameMusicSet(slot, name),
    setMusicSetIcon: async (_event, slot, icon) => databaseService!.setMusicSetIcon(slot, icon),
    moveMusicSet: async (_event, draggedSlot, targetSlot) => databaseService!.moveMusicSet(draggedSlot, targetSlot),
    deleteMusicSet: async (_event, slot) => databaseService!.deleteMusicSet(slot),
    pickFiles: async () => {
      const { filePaths, canceled } = await dialog.showOpenDialog({
        title: 'Add songs',
        filters: AUDIO_FILTER,
        properties: ['openFile', 'multiSelections'],
      });
      return canceled ? [] : filePaths;
    },
    pickFolder: async () => {
      const { filePaths, canceled } = await dialog.showOpenDialog({
        title: 'Add folder of songs',
        properties: ['openDirectory'],
      });
      return canceled || filePaths.length === 0 ? null : filePaths[0];
    },
    addFolder: async (_event, slot: PlaylistSlot, folderPath: string) => {
      const indexedFiles = await indexMusicPaths([folderPath])
      if (indexedFiles.length === 0) return 0
      databaseService!.addMusicSongs(slot, indexedFiles)
      return indexedFiles.length
    },
    addPaths: async (_event, slot: PlaylistSlot, paths: string[]) => {
      const indexedFiles = await indexMusicPaths(paths)
      if (indexedFiles.length === 0) return 0
      databaseService!.addMusicSongs(slot, indexedFiles)
      return indexedFiles.length
    },
    getPlaylist: async (_event, slot: PlaylistSlot) => {
      return databaseService!.getMusicPlaylist(slot);
    },
    addSongs: async (_event, slot: PlaylistSlot, filePaths: string[]) => {
      const indexedFiles = await indexMusicPaths(filePaths)
      return databaseService!.addMusicSongs(slot, indexedFiles)
    },
    getSongTags: async () => databaseService!.getMusicSongTags(),
    setSongTags: async (_event, id: number, tags: string[]) => databaseService!.setMusicSongTags(id, tags),
    removeFromSet: async (_event, slot: PlaylistSlot, songIds: number[]) => {
      databaseService!.removeSongsFromMusicSet(slot, songIds);
    },
    clearPlaylist: async (_event, slot: PlaylistSlot) => {
      databaseService!.clearMusicPlaylist(slot);
    },
    removeSong: async (_event, id: number) => {
      databaseService!.removeMusicSong(id);
    },
    nextSong: async (_event, query: MusicPoolQuery, currentId: number | null) => {
      return databaseService!.nextMusicSong(query, currentId);
    },
    getPool: async (_event, query: MusicPoolQuery) => {
      return databaseService!.getMusicPool(query);
    },
    chooseSong: async (_event, query: MusicPoolQuery, currentId: number | null, id: number) => {
      return databaseService!.chooseMusicSong(query, currentId, id);
    },
    stepBackTo: async (_event, query: MusicPoolQuery, currentId: number | null, previousId: number) => {
      databaseService!.stepBackMusicQueue(query, currentId, previousId);
    },
    purgeSong: async (_event, id: number) => {
      databaseService!.purgeMusicSong(id);
    },
    getPlaylistCounts: async () => {
      return databaseService!.getMusicPlaylistCounts();
    },
    getSongById: async (_event, id: number) => {
      return databaseService!.getMusicSongById(id);
    },
  }, handleTracked);

  registerInvokeHandlers<NoteTabsApi, IpcMainInvokeEvent>(NOTE_TABS_CHANNELS, {
    listTabs: () => databaseService!.listNoteTabs(),
    addTab: (_event, sectionId, noteId) => databaseService!.addNoteTab(sectionId, noteId),
    removeTab: (_event, sectionId, noteId) => databaseService!.removeNoteTab(sectionId, noteId),
    reorderTabs: (_event, sectionId, orderedNoteIds) => databaseService!.reorderNoteTabs(sectionId, orderedNoteIds),
    setLastActiveChapter: (_event, sectionId, noteId, chapterNoteId) =>
      databaseService!.setNoteTabLastActiveChapter(sectionId, noteId, chapterNoteId),
  }, handleTracked);

  registerInvokeHandlers<EditorSectionsApi, IpcMainInvokeEvent>(EDITOR_SECTIONS_CHANNELS, {
    listSections: async () => {
      return databaseService!.listEditorSections();
    },
    createSection: async (_event, name?: string | null, afterPosition?: number) => {
      return databaseService!.createEditorSection(name ?? null, afterPosition);
    },
    renameSection: async (_event, id: string, name: string | null) => {
      return databaseService!.renameEditorSection(id, name);
    },
    removeSection: async (_event, id: string) => {
      return databaseService!.removeEditorSection(id);
    },
    reorderSections: async (_event, orderedSectionIds: string[]) => {
      return databaseService!.reorderEditorSections(orderedSectionIds);
    },
    updateSlotFixedWidths: async (_event, entries: Array<{ position: number; fixedWidthPx: number | null }>) => {
      return databaseService!.updateEditorSlotFixedWidths(entries);
    },
    updateSlotWidths: async (_event, widths: Array<{ position: number; widthFraction: number | null }>) => {
      return databaseService!.updateEditorSlotWidths(widths);
    },
    setActiveNote: async (_event, sectionId: string, noteId: string | null) => {
      return databaseService!.setEditorSectionActiveNote(sectionId, noteId);
    },
    closeSlot: async (_event, sectionId: string) => {
      return databaseService!.closeSectionSlot(sectionId);
    },
    swapIntoSlot: async (_event, outgoingSectionId: string, incomingSectionId: string) => {
      return databaseService!.swapSectionIntoSlot(outgoingSectionId, incomingSectionId);
    },
  }, handleTracked);

  registerInvokeHandlers<ChaptersApi, IpcMainInvokeEvent>(CHAPTER_CHANNELS, {
    listChapters: async (_event, parentNoteId: string) => {
      return databaseService!.listChaptersForNote(parentNoteId);
    },
    createChapter: async (_event, parentNoteId: string) => {
      const created = await noteLifecycleService!.createChapterNote(parentNoteId);
      const chapters = databaseService!.listChaptersForNote(parentNoteId);
      return { chapters, created };
    },
    cloneNoteAsChapter: async (_event, parentNoteId: string, sourceNoteId: string) => {
      return noteLifecycleService!.cloneNoteAsChapter(parentNoteId, sourceNoteId);
    },
    reorderChapters: async (_event, parentNoteId: string, orderedChapterNoteIds: string[]) => {
      return noteLifecycleService!.reorderChaptersAndSyncOpenItems(parentNoteId, orderedChapterNoteIds);
    },
    removeChapter: async (_event, parentNoteId: string, chapterNoteId: string) => {
      return noteLifecycleService!.removeChapterAndSyncOpenItems(parentNoteId, chapterNoteId);
    },
    detachChapter: async (_event, parentNoteId: string, chapterNoteId: string) => {
      return noteLifecycleService!.detachChapter(parentNoteId, chapterNoteId);
    },
    restoreDetachedChapter: async (_event, chapterNoteId: string) => {
      return noteLifecycleService!.restoreDetachedChapter(chapterNoteId);
    },
    listChaptersIncludingArchived: async (_event, parentNoteId: string) => {
      return databaseService!.listChaptersIncludingArchived(parentNoteId);
    },
    setChapterId: async (_event, parentNoteId: string, chapterNoteId: string, requestedId: string) => {
      return databaseService!.setChapterId(parentNoteId, chapterNoteId, requestedId);
    },
    createAutoTocChapter: async (_event, parentNoteId: string) => {
      return noteLifecycleService!.createAutoTocChapter(parentNoteId);
    },
    regenerateAutoTocChapter: async (_event, parentNoteId: string) => {
      return noteLifecycleService!.regenerateAutoTocChapter(parentNoteId);
    },
    regenerateAllOpenItems: async (_event, parentNoteId: string) => {
      return noteLifecycleService!.regenerateAllOpenItems(parentNoteId);
    },
    toggleOpenItem: async (_event, openItemsChapterNoteId: string, openItemsLineIndex: number) => {
      return noteLifecycleService!.toggleOpenItemCheckedState(openItemsChapterNoteId, openItemsLineIndex);
    },
  }, handleTracked);

  registerInvokeHandlers<ImagesApi, IpcMainInvokeEvent>(IMAGE_CHANNELS, {
    importImage: async (_event, request: ImageImportRequest) => {
      return databaseService!.importImage(request);
    },
    resolveImages: async (_event, ids: string[]) => {
      const resolved: Record<string, ResolvedImage | null> = {};
      for (const [id, image] of Object.entries(databaseService!.resolveImages(ids))) {
        resolved[id] = image && { src: `${IMAGE_SCHEME}://stored/${image.hash}`, width: image.width, height: image.height, origin: image.origin, trashed: image.trashed === 1 };
      }
      return resolved;
    },
    listImages: async () => databaseService!.listImages().map(({ hash, ...image }) => ({ ...image, src: `${IMAGE_SCHEME}://stored/${hash}` })),
    setImageTags: async (_event, id: string, tags: string[]) => databaseService!.setImageTags(id, tags),
    setImageTrashed: async (_event, id: string, trashed: boolean) => databaseService!.setImageTrashed(id, trashed),
    purgeImage: async (_event, id: string) => databaseService!.purgeImage(id),
    renameImage: async (_event, request: { id: string; newId: string; openNoteIds: string[] }) => databaseService!.renameImage(request),
    importImagePaths: async (_event, paths: string[]) => {
      let imported = 0;
      let failed = 0;
      for (const { filePath, folders } of await imageFilesIn(paths)) {
        const fetched = await fetchImageSource(filePath);
        const result = fetched.ok ? databaseService!.importImage({ bytes: fetched.bytes, origin: filePath }) : fetched;
        if (!result.ok) {
          failed += 1;
          continue;
        }
        imported += 1;
        // A drop is also the way back for an image that was trashed.
        databaseService!.setImageTrashed(result.id, false);
        // Folder tags name a NEW image; one already stored keeps the tags the reader gave it.
        const tags = imageTagsFromFolders(folders);
        if (tags.length > 0 && databaseService!.imageTagNames(result.id).length === 0) databaseService!.setImageTags(result.id, tags);
        // Each image is read, hashed and written synchronously; yield so a large folder does not hold the main process.
        await new Promise((resolve) => setImmediate(resolve));
      }
      return { imported, failed };
    },
    storeImageSources: async (_event, requests: ImageSourceRequest[]) => {
      const results: Record<string, ImageSourceResult> = {};
      for (const { source, requestedId } of requests) {
        if (results[source]) continue;
        const fetched = await fetchImageSource(source);
        results[source] = fetched.ok
          ? databaseService!.importImage({ bytes: fetched.bytes, origin: source, requestedId })
          : fetched;
      }
      return results;
    },
  }, handleTracked);

  registerInvokeHandlers<ReviewFlagsApi, IpcMainInvokeEvent>(REVIEW_FLAG_CHANNELS, {
    listReviewFlags: async (_event, noteId: string) => {
      return databaseService!.listReviewFlags(noteId);
    },
    setReviewFlag: async (_event, noteId: string, flag: ReviewFlagWrite) => {
      return databaseService!.setReviewFlag(noteId, flag);
    },
    clearReviewFlag: async (_event, noteId: string, lineNumber: number) => {
      return databaseService!.clearReviewFlag(noteId, lineNumber);
    },
    syncReviewFlags: async (_event, noteId: string, remaps: ReviewFlagRemap[]) => {
      return databaseService!.syncReviewFlags(noteId, remaps);
    },
  }, handleTracked);

}

function readCurrentWindowState(windowRef: BrowserWindow): WindowState {
  // getNormalBounds() (not getBounds()) while maximized -- getBounds() on a
  // maximized frameless window reports Windows' inflated resize-border rect
  // (e.g. y: -8, width covering the whole monitor), and persisting that as
  // the "restored" size/position poisons every future launch: the window
  // gets recreated at that inflated size and immediately re-maximized on
  // top of it, permanently baking in a restore rect that's the same size as
  // maximized (see the getNormalBounds() fallback in createWindow(), which
  // undoes an already-poisoned save).
  const bounds = windowRef.isMaximized() ? windowRef.getNormalBounds() : windowRef.getBounds();
  return {
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    isMaximized: windowRef.isMaximized(),
  };
}

function readPersistableWindowState(windowRef: BrowserWindow): WindowState {
  if (windowIsUtilityCollapsed && utilityCollapseRestoreState) {
    return { ...utilityCollapseRestoreState };
  }
  if (windowRef.isFullScreen() && preFullScreenWindowState) {
    return { ...preFullScreenWindowState };
  }
  return readCurrentWindowState(windowRef);
}

function emitWindowCollapsedState(): void {
  if (!win || win.isDestroyed()) return;
  emitWindowEvent(win.webContents, 'collapsedState', windowIsUtilityCollapsed);
}

function resolveUtilityCollapseSize(input: unknown): { width: number; height: number } {
  if (!input || typeof input !== 'object') {
    return { width: UTILITY_COLLAPSE_MIN_WIDTH_PX, height: UTILITY_COLLAPSE_MIN_HEIGHT_PX };
  }

  const rawWidth = Number((input as { width?: unknown }).width);
  const rawHeight = Number((input as { height?: unknown }).height);

  const width = Number.isFinite(rawWidth)
    ? Math.max(UTILITY_COLLAPSE_MIN_WIDTH_PX, Math.round(rawWidth))
    : UTILITY_COLLAPSE_MIN_WIDTH_PX;

  const height = Number.isFinite(rawHeight)
    ? Math.max(UTILITY_COLLAPSE_MIN_HEIGHT_PX, Math.round(rawHeight))
    : UTILITY_COLLAPSE_MIN_HEIGHT_PX;

  return { width, height };
}

function applyUtilityCollapseWindowConstraints(windowRef: BrowserWindow): void {
  windowRef.setMinimumSize(UTILITY_COLLAPSE_MIN_WIDTH_PX, UTILITY_COLLAPSE_MIN_HEIGHT_PX);
  windowRef.setResizable(false);
}

function applyNormalWindowConstraints(windowRef: BrowserWindow): void {
  windowRef.setResizable(true);
  reconcileDoubleSize(windowRef);
}

// Mini mode is the only thing that puts the window on top, so leaving it
// always means "not on top" -- the window's previous always-on-top flag used
// to be read back and restored, which let a z-order state the OS had gotten
// wrong be carried into the next entry. Entering re-asserts the topmost band
// from scratch (off, then on at an explicit level) and moves the window to the
// top of that band. Windows can drop a window out of the topmost band while it
// is minimized or hidden and leave Electron's flag saying it is still there,
// which is how mini mode ended up below other windows; so the same call runs
// whenever a collapsed window is restored or shown. On Wayland a client cannot
// set its own stacking at all, so this is a request the compositor may ignore.
function raiseMiniModeWindow(windowRef: BrowserWindow): void {
  windowRef.setAlwaysOnTop(false);
  windowRef.setAlwaysOnTop(true, 'floating');
  windowRef.moveTop();
}

function collapseWindowToUtilityGrid(targetSize: { width: number; height: number }): boolean {
  if (!win || win.isDestroyed()) return false;
  if (windowIsUtilityCollapsed) return true;

  if (win.isMaximized()) {
    win.unmaximize();
  }

  const restoreState = readCurrentWindowState(win);
  utilityCollapseRestoreState = {
    ...restoreState,
    isMaximized: false,
  };

  const currentBounds = win.getBounds();
  const nextX = currentBounds.x + (currentBounds.width - targetSize.width);
  const nextY = currentBounds.y;

  windowIsUtilityCollapsed = true;
  applyUtilityCollapseWindowConstraints(win);
  win.setBounds({ x: nextX, y: nextY, width: targetSize.width, height: targetSize.height });
  raiseMiniModeWindow(win);
  emitWindowCollapsedState();
  return true;
}

function restoreWindowFromUtilityCollapse(): boolean {
  if (!win || win.isDestroyed()) return false;
  if (!windowIsUtilityCollapsed) {
    applyNormalWindowConstraints(win);
    return true;
  }

  const collapsedBounds = win.getBounds();
  const preRestoreOpacity = win.getOpacity();

  const restoreState = utilityCollapseRestoreState;
  windowIsUtilityCollapsed = false;
  utilityCollapseRestoreState = null;

  applyNormalWindowConstraints(win);
  win.setAlwaysOnTop(false);
  if (restoreState) {
    if (typeof restoreState.x === 'number' && typeof restoreState.y === 'number') {
      const collapsedTopRightX = collapsedBounds.x + collapsedBounds.width;
      const restoredX = collapsedTopRightX - restoreState.width;
      const restoredY = collapsedBounds.y;
      // Prevent one-frame stale mini-surface bleed during expand on Windows
      // compositor: hide during bounds mutation, then reveal on next tick.
      win.setOpacity(0);
      win.setBounds({
        x: restoredX,
        y: restoredY,
        width: restoreState.width,
        height: restoreState.height,
      });
      setTimeout(() => {
        if (win && !win.isDestroyed()) {
          win.setOpacity(preRestoreOpacity);
        }
      }, 50);
    } else {
      win.setSize(restoreState.width, restoreState.height);
    }
  }

  emitWindowCollapsedState();
  return true;
}

// The saved geometry is only a request: the displays it was saved on may be
// gone (an unplugged monitor), and a position recorded under one windowing
// system means nothing under another -- a native Wayland client cannot read
// its own position, so a session saved there and reopened under X11 can land
// wholly off screen, where the window exists (taskbar entry, sound) but is
// never seen. A position is kept only if a usable part of the window's title
// strip lies on some display's work area; otherwise it is dropped and the
// window manager places it. The size is limited to the work area of the
// display it will open on.
function placeOnVisibleDisplay(state: WindowState): WindowState {
  const MIN_VISIBLE_PX = 80;
  const displays = screen.getAllDisplays();
  const hasPosition = typeof state.x === 'number' && typeof state.y === 'number'
    && Number.isFinite(state.x) && Number.isFinite(state.y);
  const titleStripReachable = hasPosition && displays.some(({ workArea }) => {
    const overlapX = Math.min(state.x! + state.width, workArea.x + workArea.width) - Math.max(state.x!, workArea.x);
    const topInside = state.y! >= workArea.y && state.y! < workArea.y + workArea.height - MIN_VISIBLE_PX;
    return overlapX >= MIN_VISIBLE_PX && topInside;
  });
  const target = titleStripReachable
    ? screen.getDisplayMatching({ x: state.x!, y: state.y!, width: state.width, height: state.height })
    : screen.getPrimaryDisplay();
  return {
    ...state,
    x: titleStripReachable ? state.x : undefined,
    y: titleStripReachable ? state.y : undefined,
    width: Math.min(state.width, target.workArea.width),
    height: Math.min(state.height, target.workArea.height),
  };
}

async function createWindow() {
  if (!stateService) {
    stateService = new StateService(resolveDataRoot());
  }
  const savedWindowState = placeOnVisibleDisplay(await stateService.loadWindowState());
  // Load persisted app state so we can set an appropriate initial minimum width
  const savedAppState = await stateService.loadAppState().catch(() => null);
  setRemoteImagesAllowed(savedAppState?.menu?.allowRemoteImages === true);
  const initialSidebarVisible = savedAppState?.menu?.isSidebarVisible ?? true;
  // Section count isn't known yet at this point -- the DB hasn't loaded in the
  // renderer -- so this starts at the default of 1 and the renderer corrects
  // it via 'window-control:section-count' shortly after bootstrap resolves.
  currentSidebarVisible = initialSidebarVisible;
  // Judged against the binding once the window exists (bindWindowToDisplay
  // below, for a window restored maximized); until then it is free.
  doubleSizeAvailable = true;
  currentDoubleSizeMode = savedAppState?.menu?.isDoubleSizeMode ?? false;
  const initialMinSize = computeEffectiveMinSize();
  windowIsUtilityCollapsed = false;
  utilityCollapseRestoreState = null;

  // If the saved state is maximized, its x/y/width/height can't be trusted
  // as the window's pre-maximize ("restore") geometry -- they may have been
  // captured while already maximized (see readCurrentWindowState()), and
  // constructing the window at that size before calling maximize() below
  // would permanently bake that inflated rect in as the OS-level restore
  // placement, which is exactly the bug that made dragging/double-clicking
  // a maximized window to restore it silently do nothing. Fall back to a
  // sane default size instead; it's invisible anyway since the window opens
  // maximized.
  win = new BrowserWindow({
  icon: resolveWindowIconPath(),
  width: savedWindowState.isMaximized ? APP_WINDOW_DEFAULT_WIDTH_PX : savedWindowState.width,
  height: savedWindowState.isMaximized ? APP_WINDOW_DEFAULT_HEIGHT_PX : savedWindowState.height,
  x: savedWindowState.isMaximized ? undefined : savedWindowState.x,
  y: savedWindowState.isMaximized ? undefined : savedWindowState.y,
  minWidth: initialMinSize.width,
  minHeight: initialMinSize.height,
  frame: false,
  titleBarStyle: 'hidden',
  autoHideMenuBar: true,
  backgroundColor: currentRootBackgroundColorHex,
  webPreferences: {
    preload: path.join(__dirname, 'preload.mjs'),
    // The app checks spelling itself (src/spellCheck/, dictionaries served
    // below); Chromium's checker is off so it neither runs nor fetches
    // dictionaries.
    spellcheck: false,
  },
})

  win.setMenuBarVisibility(false)

  // Frameless + no application menu means Electron's usual F12/Ctrl+Shift+I
  // devtools accelerators (which come from the default menu template) never
  // get registered. Catch them directly at the native input level instead --
  // this fires before the renderer's own keydown handling, so it can't be
  // swallowed by the app's global shortcut interception either.
  installHangLog(win, resolveDataRoot());

  win.webContents.on('before-input-event', (_event, input) => {
    if (input.type !== 'keyDown') return
    const isDevToolsShortcut = input.key === 'F12'
      || (input.control && input.shift && input.key.toLowerCase() === 'i')
    if (!isDevToolsShortcut) return
    if (!win || win.isDestroyed()) return

    if (win.webContents.isDevToolsOpened()) {
      win.webContents.closeDevTools()
    } else {
      win.webContents.openDevTools({ mode: 'detach' })
    }
  })

  if (savedWindowState.isMaximized) {
    bindWindowToDisplay(win, 'maximized');
  }

  // Debounced: a drag or a resize raises these events many times a second,
  // and each save is a write flushed to disk. The quit routine saves the
  // final bounds itself.
  let windowStateSaveTimer: ReturnType<typeof setTimeout> | null = null
  const persistWindowState = () => {
    if (windowStateSaveTimer !== null) clearTimeout(windowStateSaveTimer)
    windowStateSaveTimer = setTimeout(() => {
      windowStateSaveTimer = null
      if (!win || win.isDestroyed() || !stateService) return;
      void stateService.saveWindowState(readPersistableWindowState(win));
    }, WINDOW_STATE_SAVE_DEBOUNCE_MS)
  };

  win.on('resize', persistWindowState);
  win.on('move', persistWindowState);
  win.on('maximize', () => {
    persistWindowState()
    if (win && !win.isDestroyed()) {
      reconcileDoubleSize(win)
      emitWindowEvent(win.webContents, 'maximizeState', true)
    }
  });
  win.on('unmaximize', () => {
    persistWindowState()
    if (win && !win.isDestroyed()) {
      reconcileDoubleSize(win)
      emitWindowEvent(win.webContents, 'maximizeState', false)
    }
  });
  win.on('enter-full-screen', () => {
    if (win && !win.isDestroyed()) {
      reconcileDoubleSize(win)
      emitWindowEvent(win.webContents, 'fullScreenState', true)
    }
  });
  win.on('leave-full-screen', () => {
    // Back to the ordinary window: its own bounds are the ones to save again.
    preFullScreenWindowState = null
    persistWindowState()
    if (win && !win.isDestroyed()) {
      reconcileDoubleSize(win)
      emitWindowEvent(win.webContents, 'fullScreenState', false)
    }
  });
  // The space double size is judged against changes with the display: a
  // rotation or a scaling change (metrics), a display arriving or leaving,
  // and the window landing on another one ('moved' fires once a move ends).
  const reconcileOnDisplayChange = () => {
    if (win && !win.isDestroyed()) reconcileDoubleSize(win)
  };
  screen.on('display-metrics-changed', reconcileOnDisplayChange);
  screen.on('display-added', reconcileOnDisplayChange);
  screen.on('display-removed', reconcileOnDisplayChange);
  win.on('moved', reconcileOnDisplayChange);
  win.on('closed', () => {
    screen.off('display-metrics-changed', reconcileOnDisplayChange);
    screen.off('display-added', reconcileOnDisplayChange);
    screen.off('display-removed', reconcileOnDisplayChange);
  });
  // Closing the window is a way out like any other, so it goes through the
  // quit routine rather than letting the page unload under unfinished
  // writes. On macOS closing the window leaves the app running, so there it
  // only settles the window and then lets it close.
  let closeSettled = false
  const closingWindow = win
  win.on('close', (event) => {
    if (closeSettled) return
    event.preventDefault()
    if (process.platform !== 'darwin') {
      void quitRoutine.quit('the window was closed')
      return
    }
    if (quitRoutine.isQuitting()) return
    void settleWindow().then(async () => {
      if (closingWindow.isDestroyed()) return
      await stateService?.saveWindowState(readPersistableWindowState(closingWindow))
      closeSettled = true
      closingWindow.close()
    })
  });

  // The page crashed: nothing in it can be settled any more, and what it had
  // written is on disk. Loaded again, it picks up where those writes left
  // off. Not a third time within a minute, which is a page that cannot run
  // rather than one that crashed.
  const crashTimes: number[] = []
  win.webContents.on('render-process-gone', (_event, details) => {
    console.error('[main] the window\'s page stopped', details)
    if (details.reason === 'clean-exit' || quitRoutine.isQuitting()) return
    const now = Date.now()
    while (crashTimes.length > 0 && now - crashTimes[0] > 60_000) crashTimes.shift()
    crashTimes.push(now)
    if (crashTimes.length < 3 && !closingWindow.isDestroyed()) closingWindow.webContents.reload()
  })
  // Windows: the session is ending (shutdown or log off).
  win.on('session-end', () => { void quitRoutine.quit('the session is ending') })
  const raiseIfMiniMode = () => {
    if (windowIsUtilityCollapsed && win && !win.isDestroyed()) raiseMiniModeWindow(win);
  };
  win.on('restore', raiseIfMiniMode);
  win.on('show', raiseIfMiniMode);

  win.webContents.on('did-finish-load', () => {
    if (win) emitWindowEvent(win.webContents, 'maximizeState', win.isMaximized())
    if (win) emitWindowEvent(win.webContents, 'collapsedState', windowIsUtilityCollapsed)
    if (win) emitWindowEvent(win.webContents, 'doubleSizeAvailable', doubleSizeAvailable)
    // Immersive mode is renderer state, which a reload resets; a window left
    // full screen by it would outlive the mode that put it there.
    if (win?.isFullScreen()) win.setFullScreen(false)
  })

  // The page's zoom is a function of the saved double-size setting and of
  // nothing else, so it is asserted in BOTH directions on every main-frame
  // navigation. Chromium keeps a second, independent store for the same fact:
  // it remembers a zoom level per origin in the session's Preferences
  // (`per_host_zoom_levels`, written by every setZoomFactor call) and
  // re-applies it at each navigation commit. Applying the zoom only when the
  // setting was ON left Chromium's remembered value in charge whenever it was
  // OFF -- so a saved `false` beside a remembered 2x (a toggle that reached
  // the main process but whose save was lost, an app-state file reset while
  // the Electron profile was kept) booted the page at 2x with the double-size
  // button showing off and the regular window minimum. 'did-navigate' runs
  // after Chromium's own per-origin zoom has been applied, so this overrides
  // it, and the setZoomFactor call writes the value back into Chromium's store,
  // which therefore cannot disagree with the setting again.
  win.webContents.on('did-navigate', () => {
    win?.webContents.setZoomFactor(currentDoubleSizeMode ? 2 : 1)
  })

  if (VITE_DEV_SERVER_URL) {
    win.loadURL(VITE_DEV_SERVER_URL)
  } else {
    // win.loadFile('dist/index.html')
    win.loadFile(path.join(RENDERER_DIST, 'index.html'))
  }
}

app.on('second-instance', (_event, argv) => {
  const paths = extractOpenablePaths(argv);
  enqueueExternalFilePaths(paths);

  if (win && !win.isDestroyed()) {
    if (win.isMinimized()) {
      win.restore();
    }
    win.focus();
    flushPendingExternalPathsToRenderer();
  }
});

app.on('open-file', (event, filePath) => {
  event.preventDefault();
  if (!isOpenableExternalFile(filePath)) return;
  enqueueExternalFilePaths([filePath]);
  flushPendingExternalPathsToRenderer();
});

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
    win = null
  }
})

app.on('activate', () => {
  // On OS X it's common to re-create a window in the app when the
  // dock icon is clicked and there are no other windows open.
  if (BrowserWindow.getAllWindows().length === 0) {
    void createWindow()
  }
})

app.whenReady().then(async () => {
  installNetworkIsolation(VITE_DEV_SERVER_URL)
  enqueueExternalFilePaths(extractOpenablePaths(process.argv));
  if (!databaseService) {
    databaseService = new DatabaseService(resolveDataRoot())
  }
  await databaseService.initialize()
  await databaseService.retireNotesFolder()
  const sanitation = databaseService.sanitizeDatabase()
  if (sanitation.orphanedContentRows > 0 || sanitation.vacuumed) {
    console.log('[db] startup sanitation', sanitation)
  }
  const sanity = databaseService.runSanityChecks()
  if (sanity.orphanedTagRows > 0) {
    console.warn('[db] startup sanity issues', sanity)
  }
  registerIpcHandlers()
  await migrateVisualizerTuning(stateService!, databaseService).catch((error) => console.error('[state] visualizer migration failed', error))
  await ensureHelpGuide(databaseService, noteLifecycleService!)
  // Songs added before tags were read on import get them now, in the index
  // worker, so nothing on the main thread ever opens a music file. A file
  // that is missing is skipped and stays unread, so it is tried again (one
  // failed stat) on the next start and gets its tags once it is back.
  const unreadTags = databaseService.songsWithUnreadTags()
  if (unreadTags.length > 0) {
    void indexMusicPaths(unreadTags)
      .then((files) => databaseService?.storeReadTags(files))
      .catch((error: unknown) => console.error('[music] reading tags failed', error))
  }

  // Proxy thockdown-music:// → file system reads so the renderer can load local
  // audio files regardless of origin (http://localhost in dev, file:// in prod).
  // Supports HTTP Range requests so Chromium can seek within audio files
  // without resetting playback to position 0.
  const AUDIO_MIME: Record<string, string> = {
    mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg',
    flac: 'audio/flac', m4a: 'audio/mp4', aac: 'audio/aac',
    opus: 'audio/opus', webm: 'audio/webm', weba: 'audio/webm',
  };
  // The renderer's origin is not this scheme's; see registerSchemesAsPrivileged above.
  // Content-Range exposed: the visualizer's decode reads a file's length from a
  // one-byte range's total (packages/visualizer/sound/musicDecodeStream.ts).
  const CORS_HEADERS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'Content-Range' };
  protocol.handle('thockdown-music', async (request) => {
    try {
      const url = new URL(request.url);
      // url.pathname arrives as '/C:/path/to/file.mp3' on Windows; strip the leading '/'.
      const rawPath = decodeURIComponent(url.pathname);
      const nativePath = rawPath.replace(/^\/([A-Za-z]:)/, '$1').replace(/\//g, path.sep);

      // Audio files only: the scheme answers any origin (CORS_HEADERS), so it
      // must not be a way to read an arbitrary file from disk.
      const ext = nativePath.split('.').pop()?.toLowerCase() ?? '';
      const mime = AUDIO_MIME[ext];
      if (!mime) return new Response(null, { status: 403, headers: CORS_HEADERS });

      const stat = await fsPromises.stat(nativePath);
      const totalSize = stat.size;

      const rangeHeader = request.headers.get('Range');
      if (rangeHeader) {
        // Parse "bytes=start-end" (end may be omitted)
        const match = rangeHeader.match(/bytes=(\d*)-(\d*)/);
        if (match) {
          const start = match[1] ? parseInt(match[1], 10) : 0;
          const end   = Math.min(match[2] ? parseInt(match[2], 10) : totalSize - 1, totalSize - 1);
          const chunkSize = end - start + 1;
          // Streamed, never read whole: Chromium asks for an open range
          // ("bytes=0-") on every load and seek, which for an hour-long mix
          // is the whole file held in memory per request.
          const body = Readable.toWeb(createReadStream(nativePath, { start, end })) as ReadableStream;
          return new Response(body, {
            status: 206,
            headers: {
              'Content-Type': mime,
              'Content-Range': `bytes ${start}-${end}/${totalSize}`,
              'Content-Length': String(chunkSize),
              'Accept-Ranges': 'bytes',
              ...CORS_HEADERS,
            },
          });
        }
      }

      // Full-file response (initial load or no Range header).
      const data = Readable.toWeb(createReadStream(nativePath)) as ReadableStream;
      return new Response(data, {
        headers: {
          'Content-Type': mime,
          'Content-Length': String(totalSize),
          'Accept-Ranges': 'bytes',
          ...CORS_HEADERS,
        },
      });
    } catch (err) {
      console.error('[thockdown-music protocol] failed to serve', request.url, err);
      return new Response(null, { status: 404, headers: CORS_HEADERS });
    }
  });

  // An image file a note names by its path (src/shared/localImages.ts):
  // `thockdown-image://file/<the whole path, URI-encoded>`. Image types only,
  // so the scheme cannot be used to read any other file from disk.
  const LOCAL_IMAGE_MIME: Record<string, string> = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif',
    webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', ico: 'image/x-icon',
  };
  const serveLocalImage = async (url: URL): Promise<Response> => {
    const filePath = decodeURIComponent(url.pathname.slice(1));
    const mime = LOCAL_IMAGE_MIME[path.extname(filePath).slice(1).toLowerCase()];
    if (!mime || !path.isAbsolute(filePath)) return new Response(null, { status: 403 });
    try {
      const data = await fsPromises.readFile(filePath);
      return new Response(new Uint8Array(data), { headers: { 'Content-Type': mime, 'X-Content-Type-Options': 'nosniff' } });
    } catch {
      return new Response(null, { status: 404 });
    }
  };

  protocol.handle(IMAGE_SCHEME, (request) => {
    const url = new URL(request.url);
    if (url.host === 'file') return serveLocalImage(url);
    const match = /^\/([0-9a-f]{64})$/.exec(url.pathname);
    const blob = match ? databaseService!.readImageBlob(match[1]) : null;
    if (!blob) return new Response(null, { status: 404 });
    return new Response(new Uint8Array(blob.data), {
      headers: { 'Content-Type': blob.mime, 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' },
    });
  });

  Menu.setApplicationMenu(null)
  await createWindow()
  startupComplete = true
}).catch((error) => {
  console.error('[main] fatal startup failure', error)
  dialog.showErrorBox(
    'Thockdown Notes failed to start',
    `The app couldn't initialize its database:\n\n${error?.stack ?? String(error)}\n\n` +
    `Please report this along with the message above.`,
  )
  app.quit()
})

// Every other way out goes through the same routine (quitRoutine.ts).
app.on('before-quit', (event) => {
  event.preventDefault()
  void quitRoutine.quit('quit requested')
})

app.whenReady().then(() => {
  app.on('will-quit', releaseMediaKeys)
  // Linux and macOS: the system is shutting down.
  powerMonitor.on('shutdown', () => {
    void quitRoutine.quit('the system is shutting down')
  })
})

// A second signal while quitting means "now": no waiting on the routine.
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    if (quitRoutine.isQuitting()) app.exit(1)
    else void quitRoutine.quit(signal)
  })
}
