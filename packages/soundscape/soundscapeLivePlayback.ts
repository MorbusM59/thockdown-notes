/**
 * The desktop's soundscape playback (see SoundscapeEngine): LIVE, on the
 * audio thread. The generator runs as an AudioWorklet and the browser's own
 * nodes do the mix, so a settings change reaches the next 128-frame block:
 * nothing is rendered ahead, so nothing has to be discarded and re-rendered
 * when a slider moves.
 *
 * This is the same sound as the Android renderer (soundscapeRenderAhead.ts
 * and soundscapeMix.ts), from the same shared parts: the generator itself,
 * the mix gain and the space's return (SOUNDSCAPE_MIX_GAIN,
 * SOUNDSCAPE_SPACE_RETURN), the impulse response (@thockdown/audio/room.ts) and
 * the compressor's settings (BUS_COMPRESSOR). soundscapeMix.ts's convolution
 * and compressor were measured equal to the ConvolverNode and
 * DynamicsCompressorNode used here (apps/soundscapes/README.md). Android renders ahead
 * because its WebView's audio stalls on an app switch and its JavaScript is
 * paused in the background; the desktop has neither problem.
 *
 * One VOICE per soundscape heard:
 *
 *   generator out 0 (direct) -> direct gain --------------------> voice gain
 *   generator out 1 (send) -> return gain -> room (@thockdown/audio/liveRoom.ts) -> voice gain
 *   every voice gain -> mix gain -> bus compressor -> brilliance -> volume -> shared limiter
 *
 * BRILLIANCE (@thockdown/audio/liveBrilliance.ts) is the mix's, not a voice's: its
 * filters and makeup gain, gliding to a new setting; across a
 * change of soundscape they glide over the crossfade.
 *
 * A settings change goes to the current voice: the generator takes it at
 * its next block, the return glides, and a changed ROOM is the voice's
 * LiveRoom's to build and crossfade in (liveRoom.ts says when). A change of
 * SOUNDSCAPE (`transitionSec` > 0) builds a new voice and crossfades the two
 * voice gains, equal-power, over that time; the old voice is then stopped.
 */
import { buildNoiseLoops, noiseLoopGains } from './soundscapeNoiseLoops';
import { LiveRoom } from '@thockdown/audio/liveRoom';
import { FADE_INSTANT_SEC, FADE_LONG_SEC, FADE_SHORT_SEC, fadeParam } from '@thockdown/audio/fades';
import { VOLUME_TIME_CONSTANT_SEC, type SoundscapePlayback, type SoundscapePlaybackHandlers } from './SoundscapeEngine';
import { connectToOutput, resumedOutputContext } from './audioOutputBus';
import { clearSoundscapeHeardGain, publishSoundscapeSignals, setSoundscapeHeardGain, soundscapeTapNode, type GeneratorSignal } from './soundscapeTap';
import { BRILLIANCE_GLIDE_SEC, LiveBrilliance } from '@thockdown/audio/liveBrilliance';
import { BUS_COMPRESSOR, SOUNDSCAPE_MIX_GAIN, soundscapeSpaceGains } from './soundscapeMix';
import type { ConfigureMessage } from './soundscapeRenderAhead';
import generatorUrl from './soundscape-generator?url';

/** The glide on the space's return when its amount changes. */
const RETURN_TIME_CONSTANT_SEC = 0.08;

const WORKLET_MODULES = new WeakMap<AudioContext, Promise<void>>();

/**
 * The contexts whose audio thread holds the noise loops. The first generator
 * of a context brings them (`keepNoise`, soundscape-generator.js) and every
 * later one reads that copy: sent with each, they were 5.8 MB copied at every
 * change of soundscape. The page keeps none of its own.
 */
const CONTEXTS_WITH_NOISE = new WeakSet<AudioContext>();

function noiseOptions(context: AudioContext) {
  if (CONTEXTS_WITH_NOISE.has(context)) return { keepNoise: true };
  const noiseLoops = buildNoiseLoops(context.sampleRate);
  return { keepNoise: true, noiseLoops, noiseGains: noiseLoopGains(noiseLoops, context.sampleRate) };
}

class Voice {
  readonly gain: GainNode;
  private readonly generator: AudioWorkletNode;
  private readonly returnGain: GainNode;
  private readonly directGain: GainNode;
  private readonly room: LiveRoom;
  private returnTarget = -1;

  /** `silent`: at gain 0 until a fade brings it in, which may start later than the voice does. */
  constructor(private readonly context: AudioContext, destination: AudioNode, onFailure: (message: string) => void, silent = false) {
    this.generator = new AudioWorkletNode(context, 'soundscape-generator', {
      numberOfInputs: 0,
      numberOfOutputs: 2,
      outputChannelCount: [2, 2],
      processorOptions: {
        seed: (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0,
        ...noiseOptions(context),
        // The visualizer's signals (soundscape-generator.js, SIGNALS), a message every 2048 frames.
        postSignals: true,
      },
    });
    CONTEXTS_WITH_NOISE.add(context);
    this.generator.port.onmessage = (event) => {
      if (event.data?.type === 'signals') publishSoundscapeSignals(event.data.list as GeneratorSignal[], context);
    };
    this.generator.onprocessorerror = () => onFailure('Soundscape generator stopped unexpectedly');
    this.gain = context.createGain();
    if (silent) this.gain.gain.value = 0;
    this.gain.connect(destination);
    this.directGain = context.createGain();
    this.generator.connect(this.directGain, 0);
    this.directGain.connect(this.gain);
    this.returnGain = context.createGain();
    this.returnGain.gain.value = 0;
    this.generator.connect(this.returnGain, 1);
    this.room = new LiveRoom(context);
    this.returnGain.connect(this.room.input);
    this.room.output.connect(this.gain);
  }

  configure(message: ConfigureMessage): void {
    this.generator.port.postMessage(message.generator);
    const space = message.space;
    const gains = soundscapeSpaceGains(space.amount);
    const returnTarget = gains.wet;
    if (returnTarget !== this.returnTarget) {
      const now = this.context.currentTime;
      const first = this.returnTarget < 0;
      for (const [param, target] of [[this.returnGain.gain, returnTarget], [this.directGain.gain, gains.direct]] as const) {
        if (first) param.setValueAtTime(target, now);
        else param.setTargetAtTime(target, now, RETURN_TIME_CONSTANT_SEC);
      }
      this.returnTarget = returnTarget;
    }
    this.room.setRoom(space);
  }

  /**
   * Fade this voice's gain in or out over `seconds` from now, as the two
   * sides of a crossfade on the fade curve (`fadeParam`: the falling side the
   * ordinary curve, the rising side its equal-power partner),
   * starting from `from` (by default wherever its gain is): a voice switched away from while it
   * is still fading in leaves from that level. Cancelling its curve without
   * holding made the gain snap back to the curve's start (full) for the
   * render quantum before the new curve began.
   */
  fade(rising: boolean, seconds: number, from = this.gain.gain.value, options: { delaySec?: number, crossfade?: boolean } = {}): void {
    const now = this.context.currentTime + (options.delaySec ?? 0);
    const param = this.gain.gain;
    fadeParam(param, rising ? 1 : 0, seconds, now, { from, crossfade: rising && (options.crossfade ?? true) });
  }

  /** Stop the generator and take the voice down. `stop` is what lets the audio thread drop the processor. */
  close(): void {
    this.generator.port.postMessage({ type: 'stop' });
    this.generator.disconnect();
    this.returnGain.disconnect();
    this.directGain.disconnect();
    this.room.dispose();
    this.gain.disconnect();
  }
}

export async function createLivePlayback(handlers: SoundscapePlaybackHandlers): Promise<SoundscapePlayback> {
  const context = await resumedOutputContext();
  let modulePromise = WORKLET_MODULES.get(context);
  if (!modulePromise) {
    modulePromise = context.audioWorklet.addModule(new URL(generatorUrl, window.location.href).toString());
    WORKLET_MODULES.set(context, modulePromise);
  }
  try {
    await modulePromise;
  } catch (error) {
    WORKLET_MODULES.delete(context);
    throw error;
  }

  const mixGain = context.createGain();
  mixGain.gain.value = SOUNDSCAPE_MIX_GAIN;
  const compressor = context.createDynamicsCompressor();
  compressor.threshold.value = BUS_COMPRESSOR.thresholdDb;
  compressor.knee.value = BUS_COMPRESSOR.kneeDb;
  compressor.ratio.value = BUS_COMPRESSOR.ratio;
  compressor.attack.value = BUS_COMPRESSOR.attackSec;
  compressor.release.value = BUS_COMPRESSOR.releaseSec;
  const volume = context.createGain();
  volume.gain.value = 0;
  const brilliance = new LiveBrilliance(context);
  mixGain.connect(compressor);
  compressor.connect(brilliance.input);
  brilliance.output.connect(volume);
  connectToOutput(volume);
  // The visualizer's tap (soundscapeTap.ts): the mix at full scale, and the volume it is heard at.
  const tap = soundscapeTapNode(context);
  brilliance.output.connect(tap);
  const readHeardGain = () => volume.gain.value;
  setSoundscapeHeardGain(readHeardGain);

  let closed = false;
  const fail = (message: string) => {
    if (!closed) handlers.onFailure(message);
  };
  let voice = new Voice(context, mixGain, fail);
  /** Voices fading out after a change of soundscape, each with its timer. */
  const leaving = new Map<Voice, number>();

  return {
    configure(configuration, transitionSec) {
      brilliance.set(configuration.space.brilliance, transitionSec > 0 ? transitionSec / 3 : BRILLIANCE_GLIDE_SEC);
      if (transitionSec <= 0) {
        voice.configure(configuration);
        return;
      }
      const old = voice;
      voice = new Voice(context, mixGain, fail, true);
      voice.configure(configuration);
      // docs/fades.md: a schedule's change of soundscape is a LONG crossfade;
      // the listener's is instant out, then short in, from the new voice's start.
      const scheduled = transitionSec >= FADE_LONG_SEC;
      const outSec = scheduled ? transitionSec : FADE_INSTANT_SEC;
      if (scheduled) voice.fade(true, transitionSec, 0);
      else voice.fade(true, FADE_SHORT_SEC, 0, { delaySec: FADE_INSTANT_SEC, crossfade: false });
      old.fade(false, outSec);
      leaving.set(old, window.setTimeout(() => {
        leaving.delete(old);
        old.close();
      }, (outSec * 1000) + 100));
    },
    setVolume(target, timeConstantSec, fadeOutSec = FADE_INSTANT_SEC) {
      const now = context.currentTime;
      // docs/fades.md: a stop is a fade-out to nothing, so INSTANT (LONG
      // between scheduled entries, `fadeOutSec`); a start
      // rises from silence by the SHORT fade (or the slower one a restored
      // session asks for, four time constants); any other change of volume
      // is a glide.
      const from = volume.gain.value;
      if (target <= 0) { fadeParam(volume.gain, 0, fadeOutSec, now); return; }
      if (from <= 0) { fadeParam(volume.gain, target, timeConstantSec > VOLUME_TIME_CONSTANT_SEC ? timeConstantSec * 4 : FADE_SHORT_SEC, now, { from: 0 }); return; }
      volume.gain.cancelAndHoldAtTime(now);
      volume.gain.setTargetAtTime(target, now, timeConstantSec);
    },
    close() {
      closed = true;
      for (const [old, timer] of leaving) {
        window.clearTimeout(timer);
        old.close();
      }
      leaving.clear();
      voice.close();
      mixGain.disconnect();
      brilliance.output.disconnect(tap);
      clearSoundscapeHeardGain(readHeardGain);
      brilliance.dispose();
      compressor.disconnect();
      volume.disconnect();
    },
  };
}
