/**
 * SoundscapeEngine -- runs the soundscape by driving a PLAYBACK. The engine
 * only opens and closes it, sends it new settings (with whether they are a
 * change of soundscape, to be crossfaded), and sets its volume. The sound
 * itself is shared by every playback: the generator
 * (packages/soundscape/soundscape-generator.js) and the mix's settings
 * (soundscapeMix.ts, @thockdown/audio/room.ts). Where and how it is played is the
 * playback's business:
 * - on desktop, LIVE (soundscapeLivePlayback.ts, the default): the generator
 *   as an AudioWorklet and the browser's own nodes for the mix, so a slider
 *   is heard at the next audio block;
 * - on Android, rendered AHEAD in the app's native service: a
 *   JavaScriptSandbox runs the renderer (soundscapeRenderAhead.ts) and
 *   Android's own audio output plays it (apps/soundscapes/src/nativeSoundscapePlayback.ts,
 *   installed with usePlayback). A web page's JavaScript is paused in the
 *   background and its audio stalls on an app switch; that service's is not
 *   and does not.
 *
 * The listener's master volume and the on/off fade are the playback's,
 * applied at its output, so they never wait on audio rendered ahead. The
 * soundscape's OWN volume is not: it is applied inside
 * the generator, in the same configuration as the channels it belongs to,
 * because a switch from one soundscape to another changes both at once and
 * must change them together.
 *
 * The playback exists only while something is audible: it is opened on the
 * first audible `apply` and closed after a short fade once nothing is.
 */
import { createRecovery, describeFailure } from '@thockdown/audio/healthLog';
import {
  isSoundscapeAudible,
  type SoundscapePreferences,
  type SoundscapeSettings,
} from './soundscape';
import { toGeneratorConfiguration } from './soundscapeDsp';
import type { ConfigureMessage } from './soundscapeRenderAhead';
import { createLivePlayback } from './soundscapeLivePlayback';
import { volumeGain } from '@thockdown/audio/volumeLaw';
import { FADE_INSTANT_SEC } from '@thockdown/audio/fades';

/** How long after its fade-out the output is closed. */
const SOUNDSCAPE_DISCONNECT_MS = 130;

/** A running soundscape: a renderer and an output, wherever they are. */
export interface SoundscapePlayback {
  /**
   * New settings for the renderer, spliced in near the playhead: with
   * `transitionSec` 0 a settings change (a short crossfade within one
   * soundscape), otherwise a change of soundscape crossfaded over that long.
   */
  configure(configuration: ConfigureMessage, transitionSec: number): void;
  /**
   * The listener's volume as a GAIN (volumeGain of the slider); the output
   * glides to it over about `timeConstantSec`. A stop is volume 0, faded out
   * over `fadeOutSec` by a playback whose engine is passed one (the desktop's).
   */
  setVolume(volume: number, timeConstantSec: number, fadeOutSec?: number): void;
  close(): void;
}

export interface SoundscapePlaybackHandlers {
  /** The playback stopped and will not play again; the engine closes it, and the next apply opens a new one. */
  onFailure(message: string): void;
}

export type SoundscapePlaybackFactory = (handlers: SoundscapePlaybackHandlers) => Promise<SoundscapePlayback>;

/**
 * The renderer's configuration for `settings`, exactly as the engine sends
 * it. Exported so the mobile app can hand the native session the same
 * configuration for each soundscape its media controls step to: the native
 * renderer skips a configuration identical to the one in force, so the
 * engine's own send that follows does not re-render it.
 */
export function soundscapeConfiguration(settings: SoundscapeSettings): ConfigureMessage {
  return {
    type: 'configure',
    generator: { type: 'configure', ...toGeneratorConfiguration(settings) },
    space: settings.space,
  };
}

/** The fade on a volume change, and the faster one on the way out. */
export const VOLUME_TIME_CONSTANT_SEC = 0.08;
const FADE_OUT_TIME_CONSTANT_SEC = 0.025;
/**
 * A change of SOUNDSCAPE (another one chosen) by the listener, as against a
 * settings change within one (0, a splice of a few milliseconds). The
 * playback fades it by docs/fades.md (instant out, short in: the desktop's
 * live playback, the phone's session); only a LONG value (a schedule's) is
 * taken as a crossfade of that length.
 */
export const SOUNDSCAPE_SWITCH_SEC = 0.5;

export class SoundscapeEngine {
  private playbackFactory: SoundscapePlaybackFactory = createLivePlayback;
  private playback: SoundscapePlayback | null = null;
  /**
   * The last configuration sent, serialised. Rendered ahead (Android), each
   * one re-renders from near the playhead, so a change that does not touch
   * it (master volume, on/off) must not send one.
   */
  private sentConfiguration: string | null = null;
  /** The preset the sent settings last matched (kept through edits off it): another one is a change of soundscape, not of settings. */
  private sentPresetId: string | null = null;
  private volumeTarget = -1;
  /** A slow fade from silence for the next start (fadeInNextStart); null for the usual quick one. */
  private startFadeSec: number | null = null;
  private preferences: SoundscapePreferences | null = null;
  private starting: Promise<void> | null = null;
  private disconnectTimer: number | null = null;
  /**
   * A playback that failed (its renderer died, its audio could not open) is
   * reopened by applying the latest preferences again, on the health log's
   * recovery (once); a deliberate silence cancels the pending restart.
   */
  private readonly recovery = createRecovery('soundscape', () => {
    if (this.preferences && !this.playback) this.apply(this.preferences);
  });

  /** Play through `factory`'s playbacks from the next start on (the mobile app's native one). */
  usePlayback(factory: SoundscapePlaybackFactory): void {
    this.playbackFactory = factory;
  }

  /**
   * Let the next start rise from silence over `seconds` rather than at once:
   * for a soundscape restored from the previous session, so the app does not
   * open at full volume. Only the volume fades. Dropped if what is applied
   * next is silent, so a later start by hand is quick again.
   */
  private switchSec = SOUNDSCAPE_SWITCH_SEC;

  fadeInNextStart(seconds: number): void {
    this.startFadeSec = seconds;
  }

  /**
   * Plays `preferences`. A change of soundscape crosses over `switchSec`
   * (default SOUNDSCAPE_SWITCH_SEC) and a stop fades out over it (default
   * INSTANT); the desktop schedule passes LONG for both (docs/fades.md).
   */
  apply(preferences: SoundscapePreferences, switchSec?: number): void {
    this.preferences = preferences;
    this.switchSec = switchSec ?? SOUNDSCAPE_SWITCH_SEC;
    if (!isSoundscapeAudible(preferences)) {
      this.recovery.cancel();
      this.startFadeSec = null;
      this.fadeOutAndClose(switchSec ?? FADE_INSTANT_SEC);
      return;
    }
    if (this.disconnectTimer !== null) {
      window.clearTimeout(this.disconnectTimer);
      this.disconnectTimer = null;
    }
    if (this.playback) {
      this.update(preferences);
      return;
    }
    if (!this.starting) {
      this.starting = this.start().finally(() => {
        this.starting = null;
      });
    }
  }

  private async start(): Promise<void> {
    let playback: SoundscapePlayback | null = null;
    try {
      playback = await this.playbackFactory({
        onFailure: (message) => {
          this.recovery.fail(message);
          // It does not play again, so it is torn down now rather than after
          // a fade: with it gone, the next apply() opens a new one.
          if (this.playback === playback) this.teardown();
        },
      });
      const preferences = this.preferences;
      if (!preferences || !isSoundscapeAudible(preferences)) {
        playback.close();
        return;
      }
      this.playback = playback;
      this.sentConfiguration = null;
      this.volumeTarget = -1;
      this.update(preferences);
    } catch (error) {
      playback?.close();
      this.recovery.fail(`could not start: ${describeFailure(error)}`);
    }
  }

  private update(preferences: SoundscapePreferences): void {
    const playback = this.playback;
    if (!playback) return;
    const volume = preferences.masterVolume;
    if (this.volumeTarget !== volume) {
      // A glide reaching ~98% of the target in four time constants.
      const fade = this.volumeTarget < 0 && this.startFadeSec !== null ? this.startFadeSec / 4 : VOLUME_TIME_CONSTANT_SEC;
      this.startFadeSec = null;
      playback.setVolume(volumeGain(volume), fade);
      this.volumeTarget = volume;
    }
    const configuration = soundscapeConfiguration(preferences.settings);
    const serialised = JSON.stringify(configuration);
    if (serialised !== this.sentConfiguration) {
      // The first configuration of a playback starts it (its fade-in is
      // the output's); after that, choosing another soundscape is a
      // transition, and anything else a settings change: an edit writes
      // the soundscape that plays, so its id stays put.
      const switching = this.sentConfiguration !== null
        && preferences.activePresetId !== this.sentPresetId;
      playback.configure(configuration, switching ? this.switchSec : 0);
      this.sentConfiguration = serialised;
    }
    this.sentPresetId = preferences.activePresetId;
  }

  /** When the fade-out under way ends (`performance.now()` ms); read only while `disconnectTimer` runs. */
  private silentAt = 0;

  private fadeOutAndClose(fadeSec: number): void {
    const playback = this.playback;
    if (!playback) return;
    const silentAt = performance.now() + fadeSec * 1000;
    // Already falling to a silence that comes no later: that fade carries on.
    if (this.disconnectTimer !== null && this.silentAt <= silentAt) return;
    playback.setVolume(0, FADE_OUT_TIME_CONSTANT_SEC, fadeSec);
    this.volumeTarget = 0;
    this.silentAt = silentAt;
    if (this.disconnectTimer !== null) window.clearTimeout(this.disconnectTimer);
    this.disconnectTimer = window.setTimeout(() => {
      this.disconnectTimer = null;
      const latest = this.preferences;
      if (latest && isSoundscapeAudible(latest)) return;
      this.teardown();
    }, fadeSec * 1000 + SOUNDSCAPE_DISCONNECT_MS);
  }

  private teardown(): void {
    if (this.disconnectTimer !== null) window.clearTimeout(this.disconnectTimer);
    this.disconnectTimer = null;
    this.playback?.close();
    this.playback = null;
    this.sentConfiguration = null;
    this.sentPresetId = null;
    this.volumeTarget = -1;
  }
}

export const soundscapeEngine = new SoundscapeEngine();
