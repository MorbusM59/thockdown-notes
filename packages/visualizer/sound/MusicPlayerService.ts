import { FADE_INSTANT_SEC, FADE_SHORT_SEC, fadeParam } from '@thockdown/audio/fades';
import { volumeGain } from '@thockdown/audio/volumeLaw';
import { createRecovery } from '@thockdown/audio/healthLog';
import { LiveRoom } from '@thockdown/audio/liveRoom';
import { foliageNearCutoffHz, type RoomShape } from '@thockdown/audio/room';
import { StereoWidth } from '@thockdown/audio/stereoWidth';
import { connectToOutput, outputContext } from '@thockdown/soundscape/audioOutputBus';
import { errorLabel, tracePool } from './poolTrace';
import { EQ_BAND_COUNT, EQ_BAND_FREQUENCIES_HZ, EQ_BAND_Q, fitEqBandGains, type EqCurve } from '../shared/musicEqCurve';

/**
 * MusicPlayerService — Web Audio API based music playback.
 *
 * Signal chain:
 *   HTMLAudioElement → MediaElementSourceNode → EQ bank → foliage low-pass → GainNode ─┬→ dryGain ─────────┬→ StereoWidth → limiter → destination
 *                                                      └→ LiveRoom → wetGain ┘
 *
 * The limiter is the app's shared output stage (audioOutputBus.ts), which the
 * soundscape engine joins as well, so music and ambience are limited
 * together rather than each clipping on its own.
 *
 * The reverb is the family's one ROOM (@thockdown/audio/room.ts, played by
 * liveRoom.ts): the room slider is its SIZE and `reverbFoliage` its FOLIAGE,
 * the same two numbers the soundscape's space is made of.
 * The EQ is a CURVE the reader draws (`shared/musicEqCurve.ts`: points joined by a smooth path)
 * played by a bank of third-octave peaking filters whose gains are fitted to
 * it once per change of the curve; it sits before the volume, so the reverb
 * hears it too. It is the music's own and the soundscape never has it.
 * WIDTH (@thockdown/audio/stereoWidth.ts) acts on what is heard, dry and wet
 * together, so above 1 it widens the room as well as the recording and at 0
 * it is a true mono fold-down. At width 1 it is the identity.
 */

export interface MusicPlayerConfig {
  volume: number;       // 0–1  master volume
  reverbAmount: number; // 0–1  reverb wet mix
  reverbRoom: number;   // 0–1  the room's SIZE (room.ts)
  reverbFoliage: number; // 0–1  the room's FOLIAGE (room.ts): bare and bright to dense and dark
  stereoWidth: number;  // STEREO_WIDTH_MIN–MAX, 1 neutral (stereoWidth.ts)
}

export const DEFAULT_MUSIC_PLAYER_CONFIG: Readonly<MusicPlayerConfig> = {
  volume: 0.8,
  reverbAmount: 0,
  reverbRoom: 0.3,
  reverbFoliage: 0,
  stereoWidth: 1,
};

/**
 * Convert a native filesystem path to a thockdown-music:// URL.
 * Electron registers this scheme as a privileged protocol that proxies
 * requests to file:// in the main process, bypassing the cross-origin block
 * that prevents http://localhost (dev mode) from loading file:// media.
 *
 * A fixed "local" authority is used (rather than an empty host with
 * thockdown-music:///path) because Chromium's GURL parser for custom
 * "standard" schemes doesn't reliably treat a host-less triple-slash URL as
 * empty-host-plus-absolute-path: on Linux it was observed swallowing the
 * leading path segment (e.g. "/home/...") as if it were the hostname,
 * truncating every absolute path and making every file 404.
 */
export function toMusicUrl(filePath: string): string {
  // A URL already (the desktop's own scheme, or a blob: URL the Android app
  // makes for a file picked in the system picker) is played as it is. The
  // scheme takes two letters or more so a Windows drive letter is a path.
  if (/^[a-z][a-z0-9+.-]+:/i.test(filePath)) return filePath;
  // Normalise backslashes, then encode special characters (spaces, #, ? etc.)
  // in the path while preserving slashes and the Windows drive-letter colon.
  const posix = filePath.replace(/\\/g, '/');
  const encoded = encodeURI(posix).replace(/#/g, '%23').replace(/\?/g, '%3F');
  const withLeadingSlash = encoded.startsWith('/') ? encoded : `/${encoded}`;
  return `thockdown-music://local${withLeadingSlash}`;
}

/**
 * Thrown by play() when a file cannot be loaded.
 * Callers should purge the entry and pick the next song.
 */
/**
 * Elements this service let go of itself (a song changed, a crossfade's
 * outgoing side closed). Emptying an element's `src` makes it report a media
 * error, and a start still pending on it must not read that as the FILE
 * failing: that read purged song after song from the library (2026-12-21).
 */
const released = new WeakSet<HTMLMediaElement>();

/** A start abandoned because the service moved on, as the browser's own AbortError. */
function supersededError(): DOMException {
  return new DOMException('The song was replaced before it started', 'AbortError');
}

function fileName(filePath: string): string {
  return filePath.split(/[\\/]/).pop() ?? filePath;
}

export class MissingFileError extends Error {
  constructor(public readonly filePath: string, cause?: unknown) {
    super(`Music file not found or unreadable: ${filePath}`, { cause })
    this.name = 'MissingFileError'
    if (cause instanceof Error) this.stack = cause.stack
  }
}

/**
 * How far short of the true end a forward seek stops. Landing exactly on the
 * duration fires `ended`, which would hand the same crossing to two different
 * code paths at once.
 */
export const SEEK_TAIL_GUARD_SEC = 0.05;
/** A position changed within a song: instant out, instant in (docs/fades.md). */
export const SEEK_FADE_OUT_SEC = FADE_INSTANT_SEC;
export const SEEK_FADE_IN_SEC = FADE_INSTANT_SEC;
/** How long after a fade-out to a pause or a stop has ended the element itself stops. */
const SETTLE_MARGIN_MS = 20;

/**
 * How long after a song starts a rewind press means "the previous song"
 * rather than "the start of this one".
 *
 * The universal transport-control convention: once you are past the opening
 * moments, back means restart; in the opening moments it means go back a
 * track, because nobody presses back two seconds in wanting to hear the same
 * two seconds again.
 */
export const PREVIOUS_SONG_GRACE_SEC = 2;

/** Where in the previous song a back press from within that grace window lands. */
export const PREVIOUS_SONG_ENTRY_FRACTION = 0.8;

/**
 * Where a seek lands, and what it could not spend getting there.
 *
 * Split out of `seek()` as a pure function because the overshoot is what makes
 * a scrub cross into the neighbouring song at the right offset, and getting
 * its sign or magnitude wrong shows up as a subtly wrong entry point rather
 * than as an obvious break -- the kind of arithmetic worth pinning without a
 * media element in the way.
 */
export function resolveSeekTarget(
  currentTimeSec: number,
  durationSec: number,
  fraction: number,
): { timeSec: number; overshootSec: number } {
  const maxTimeSec = durationSec - SEEK_TAIL_GUARD_SEC;
  const requestedSec = currentTimeSec + durationSec * fraction;
  if (requestedSec > maxTimeSec) {
    return { timeSec: maxTimeSec, overshootSec: requestedSec - maxTimeSec };
  }
  if (requestedSec < 0) {
    return { timeSec: 0, overshootSec: requestedSec };
  }
  return { timeSec: requestedSec, overshootSec: 0 };
}

/** Longest a from-the-end seek waits for a duration before giving up. */
const DURATION_WAIT_TIMEOUT_MS = 2000;

/**
 * What a 20% seek BUTTON PRESS should do, as opposed to what a scrub does.
 *
 * The two gestures want different things at a boundary and this is the whole
 * of the difference:
 *
 *   A scrub is continuous motion through the timeline, so running off an end
 *   carries the leftover into the neighbour and keeps moving (see `seek`).
 *
 *   A press is a discrete command, and carrying leftovers there produces
 *   nonsense -- a forward press with 1% of the track left would drop the
 *   listener 19% into the next song, somewhere they never asked to be. So a
 *   press that cannot complete inside the track resolves to a landmark
 *   instead: the start of the next song, or the start of this one.
 *
 * The one exception is a back press in the opening seconds, which is the
 * familiar transport-control behaviour: there, "back" means the previous
 * track, entered near its end rather than at its start, because a listener
 * reaching backwards wants the music that was just playing, not four minutes
 * of lead-in to it.
 */
export type SeekPressOutcome =
  /** Stay in this song, at this time. */
  | { kind: 'within'; timeSec: number }
  /** Leave for the next song, from its beginning. */
  | { kind: 'next-song' }
  /** Restart the song currently playing. */
  | { kind: 'restart' }
  /** Leave for the previous song, entering at `entryFraction` of its length. */
  | { kind: 'previous-song'; entryFraction: number };

export function resolveSeekPress(
  currentTimeSec: number,
  durationSec: number,
  fraction: number,
): SeekPressOutcome {
  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    return { kind: 'within', timeSec: Math.max(0, currentTimeSec) };
  }

  const stepSec = durationSec * Math.abs(fraction);

  if (fraction > 0) {
    // Less than a step left to play: the press means the next song, not a
    // hop to a sliver of this one's tail.
    const remainingSec = durationSec - currentTimeSec;
    return remainingSec < stepSec
      ? { kind: 'next-song' }
      : { kind: 'within', timeSec: currentTimeSec + stepSec };
  }

  if (fraction < 0) {
    if (currentTimeSec < PREVIOUS_SONG_GRACE_SEC) {
      return { kind: 'previous-song', entryFraction: PREVIOUS_SONG_ENTRY_FRACTION };
    }
    // Past the grace window but less than a step in: back means the top of
    // this song, never a wrap into the one before it.
    return currentTimeSec < stepSec
      ? { kind: 'restart' }
      : { kind: 'within', timeSec: currentTimeSec - stepSec };
  }

  return { kind: 'within', timeSec: currentTimeSec };
}

/**
 * The time constant every sound setting glides on (the EQ's band gains, width,
 * reverb amount, room's near low-pass): within 5% of the target after three
 * of them, 150 ms, so switching soundstages, which moves all of them at once,
 * is a short blend rather than a step. The room itself crossfades on its own,
 * longer clock (room.ts's ROOM_CROSSFADE_SEC). Volume keeps its faster one.
 */
const SETTING_GLIDE_SEC = 0.05;
/** Where the launch fade's low-pass starts (beginFadeIn): muffled, as if through a wall. */
const LAUNCH_LOWPASS_FROM_HZ = 150;
/** Where it ends: the top of hearing, where the filter no longer colours anything and is removed. */
const LAUNCH_LOWPASS_TO_HZ = 20000;
const VOLUME_SMOOTHING_SEC = 0.02;

type PlaybackEndHandler = () => void;

export class MusicPlayerService {
  private element: HTMLAudioElement | null = null;
  private audioCtx: AudioContext | null = null;
  private sourceNode: MediaElementAudioSourceNode | null = null;
  /**
   * The playing element's own gain, between its source and the EQ: 1 except
   * while a CROSSFADE (`play`'s `crossfadeSec`) brings it up. Two elements
   * share the rest of the graph only during a crossfade.
   */
  private laneGain: GainNode | null = null;
  /**
   * The element a crossfade is taking OUT: still heard, falling to silence on
   * its own lane, never read by anything (position, duration, the beat clock
   * and the analysis all read `element`, the incoming one, from its first
   * frame). Cut at once by anything the listener does meanwhile.
   */
  private outgoing: { element: HTMLAudioElement; source: MediaElementAudioSourceNode; lane: GainNode; timer: number } | null = null;
  private gainNode: GainNode | null = null;
  private dryGain: GainNode | null = null;
  private wetGain: GainNode | null = null;
  private room: LiveRoom | null = null;
  private width: StereoWidth | null = null;
  /** Foliage's dry half (room.ts's foliageNearCutoffHz): the whole track among the trees, not only its reverb. */
  private foliageFilter: BiquadFilterNode | null = null;
  private eqBands: BiquadFilterNode[] = [];
  /** The fitted gain of each band in dB, kept so a graph built later starts where the curve is. */
  private eqGainsDb: Float64Array = new Float64Array(EQ_BAND_COUNT);
  private config: MusicPlayerConfig = { ...DEFAULT_MUSIC_PLAYER_CONFIG };
  private onEndedHandler: PlaybackEndHandler | null = null;
  private currentFilePath: string | null = null;
  private currentDuration = 0;
  private _isPlaying = false;
  private seekFadeGeneration = 0;
  private cancelPendingSeek: (() => void) | null = null;
  private playingListeners = new Set<(playing: boolean) => void>();
  private durationListeners = new Set<() => void>();
  /** The visualizer's taps on the processed music (`tapProcessed`), whose gain undoes the volume. */
  private processedTaps = new Set<GainNode>();

  get isPlaying(): boolean { return this._isPlaying; }

  /** The song a playback failure stopped, and where, for the one restart; cleared by anything played meanwhile. */
  private resumeAfterFailure: { filePath: string; at: number } | null = null;
  private readonly recovery = createRecovery('music', async () => {
    const resume = this.resumeAfterFailure;
    this.resumeAfterFailure = null;
    if (!resume || this.element) return;
    await this.play(resume.filePath);
    this.setCurrentTime(resume.at);
  });

  private setPlaying(playing: boolean): void {
    if (this._isPlaying === playing) return;
    this._isPlaying = playing;
    for (const listener of this.playingListeners) listener(playing);
  }

  /** Calls `listener` whenever the playing song's length becomes known (`currentDurationSec`); returns the unsubscribe. */
  subscribeDuration(listener: () => void): () => void {
    this.durationListeners.add(listener);
    return () => { this.durationListeners.delete(listener); };
  }

  /** Calls `listener` whenever playback starts or stops; returns the unsubscribe. */
  subscribePlaying(listener: (playing: boolean) => void): () => void {
    this.playingListeners.add(listener);
    return () => { this.playingListeners.delete(listener); };
  }

  /** The URL the playing track is loaded from, for the beat pulse's look-ahead copy (`sound/musicBeat.ts`). */
  get trackUrl(): string | null { return this.currentFilePath ? toMusicUrl(this.currentFilePath) : null; }
  get filePath(): string | null { return this.currentFilePath; }
  get duration(): number { return this.currentDuration; }
  get currentTime(): number { return this.element?.currentTime ?? 0; }
  /** The playing track's length, or 0 while the browser has not reported one. */
  get currentDurationSec(): number {
    const duration = this.element?.duration;
    return Number.isFinite(duration) && (duration ?? 0) > 0 ? (duration as number) : 0;
  }

  /** Position as a fraction of the track's length, for entering a song part-way in. */
  async setCurrentTimeFraction(fraction: number): Promise<void> {
    const el = this.element;
    if (!el) return;
    const duration = await this.whenDurationKnown();
    if (!duration || el !== this.element) return;
    this.setCurrentTime(duration * Math.max(0, Math.min(1, fraction)));
  }

  /** Jump to an absolute position (seconds). Used to restore a saved playback position. */
  setCurrentTime(seconds: number): void {
    if (!this.element) return;
    const duration = this.element.duration;
    const max = Number.isFinite(duration) && duration > 0 ? duration - 0.05 : seconds;
    this.element.currentTime = Math.max(0, Math.min(max, seconds));
  }

  /** Fade around a same-track seek so the discontinuity is not audible. */
  async seekWithFade(seconds: number): Promise<void> {
    const element = this.element
    const context = this.audioCtx
    const gain = this.gainNode
    if (!element || !context || !gain || this.settling) {
      this.setCurrentTime(seconds)
      return
    }

    this.cancelSeekFade()
    const generation = this.seekFadeGeneration
    const now = context.currentTime
    fadeParam(gain.gain, 0, SEEK_FADE_OUT_SEC, now)

    await new Promise<void>((resolve) => {
      window.setTimeout(resolve, SEEK_FADE_OUT_SEC * 1000)
    })
    if (generation !== this.seekFadeGeneration || element !== this.element || gain !== this.gainNode) return

    const duration = element.duration
    const target = Math.max(0, Math.min(Number.isFinite(duration) && duration > 0 ? duration - SEEK_TAIL_GUARD_SEC : seconds, seconds))
    if (element.seeking || Math.abs(element.currentTime - target) > 0.001) {
      await new Promise<void>((resolve, reject) => {
        const finish = () => {
          element.removeEventListener('seeked', finish)
          element.removeEventListener('error', fail)
          if (this.cancelPendingSeek === finish) this.cancelPendingSeek = null
          resolve()
        }
        const fail = () => {
          element.removeEventListener('seeked', finish)
          element.removeEventListener('error', fail)
          if (this.cancelPendingSeek === finish) this.cancelPendingSeek = null
          reject(new Error('Music seek failed while fading'))
        }
        this.cancelPendingSeek = finish
        element.addEventListener('seeked', finish, { once: true })
        element.addEventListener('error', fail, { once: true })
        this.setCurrentTime(seconds)
      })
    } else {
      this.setCurrentTime(seconds)
    }
    if (generation !== this.seekFadeGeneration || element !== this.element || gain !== this.gainNode) return

    const resumedAt = context.currentTime
    fadeParam(gain.gain, this.volumeGain(), SEEK_FADE_IN_SEC, resumedAt, { from: 0 })
  }

  private cancelSeekFade(): void {
    this.seekFadeGeneration += 1
    this.cancelPendingSeek?.()
    this.cancelPendingSeek = null
  }

  // ── Audio graph ────────────────────────────────────────────────────────────

  /** The launch fade's low-pass while it sweeps (beginFadeIn); null otherwise. */
  private launchLowpass: BiquadFilterNode | null = null;
  private launchLowpassTimer: number | null = null;

  private ensureAudioContext(): AudioContext {
    const context = outputContext();
    if (this.audioCtx !== context) {
      // A new shared context (first use, or the old one was closed): the
      // music graph belongs to a context, so it is rebuilt with it.
      this.audioCtx = context;
      this.gainNode = context.createGain();
      this.gainNode.gain.value = this.volumeGain();

      this.dryGain = context.createGain();
      this.dryGain.gain.value = 1 - this.config.reverbAmount;

      this.wetGain = context.createGain();
      this.wetGain.gain.value = this.config.reverbAmount;

      this.room = new LiveRoom(context);
      this.room.setRoom(this.roomShape());
      this.width = new StereoWidth(context, this.config.stereoWidth);
      this.foliageFilter = context.createBiquadFilter();
      this.foliageFilter.type = 'lowpass';
      this.foliageFilter.Q.value = Math.SQRT1_2;
      this.foliageFilter.frequency.value = foliageNearCutoffHz(this.config.reverbFoliage);

      // The EQ sits between the source and the volume: element → each
      // band of the bank in turn → foliage low-pass → gainNode.
      this.eqBands = EQ_BAND_FREQUENCIES_HZ.map((frequencyHz, band) => {
        const filter = context.createBiquadFilter();
        filter.type = 'peaking';
        filter.frequency.value = frequencyHz;
        filter.Q.value = EQ_BAND_Q;
        filter.gain.value = this.eqGainsDb[band];
        return filter;
      });
      for (let i = 1; i < this.eqBands.length; i++) this.eqBands[i - 1].connect(this.eqBands[i]);
      this.eqBands[this.eqBands.length - 1].connect(this.foliageFilter);
      this.foliageFilter.connect(this.gainNode);

      // gainNode → dryGain, and gainNode → room → wetGain; both → width → limiter
      this.gainNode.connect(this.dryGain);
      this.dryGain.connect(this.width.input);
      this.gainNode.connect(this.room.input);
      this.room.output.connect(this.wetGain);
      this.wetGain.connect(this.width.input);
      connectToOutput(this.width.output);
    }
    return context;
  }

  /**
   * The music as it is HEARD, processing included (the EQ, the reverb
   * and its mix, the width), for the visualizer mode's spectrum
   * (`visualizer/spectrumTap.ts`), with the volume divided back out so the
   * reader's volume slider does not shrink what is drawn. Taken before the
   * shared limiter, which the soundscape and the key sounds pass through too.
   * Connects the tap to `target` and returns its disconnect. A tap belongs to
   * the context it was made in, like the rest of the music graph.
   */
  tapProcessed(target: AudioNode): () => void {
    const context = this.ensureAudioContext();
    const heard = this.width!.output;
    const tap = context.createGain();
    tap.gain.value = this.volumeCompensation();
    heard.connect(tap);
    tap.connect(target);
    this.processedTaps.add(tap);
    return () => {
      this.processedTaps.delete(tap);
      heard.disconnect(tap);
      tap.disconnect();
    };
  }

  /** The linear gain the music is heard at now: its volume while it plays, 0 otherwise (`visualizer/spectrumMix.ts`). */
  heardGain(): number {
    return this.isPlaying ? this.volumeGain() : 0
  }

  /** The gain that undoes the volume: none at all at silence, where there is nothing to undo. */
  private volumeCompensation(): number {
    const gain = this.volumeGain();
    return gain > 1e-3 ? 1 / gain : 0;
  }

  /** The gain the volume slider's position means (`volumeGain`: -10 dB per halving). */
  private volumeGain(): number {
    return volumeGain(this.config.volume);
  }

  /** The EQ curve: the band gains are fitted to it here, once, and each band glides to its gain (time constant `glideSec`). */
  setEqCurve(curve: EqCurve, glideSec = SETTING_GLIDE_SEC): void {
    this.eqGainsDb = fitEqBandGains(curve);
    const context = this.audioCtx;
    if (!context) return;
    const now = context.currentTime;
    this.eqBands.forEach((filter, band) => {
      filter.gain.cancelAndHoldAtTime(now);
      filter.gain.setTargetAtTime(this.eqGainsDb[band], now, glideSec);
    });
  }

  // ── Config ─────────────────────────────────────────────────────────────────

  /** `glideSec`: the time constant the reverb mix, width and foliage glide on (a LONG crossfade's soundstage passes a longer one). */
  setConfig(cfg: Partial<MusicPlayerConfig>, glideSec = SETTING_GLIDE_SEC): void {
    const prev = this.config;
    this.config = { ...prev, ...cfg };

    if (this.gainNode && this.audioCtx && cfg.volume !== undefined && cfg.volume !== prev.volume) {
      const now = this.audioCtx.currentTime;
      // A fade-out to a stop keeps falling; the next play starts at the new volume.
      if (!this.settling) {
        this.gainNode.gain.cancelAndHoldAtTime(now);
        this.gainNode.gain.setTargetAtTime(this.volumeGain(), now, VOLUME_SMOOTHING_SEC);
      }
      for (const tap of this.processedTaps) {
        tap.gain.cancelAndHoldAtTime(now);
        tap.gain.setTargetAtTime(this.volumeCompensation(), now, VOLUME_SMOOTHING_SEC);
      }
    }
    if (this.dryGain && this.wetGain && this.audioCtx && cfg.reverbAmount !== undefined && cfg.reverbAmount !== prev.reverbAmount) {
      const now = this.audioCtx.currentTime;
      this.dryGain.gain.cancelAndHoldAtTime(now);
      this.dryGain.gain.setTargetAtTime(1 - this.config.reverbAmount, now, glideSec);
      this.wetGain.gain.cancelAndHoldAtTime(now);
      this.wetGain.gain.setTargetAtTime(this.config.reverbAmount, now, glideSec);
    }
    // The room rebuilds itself only when its shape changed, once the control rests (liveRoom.ts).
    this.room?.setRoom(this.roomShape());
    if (cfg.stereoWidth !== undefined && cfg.stereoWidth !== prev.stereoWidth) this.width?.setWidth(this.config.stereoWidth, glideSec);
    if (this.foliageFilter && this.audioCtx && cfg.reverbFoliage !== undefined && cfg.reverbFoliage !== prev.reverbFoliage) {
      this.foliageFilter.frequency.setTargetAtTime(foliageNearCutoffHz(this.config.reverbFoliage), this.audioCtx.currentTime, glideSec);
    }
  }

  /** The music's room has no distinct reflections (room.ts's RoomShape.reflections): a diffuse decay that foliage darkens and shortens. */
  private roomShape(): RoomShape {
    return { size: this.config.reverbRoom, foliage: this.config.reverbFoliage, reflections: false };
  }

  /**
   * Fade in from silence through a closing low-pass, opening up to the
   * current config's volume over durationSec. Used only when resuming
   * playback that was already in progress when the app was last closed
   * (AudioControls' initialWasPlaying restore); ordinary play() calls start
   * at full volume. The volume rises linearly; the low-pass's cutoff sweeps
   * exponentially (equal musical intervals per second) from
   * LAUNCH_LOWPASS_FROM_HZ to the top of the audible range. The filter is in
   * the chain only for the fade: it is spliced in between the foliage filter
   * and the volume, and spliced out (and dropped) once the sweep has ended,
   * so it costs nothing afterwards. Assumes play() has already been called
   * so the graph exists.
   */
  beginFadeIn(durationSec: number): void {
    if (!this.gainNode || !this.foliageFilter || !this.audioCtx) return;
    const ctx = this.audioCtx;
    const now = ctx.currentTime;

    fadeParam(this.gainNode.gain, this.volumeGain(), durationSec, now, { from: 0 });

    this.endLaunchLowpass();
    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.Q.value = Math.SQRT1_2;
    lowpass.frequency.setValueAtTime(LAUNCH_LOWPASS_FROM_HZ, now);
    lowpass.frequency.exponentialRampToValueAtTime(Math.min(LAUNCH_LOWPASS_TO_HZ, ctx.sampleRate / 2), now + durationSec);
    this.foliageFilter.disconnect(this.gainNode);
    this.foliageFilter.connect(lowpass);
    lowpass.connect(this.gainNode);
    this.launchLowpass = lowpass;
    this.launchLowpassTimer = window.setTimeout(() => this.endLaunchLowpass(), durationSec * 1000);
  }

  /** Splice the launch fade's low-pass out of the chain, if it is in it. */
  private endLaunchLowpass(): void {
    if (this.launchLowpassTimer !== null) window.clearTimeout(this.launchLowpassTimer);
    this.launchLowpassTimer = null;
    const lowpass = this.launchLowpass;
    if (!lowpass) return;
    this.launchLowpass = null;
    // A graph rebuilt meanwhile (a new context) never had it: nothing to undo.
    if (lowpass.context !== this.audioCtx || !this.foliageFilter || !this.gainNode) return;
    this.foliageFilter.connect(this.gainNode);
    this.foliageFilter.disconnect(lowpass);
    lowpass.disconnect();
  }

  onEnded(handler: PlaybackEndHandler): void {
    this.onEndedHandler = handler;
  }

  // ── Playback ───────────────────────────────────────────────────────────────

  /** Anything that silences the music on purpose drops a pending resume, so a failure never restarts what the reader stopped. */
  private cancelRecovery(): void {
    this.resumeAfterFailure = null;
    this.recovery.cancel();
  }

  /**
   * Play `filePath`. With `crossfadeSec` > 0, and another song playing, the
   * two cross over that long (docs/fades.md's LONG crossfade, a schedule
   * entry following another): the playing element moves to `outgoing` and
   * falls to silence on its own lane while the new one rises on its own.
   */
  async play(filePath: string, crossfadeSec = 0): Promise<void> {
    try {
      await this.start(filePath, crossfadeSec)
      tracePool(() => `play ok ${fileName(filePath)}`)
    } catch (error) {
      tracePool(() => `play FAIL ${fileName(filePath)}: ${errorLabel(error)}`)
      throw error
    }
  }

  private previewGeneration = 0;

  /** Release the editor's file even if its context or media element is still opening. */
  clearPreview(): void {
    this.previewGeneration++;
    this.onEndedHandler = null;
    this.stop();
    if (this.starting) this.finishSettling();
    if (this.settling) this.settleAfterFade(() => this.teardownSource());
    else this.teardownSource();
  }

  private async start(filePath: string, crossfadeSec: number): Promise<void> {
    const generation = this.previewGeneration;
    this.finishSettling()
    this.cancelSeekFade()
    if (this.resumeAfterFailure && this.resumeAfterFailure.filePath !== filePath) this.resumeAfterFailure = null
    // docs/fades.md: a song changed while one is heard crosses over by the
    // INSTANT fade (a schedule's LONG one when `crossfadeSec` says so); a
    // resume rises by the SHORT fade; a song started from silence by the
    // INSTANT one.
    const audible = this.element !== null && this._isPlaying
    const crossfading = audible && this.currentFilePath !== filePath
    const fadeInSec = crossfading ? Math.max(crossfadeSec, FADE_INSTANT_SEC) : 0
    const resuming = !audible && this.element !== null && this.currentFilePath === filePath && !this.element.ended
    // A song that ended into the next is chained with no fade (NONE).
    const chained = !audible && this.element !== null && this.element.ended
    tracePool(() => `play ${fileName(filePath)} (audible ${audible}, crossfading ${crossfading}, resuming ${resuming}, chained ${chained}, halted ${this.halted}, outgoing ${this.outgoing !== null})`)
    if (crossfading) this.handOutgoing(fadeInSec);
    else this.cutOutgoing();
    if (this.element && (this.currentFilePath !== filePath || this.element.ended)) {
      this.teardownSource();
    }

    const ctx = this.ensureAudioContext();
    if (ctx.state === 'suspended') await ctx.resume();
    if (generation !== this.previewGeneration) throw supersededError();

    if (!this.element) {
      const el = document.createElement('audio');
      el.preload = 'none';
      // CORS mode, so the Web Audio graph below hears the song: cross-origin
      // media fetched without CORS reaches a MediaElementSource as silence
      // (see the thockdown-music scheme's registration in electron/main.ts).
      el.crossOrigin = 'anonymous';
      el.src = toMusicUrl(filePath);

      el.addEventListener('ended', () => {
        tracePool(() => `ended ${fileName(filePath)}${el === this.element ? '' : ' (not the current element: ignored)'}`);
        // A song that runs out under its own fade-out was already paused or stopped: nothing follows it.
        if (el !== this.element || !this._isPlaying) return;
        this.setPlaying(false);
        this.onEndedHandler?.();
      });
      el.addEventListener('loadedmetadata', () => {
        this.currentDuration = el.duration ?? 0;
        if (el === this.element) for (const listener of this.durationListeners) listener();
      });
      // An error while the song PLAYS (a read the transport refused, a decode
      // fault part-way) stops the element with no 'ended', so the music fell
      // silent with nothing said. It is logged and the song resumed where it
      // broke, once (`healthLog.ts`). A failure to START is play()'s own
      // listener's (`starting`): the playing flag cannot tell the two apart,
      // because it stays true across a change of song.
      el.addEventListener('error', () => {
        tracePool(() => `element error ${fileName(filePath)}: code ${el.error?.code ?? '?'} ${el.error?.message ?? ''} (current ${el === this.element}, playing ${this._isPlaying}, released ${released.has(el)})`);
        if (el !== this.element || el === this.starting || !this._isPlaying) return;
        const at = el.currentTime;
        const reason = el.error ? `media error ${el.error.code}${el.error.message ? `: ${el.error.message}` : ''}` : 'unknown media error';
        this.teardownSource();
        this.resumeAfterFailure = { filePath, at };
        this.recovery.fail(`stopped at ${at.toFixed(1)} s in ${filePath.split(/[\\/]/).pop()}: ${reason}`);
      });

      // Wire element into the Web Audio graph.
      this.sourceNode = ctx.createMediaElementSource(el);
      this.laneGain = ctx.createGain();
      if (crossfading) {
        fadeParam(this.laneGain.gain, 1, fadeInSec, ctx.currentTime, { from: 0, crossfade: true });
      }
      this.sourceNode.connect(this.laneGain);
      this.laneGain.connect(this.eqBands[0]);

      this.element = el;
      this.currentFilePath = filePath;
    }

    const el = this.element;

    if (el.error) {
      const { code } = el.error; // Letting go of the element clears its error.
      this.teardownSource();
      throw new MissingFileError(filePath, new Error(`media error ${code}`));
    }

    this.starting = el;
    await new Promise<void>((resolve, reject) => {
      const onError = () => {
        if (released.has(el)) { reject(supersededError()); return; }
        const msg = el.error
          ? `MEDIA_ERR code ${el.error.code}: ${el.error.message}`
          : 'unknown media error';
        reject(new MissingFileError(filePath, new Error(msg)));
      };
      el.addEventListener('error', onError, { once: true });

      // Back to the volume after a pause, a stop or a fade-out: at once while
      // a song was heard (the lanes cross over), else from silence by the
      // resume's SHORT fade or a fresh start's INSTANT one.
      if (this.gainNode && this.audioCtx) {
        const g = this.gainNode.gain;
        const now = this.audioCtx.currentTime;
        if (audible || chained) {
          g.cancelScheduledValues(now);
          g.setValueAtTime(this.volumeGain(), now);
        } else {
          fadeParam(g, this.volumeGain(), resuming ? FADE_SHORT_SEC : FADE_INSTANT_SEC, now, { from: 0 });
        }
      }

      el.play()
        .then(() => {
          el.removeEventListener('error', onError);
          resolve();
        })
        .catch((err: unknown) => {
          el.removeEventListener('error', onError);
          if ((err instanceof DOMException && err.name === 'AbortError') || released.has(el)) {
            reject(err instanceof DOMException && err.name === 'AbortError' ? err : supersededError());
          } else {
            reject(new MissingFileError(filePath, err instanceof Error ? err : undefined));
          }
        });
    }).finally(() => { if (this.starting === el) this.starting = null; });

    if (generation !== this.previewGeneration) throw supersededError();
    // A song started while the output is halted waits, cued, for the resume.
    if (this.halted) el.pause();
    this.setPlaying(true);
  }

  /**
   * The song stops where it is while the output is halted (a disconnected
   * output, `audioOutputBus.ts`'s `haltOutput`), still counted as playing,
   * and `unhalt` carries on: a halt changes nothing about what plays.
   */
  halt(): void {
    if (this.disconnected) return;
    this.disconnected = true;
    this.syncHalt();
  }

  unhalt(): void {
    if (!this.disconnected) return;
    this.disconnected = false;
    this.syncHalt();
  }

  // The editor and a disconnected device can independently hold the song.
  private disconnected = false;
  private previewing = false;
  private get halted(): boolean { return this.disconnected || this.previewing; }

  setPreviewing(on: boolean): void {
    this.previewing = on;
    this.syncHalt();
  }

  private syncHalt(): void {
    if (this.halted) {
      this.cutOutgoing();
      if (this.element && this._isPlaying) this.element.pause();
    } else if (this.element && this._isPlaying) {
      void this.element.play().catch(() => {});
    }
  }

  /** The element whose start `play` is waiting on, or null: an error on it is that start's failure, not a playing song's. */
  private starting: HTMLAudioElement | null = null;

  /** The element's stop at the end of a fade-out under way (`settleAfterFade`), or null. */
  private settling: { timer: ReturnType<typeof setTimeout>; endsAt: number; settle: () => void } | null = null;

  /** Whether a pause or stop is still fading out: no longer playing, and still heard. */
  get isFadingOut(): boolean { return this.settling !== null; }

  /**
   * Fades the output to silence, then runs `settle` on the element: pausing it
   * at once would cut the fade off. A stop asked for while the output is
   * already falling to one waits for the same silence, or for its own where
   * that comes sooner.
   */
  private settleAfterFade(settle: () => void, fadeSec = FADE_INSTANT_SEC): void {
    if (!this.gainNode || !this.audioCtx) { this.finishSettling(); settle(); return; }
    const earlier = this.settling;
    const settleEarlier = earlier?.settle;
    const settleAll = () => { settleEarlier?.(); settle(); };
    const endsAt = performance.now() + fadeSec * 1000;
    if (earlier && earlier.endsAt <= endsAt) { earlier.settle = settleAll; return; }
    if (earlier) clearTimeout(earlier.timer);
    fadeParam(this.gainNode.gain, 0, fadeSec, this.audioCtx.currentTime);
    this.settling = { settle: settleAll, endsAt, timer: setTimeout(() => this.finishSettling(), fadeSec * 1000 + SETTLE_MARGIN_MS) };
  }

  /** Takes the stop now instead of at its time: a play that follows it before the fade has ended would otherwise be paused by it. */
  private finishSettling(): void {
    const settling = this.settling;
    if (!settling) return;
    this.settling = null;
    clearTimeout(settling.timer);
    settling.settle();
  }

  /** `fadeSec`: a scheduled entry's music ending under an entry without any takes the LONG fade (docs/fades.md). */
  pause(fadeSec = FADE_INSTANT_SEC): void {
    this.cancelRecovery();
    this.cutOutgoing();
    if (!this.element) return;
    this.cancelSeekFade()
    this.setPlaying(false);
    const el = this.element;
    this.settleAfterFade(() => { if (el === this.element) el.pause(); }, fadeSec);
  }

  stop(): void {
    this.cancelRecovery();
    this.cutOutgoing();
    if (!this.element) return;
    this.cancelSeekFade()
    this.setPlaying(false);
    const el = this.element;
    this.settleAfterFade(() => { if (el === this.element) { el.pause(); el.currentTime = 0; } });
  }

  /** Fade to silence by the INSTANT fade, then pause. Resolves when the fade completes. */
  fadeOut(): Promise<void> {
    this.cancelRecovery();
    this.cutOutgoing();
    this.cancelSeekFade()
    return new Promise((resolve) => {
      if (!this.element) { resolve(); return; }
      this.setPlaying(false);
      const el = this.element;
      this.settleAfterFade(() => { if (el === this.element) el.pause(); resolve(); });
    });
  }

  /** Call when continuous scrubbing begins — dims to 20 % so seeks are quiet. */
  beginScrub(): void {
    if (!this.gainNode || !this.audioCtx || this.settling) return;
    const now = this.audioCtx.currentTime;
    this.gainNode.gain.cancelScheduledValues(now);
    this.gainNode.gain.setValueAtTime(this.volumeGain() * 0.2, now);
  }

  /** Restore full volume when scrubbing ends. */
  endScrub(): void {
    if (!this.gainNode || !this.audioCtx || this.settling) return;
    const now = this.audioCtx.currentTime;
    this.gainNode.gain.cancelScheduledValues(now);
    this.gainNode.gain.setValueAtTime(this.volumeGain(), now);
  }

  /**
   * Seek forward (positive fraction) or backward (negative fraction) by a
   * percentage of the total duration.  Clamped to [0, duration−0.05] so the
   * ended event is not accidentally triggered by a forward seek at the tail.
   *
   * Returns the seconds the seek could NOT apply, signed: positive when it ran
   * past the end, negative when it ran before the start, 0 when it landed
   * inside the track. The caller uses that overshoot to continue the same
   * movement into the neighbouring song at the right offset, so holding the
   * scrub across a track boundary reads as one continuous motion rather than
   * stalling against the end of the file.  Returns 0 whenever there is nothing
   * to seek in (no element, or a duration the browser has not reported yet),
   * because a crossing computed from an unknown duration would be a guess.
   */
  seek(fraction: number): number {
    if (!this.element) return 0;
    const duration = this.element.duration;
    if (!Number.isFinite(duration) || duration <= 0) return 0;
    const { timeSec, overshootSec } = resolveSeekTarget(this.element.currentTime, duration, fraction);
    this.element.currentTime = timeSec;
    return overshootSec;
  }

  /**
   * Position relative to the track's END, waiting for the browser to report a
   * duration if it has not yet.  Used when a backward scrub crosses into the
   * previous song: the offset is known ("0.4s before the end") before the
   * length that offset is measured against is, and seeking to
   * `duration - offset` the instant playback starts would silently land at 0
   * because `duration` is still NaN at that point.
   */
  async setCurrentTimeFromEnd(secondsBeforeEnd: number): Promise<void> {
    const el = this.element;
    if (!el) return;
    const duration = await this.whenDurationKnown();
    // Element swapped underneath us (another song started); the newer one owns
    // its position now, so leaving it alone is the only safe answer.
    if (!duration || el !== this.element) return;
    this.setCurrentTime(duration - SEEK_TAIL_GUARD_SEC - Math.max(0, secondsBeforeEnd));
  }

  /**
   * Resolves with the current element's duration once known, or 0 if it never
   * arrives.  Metadata is usually already there (preload is off, but playback
   * has begun by the time this is called); the listener is for the case where
   * it is not.
   */
  private whenDurationKnown(): Promise<number> {
    const el = this.element;
    if (!el) return Promise.resolve(0);
    if (Number.isFinite(el.duration) && el.duration > 0) return Promise.resolve(el.duration);
    return new Promise<number>((resolve) => {
      const settle = () => {
        el.removeEventListener('loadedmetadata', settle);
        el.removeEventListener('error', settle);
        clearTimeout(timer);
        resolve(Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0);
      };
      // Bounded so a file that never reports metadata cannot leave a scrub
      // gesture waiting on a promise that never settles.
      const timer = setTimeout(settle, DURATION_WAIT_TIMEOUT_MS);
      el.addEventListener('loadedmetadata', settle, { once: true });
      el.addEventListener('error', settle, { once: true });
    });
  }

  /** Moves the playing element to `outgoing`, to fall silent over `seconds` and then close. */
  private handOutgoing(seconds: number): void {
    this.cutOutgoing();
    const element = this.element, source = this.sourceNode, lane = this.laneGain, context = this.audioCtx;
    if (!element || !source || !lane || !context) return;
    const now = context.currentTime;
    fadeParam(lane.gain, 0, seconds, now);
    const timer = window.setTimeout(() => this.cutOutgoing(), seconds * 1000 + 100);
    this.outgoing = { element, source, lane, timer };
    this.element = null;
    this.sourceNode = null;
    this.laneGain = null;
    this.currentFilePath = null;
    this.currentDuration = 0;
  }

  /** Ends a crossfade's outgoing element now (docs/fades.md: a listener's action cuts it). */
  private cutOutgoing(): void {
    const outgoing = this.outgoing;
    if (!outgoing) return;
    this.outgoing = null;
    window.clearTimeout(outgoing.timer);
    const close = () => {
      outgoing.source.disconnect();
      outgoing.lane.disconnect();
      outgoing.element.pause();
      released.add(outgoing.element);
      outgoing.element.src = '';
    };
    const context = outgoing.lane.context;
    if (outgoing.lane.gain.value <= 0) { close(); return; }
    // The INSTANT fade, so the cut does not click.
    const now = context.currentTime;
    fadeParam(outgoing.lane.gain, 0, FADE_INSTANT_SEC, now);
    window.setTimeout(close, FADE_INSTANT_SEC * 1000 + 20);
  }

  private teardownSource(): void {
    if (this.sourceNode) {
      this.sourceNode.disconnect();
      this.sourceNode = null;
    }
    if (this.laneGain) {
      this.laneGain.disconnect();
      this.laneGain = null;
    }
    if (this.element) {
      this.element.pause();
      released.add(this.element);
      this.element.src = '';
      this.element = null;
    }
    this.currentFilePath = null;
    this.currentDuration = 0;
    this.setPlaying(false);
  }
}

export const musicPlayerService = new MusicPlayerService();
