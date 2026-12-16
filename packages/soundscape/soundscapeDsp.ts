/**
 * What the generator (packages/soundscape/soundscape-generator.js) is told about each layer:
 * the stored settings plus everything cheaper to derive once on the main
 * thread than per block in the generator -- gains, the distance rule, the
 * noise cycle and filter-gain tables, the chimes' tuning.
 */
import { volumeGain } from '@thockdown/audio/volumeLaw';
import { foliageNearCutoffHz } from '@thockdown/audio/room';
import {
  SOUNDSCAPE_NOISE_SWEEP_OCTAVES,
  SOUNDSCAPE_RAIN_DROPS_MAX_PER_SEC,
  SOUNDSCAPE_RAIN_DROPS_MIN_PER_SEC,
  SOUNDSCAPE_THUNDER_JITTER,
  SOUNDSCAPE_THUNDER_LENGTH_MAX_SEC,
  SOUNDSCAPE_THUNDER_LENGTH_MIN_SEC,
  SOUNDSCAPE_CHIME_RATE_MAX_PER_SEC,
  SOUNDSCAPE_CHIME_RATE_MIN_PER_SEC,
  type SoundscapeChannelKind,
  type SoundscapeChannelSettings,
  type SoundscapeSettings,
} from './soundscape';
import { buildNoiseCycle } from './soundscapeNoiseCycle';
import { chimeScaleCents } from './soundscapeChimeScales';

/**
 * Each kind's level at a fader of 1, relative to the others: set so that
 * layers of different kinds at the same fader sit at a comparable loudness
 * (measured as the RMS of a default layer rendered on its own at fader 1:
 * about 0.2 for the steady kinds, a little under for the ones made of
 * transients, whose peaks carry them). The engine's bus limiter catches the
 * sum of several near full scale.
 */
export const SOUNDSCAPE_KIND_GAIN: Record<SoundscapeChannelKind, number> = {
  noise: 0.8,
  rain: 3,
  thunder: 4.4,
  water: 2.7,
  fire: 1.3,
  chimes: 1.45,
};

export interface SoundscapeSpace {
  cutoffHz: number;
  directGain: number;
  reverbSend: number;
}

/**
 * How far away a layer sounds, for every kind. Distance darkens it, lowers
 * the direct sound and raises the share sent to the space's reverb, which is
 * what makes far layers diffuse rather than merely quiet.
 *
 * How fast distance darkens is the space's FOLIAGE (@thockdown/audio/room.ts): in
 * open, bare surroundings a far sound stays clear (the low-pass reaches
 * DISTANCE_CUTOFF_FAR_OPEN_HZ at the far end), among dense, soft obstacles
 * it dulls fast (DISTANCE_CUTOFF_FAR_DENSE_HZ), and even a near sound is
 * slightly obstructed. Near things crisp and far things soft is the
 * strongest single cue of standing among trees.
 */
const DISTANCE_CUTOFF_FAR_OPEN_HZ = 4000;
const DISTANCE_CUTOFF_FAR_DENSE_HZ = 700;

export function resolveSoundscapeSpace(distance: number, foliage: number): SoundscapeSpace {
  const bounded = Number.isFinite(distance) ? Math.max(0, Math.min(1, distance)) : 0;
  const dense = Number.isFinite(foliage) ? Math.max(0, Math.min(1, foliage)) : 0;
  const near = foliageNearCutoffHz(dense);
  const far = DISTANCE_CUTOFF_FAR_OPEN_HZ * ((DISTANCE_CUTOFF_FAR_DENSE_HZ / DISTANCE_CUTOFF_FAR_OPEN_HZ) ** dense);
  return {
    cutoffHz: near * ((far / near) ** bounded),
    directGain: 1 - (0.78 * bounded),
    // Even a layer at distance 0 is IN the space: 0.15 is enough of it to
    // hear the room around a near sound (0.06, as it was, left the space
    // inaudible on near layers). The far end, 0.66, is unchanged.
    reverbSend: 0.15 + (0.51 * bounded),
  };
}

// ---------------------------------------------------------------------------
// Noise colour and filter.

/**
 * A noise layer's colour (0 brown, 0.5 pink, 1 white) as the three loops'
 * gains: an equal-power crossfade between the two neighbours, so the noises
 * (unrelated to each other) sum to the same power at every colour.
 */
export function noiseColourWeights(colour: number): [brown: number, pink: number, white: number] {
  const c = Number.isFinite(colour) ? Math.max(0, Math.min(1, colour)) : 0.5;
  const t = c <= 0.5 ? c / 0.5 : (c - 0.5) / 0.5;
  const a = Math.cos(t * Math.PI / 2);
  const b = Math.sin(t * Math.PI / 2);
  return c <= 0.5 ? [a, b, 0] : [0, a, b];
}

export const NOISE_FOCUS_MAX_Q = 12;
const FLAT_Q = Math.SQRT1_2;

/** The filter's resonance at a focus: flat at 0, rising geometrically to NOISE_FOCUS_MAX_Q. */
export function noiseFocusQ(focus: number): number {
  const f = Number.isFinite(focus) ? Math.max(0, Math.min(1, focus)) : 0;
  return FLAT_Q * ((NOISE_FOCUS_MAX_Q / FLAT_Q) ** f);
}

/**
 * The cutoffs the filter-gain table is sampled at, log-spaced: the generator
 * reads it by the log of the cutoff (the sweep moves the cutoff every few
 * milliseconds, too often to integrate a spectrum each time).
 */
export const NOISE_TONE_TABLE_MIN_HZ = 40;
export const NOISE_TONE_TABLE_MAX_HZ = 20000;
export const NOISE_TONE_TABLE_POINTS = 64;
export const NOISE_TONE_MAX_GAIN_DB = 24;

/**
 * The filter's response power at `x` = f / cutoff: a blend of the state-
 * variable filter's low-pass and its unity-peak band-pass, (1 - focus) of
 * one and focus of the other, both at the focus's Q. At focus 0 a
 * Butterworth low-pass; at 1 a narrow band.
 */
export function noiseFilterPower(x: number, focus: number): number {
  const k = 1 / noiseFocusQ(focus);
  const numerator = ((1 - focus) ** 2) + ((focus * k * x) ** 2);
  const denominator = ((1 - (x * x)) ** 2) + ((k * x) ** 2);
  return numerator / denominator;
}

/**
 * The gain that holds a noise layer's loudness wherever its filter sits: the
 * power the filter takes out of this colour's spectrum, put back (capped at
 * NOISE_TONE_MAX_GAIN_DB), at each of the table's cutoffs. The colour's
 * spectrum per log-frequency step is brown 1/f, pink flat, white f, each
 * normalised (the loops are, see noiseLoopGains), blended by the colour's
 * crossfade weights squared.
 */
export function buildNoiseToneTable(colour: number, focus: number): Float32Array {
  const [brown, pink, white] = noiseColourWeights(colour).map((weight) => weight * weight);
  const steps = 200;
  const frequencies: number[] = [];
  const shapes = { brown: [] as number[], pink: [] as number[], white: [] as number[] };
  for (let step = 0; step < steps; step += 1) {
    const f = 20 * (1000 ** ((step + 0.5) / steps));
    frequencies.push(f);
    shapes.brown.push(1 / f);
    shapes.pink.push(1);
    shapes.white.push(f);
  }
  const normalise = (values: number[]) => {
    const total = values.reduce((sum, value) => sum + value, 0);
    return values.map((value) => value / total);
  };
  const b = normalise(shapes.brown);
  const p = normalise(shapes.pink);
  const w = normalise(shapes.white);
  const weight = frequencies.map((_, index) => (brown * b[index]) + (pink * p[index]) + (white * w[index]));
  const maxGain = 10 ** (NOISE_TONE_MAX_GAIN_DB / 20);
  const table = new Float32Array(NOISE_TONE_TABLE_POINTS);
  for (let point = 0; point < NOISE_TONE_TABLE_POINTS; point += 1) {
    const cutoff = NOISE_TONE_TABLE_MIN_HZ * ((NOISE_TONE_TABLE_MAX_HZ / NOISE_TONE_TABLE_MIN_HZ) ** (point / (NOISE_TONE_TABLE_POINTS - 1)));
    let kept = 0;
    let total = 0;
    for (let index = 0; index < frequencies.length; index += 1) {
      kept += weight[index] * noiseFilterPower(frequencies[index] / cutoff, focus);
      total += weight[index];
    }
    table[point] = Math.min(maxGain, 1 / Math.sqrt(Math.max(1e-12, kept / total)));
  }
  return table;
}

// ---------------------------------------------------------------------------
// Chimes.

/** The fundamental of each tube, lowest first, on the layer's scale (soundscapeChimeScales.ts). */
export function chimeTubeFrequencies(pitchHz: number, tubes: number, scale = 0): number[] {
  return chimeScaleCents(scale, tubes).map((value) => pitchHz * (2 ** (value / 1200)));
}

// ---------------------------------------------------------------------------
// The configure message.

/** One channel as the generator receives it. */
export type SoundscapeWorkletChannel = SoundscapeChannelSettings & {
  /** The fader and the kind's level, as one gain. */
  gain: number;
  /** The distance resolved; every kind but thunder and chimes, which take `spaceTable`. */
  space?: SoundscapeSpace;
  cycle?: Float32Array;
  colourWeights?: [number, number, number];
  q?: number;
  toneTable?: Float32Array;
  toneTableRangeHz?: readonly [number, number];
  sweepOctaves?: number;
  dropsRange?: readonly [number, number];
  spaceTable?: readonly SoundscapeSpace[];
  lengthRangeSec?: readonly [number, number];
  jitter?: number;
  /** The kind's level alone, for thunder, which applies each peal's own fader. */
  kindGain?: number;
  tubeHz?: number[];
  strikeRange?: readonly [number, number];
};

export interface SoundscapeWorkletConfiguration {
  channels: SoundscapeWorkletChannel[];
  weather: SoundscapeSettings['weather'];
  /**
   * The soundscape's own volume as a gain (volumeGain). Carried with
   * the channels so the generator changes both in the same block.
   */
  level: number;
}

/** The `configure` message's payload. */
export function toGeneratorConfiguration(settings: SoundscapeSettings): SoundscapeWorkletConfiguration {
  return {
    weather: { ...settings.weather },
    level: volumeGain(settings.volume),
    channels: settings.channels.map((channel) => toGeneratorChannel(channel, settings.space.foliage)),
  };
}

/**
 * The tables a channel's configuration carries are pure functions of one or
 * two of its settings, and a configuration is built far more often than any
 * of those settings changes: on every step of any slider (the soundscape's
 * volume included), and for every soundscape in the phone's media-control
 * list. The tone table alone is 12,800 filter evaluations. So each table is
 * kept per input and handed out shared; nothing writes to one, and what
 * leaves this thread (a worklet message, the phone's JSON) is a copy.
 */
const TABLE_CACHE_SIZE = 64;

function cachedTable<T>(cache: Map<string, T>, key: string, build: () => T): T {
  const hit = cache.get(key);
  if (hit !== undefined) {
    // Most recently used last, so the oldest is the one let go.
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const table = build();
  cache.set(key, table);
  if (cache.size > TABLE_CACHE_SIZE) cache.delete(cache.keys().next().value!);
  return table;
}

const toneTables = new Map<string, Float32Array>();
const noiseCycles = new Map<string, Float32Array>();
const spaceTables = new Map<string, readonly SoundscapeSpace[]>();

/** A channel as the generator takes it; `foliage` is the space's (see resolveSoundscapeSpace). */
export function toGeneratorChannel(channel: SoundscapeChannelSettings, foliage: number): SoundscapeWorkletChannel {
  const gain = volumeGain(channel.volume) * SOUNDSCAPE_KIND_GAIN[channel.kind];
  switch (channel.kind) {
    case 'noise':
      return {
        ...channel,
        gain,
        space: resolveSoundscapeSpace(channel.distance, foliage),
        cycle: cachedTable(noiseCycles, `${channel.curve}|${channel.skew}`, () => buildNoiseCycle(channel.curve, channel.skew)),
        colourWeights: noiseColourWeights(channel.colour),
        q: noiseFocusQ(channel.focus),
        toneTable: cachedTable(toneTables, `${channel.colour}|${channel.focus}`, () => buildNoiseToneTable(channel.colour, channel.focus)),
        toneTableRangeHz: TONE_TABLE_RANGE_HZ,
        sweepOctaves: channel.sweep * SOUNDSCAPE_NOISE_SWEEP_OCTAVES,
      };
    case 'rain':
      return { ...channel, gain, space: resolveSoundscapeSpace(channel.distance, foliage), dropsRange: RAIN_DROPS_RANGE };
    case 'thunder':
      return { ...channel, gain, kindGain: SOUNDSCAPE_KIND_GAIN.thunder, spaceTable: distanceSpaceTable(foliage), lengthRangeSec: THUNDER_LENGTH_RANGE_SEC, jitter: SOUNDSCAPE_THUNDER_JITTER };
    case 'chimes':
      return {
        ...channel,
        gain,
        spaceTable: distanceSpaceTable(foliage),
        tubeHz: chimeTubeFrequencies(channel.pitchHz, channel.tubes, channel.scale),
        strikeRange: CHIME_STRIKE_RANGE,
      };
    default:
      return { ...channel, gain, space: resolveSoundscapeSpace(channel.distance, foliage) };
  }
}

const TONE_TABLE_RANGE_HZ = [NOISE_TONE_TABLE_MIN_HZ, NOISE_TONE_TABLE_MAX_HZ] as const;
const RAIN_DROPS_RANGE = [SOUNDSCAPE_RAIN_DROPS_MIN_PER_SEC, SOUNDSCAPE_RAIN_DROPS_MAX_PER_SEC] as const;
const CHIME_STRIKE_RANGE = [SOUNDSCAPE_CHIME_RATE_MIN_PER_SEC, SOUNDSCAPE_CHIME_RATE_MAX_PER_SEC] as const;

/** Steps in a distance table: finer than the slider moves. */
const SPACE_TABLE_STEPS = 100;
/**
 * The whole distance rule as a table, for the space's foliage, for the kinds
 * that place their sounds at more than one distance: thunder draws a distance
 * per peal, and each chime tube keeps its own (its layer's width).
 */
function distanceSpaceTable(foliage: number): readonly SoundscapeSpace[] {
  return cachedTable(spaceTables, String(foliage), () => Array.from({ length: SPACE_TABLE_STEPS + 1 }, (_, index) => resolveSoundscapeSpace(index / SPACE_TABLE_STEPS, foliage)));
}
const THUNDER_LENGTH_RANGE_SEC = [SOUNDSCAPE_THUNDER_LENGTH_MIN_SEC, SOUNDSCAPE_THUNDER_LENGTH_MAX_SEC] as const;
