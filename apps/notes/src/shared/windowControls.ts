import type { EventChannels, InvokeChannels, SendChannels } from '@thockdown/visualizer/shared/ipcContract';

/**
 * The frameless window's own controls, exposed as `window.windowControls`.
 * Every IPC-backed method is declared once here and wired through
 * `ipcContract`; `getPageZoomFactor` is answered in the preload itself.
 */
export interface WindowControlsApi {
  minimize(): void;
  toggleMaximize(): void;
  close(): void;
  toggleDevTools(): void;
  /** Whether the mix is heard; the main process holds the global media keys from the first play until MEDIA_KEYS_RELEASE_MS of pause. */
  setMixHeard(heard: boolean): void;
  /** Enters or leaves mini mode; resolves to whether the window changed. */
  toggleUtilityCollapse(size: { width: number; height: number }): Promise<boolean>;
  reportBackgroundColor(hex: string): void;
  setSidebarVisible(visible: boolean): void;
  setSectionCount(count: number): void;
  /** `doubleSize`: which size mode was on screen when the chrome was measured (main keeps one per mode). */
  setChromeMinSize(size: { width: number; widthWithoutSidebar: number; height: number; doubleSize: boolean }): void;
  setDoubleSizeMode(enabled: boolean): void;
  setFullScreen(enabled: boolean): void;
  /** The page's own zoom factor (double size mode's 2x), independent of the display's scaling. */
  getPageZoomFactor(): number;
  /**
   * Sets that zoom from the page itself, synchronously, so a change made in
   * the same task lands in the same frame (double size mode's switch). The
   * main process is still told (`setDoubleSizeMode`) for the window minimum;
   * its own setZoomFactor then finds the zoom already there. Answers the
   * zoom the page is at afterwards.
   */
  setPageZoomFactor(factor: number): number;
  // Custom window dragging: see shared/windowDrag.ts and the handlers in main.ts.
  startWindowDrag(screenX: number, screenY: number): void;
  moveWindowDrag(screenX: number, screenY: number): void;
  endWindowDrag(): void;
  restoreMaximizedWindow(originX: number, originY: number, releaseX: number, releaseY: number): void;
  onMaximizeStateChange(callback: (isMaximized: boolean) => void): () => void;
  onCollapsedStateChange(callback: (isCollapsed: boolean) => void): () => void;
  onFullScreenStateChange(callback: (isFullScreen: boolean) => void): () => void;
  /**
   * Whether double size fits the space the window has (electron/doubleSizeFits.ts).
   * While it does not, double size stays the reader's choice but is not applied.
   */
  onDoubleSizeAvailableChange(callback: (isAvailable: boolean) => void): () => void;
  /**
   * The app is quitting (electron/quitRoutine.ts): the window writes
   * everything it holds and then answers `quitPrepared` with the same token.
   */
  onPrepareToQuit(callback: (token: number) => void): () => void;
  /** A media key pressed anywhere, focused window or not (registered globally by the main process). */
  onMediaKey?(callback: (key: MediaKey) => void): () => void;
  quitPrepared(token: number): void;
}

export const WINDOW_CONTROL_SEND_CHANNELS = {
  minimize: 'window-control:minimize',
  toggleMaximize: 'window-control:toggle-maximize',
  close: 'window-control:close',
  toggleDevTools: 'window-control:toggle-devtools',
  setMixHeard: 'window-control:mix-heard',
  reportBackgroundColor: 'window-control:report-background-color',
  setSidebarVisible: 'window-control:sidebar-visibility',
  setSectionCount: 'window-control:section-count',
  setChromeMinSize: 'window-control:chrome-min-size',
  setDoubleSizeMode: 'window-control:double-size-mode',
  setFullScreen: 'window-control:full-screen',
  startWindowDrag: 'window-drag:start',
  moveWindowDrag: 'window-drag:move',
  endWindowDrag: 'window-drag:end',
  restoreMaximizedWindow: 'window-drag:restore-maximized',
  quitPrepared: 'window-control:quit-prepared',
} as const satisfies SendChannels<WindowControlsApi>;

export const WINDOW_CONTROL_INVOKE_CHANNELS = {
  toggleUtilityCollapse: 'window-control:toggle-utility-collapse',
} as const satisfies InvokeChannels<WindowControlsApi>;

/** What the main process tells the window about its own state, unprompted. */
export interface WindowEvents {
  maximizeState: boolean;
  collapsedState: boolean;
  fullScreenState: boolean;
  doubleSizeAvailable: boolean;
  prepareToQuit: number;
  mediaKey: MediaKey;
}

export type MediaKey = 'playPause' | 'next' | 'previous' | 'stop';

export const WINDOW_EVENT_CHANNELS = {
  maximizeState: 'window-maximize-state',
  collapsedState: 'window-collapsed-state',
  fullScreenState: 'window-fullscreen-state',
  doubleSizeAvailable: 'window-double-size-available',
  prepareToQuit: 'window-prepare-to-quit',
  mediaKey: 'window-media-key',
} as const satisfies EventChannels<WindowEvents>;

/** A pause this long gives the global media keys back to other apps: the phone's pause-to-stop time (SoundscapeSession.java's PAUSE_STOP_MS). */
export const MEDIA_KEYS_RELEASE_MS = 30 * 60 * 1000;
