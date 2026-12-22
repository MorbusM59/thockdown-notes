/**
 * The app's one audio output stage: a single AudioContext and a hard limiter
 * in front of its destination. Every audio source that should be limited
 * together with the others (the music player, the soundscape engine) joins
 * here, so music and ambience share one ceiling instead of each clipping on
 * its own.
 *
 * The context asks for a large output buffer (OUTPUT_BUFFER_SEC) instead of
 * the browser's default, which is sized for sound that must answer a
 * keypress at once. A stall of the CPU shorter than the buffer is then
 * absorbed instead of being heard as a click where the output ran dry --
 * heard worst in a smooth soundscape such as Ocean Floor, which has no noise
 * to mask a gap. Nothing routed here needs immediacy: a soundscape and a
 * music track only start, stop, fade and seek, and each of those now takes
 * effect up to one buffer later. Typing sounds, which do need it, have their
 * own context (TypingSoundManager).
 *
 * It lives apart from both of its users so that neither depends on the
 * other: the mobile build ships the soundscape engine without the music
 * player, and the desktop build is unchanged by that.
 */
/**
 * How long sound resumed from the previous session takes to rise from
 * silence, so the app does not open at full volume: the music player's
 * restored song and the soundscape both use it.
 */
import { FADE_INSTANT_SEC, FADE_SHORT_SEC, fadeParam } from '@thockdown/audio/fades';

export const RESTORE_FADE_IN_SEC = 10;

/**
 * Requested output buffer, in seconds. Chromium clamps a numeric latencyHint
 * to its largest Web Audio buffer (8192 frames: about 186 ms at 44.1 kHz,
 * 171 ms at 48 kHz, measured in desktop Chromium), so this asks for that
 * maximum. The 'playback' hint, used before, gave 23 ms on the same machine
 * and still clicked on a phone.
 */
const OUTPUT_BUFFER_SEC = 0.2;

let context: AudioContext | null = null;
let limiter: DynamicsCompressorNode | null = null;
let duck: GainNode | null = null;
/** The app-wide master gain (a desktop schedule entry's master volume), between the sources and the limiter. */
let master: GainNode | null = null;
/** Silent while the output is halted (`haltOutput`), between the master and the limiter. */
let halt: GainNode | null = null;
let halted = false;
let duckHolders = 0;

/**
 * How long the ducked sources take to fall silent or come back. Linear in
 * gain from wherever the ramp stood, so a release during a fall turns round
 * without a step.
 */
const DUCK_FADE_SEC = 0.1;

/**
 * THE OUTPUT DEVICE everything the app plays goes to (`setOutputSink`): a
 * media device id, '' for the system's default. The shared context takes it
 * when it is built and whenever it changes; another context of the app's own
 * (the keystroke sounds') follows it through `subscribeOutputSink`.
 */
let sinkId = '';
const sinkListeners = new Set<(sinkId: string) => void>();

type SinkContext = AudioContext & { setSinkId?: (id: string) => Promise<void> };

/** Points `target` at the output device; a platform without `setSinkId` keeps the default. */
export async function applyOutputSink(target: AudioContext, id = sinkId): Promise<void> {
  const sinkable = target as SinkContext;
  if (typeof sinkable.setSinkId !== 'function') return;
  try {
    await sinkable.setSinkId(id);
  } catch {
    // A device gone between the pick and the call: the context stays where it was.
  }
}

/** Plays everything through the output device `id` ('' for the system's default). */
export async function setOutputSink(id: string): Promise<void> {
  if (id === sinkId) return;
  sinkId = id;
  for (const listener of sinkListeners) listener(id);
  if (context && context.state !== 'closed') await applyOutputSink(context, id);
}

export function readOutputSink(): string {
  return sinkId;
}

/** Calls `listener` with every new output device; returns the unsubscribe. */
export function subscribeOutputSink(listener: (sinkId: string) => void): () => void {
  sinkListeners.add(listener);
  return () => sinkListeners.delete(listener);
}

/** The shared context, built on first use and rebuilt if it was closed. */
export function outputContext(): AudioContext {
  if (!context || context.state === 'closed') {
    context = new AudioContext({ latencyHint: OUTPUT_BUFFER_SEC });
    if (sinkId) void applyOutputSink(context, sinkId);
    limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -1;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.08;
    limiter.connect(context.destination);
    halt = context.createGain();
    halt.gain.value = halted ? 0 : 1;
    halt.connect(limiter);
    master = context.createGain();
    master.connect(halt);
    duck = context.createGain();
    duck.connect(master);
    duckHolders = 0;
  }
  return context;
}

/** The shared context, resumed; what a source awaits before it starts making sound. */
export async function resumedOutputContext(): Promise<AudioContext> {
  const ctx = outputContext();
  if (ctx.state === 'suspended') await ctx.resume();
  return ctx;
}

/**
 * Route `source` into the shared limiter. `source` must belong to
 * `outputContext()`. Everything routed here (the music, the soundscape) is
 * silenced while something holds the output alone (`holdOutputAlone`); a
 * source that must stay audible meanwhile passes `alone`.
 */
export function connectToOutput(source: AudioNode, alone = false): void {
  const ctx = outputContext();
  if (source.context !== ctx || !limiter || !duck) {
    throw new Error('Audio output input must use the shared output audio context.');
  }
  source.connect(alone ? limiter : duck);
}

/**
 * HALT everything heard (an output disconnected, desktopAudioConnection.ts):
 * out by the INSTANT fade, then the context suspended, so the soundscape stops
 * where it is; what plays is not changed. `resumeOutput` carries on, in by
 * the SHORT fade (docs/fades.md: a pause and its resume of any kind).
 */
export function haltOutput(): void {
  if (halted) return;
  halted = true;
  if (!context || !halt || context.state === 'closed') return;
  const ctx = context;
  fadeParam(halt.gain, 0, FADE_INSTANT_SEC, ctx.currentTime);
  window.setTimeout(() => { if (halted && ctx.state === 'running') void ctx.suspend(); }, (FADE_INSTANT_SEC * 1000) + 20);
}

export async function resumeOutput(): Promise<void> {
  if (!halted) return;
  halted = false;
  if (!context || !halt || context.state === 'closed') return;
  if (context.state === 'suspended') await context.resume();
  if (halted) return;
  fadeParam(halt.gain, 1, FADE_SHORT_SEC, context.currentTime, { from: 0 });
}

export function isOutputHalted(): boolean {
  return halted;
}

/** Fade the app-wide master gain to `gain` (0..1) over `seconds`, on the fade curve (`fadeParam`). */
export function setOutputMaster(gain: number, seconds: number): void {
  outputContext();
  if (!master) return;
  const now = master.context.currentTime;
  fadeParam(master.gain, gain, Math.max(seconds, 0.01), now);
}

/**
 * Fades every source not connected `alone` to silence over DUCK_FADE_SEC and
 * returns the release, which fades them back. They keep playing underneath
 * (nothing is paused, so nothing has to start again), and holds are counted,
 * so two holders cannot release each other's. The release is idempotent.
 */
export function holdOutputAlone(): () => void {
  outputContext();
  let held = true;
  if (duckHolders++ === 0) rampDuck(0);
  return () => {
    if (!held) return;
    held = false;
    if (--duckHolders === 0) rampDuck(1);
  };
}

function rampDuck(target: number): void {
  if (!duck) return;
  const gain = duck.gain;
  const now = duck.context.currentTime;
  fadeParam(gain, target, DUCK_FADE_SEC, now);
}
