import { volumeGain } from '@thockdown/audio/volumeLaw';
import { describe, expect, it } from 'vitest';
import {
  SOUNDSCAPE_RAIN_DRIPS_MAX_PER_SEC,
  SOUNDSCAPE_RAIN_SURFACE_ANCHORS,
  rainDropsPerSecond,
  soundscapePartGain,
  type SoundscapeChannelSettings,
} from './soundscape';
import { chimeTubeFrequencies } from './soundscapeDsp';
import { CHIME_SCALES, chimeScaleCents } from './soundscapeChimeScales';
import { SOUNDSCAPE_CHIME_MATERIALS } from './soundscape';
import { buildNoiseLoops, createNoiseSource } from './soundscapeNoiseLoops';
import { hostGenerator } from './soundscapeGeneratorHost';
import { createProcessor, generatorSource, layer, noiseAt, peak, rms, type Rendered } from './soundscape-generator.harness';

// Tests here assert properties no tuning can falsify -- a level that holds,
// a rate that follows its slider, a rendering that does not depend on the
// block size. How any of it SOUNDS is for a listener, not for these.

/** Share of the signal's energy above `hz`, by a one-pole high-pass. */
function highShare(samples: number[], sampleRate: number, hz: number): number {
  const a = Math.exp((-2 * Math.PI * hz) / sampleRate);
  let low = 0;
  let high = 0;
  let total = 0;
  for (const sample of samples) {
    low = (a * low) + ((1 - a) * sample);
    high += (sample - low) ** 2;
    total += sample * sample;
  }
  return total > 0 ? high / total : 0;
}

function correlation(a: number[], b: number[]): number {
  let ab = 0;
  let aa = 0;
  let bb = 0;
  for (let index = 0; index < a.length; index += 1) {
    ab += a[index] * b[index];
    aa += a[index] * a[index];
    bb += b[index] * b[index];
  }
  return ab / Math.sqrt(aa * bb);
}

const everything = (out: Rendered) => [...out.left, ...out.right, ...out.sendLeft, ...out.sendRight];

/** Hold the scene's gust at `gust` (-1..1) instead of letting the weather move it. */
function holdGust(generator: ReturnType<typeof createProcessor>, gust: number) {
  generator.processor.advanceWeather = function advanceWeather(this: { gust: number }) { this.gust = gust; };
}

const KINDS = ['noise', 'rain', 'thunder', 'water', 'fire', 'chimes'] as const;
/** A layer of each kind that sounds within a couple of seconds (chimes at their busiest, or their first strike may be many seconds off). */
const busy = (kind: (typeof KINDS)[number]) => (
  kind === 'thunder' ? layer('thunder', { share: 1, randomness: 0 }) : kind === 'chimes' ? layer('chimes', { activity: 1 }) : layer(kind)
);

describe('the soundscape worklet', () => {
  it('uses the same fader law as the settings', () => {
    const { constants } = createProcessor([]);
    for (const position of [0, 0.01, 0.25, 0.5, 0.75, 1]) {
      expect(constants.faderGain(position)).toBeCloseTo(volumeGain(position), 12);
    }
  });

  it('renders every kind finite and bounded, and silent at fader 0', () => {
    for (const kind of KINDS) {
      const out = createProcessor([busy(kind)], { sampleRate: 8000 }).render(14);
      expect(everything(out).every(Number.isFinite)).toBe(true);
      expect(peak(out.left)).toBeGreaterThan(1e-3);
      expect(peak(out.left)).toBeLessThan(8);
      const silent = createProcessor([{ ...busy(kind), volume: 0 } as SoundscapeChannelSettings], { sampleRate: 8000 }).render(2);
      expect(everything(silent).every((value) => value === 0)).toBe(true);
    }
  });

  it('stays finite and bounded at every control extreme', () => {
    const extremes: SoundscapeChannelSettings[] = [
      layer('noise', { colour: 0, brightnessHz: 80, focus: 1, depth: 1, periodSec: 0.5, curve: 1, skew: 0.1, sweep: 1, variation: 1, sway: 1, width: 0, distance: 1, weather: 1 }, 1),
      layer('noise', { colour: 1, brightnessHz: 18000, focus: 1, depth: 1, periodSec: 0.5, curve: 0, skew: 0.9, sweep: -1, variation: 1, sway: 1, width: 1, weather: 1 }, 2),
      layer('rain', { intensity: 1, surface: 0.25, dropLevel: 1, dropTone: 1, washDensity: 1, washLevel: 1, washTone: 1, drips: 1, dripLevel: 1, dripTone: 0, wetness: 1, splashLevel: 1, splashTone: 1, resonance: 1, pan: -1, width: 0, weather: 1 }, 1),
      layer('rain', { intensity: 1, surface: 0.75, dropTone: 0, washDensity: 0, washLevel: 0, washTone: 0, drips: 1, dripTone: 1, wetness: 1, splashTone: 0, resonance: 0, pan: 1, weather: 1 }, 2),
      layer('water', { bubbles: 1, size: 1, turbulence: 1, pan: 1, sizeSpread: 1, rise: 1, ring: 1, rush: 0, rushLevel: 1, rushTone: 1, bubbleLevel: 1, width: 0 }, 1),
      layer('water', { bubbles: 1, size: 0, turbulence: 1, pan: -1, sizeSpread: 0, rise: 0, ring: 0, rush: 1, rushLevel: 1, rushTone: 0, bubbleLevel: 1 }, 2),
      layer('fire', { size: 1, crackle: 1, pops: 1, weather: 1 }, 1),
      layer('chimes', { pitchHz: 1500, tubes: 8, ringSec: 15, activity: 1, hardness: 1, weather: 1 }, 1),
      layer('chimes', { pitchHz: 150, tubes: 3, ringSec: 1, activity: 1, hardness: 0 }, 2),
    ];
    const generator = createProcessor(extremes, { sampleRate: 16000, weather: { gustiness: 1, paceSec: 2 } });
    const out = generator.render(12);
    expect(everything(out).every(Number.isFinite)).toBe(true);
    // Every part at +16 dB is loud by design; this bound is for blow-ups.
    expect(peak(out.left)).toBeLessThan(400);
  });

  it('renders the same whatever the block size', () => {
    for (const kind of KINDS) {
      // Thunder's first peal comes 4-12 s in.
      const render = (blockSize: number) => createProcessor([busy(kind)], { sampleRate: 6000, blockSize, weather: { gustiness: 0, paceSec: 2 } }).render(kind === 'thunder' ? 14 : 6);
      const large = render(128);
      const small = render(32);
      // Equal but for the order sums are taken in: voices that retire at a
      // block's end are dropped from a list in a different order, which
      // moves the last bit of a float and nothing a listener could hear.
      const worst = (a: number[], b: number[]) => a.reduce((max, value, index) => Math.max(max, Math.abs(value - b[index])), 0);
      expect(worst(small.left, large.left)).toBeLessThan(1e-6);
      expect(worst(small.sendRight, large.sendRight)).toBeLessThan(1e-6);
      expect(peak(large.left)).toBeGreaterThan(1e-3);
    }
  });

  it('plays each layer at its own level: another layer does not change it', () => {
    const rain = layer('rain');
    const alone = createProcessor([rain], { sampleRate: 8000 }).render(3);
    // A second layer, silent: if levels were shared out across the enabled
    // layers, the rain would come out quieter beside it.
    const beside = createProcessor([rain, layer('noise', { volume: 0 })], { sampleRate: 8000 }).render(3);
    expect(beside.left).toEqual(alone.left);
  });

  it('omits disabled layers and plays only the soloed one', () => {
    const noise = layer('noise');
    const fire = layer('fire');
    const noiseAlone = createProcessor([noise], { sampleRate: 8000 }).render(2);
    const withDisabled = createProcessor([noise, { ...fire, enabled: false }], { sampleRate: 8000 }).render(2);
    expect(withDisabled.left).toEqual(noiseAlone.left);
    // The fire soloed sounds exactly as the fire with the noise silenced:
    // the noise still runs, but none of it is heard.
    const soloed = createProcessor([noise, { ...fire, solo: true }], { sampleRate: 8000 }).render(2);
    const fireOnly = createProcessor([{ ...noise, volume: 0 }, fire], { sampleRate: 8000 }).render(2);
    expect(soloed.left).toEqual(fireOnly.left);
    expect(peak(soloed.left)).toBeGreaterThan(0);
  });

  it('moves every kind into the space and darkens it with distance, by one rule', () => {
    for (const kind of ['noise', 'rain', 'water', 'fire', 'chimes'] as const) {
      // Chimes at width 0, every tube at the layer's distance (a wider layer spreads its tubes over near and far).
      const at = (distance: number) => createProcessor([{ ...busy(kind), distance, ...(kind === 'chimes' ? { width: 0 } : {}) } as SoundscapeChannelSettings], { sampleRate: 16000 }).render(8);
      const near = at(0);
      const far = at(1);
      const sendShare = (out: Rendered) => rms(out.sendLeft) / rms(out.left);
      expect(sendShare(far)).toBeGreaterThan(4 * sendShare(near));
      expect(rms(far.left)).toBeLessThan(rms(near.left));
      expect(highShare(far.left, 16000, 3000)).toBeLessThan(highShare(near.left, 16000, 3000));
    }
  });
});

describe('the weather', () => {
  it('leaves a layer that does not follow it exactly as it was', () => {
    const noise = layer('noise', { weather: 0 });
    const calm = createProcessor([noise], { sampleRate: 8000, weather: { gustiness: 0, paceSec: 4 } }).render(6);
    const squall = createProcessor([noise], { sampleRate: 8000, weather: { gustiness: 1, paceSec: 2 } }).render(6);
    expect(squall.left).toEqual(calm.left);
  });

  it('moves between gusts and lulls at about its pace, and only as far as the gustiness', () => {
    const generator = createProcessor([], { sampleRate: 4000, weather: { gustiness: 0.5, paceSec: 4 } });
    const gusts: number[] = [];
    for (let block = 0; block < 4000; block += 1) {
      generator.render(128 / 4000);
      gusts.push(generator.processor.gust);
    }
    expect(Math.max(...gusts.map(Math.abs))).toBeLessThanOrEqual(0.5);
    expect(Math.max(...gusts) - Math.min(...gusts)).toBeGreaterThan(0.3);
  });

  it('makes a noise layer louder and brighter in a gust and quieter and darker in a lull', () => {
    const noise = layer('noise', { weather: 1, brightnessHz: 1500, depth: 0 });
    const at = (gust: number) => {
      const generator = createProcessor([noise], { sampleRate: 16000 });
      holdGust(generator, gust);
      return generator.render(3).left;
    };
    const gust = at(1);
    const lull = at(-1);
    expect(rms(gust)).toBeGreaterThan(1.5 * rms(lull));
    expect(highShare(gust, 16000, 2000)).toBeGreaterThan(highShare(lull, 16000, 2000));
  });

  it('makes rain heavier, chimes busier and thunder sooner in a gust', () => {
    const rainAt = (gust: number) => {
      const generator = createProcessor([layer('rain', { intensity: 0.5, weather: 1 })], { sampleRate: 8000 });
      holdGust(generator, gust);
      generator.render(0.1);
      return generator.processor.channels[0].dropsPerSecond as number;
    };
    expect(rainAt(1)).toBeCloseTo(rainDropsPerSecond(0.8), 6);
    expect(rainAt(-1)).toBeCloseTo(rainDropsPerSecond(0.2), 6);

    const strikeRate = (gust: number) => {
      const generator = createProcessor([layer('chimes', { activity: 0.4, weather: 1 })], { sampleRate: 4000 });
      holdGust(generator, gust);
      generator.render(0.05);
      return generator.processor.chimeStrikeRate(generator.processor.channels[0]);
    };
    expect(strikeRate(1) / strikeRate(0)).toBeCloseTo(4, 6);
    expect(strikeRate(0) / strikeRate(-1)).toBeCloseTo(4, 6);

    const peals = (gust: number) => {
      const generator = createProcessor([layer('thunder', { share: 0.3, lengthSec: 4, randomness: 0, weather: 1 })], { sampleRate: 1000 });
      holdGust(generator, gust);
      let count = 0;
      const start = generator.processor.startPeal.bind(generator.processor);
      generator.processor.startPeal = (...args: unknown[]) => { count += 1; start(...args); };
      generator.render(300);
      return count;
    };
    expect(peals(1)).toBeGreaterThan(1.8 * peals(0));
  });
});

describe('noise layers', () => {
  const rate = 16000;
  const steady = (overrides: Partial<Extract<SoundscapeChannelSettings, { kind: 'noise' }>>) => layer('noise', { depth: 0, variation: 0, ...overrides });

  it('darkens from white through pink to brown', () => {
    const share = (colour: number) => highShare(createProcessor([steady({ colour })], { sampleRate: rate }).render(3).left, rate, 1000);
    expect(share(1)).toBeGreaterThan(share(0.5));
    expect(share(0.5)).toBeGreaterThan(share(0));
  });

  it('holds its loudness across colour, and across the filter at any focus', () => {
    const level = (overrides: Parameters<typeof steady>[0]) => rms(createProcessor([steady(overrides)], { sampleRate: rate }).render(4).left);
    const reference = level({ colour: 0.5 });
    for (const colour of [0, 0.25, 0.75, 1]) {
      expect(20 * Math.log10(level({ colour }) / reference)).toBeLessThan(3);
      expect(20 * Math.log10(level({ colour }) / reference)).toBeGreaterThan(-3);
    }
    for (const focus of [0, 0.5, 1]) {
      for (const brightnessHz of [200, 1000, 5000]) {
        const db = 20 * Math.log10(level({ colour: 0.5, focus, brightnessHz }) / reference);
        expect(Math.abs(db)).toBeLessThan(4);
      }
    }
  });

  it('focuses into a band around its brightness', () => {
    // Energy within a narrow band at the brightness (a two-pole band-pass,
    // Q 4), as a share of all of it.
    const inBand = (samples: number[], hz: number) => {
      const g = Math.tan((Math.PI * hz) / rate);
      const k = 1 / 4;
      const a1 = 1 / (1 + (g * (g + k)));
      let s1 = 0;
      let s2 = 0;
      const band = samples.map((input) => {
        const v3 = input - s2;
        const v1 = (a1 * s1) + (g * a1 * v3);
        const v2 = s2 + (g * a1 * s1) + (g * g * a1 * v3);
        s1 = (2 * v1) - s1;
        s2 = (2 * v2) - s2;
        return v1 * k;
      });
      return (rms(band) / rms(samples)) ** 2;
    };
    const share = (focus: number) => inBand(createProcessor([steady({ colour: 1, brightnessHz: 1500, focus })], { sampleRate: rate }).render(4).left, 1500);
    expect(share(1)).toBeGreaterThan(3 * share(0));
  });

  it('repeats its level exactly once per period with no variation', () => {
    const period = 2;
    const generator = createProcessor([layer('noise', { depth: 1, periodSec: period, variation: 0 })], { sampleRate: 4000 });
    const levels: number[] = [];
    for (let step = 0; step < 4000 * period * 2; step += 32) {
      generator.render(32 / 4000);
      levels.push(generator.processor.channels[0].level);
    }
    const perPeriod = (4000 * period) / 32;
    for (let index = 0; index < perPeriod; index += 7) {
      expect(levels[index + perPeriod]).toBeCloseTo(levels[index], 3);
    }
  });

  it('opens its filter as the swell rises when it sweeps, and closes it when it sweeps the other way', () => {
    // Brightness at the swell's peak against its trough.
    const peakOverTrough = (sweep: number) => {
      const generator = createProcessor([layer('noise', { colour: 1, brightnessHz: 1200, depth: 0.9, periodSec: 4, curve: 0.5, skew: 0.5, sweep, variation: 0 })], { sampleRate: rate });
      const out = generator.render(8).left;
      const phases: number[] = [];
      const window = rate / 10;
      const shares: Array<{ level: number; share: number }> = [];
      for (let at = 0; at + window <= out.length; at += window) {
        const slice = out.slice(at, at + window);
        shares.push({ level: rms(slice), share: highShare(slice, rate, 2400) });
        phases.push(at);
      }
      shares.sort((a, b) => a.level - b.level);
      const quiet = shares.slice(0, 10).reduce((sum, item) => sum + item.share, 0);
      const loud = shares.slice(-10).reduce((sum, item) => sum + item.share, 0);
      return loud / quiet;
    };
    expect(peakOverTrough(1)).toBeGreaterThan(1.5);
    expect(peakOverTrough(-1)).toBeLessThan(0.7);
  });

  // The swell must follow its curve smoothly whatever else rides on it. The
  // level is traced per control segment and its corners measured: the
  // largest change of slope between neighbouring segments, relative to the
  // typical slope. The filter's loudness compensation (with sweep) and the
  // weather (a new gust target) each once put corners several times the
  // cycle's own into it, heard as the swell moving in sections.
  it('follows its curve without corners, with the filter sweeping and the weather gusting', () => {
    const worstCorner = (overrides: Partial<Extract<SoundscapeChannelSettings, { kind: 'noise' }>>, gustiness = 0) => {
      const generator = createProcessor([layer('noise', { depth: 0.6, periodSec: 12, variation: 0, ...overrides })], { sampleRate: 8000, weather: { gustiness, paceSec: 12 } });
      const levels: number[] = [];
      for (let segment = 0; segment < (8000 * 60) / 32; segment += 1) {
        generator.render(32 / 8000);
        levels.push(generator.processor.channels[0].level);
      }
      const slopes = levels.slice(1).map((value, index) => value - levels[index]);
      const typical = slopes.reduce((sum, value) => sum + Math.abs(value), 0) / slopes.length;
      return Math.max(...slopes.slice(1).map((value, index) => Math.abs(value - slopes[index]) / typical));
    };
    const plain = worstCorner({});
    expect(worstCorner({ sweep: 1, brightnessHz: 1200 })).toBeLessThan(2 * plain);
    expect(worstCorner({ sweep: -1, brightnessHz: 3000, focus: 0.6 })).toBeLessThan(2 * plain);
    expect(worstCorner({ weather: 1 }, 0.4)).toBeLessThan(2 * plain);
  });

  // A level that glides toward a target drawn afresh every so often must ease
  // into each new target, not set off toward it at full speed: one glide
  // alone turns the moment of every new target into a corner, heard as the
  // swell lurching in sections a few hundred milliseconds apart. Measured as
  // the jump in SLOPE across the moment a target is drawn -- the level is
  // usually still moving toward the old one, so steepness alone says nothing
  // -- against the steepest the level gets before the next target: near 0
  // when eased, large when the new target is set off toward at full speed.
  const worstOnset = (trace: Array<{ value: number; target: number }>) => {
    let worst = 0
    for (let index = 2; index < trace.length - 1; index += 1) {
      if (trace[index].target === trace[index - 1].target) continue
      let end = index + 1
      while (end < trace.length && trace[end].target === trace[index].target) end += 1
      if (end - index < 8) continue
      const slopeBefore = trace[index - 1].value - trace[index - 2].value
      const slopeAfter = trace[index].value - trace[index - 1].value
      const steepest = Math.max(...trace.slice(index, end).map((point, offset) => Math.abs(point.value - trace[index - 1 + offset].value)))
      if (steepest > 1e-9) worst = Math.max(worst, Math.abs(slopeAfter - slopeBefore) / steepest)
    }
    return worst
  }

  it('eases a thunder roll into each new surge, unless the character asks for lurches', () => {
    const generator = createProcessor([layer('thunder')], { sampleRate: 8000 })
    const trace = (harshness: number) => {
      const roll = generator.processor.makeThunderRoll(harshness)
      const points: Array<{ value: number; target: number }> = []
      for (let sample = 0; sample < 8000 * 20; sample += 1) {
        const value = generator.processor.stepThunderRoll(roll)
        points.push({ value, target: roll.target })
      }
      return points
    }
    expect(worstOnset(trace(0))).toBeLessThan(0.1)
    // The harsh end keeps its lurch: that is what the character is for.
    expect(worstOnset(trace(1))).toBeGreaterThan(0.9)
  })

  it('eases the rain wash into each new swell', () => {
    const generator = createProcessor([layer('rain', { washLevel: 1, washDensity: 1 })], { sampleRate: 8000 })
    const bed = generator.processor.channels[0].bed
    const points: Array<{ value: number; target: number }> = []
    for (let step = 0; step < (8000 * 30) / 32; step += 1) {
      generator.render(32 / 8000)
      points.push({ value: bed.swell, target: bed.swellTarget })
    }
    expect(worstOnset(points)).toBeLessThan(0.1)
  })

  it('varies each cycle\'s length around its period, keeping the tempo', () => {
    const generator = createProcessor([layer('noise', { variation: 1 })], { sampleRate: 4000 });
    const channel = generator.processor.channels[0];
    const factors = Array.from({ length: 3000 }, () => {
      generator.processor.startCycle(channel);
      return Math.log2(channel.periodFactor);
    });
    expect(Math.max(...factors)).toBeLessThanOrEqual(1);
    expect(Math.min(...factors)).toBeGreaterThanOrEqual(-1);
    expect(factors.reduce((sum, value) => sum + value, 0) / factors.length).toBeCloseTo(0, 1);
  });

  it('sways to the other side of centre on every cycle, within its reach, and nowhere at 0', () => {
    const generator = createProcessor([layer('noise', { sway: 1 })], { sampleRate: 4000 });
    const channel = generator.processor.channels[0];
    let last = 0;
    for (let index = 0; index < 50; index += 1) {
      generator.processor.startCycle(channel);
      expect(Math.abs(channel.panTo)).toBeLessThanOrEqual(0.8);
      if (last !== 0) expect(Math.sign(channel.panTo)).toBe(-Math.sign(last));
      last = channel.panTo;
    }
    const still = createProcessor([layer('noise', { sway: 0, variation: 1 })], { sampleRate: 4000 });
    const stillChannel = still.processor.channels[0];
    still.processor.startCycle(stillChannel);
    expect(stillChannel.panTo).toBe(0);
  });

  it('narrows from two unrelated sides to one point without changing its level', () => {
    const at = (width: number) => createProcessor([steady({ width })], { sampleRate: rate }).render(3);
    const wide = at(1);
    const point = at(0);
    expect(Math.abs(correlation(wide.left, wide.right))).toBeLessThan(0.1);
    expect(correlation(point.left, point.right)).toBeGreaterThan(0.99);
    expect(rms(point.left) / rms(wide.left)).toBeGreaterThan(0.9);
    expect(rms(point.left) / rms(wide.left)).toBeLessThan(1.1);
  });
});

describe('noise loops', () => {
  const types = ['white', 'pink', 'brown'] as const;
  const loops = buildNoiseLoops(48000);
  const randomFrom = (start: number) => {
    let seed = start;
    return () => {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
  };

  it('cross from their end back to their start like any other step', () => {
    for (const type of types) {
      const loop = loops[type];
      const steps = Array.from({ length: loop.length - 1 }, (_, index) => Math.abs(loop[index + 1] - loop[index])).sort((a, b) => a - b);
      expect(Math.abs(loop[0] - loop[loop.length - 1])).toBeLessThanOrEqual(steps[Math.floor(steps.length * 0.999)]);
    }
  });

  it('are Paul Kellet\'s pink filter exactly at the rate it was fitted for', () => {
    const next = createNoiseSource('pink', randomFrom(5), 44100);
    const random = randomFrom(5);
    const b = [0, 0, 0, 0, 0, 0, 0];
    for (let index = 0; index < 20000; index += 1) {
      const white = (random() * 2) - 1;
      b[0] = (0.99886 * b[0]) + (white * 0.0555179);
      b[1] = (0.99332 * b[1]) + (white * 0.0750759);
      b[2] = (0.969 * b[2]) + (white * 0.153852);
      b[3] = (0.8665 * b[3]) + (white * 0.3104856);
      b[4] = (0.55 * b[4]) + (white * 0.5329522);
      b[5] = (-0.7616 * b[5]) - (white * 0.016898);
      const expected = (b[0] + b[1] + b[2] + b[3] + b[4] + b[5] + b[6] + (white * 0.5362)) * 0.11;
      b[6] = white * 0.115926;
      expect(next()).toBeCloseTo(expected, 9);
    }
  });

  it('are brought to one audible level, so colour can move between them', () => {
    const { loops: rateLoops, gains } = noiseAt(16000);
    for (const type of types) {
      const loop = rateLoops[type];
      const pole = Math.exp((-2 * Math.PI * 20) / 16000);
      let low = 0;
      let power = 0;
      for (const sample of loop) {
        low = (pole * low) + ((1 - pole) * sample);
        power += (sample - low) ** 2;
      }
      expect(Math.sqrt(power / loop.length) * gains[type]).toBeCloseTo(0.25, 6);
    }
  });
});

describe('rain', () => {
  it('has a synthesis profile for every surface the settings can name', () => {
    const { constants } = createProcessor([]);
    expect(constants.RAIN_SURFACE_ANCHORS.map(({ name, at }: { name: string; at: number }) => ({ name, at })))
      .toEqual(SOUNDSCAPE_RAIN_SURFACE_ANCHORS.map(({ name, at }) => ({ name, at })));
    expect(constants.RAIN_DRIPS_MAX_PER_SEC).toBe(SOUNDSCAPE_RAIN_DRIPS_MAX_PER_SEC);
    // Every anchor carries every field the blend reads.
    const keys = (value: object): string[] => Object.entries(value).flatMap(([key, inner]) => (
      inner && typeof inner === 'object' && !Array.isArray(inner) ? keys(inner).map((sub) => `${key}.${sub}`) : [key]
    )).sort();
    const first = keys(constants.RAIN_SURFACE_ANCHORS[0]);
    for (const anchor of constants.RAIN_SURFACE_ANCHORS) expect(keys(anchor)).toEqual(first);
  });

  it('falls at the rate its intensity sets, and washes louder as it gets heavier', () => {
    const births = (intensity: number) => {
      const generator = createProcessor([layer('rain', { intensity, drips: 0 })], { sampleRate: 4000 });
      let count = 0;
      const add = generator.processor.addVoice.bind(generator.processor);
      generator.processor.addVoice = (...args: unknown[]) => { count += 1; add(...args); };
      generator.render(40);
      return count / 40;
    };
    for (const intensity of [0.2, 0.6]) {
      expect(births(intensity) / rainDropsPerSecond(intensity)).toBeGreaterThan(0.8);
      expect(births(intensity) / rainDropsPerSecond(intensity)).toBeLessThan(1.2);
    }
  });

  describe('its parts', () => {
    /** The wash alone: drops and drips silenced. */
    const wash = (overrides: Partial<Extract<SoundscapeChannelSettings, { kind: 'rain' }>>) => (
      createProcessor([layer('rain', { dropLevel: 0, drips: 0, distance: 0, ...overrides })], { sampleRate: 16000 }).render(6).left
    );

    it('uses the same level law as the settings', () => {
      const { constants } = createProcessor([]);
      for (const position of [0, 0.01, 0.5, 0.75, 1]) expect(constants.partGain(position)).toBeCloseTo(soundscapePartGain(position), 12);
    });

    it('plays the wash at its level, and none of it at zero, the drops going on alone', () => {
      expect(rms(wash({ washLevel: 1 })) / rms(wash({ washLevel: 0.75 }))).toBeCloseTo(10 ** (16 / 20), 1);
      const dropsOnly = createProcessor([layer('rain', { washLevel: 0, drips: 0 })], { sampleRate: 8000 });
      const bed = dropsOnly.processor.renderBedFrom.bind(dropsOnly.processor);
      let bedRan = false;
      dropsOnly.processor.renderBedFrom = (...args: unknown[]) => { bedRan = true; return bed(...args); };
      expect(peak(dropsOnly.render(3).left)).toBeGreaterThan(0);
      expect(bedRan).toBe(false);
    });

    it('moves the wash with its tone, and makes it smoother rather than louder with density', () => {
      expect(highShare(wash({ washTone: 1 }), 16000, 3000)).toBeGreaterThan(2 * highShare(wash({ washTone: 0 }), 16000, 3000));
      const sparse = wash({ washDensity: 0 });
      const dense = wash({ washDensity: 1 });
      expect(Math.abs(20 * Math.log10(rms(dense) / rms(sparse)))).toBeLessThan(3);
      // Smoother: the level moves less from one 5 ms window to the next.
      const roughness = (samples: number[]) => {
        const levels: number[] = [];
        for (let at = 0; at + 80 <= samples.length; at += 80) levels.push(rms(samples.slice(at, at + 80)));
        const mean = levels.reduce((sum, value) => sum + value, 0) / levels.length;
        return Math.sqrt(levels.reduce((sum, value) => sum + ((value - mean) ** 2), 0) / levels.length) / mean;
      };
      expect(roughness(dense)).toBeLessThan(0.8 * roughness(sparse));
    });

    it('plays drops and drips at their own levels, applied as they play, never recorded', () => {
      const levels = (overrides: Partial<Extract<SoundscapeChannelSettings, { kind: 'rain' }>>) => {
        const generator = createProcessor([layer('rain', { intensity: 0.8, drips: 1, pan: 0, width: 0, ...overrides })], { sampleRate: 8000 });
        generator.render(3);
        const voices = generator.processor.channels[0].activeVoices as Array<{ gainLeft: number; live: { gain: number } | null; entry: unknown }>;
        return voices.map((voice) => voice.gainLeft);
      };
      const authored = levels({});
      const louder = levels({ dropLevel: 1, dripLevel: 1 });
      expect(Math.max(...louder) / Math.max(...authored)).toBeCloseTo(10 ** (16 / 20), 6);
      // A level change keeps the bank; a tone change empties it.
      const base = layer('rain', { intensity: 0.9 });
      const generator = createProcessor([base], { sampleRate: 8000 });
      generator.render(4);
      generator.configure([{ ...base, dropLevel: 0.2, dripLevel: 1, washLevel: 0.3 }]);
      expect(generator.processor.channels[0].dropBank.length).toBe(32);
      generator.configure([{ ...base, dropTone: 0.8 }]);
      expect(generator.processor.channels[0].dropBank.length).toBe(0);
    });

    it('pitches drops, drips and splashes with their tones', () => {
      const { processor, constants } = createProcessor([], { sampleRate: 48000, seed: 9 });
      const bodyHz = (isDrip: boolean, tone: number) => {
        const voice = processor.makeSurfaceVoice(constants.surfaceProfile(1), isDrip, { wetness: 0, resonance: 0.5, dropTone: tone, dripTone: tone });
        return voice.bodyModes.reduce((sum: number, mode: { frequency: number }) => sum + Math.log(mode.frequency), 0) / voice.bodyModes.length;
      };
      const mean = (make: () => number) => Array.from({ length: 200 }, make).reduce((sum, value) => sum + value, 0) / 200;
      for (const isDrip of [false, true]) {
        const octaves = (mean(() => bodyHz(isDrip, 1)) - mean(() => bodyHz(isDrip, 0))) / Math.LN2;
        expect(octaves).toBeGreaterThan(1.7);
        expect(octaves).toBeLessThan(2.3);
      }
      // Over the drops that land in water (the others carry no bubble).
      const bubbleHz = (splashTone: number) => {
        const pitches: number[] = [];
        while (pitches.length < 200) {
          const voice = processor.makeSurfaceVoice(constants.surfaceProfile(0.5), false, { wetness: 1, resonance: 0.5, splashTone });
          if (voice.bubble) pitches.push(Math.log(voice.bubble.frequency));
        }
        return pitches.reduce((sum, value) => sum + value, 0) / pitches.length;
      };
      const octaves = (bubbleHz(1) - bubbleHz(0)) / Math.LN2;
      expect(octaves).toBeGreaterThan(1.7);
      expect(octaves).toBeLessThan(2.3);
    });

    it('narrows to a point at its pan at no width', () => {
      const point = createProcessor([layer('rain', { pan: -1, width: 0, distance: 0 })], { sampleRate: 8000 }).render(4);
      expect(peak(point.right)).toBeLessThan(1e-6);
      const centred = createProcessor([layer('rain', { pan: 0, width: 0, distance: 0 })], { sampleRate: 8000 }).render(4);
      expect(correlation(centred.left, centred.right)).toBeGreaterThan(0.99);
    });
  });

  describe('wetness and resonance', () => {
    const generator = createProcessor([], { sampleRate: 48000, seed: 523 });
    const { processor, constants } = generator;
    const voices = (surface: number, character: { wetness: number; resonance: number }, count = 400) => (
      Array.from({ length: count }, () => processor.makeSurfaceVoice(constants.surfaceProfile(surface), false, character))
    );
    const decayTime = (mode: { decay: number }) => -1 / (48000 * Math.log(mode.decay));

    it('sends a share of drops into water with wetness, each with a splash, spray and a bubble', () => {
      const dry = voices(0.5, { wetness: 0, resonance: 0.5 });
      const soaked = voices(0.5, { wetness: 1, resonance: 0.5 });
      expect(dry.every((voice: { bubble: unknown }) => voice.bubble === null)).toBe(true);
      const wet = soaked.filter((voice: { bubble: unknown }) => voice.bubble !== null);
      expect(wet.length / soaked.length).toBeGreaterThan(constants.WET_BUBBLE_CHANCE - 0.07);
      expect(wet.length / soaked.length).toBeLessThan(constants.WET_BUBBLE_CHANCE + 0.07);
    });

    it('damps the ring as the surface gets wetter', () => {
      const ring = (wetness: number) => voices(1, { wetness, resonance: 0.5 }, 60)
        .flatMap((voice: { bassModes: Array<{ decay: number }> }) => voice.bassModes)
        .reduce((sum: number, mode: { decay: number }) => sum + decayTime(mode), 0);
      expect(ring(1)).toBeLessThan(ring(0) * 0.6);
    });

    it('rings not at all when dead', () => {
      expect(voices(1, { wetness: 0, resonance: 0 }, 20).every((voice: { bassModes: unknown[]; bodyModes: unknown[]; trebleModes: unknown[] }) => (
        voice.bassModes.length + voice.bodyModes.length + voice.trebleModes.length === 0
      ))).toBe(true);
    });
  });

  describe('drop bank', () => {
    const rainOf = (generator: ReturnType<typeof createProcessor>) => generator.processor.channels[0];

    it('records every drop while filling, then one in four, and holds no more than its size', () => {
      const generator = createProcessor([layer('rain', { intensity: 0.9, drips: 0, washLevel: 0 })], { sampleRate: 8000, seed: 19 });
      generator.render(2);
      expect(rainOf(generator).dropBank.length).toBe(32);
      const counts = { births: 0, fresh: 0 };
      const add = generator.processor.addVoice.bind(generator.processor);
      const make = generator.processor.makeSurfaceVoice.bind(generator.processor);
      generator.processor.addVoice = (...args: unknown[]) => { counts.births += 1; add(...args); };
      generator.processor.makeSurfaceVoice = (...args: unknown[]) => { counts.fresh += 1; return make(...args); };
      generator.render(30);
      expect(counts.fresh / counts.births).toBeGreaterThan(0.2);
      expect(counts.fresh / counts.births).toBeLessThan(0.3);
    });

    it('empties when what a drop is recorded with changes, and not for intensity, placement or the weather', () => {
      const base = layer('rain', { intensity: 0.9 });
      const generator = createProcessor([base], { sampleRate: 8000, weather: { gustiness: 1, paceSec: 2 } });
      generator.render(4);
      expect(rainOf(generator).dropBank.length).toBe(32);
      generator.configure([{ ...base, intensity: 0.4, distance: 0.9, pan: 0.4, washLevel: 0.2, volume: 0.1, weather: 1 }]);
      generator.render(4);
      expect(rainOf(generator).dropBank.length).toBe(32);
      generator.configure([{ ...base, surface: 1 }]);
      expect(rainOf(generator).dropBank.length).toBe(0);
    });
  });

  it('fills the field in the centre and is all on one side at the edge', () => {
    const centre = createProcessor([layer('rain', { pan: 0, distance: 0, drips: 0, intensity: 0.9 })], { sampleRate: 8000 }).render(12);
    expect(rms(centre.left) / rms(centre.right)).toBeGreaterThan(0.75);
    expect(rms(centre.left) / rms(centre.right)).toBeLessThan(1.33);
    expect(correlation(centre.left, centre.right)).toBeLessThan(0.75);
    const edge = createProcessor([layer('rain', { pan: -1, distance: 0 })], { sampleRate: 8000 }).render(6);
    expect(peak(edge.right)).toBeLessThan(1e-6);
  });
});

describe('thunder', () => {
  const steady = (overrides: Partial<Extract<SoundscapeChannelSettings, { kind: 'thunder' }>>) => layer('thunder', { randomness: 0, ...overrides });
  const countPeals = (generator: ReturnType<typeof createProcessor>) => {
    let peals = 0;
    const start = generator.processor.startPeal.bind(generator.processor);
    generator.processor.startPeal = (...args: unknown[]) => { peals += 1; start(...args); };
    return () => peals;
  };

  it('peals within seconds of starting, then is silent for as long as its share says', () => {
    const out = createProcessor([steady({ share: 0.01, lengthSec: 4, distance: 0.8 })], { sampleRate: 8000, seed: 5 }).render(30);
    const first = out.left.findIndex((value) => Math.abs(value) > 1e-4) / 8000;
    expect(first).toBeGreaterThan(3);
    expect(first).toBeLessThan(13);
    expect(out.left.slice(-8000 * 8).every((value) => value === 0)).toBe(true);
  });

  it('spaces peals by the share: as long silent as sounding at the middle, no pause at the top, never at zero', () => {
    const peals = (share: number) => {
      const generator = createProcessor([steady({ share, lengthSec: 4 })], { sampleRate: 1000, seed: 17, weather: { gustiness: 0, paceSec: 10 } });
      const count = countPeals(generator);
      generator.render(100);
      return count();
    };
    expect(peals(0)).toBe(0);
    expect(peals(0.5)).toBeGreaterThanOrEqual(12);
    expect(peals(0.5)).toBeLessThanOrEqual(13);
    expect(peals(1)).toBeGreaterThanOrEqual(23);
    expect(peals(1)).toBeLessThanOrEqual(25);
  });

  it('is brighter near than far', () => {
    const near = createProcessor([steady({ distance: 0, lengthSec: 6, share: 0.01 })], { sampleRate: 8000, seed: 9 }).render(20).left;
    const far = createProcessor([steady({ distance: 1, lengthSec: 6, share: 0.01 })], { sampleRate: 8000, seed: 9 }).render(20).left;
    expect(highShare(near, 8000, 300)).toBeGreaterThan(2 * highShare(far, 8000, 300));
  });

  it('never jumps from silence: the first 10 ms of a near peal stay quiet', () => {
    for (const seed of [1, 2, 3]) {
      const out = createProcessor([steady({ distance: 0, share: 0.01 })], { sampleRate: 8000, seed }).render(20).left;
      const start = out.findIndex((value) => value !== 0);
      expect(peak(out.slice(start, start + 80))).toBeLessThan(peak(out) * 0.5);
    }
  });

  it('holds a peal at its pan when spread is zero', () => {
    const out = createProcessor([steady({ pan: -1, spread: 0, share: 0.01 })], { sampleRate: 8000, seed: 21 }).render(20);
    expect(peak(out.left)).toBeGreaterThan(1e-3);
    expect(peak(out.right)).toBeLessThan(1e-9);
  });
});

describe('water', () => {
  const births = (overrides: Partial<Extract<SoundscapeChannelSettings, { kind: 'water' }>>, seconds = 20) => {
    const generator = createProcessor([layer('water', overrides)], { sampleRate: 8000 });
    const times: number[] = [];
    const make = generator.processor.makeBubble.bind(generator.processor);
    generator.processor.makeBubble = (...args: unknown[]) => { times.push(generator.frame); return make(...args); };
    generator.render(seconds);
    return times;
  };

  it('bubbles faster the more bubbles it is set to', () => {
    expect(births({ bubbles: 1, turbulence: 0 }).length).toBeGreaterThan(5 * births({ bubbles: 0.2, turbulence: 0 }).length);
  });

  it('keeps its average flow at any turbulence, but clumps it into bursts', () => {
    const counts = (turbulence: number) => {
      const times = births({ bubbles: 0.6, turbulence }, 40);
      const windows = new Array(400).fill(0);
      for (const frame of times) windows[Math.min(399, Math.floor(frame / 800))] += 1;
      const mean = windows.reduce((sum, value) => sum + value, 0) / windows.length;
      const variance = windows.reduce((sum, value) => sum + ((value - mean) ** 2), 0) / windows.length;
      return { mean, spread: variance / mean };
    };
    const even = counts(0);
    const tumbling = counts(1);
    expect(tumbling.mean / even.mean).toBeGreaterThan(0.7);
    expect(tumbling.mean / even.mean).toBeLessThan(1.4);
    expect(tumbling.spread).toBeGreaterThan(3 * even.spread);
  });

  it('sounds lower with larger bubbles', () => {
    const share = (size: number) => highShare(createProcessor([layer('water', { size, bubbles: 0.7, rushLevel: 0 })], { sampleRate: 16000 }).render(6).left, 16000, 2500);
    expect(share(1)).toBeLessThan(share(0));
  });

  it('spreads its bubble sizes by the spread: one size at none, the authored bounds at the middle, their square at full', () => {
    const { waterRadiusBounds } = createProcessor([], { sampleRate: 8000 }).constants;
    for (const size of [0, 0.4, 1]) {
      const [low0, high0] = waterRadiusBounds(size, 0);
      const [low5, high5] = waterRadiusBounds(size, 0.5);
      const [low1, high1] = waterRadiusBounds(size, 1);
      expect(high0 / low0).toBeCloseTo(1, 9);
      expect(high1 / low1).toBeCloseTo((high5 / low5) ** 2, 6);
      // The centre stays put whatever the spread.
      expect(Math.sqrt(low1 * high1)).toBeCloseTo(Math.sqrt(low0 * high0), 9);
    }
  });

  it('moves the rush only a little with the tumble: a quarter of the bursts\' swing', () => {
    // The spread of the rush's loudness over tenth-second windows, in dB.
    const swing = (turbulence: number) => {
      const left = createProcessor([layer('water', { turbulence, bubbleLevel: 0 })], { sampleRate: 16000 }).render(20).left;
      const levels: number[] = [];
      for (let at = 0; at + 1600 <= left.length; at += 1600) levels.push(20 * Math.log10(rms(left.slice(at, at + 1600))));
      const mean = levels.reduce((sum, value) => sum + value, 0) / levels.length;
      return Math.sqrt(levels.reduce((sum, value) => sum + ((value - mean) ** 2), 0) / levels.length);
    };
    // A full share would swing it by sigma/2 nepers, about 3.5 dB; a quarter, under 1 dB on top of the noise's own.
    expect(swing(1) - swing(0)).toBeLessThan(1);
  });

  it('plays the rush and the bubbles each at its own level, either alone', () => {
    const energy = (overrides: Partial<Extract<SoundscapeChannelSettings, { kind: 'water' }>>) => (
      rms(createProcessor([layer('water', { turbulence: 0, ...overrides })], { sampleRate: 8000 }).render(4).left)
    );
    expect(energy({ bubbleLevel: 0, rushLevel: 0 })).toBe(0);
    expect(energy({ bubbleLevel: 0 })).toBeGreaterThan(0);
    expect(energy({ rushLevel: 0 })).toBeGreaterThan(0);
  });

  it('rattles like gravel at the rush\'s low end and rushes smoothly at its top, at about the same loudness', () => {
    const rush = (value: number) => createProcessor([layer('water', { turbulence: 0, bubbleLevel: 0, rush: value })], { sampleRate: 16000 }).render(4).left;
    const kurtosis = (samples: ArrayLike<number>) => {
      let second = 0;
      let fourth = 0;
      for (let index = 0; index < samples.length; index += 1) {
        const squared = samples[index] * samples[index];
        second += squared;
        fourth += squared * squared;
      }
      return (fourth / samples.length) / ((second / samples.length) ** 2);
    };
    const gravel = rush(0);
    const smooth = rush(1);
    expect(kurtosis(gravel)).toBeGreaterThan(2 * kurtosis(smooth));
    expect(rms(gravel) / rms(smooth)).toBeGreaterThan(0.5);
    expect(rms(gravel) / rms(smooth)).toBeLessThan(2);
  });

  it('rings its bubbles longer and climbs them further as ring and rise go up', () => {
    const generator = createProcessor([], { sampleRate: 16000 });
    const bubble = (rise: number, damping: number) => generator.processor.makeBubble(2, 1, rise, damping);
    expect(bubble(1, 0.25).ringFrames).toBeGreaterThan(3.9 * bubble(1, 1).ringFrames);
    expect(bubble(4, 1).retuneFactor - 1).toBeGreaterThan(3 * (bubble(1, 1).retuneFactor - 1));
    expect(bubble(0, 1).retuneFactor).toBe(1);
  });
});

describe('fire', () => {
  it('crackles at the rate its slider sets, and pops only when asked', () => {
    const bursts = (overrides: Partial<Extract<SoundscapeChannelSettings, { kind: 'fire' }>>) => {
      const generator = createProcessor([layer('fire', overrides)], { sampleRate: 8000 });
      let count = 0;
      const spawn = generator.processor.spawnBurst.bind(generator.processor);
      generator.processor.spawnBurst = (...args: unknown[]) => { count += 1; spawn(...args); };
      generator.render(30);
      return count;
    };
    expect(bursts({ crackle: 1, pops: 0 })).toBeGreaterThan(8 * bursts({ crackle: 0.2, pops: 0 }));
    const popsOf = (pops: number) => {
      const generator = createProcessor([layer('fire', { crackle: 0, pops })], { sampleRate: 8000 });
      return generator.processor.channels[0].nextPopFrame;
    };
    expect(popsOf(0)).toBe(Infinity);
    expect(Number.isFinite(popsOf(0.5))).toBe(true);
  });

  // The level the flames move the roar by, traced per control segment: what
  // flicker, pace and edge set, without the noise's own fluctuation on top.
  const roarTrace = (overrides: Partial<Extract<SoundscapeChannelSettings, { kind: 'fire' }>>, seconds = 40) => {
    const generator = createProcessor([layer('fire', { crackle: 0, pops: 0, ...overrides })], { sampleRate: 4000 });
    // From before the first segment, so the first change's onset is seen.
    const levels: number[] = [generator.processor.channels[0].roarWander.value];
    for (let segment = 0; segment < (4000 * seconds) / 32; segment += 1) {
      generator.render(32 / 4000);
      levels.push(generator.processor.channels[0].roarWander.value);
    }
    return levels;
  };
  const spread = (levels: number[]) => {
    const mean = levels.reduce((sum, value) => sum + value, 0) / levels.length;
    return Math.sqrt(levels.reduce((sum, value) => sum + ((value - mean) ** 2), 0) / levels.length);
  };

  it('swings as far as its flicker says, and not at all at none', () => {
    expect(spread(roarTrace({ flicker: 0 }))).toBeLessThan(1e-9);
    expect(spread(roarTrace({ flicker: 1 }))).toBeGreaterThan(1.8 * spread(roarTrace({ flicker: 0.5 })));
  });

  it('changes more often at a shorter period', () => {
    // Turns of direction per second.
    const turns = (flickerPeriodSec: number) => {
      const levels = roarTrace({ flicker: 1, flickerPeriodSec, flickerDynamics: 0.5 }, 30);
      let count = 0;
      for (let index = 2; index < levels.length; index += 1) {
        if ((levels[index] - levels[index - 1]) * (levels[index - 1] - levels[index - 2]) < 0) count += 1;
      }
      return count;
    };
    expect(turns(0.08)).toBeGreaterThan(4 * turns(0.8));
  });

  it('lurches at wild dynamics and eases in at gentle ones, at the same depth and period', () => {
    // The steepest step, as a share of the level's own spread.
    const steepest = (flickerDynamics: number) => {
      const levels = roarTrace({ flicker: 1, flickerPeriodSec: 0.8, flickerDynamics });
      const steps = levels.slice(1).map((value, index) => Math.abs(value - levels[index]));
      return Math.max(...steps) / spread(levels);
    };
    expect(steepest(1)).toBeGreaterThan(5 * steepest(0));
    // A sharp edge sets off at full speed: the largest step of a change is
    // its first, with no easing in ahead of it.
    const levels = roarTrace({ flicker: 1, flickerPeriodSec: 0.8, flickerDynamics: 1 });
    const steps = levels.slice(1).map((value, index) => value - levels[index]);
    const start = steps.findIndex((step) => Math.abs(step) > 1e-6);
    expect(Math.abs(steps[start])).toBeGreaterThanOrEqual(Math.abs(steps[start + 1]));
  });

  /** A fire with its roar silenced (a silent brown loop), so what is left is the hiss and the bursts. */
  const withoutRoar = (overrides: Partial<Extract<SoundscapeChannelSettings, { kind: 'fire' }>>, sampleRate = 32000) => {
    const generator = createProcessor([layer('fire', { crackle: 0, pops: 0, ...overrides })], { sampleRate });
    const loop = generator.processor.noiseLoop.bind(generator.processor);
    const silent = new Float32Array(sampleRate);
    generator.processor.noiseLoop = (type: string) => (type === 'brown' ? silent : loop(type));
    return generator;
  };

  it('sizzles only where a pop has burst, at the pop\'s place, from the pop\'s moment, never more than four at once', () => {
    const generator = withoutRoar({ pops: 1, sizzle: 1, width: 1 }, 8000)
    const { processor } = generator
    const pops: Array<{ offset: number; pan: number }> = []
    const spawn = processor.spawnBurst.bind(processor)
    processor.spawnBurst = (bursts: unknown, max: number, offset: number, spec: { spatter?: unknown }, level: number, pan: number) => {
      if (spec.spatter) pops.push({ offset, pan })
      spawn(bursts, max, offset, spec, level, pan)
    }
    const sizzles: Array<{ offset: number; pan: number }> = []
    const add = processor.addSizzle.bind(processor)
    processor.addSizzle = (channel: unknown, offset: number, pan: number) => { sizzles.push({ offset, pan }); add(channel, offset, pan) }
    let most = 0
    for (let block = 0; block < (8000 * 60) / 128; block += 1) {
      generator.render(128 / 8000)
      most = Math.max(most, processor.channels[0].sizzles.length)
    }
    expect(sizzles.length).toBeGreaterThan(3)
    expect(most).toBeLessThanOrEqual(4)
    // Every sizzle is born on a pop's frame, at that pop's pan.
    for (const sizzle of sizzles) expect(pops.some((pop) => pop.offset === sizzle.offset && pop.pan === sizzle.pan)).toBe(true)
    // No pops, or no chance: no sizzle.
    for (const overrides of [{ pops: 0, sizzle: 1 }, { pops: 1, sizzle: 0 }]) {
      const quiet = withoutRoar(overrides, 8000)
      quiet.render(30)
      expect(quiet.processor.channels[0].sizzles.length).toBe(0)
    }
  })

  it('starts each sizzle with its pop, holds it with only a gentle wobble, and fades it over seconds', () => {
    const generator = withoutRoar({ pops: 1, sizzle: 1 })
    const { processor } = generator
    const channel = processor.channels[0]
    processor.addSizzle(channel, 0, 0)
    const sizzle = channel.sizzles[0]
    // Full within 5 ms of the pop: it pops in rather than fading in.
    expect(sizzle.rise / 32000).toBeLessThanOrEqual(0.006)
    expect(processor.sizzleEnvelope(sizzle, sizzle.rise + 1)).toBe(1)
    expect(sizzle.fall / 32000).toBeGreaterThanOrEqual(2)
    let steepest = 0
    for (let age = sizzle.rise + 64; age < sizzle.rise + sizzle.hold + sizzle.fall; age += 64) {
      steepest = Math.max(steepest, Math.abs(processor.sizzleEnvelope(sizzle, age) - processor.sizzleEnvelope(sizzle, age - 64)))
    }
    // After the onset, the largest change in 2 ms, over a fall of at least 2 s.
    expect(steepest).toBeLessThan(0.01)
    let low = 1
    let high = 1
    for (let segment = 0; segment < 20000; segment += 1) {
      generator.render(32 / 32000)
      for (const current of channel.sizzles) {
        low = Math.min(low, current.wobbleTo)
        high = Math.max(high, current.wobbleTo)
      }
    }
    expect(low).toBeGreaterThanOrEqual(0.87)
    expect(high).toBeLessThanOrEqual(1.13)
  })

  it('sizzles higher with its tone', () => {
    const lowShare = (samples: number[]) => {
      const g = Math.tan((Math.PI * 2000) / 32000);
      const k = Math.SQRT2;
      const a1 = 1 / (1 + (g * (g + k)));
      const stage = () => {
        let s1 = 0;
        let s2 = 0;
        return (input: number) => {
          const v3 = input - s2;
          const v1 = (a1 * s1) + (g * a1 * v3);
          const v2 = s2 + (g * a1 * s1) + (g * g * a1 * v3);
          s1 = (2 * v1) - s1;
          s2 = (2 * v2) - s2;
          return v2;
        };
      };
      const first = stage();
      const second = stage();
      return (rms(samples.map((value) => second(first(value)))) / rms(samples)) ** 2;
    };
    const sizzling = (sizzleTone: number) => {
      const generator = withoutRoar({ pops: 0, sizzleTone });
      const channel = generator.processor.channels[0];
      for (let index = 0; index < 4; index += 1) generator.processor.addSizzle(channel, 0, 0);
      // Pops off, so only the sizzles sound; their tick-free bands alone.
      return generator.render(2).left;
    };
    const dull = sizzling(0);
    const thin = sizzling(1);
    expect(lowShare(thin)).toBeLessThan(0.3 * lowShare(dull));
  });

  it('draws each sizzle\'s loudness skewed low, as a chime\'s strike, and starts at its own tone and sinks it by a fifth to two fifths of the track over its fall', () => {
    const generator = withoutRoar({ pops: 0, sizzleTone: 0.8 });
    const channel = generator.processor.channels[0];
    const levels: number[] = [];
    const starts: number[] = [];
    for (let trial = 0; trial < 400; trial += 1) {
      channel.sizzles = [];
      generator.processor.addSizzle(channel, 0, 0);
      const sizzle = channel.sizzles[0];
      levels.push(sizzle.level);
      const start = generator.processor.sizzleTone(channel, sizzle);
      expect(Math.abs(start - 0.8)).toBeLessThanOrEqual(0.25);
      starts.push(start);
      sizzle.age = sizzle.rise + sizzle.hold + sizzle.fall;
      const lost = start - generator.processor.sizzleTone(channel, sizzle);
      expect(lost).toBeGreaterThanOrEqual(0.2);
      expect(lost).toBeLessThanOrEqual(0.4);
      sizzle.age = sizzle.rise + sizzle.hold + (sizzle.fall / 2);
      expect(start - generator.processor.sizzleTone(channel, sizzle)).toBeCloseTo(lost / 2, 9);
    }
    levels.sort((a, b) => a - b);
    // Most are quiet, a few loud: the median well under the middle, the top near full.
    expect(levels[200]).toBeLessThan(0.35);
    expect(levels[396]).toBeGreaterThan(0.85);
    // Each starts at its own place on the track, spread across a quarter either way.
    expect(Math.max(...starts) - Math.min(...starts)).toBeGreaterThan(0.4);
  });

  it('frazzles at the lowest tone and hisses smoothly at the highest, at about the same loudness', () => {
    // Frazzle is sparse impulses: a spiky signal, whose peaks stand far
    // above its RMS (a high crest factor over short windows); a smooth hiss
    // is steady noise, with a crest factor near that of Gaussian noise.
    const sizzling = (sizzleTone: number) => {
      const generator = withoutRoar({ pops: 0, sizzleTone });
      const channel = generator.processor.channels[0];
      for (let index = 0; index < 4; index += 1) generator.processor.addSizzle(channel, 0, 0);
      return generator.render(2).left;
    };
    const kurtosis = (samples: ArrayLike<number>) => {
      let second = 0;
      let fourth = 0;
      for (let index = 0; index < samples.length; index += 1) {
        const squared = samples[index] * samples[index];
        second += squared;
        fourth += squared * squared;
      }
      return (fourth / samples.length) / ((second / samples.length) ** 2);
    };
    const frazzled = sizzling(0);
    const smooth = sizzling(1);
    expect(kurtosis(frazzled)).toBeGreaterThan(2 * kurtosis(smooth));
    const ratio = rms(frazzled) / rms(smooth);
    expect(ratio).toBeGreaterThan(0.5);
    expect(ratio).toBeLessThan(2);
  });

  it('pops dry: loudest right at its start, and all but gone within 3 ms', () => {
    // Energy in quarter-millisecond windows (one sample of noise can fall
    // near zero by chance). A narrow band swelled for a median 3 ms; a
    // resonant one rang on after the burst -- the tin a pop must not be.
    const generator = createProcessor([], { sampleRate: 48000 });
    const peaksMs: number[] = [];
    for (let trial = 0; trial < 40; trial += 1) {
      const bursts: unknown[] = [];
      generator.processor.spawnBurst(bursts, 4, 0, generator.constants.FIRE_POP, 1, 0);
      const left = new Float64Array(4800);
      generator.processor.renderBursts(bursts, left, new Float64Array(4800), 4800);
      const energies: number[] = [];
      for (let at = 0; at + 12 <= left.length; at += 12) {
        let energy = 0;
        for (let index = at; index < at + 12; index += 1) energy += left[index] * left[index];
        energies.push(energy);
      }
      peaksMs.push(energies.indexOf(Math.max(...energies)) * 0.25);
      const total = energies.reduce((sum, value) => sum + value, 0);
      const tail = energies.slice(12).reduce((sum, value) => sum + value, 0);
      expect(tail / total).toBeLessThan(0.01);
    }
    peaksMs.sort((a, b) => a - b);
    expect(peaksMs[20]).toBeLessThanOrEqual(0.25);
    expect(peaksMs[39]).toBeLessThanOrEqual(1);
  });

  it('strays from its period more at wilder dynamics, keeping the period on average', () => {
    const intervals = (flickerDynamics: number) => {
      const generator = createProcessor([layer('fire', { crackle: 0, pops: 0, flickerPeriodSec: 0.5, flickerDynamics })], { sampleRate: 4000 });
      const drawn: number[] = [];
      const step = generator.processor.stepWander.bind(generator.processor);
      generator.processor.stepWander = (wander: { framesLeft: number }, ...rest: unknown[]) => {
        const channel = generator.processor.channels[0];
        const before = wander.framesLeft;
        const result = step(wander, ...rest);
        if (wander === channel.roarWander && wander.framesLeft > before) drawn.push((wander.framesLeft + 32) / 4000);
        return result;
      };
      generator.render(120);
      const mean = drawn.reduce((sum, value) => sum + value, 0) / drawn.length;
      return { mean, spread: Math.max(...drawn) - Math.min(...drawn) };
    };
    const gentle = intervals(0);
    const wild = intervals(1);
    expect(wild.spread).toBeGreaterThan(4 * gentle.spread);
    expect(gentle.mean).toBeCloseTo(0.5, 1);
    expect(wild.mean).toBeCloseTo(0.5, 1);
  });

  it('sets each part\'s level by the shared law, and moves the crackles\' band with their tone', () => {
    const spawned = (overrides: Partial<Extract<SoundscapeChannelSettings, { kind: 'fire' }>>) => {
      const generator = createProcessor([layer('fire', { crackle: 1, pops: 0, ...overrides })], { sampleRate: 8000 });
      const calls: Array<{ hz: number[]; level: number }> = [];
      const spawn = generator.processor.spawnBurst.bind(generator.processor);
      generator.processor.spawnBurst = (bursts: unknown, max: number, offset: number, spec: { hz: number[] }, level: number, pan: number) => {
        calls.push({ hz: spec.hz, level });
        spawn(bursts, max, offset, spec, level, pan);
      };
      generator.render(2);
      return calls;
    };
    const authored = spawned({ crackleLevel: 0.75 });
    const loud = spawned({ crackleLevel: 1 });
    expect(loud[0].level / authored[0].level).toBeCloseTo(10 ** (16 / 20), 6);
    expect(spawned({ crackleLevel: 0 })[0].level).toBe(0);
    expect(spawned({ crackleTone: 1 })[0].hz[0] / spawned({ crackleTone: 0 })[0].hz[0]).toBeCloseTo(16, 6);
  });

  it('darkens a pop with its tone without making it ring', () => {
    const generator = createProcessor([], { sampleRate: 48000 });
    const pop = (lowpassHz: number) => {
      const bursts: unknown[] = [];
      generator.processor.spawnBurst(bursts, 4, 0, { ...generator.constants.FIRE_POP, lowpassHz }, 1, 0);
      const left = new Float64Array(4800);
      generator.processor.renderBursts(bursts, left, new Float64Array(4800), 4800);
      return Array.from(left);
    };
    const thud = pop(700);
    const crack = pop(20000);
    expect(highShare(thud, 48000, 3000)).toBeLessThan(0.5 * highShare(crack, 48000, 3000));
    // Still dry: nearly all of it within the first 3 ms.
    const energy = (samples: number[]) => samples.reduce((sum, value) => sum + (value * value), 0);
    expect(energy(thud.slice(144)) / energy(thud)).toBeLessThan(0.02);
  });

  it('narrows to a point at its pan at no width', () => {
    const narrow = createProcessor([layer('fire', { width: 0, pan: 0 })], { sampleRate: 8000 }).render(4);
    const wide = createProcessor([layer('fire', { width: 1, pan: 0 })], { sampleRate: 8000 }).render(4);
    expect(correlation(narrow.left, narrow.right)).toBeGreaterThan(0.99);
    expect(correlation(wide.left, wide.right)).toBeLessThan(0.5);
    const left = createProcessor([layer('fire', { width: 0, pan: -1 })], { sampleRate: 8000 }).render(4);
    expect(peak(left.right)).toBeLessThan(1e-6);
  });

  it('roars louder and lower as it grows', () => {
    const low = (size: number) => {
      const out = createProcessor([layer('fire', { size, crackle: 0, pops: 0 })], { sampleRate: 8000 }).render(6).left;
      return rms(out) * (1 - highShare(out, 8000, 300));
    };
    expect(low(1)).toBeGreaterThan(2 * low(0));
  });
});

describe('chimes', () => {
  it('tunes its tubes up a pentatonic scale, each ringing the modes of a free bar', () => {
    const tubes = chimeTubeFrequencies(400, 5);
    expect(tubes.map((hz) => 12 * Math.log2(hz / 400))).toEqual([0, 2, 4, 7, 9].map((value) => expect.closeTo(value, 9)));
    const generator = createProcessor([layer('chimes', { pitchHz: 400, tubes: 5 })], { sampleRate: 48000 });
    const tube = generator.processor.channels[0].tubeState[0];
    const frequencyOf = (oscillator: { rotationSin: number; rotationCos: number }) => (Math.atan2(oscillator.rotationSin, oscillator.rotationCos) * 48000) / (2 * Math.PI);
    const fundamental = frequencyOf(tube.oscillators[0]);
    // Metal, the default: a free-free bar.
    generator.constants.CHIME_MATERIALS.find((material: { name: string }) => material.name === 'metal').ratios.forEach((ratio: number, mode: number) => {
      expect(frequencyOf(tube.oscillators[mode * 2]) / fundamental).toBeCloseTo(ratio, 6);
      // The doublet's partner, a fraction of a hertz above.
      const split = frequencyOf(tube.oscillators[(mode * 2) + 1]) - frequencyOf(tube.oscillators[mode * 2]);
      expect(split).toBeGreaterThan(0.1);
      expect(split).toBeLessThan(1.5);
    });
  });

  it('adds a strike to a ringing tube without a jump in its output', () => {
    const generator = createProcessor([layer('chimes', { activity: 0 })], { sampleRate: 48000 });
    const channel = generator.processor.channels[0];
    const tube = channel.tubeState[0];
    generator.processor.strikeTube(channel, tube, 1);
    const left = new Float64Array(500);
    const right = new Float64Array(500);
    const sends = [new Float64Array(500), new Float64Array(500)];
    generator.processor.renderTubes(channel, left, right, ...sends, 0, 250);
    const before = tube.oscillators.map((oscillator: { sin: number; amplitude: number }) => oscillator.sin * oscillator.amplitude);
    generator.processor.strikeTube(channel, tube, 1);
    const after = tube.oscillators.map((oscillator: { sin: number; amplitude: number }) => oscillator.sin * oscillator.amplitude);
    after.forEach((value: number, index: number) => expect(value).toBeCloseTo(before[index], 12));
    generator.processor.renderTubes(channel, left, right, ...sends, 250, 500);
    let jump = 0;
    for (let index = 1; index < 500; index += 1) jump = Math.max(jump, Math.abs(left[index] - left[index - 1]));
    expect(jump).toBeLessThan(peak(Array.from(left)) * 0.5);
  });

  it('rings its upper modes harder with a hard clapper', () => {
    const upperShare = (hardness: number) => {
      const generator = createProcessor([layer('chimes', { hardness, activity: 0 })], { sampleRate: 48000, seed: 3 });
      const channel = generator.processor.channels[0];
      const tube = channel.tubeState[0];
      generator.processor.strikeTube(channel, tube, 1);
      const amplitudes = tube.oscillators.map((oscillator: { amplitude: number }) => oscillator.amplitude);
      const fundamental = amplitudes[0] + amplitudes[1];
      return (amplitudes.slice(2).reduce((sum: number, value: number) => sum + value, 0)) / fundamental;
    };
    expect(upperShare(1)).toBeGreaterThan(2 * upperShare(0));
  });

  it('strikes mostly lightly and only now and then square, as a wind-swung striker does', () => {
    const generator = createProcessor([layer('chimes', { activity: 1, unison: 0, weather: 0 })], { sampleRate: 4000 });
    const forces: number[] = [];
    const strike = generator.processor.strikeTube.bind(generator.processor);
    generator.processor.strikeTube = (channel: unknown, tube: unknown, force: number) => { forces.push(force); strike(channel, tube, force); };
    generator.render(300);
    forces.sort((a, b) => a - b);
    const median = forces[Math.floor(forces.length / 2)];
    expect(median).toBeLessThan(0.35);
    expect(forces.at(-1)!).toBeGreaterThan(0.9);
    expect(forces[0]).toBeGreaterThanOrEqual(0.05);
  });

  it('brightens with the force of a hit: a touch dull, a clang bright, and ticks with its square', () => {
    const upperShare = (force: number) => {
      const generator = createProcessor([layer('chimes', { hardness: 0.5, activity: 0 })], { sampleRate: 48000, seed: 3 });
      const channel = generator.processor.channels[0];
      const tube = channel.tubeState[0];
      generator.processor.strikeTube(channel, tube, force);
      const amplitudes = tube.oscillators.map((oscillator: { amplitude: number }) => oscillator.amplitude);
      return amplitudes.slice(2).reduce((sum: number, value: number) => sum + value, 0) / (amplitudes[0] + amplitudes[1]);
    };
    expect(upperShare(1)).toBeGreaterThan(1.5 * upperShare(0.05));
    // The tick: its level over the square of the force is the same for every hit.
    const generator = createProcessor([layer('chimes', { hardness: 0.5, activity: 1, unison: 0 })], { sampleRate: 4000 });
    let lastForce = 0;
    const ratios: number[] = [];
    const strike = generator.processor.strikeTube.bind(generator.processor);
    generator.processor.strikeTube = (channel: unknown, tube: unknown, hit: number) => { lastForce = hit; strike(channel, tube, hit); };
    const spawn = generator.processor.spawnBurst.bind(generator.processor);
    generator.processor.spawnBurst = (bursts: unknown, max: number, offset: number, spec: unknown, level: number, pan: number) => {
      ratios.push(level / (lastForce * lastForce));
      spawn(bursts, max, offset, spec, level, pan);
    };
    generator.render(30);
    expect(ratios.length).toBeGreaterThan(20);
    for (const ratio of ratios) expect(ratio).toBeCloseTo(ratios[0], 9);
  });

  it('hangs its tubes together at width 0 and spreads them, each keeping its place, as it widens', () => {
    const base = layer('chimes', { activity: 0, tubes: 6, pan: 0, distance: 0.4, width: 0 });
    const generator = createProcessor([base], { sampleRate: 16000 });
    const places = () => generator.processor.channels[0].tubeState.map((tube: { pan: number; distance: number }) => [tube.pan, tube.distance]);
    for (const [pan, distance] of places()) {
      expect(pan).toBeCloseTo(0, 12);
      expect(distance).toBeCloseTo(0.4, 12);
    }
    generator.configure([{ ...base, width: 1 }]);
    const wide = places();
    const pans = wide.map(([pan]: number[]) => pan);
    const distances = wide.map(([, distance]: number[]) => distance);
    expect(Math.max(...pans) - Math.min(...pans)).toBeGreaterThan(1);
    expect(Math.max(...distances) - Math.min(...distances)).toBeGreaterThan(0.3);
    for (const distance of distances) {
      expect(distance).toBeGreaterThanOrEqual(0);
      expect(distance).toBeLessThanOrEqual(1);
    }
    // Narrowed and widened again, every tube is back where it was.
    generator.configure([{ ...base, width: 0.3 }]);
    generator.configure([{ ...base, width: 1 }]);
    expect(places()).toEqual(wide);
  });

  it('darkens a tube\'s sines exactly as the distance filter would', () => {
    const { constants } = createProcessor([layer('chimes', { activity: 0 })], { sampleRate: 48000 });
    // lowPassMagnitude against the filter it stands in for, run on a steady sine.
    for (const [hz, cutoffHz] of [[300, 4000], [2000, 1000], [6000, 700]]) {
      const filter = constants.stateVariableFilter(cutoffHz, Math.SQRT1_2);
      let peakOut = 0;
      for (let frame = 0; frame < 48000; frame += 1) {
        const out = constants.lowPassStep(filter, Math.sin((2 * Math.PI * hz * frame) / 48000));
        if (frame > 24000) peakOut = Math.max(peakOut, Math.abs(out));
      }
      expect(constants.lowPassMagnitude(hz, cutoffHz)).toBeCloseTo(peakOut, 2);
    }
  });

  it('keeps its tubes ringing through a retune', () => {
    const base = layer('chimes', { activity: 0, pitchHz: 400 });
    const generator = createProcessor([base], { sampleRate: 16000 });
    const channel = generator.processor.channels[0];
    generator.processor.strikeTube(channel, channel.tubeState[0], 1);
    const before = channel.tubeState[0].oscillators[0].amplitude;
    generator.configure([{ ...base, pitchHz: 600 }]);
    expect(generator.processor.channels[0].tubeState[0].oscillators[0].amplitude).toBe(before);
  });
});

describe('chimes: unison, material and scale', () => {
  /** Every strike of a chimes layer over `seconds`, with the time it landed, and whether it was a rebound. */
  const strikes = (overrides: Partial<Extract<SoundscapeChannelSettings, { kind: 'chimes' }>>, seconds = 300) => {
    const generator = createProcessor([layer('chimes', { activity: 0.3, weather: 0, ...overrides })], { sampleRate: 4000 });
    const record: Array<{ frame: number; rebound: boolean; tube: number }> = [];
    const strike = generator.processor.strikeTube.bind(generator.processor);
    generator.processor.strikeTube = (channel: { tubeState: unknown[]; cascade: { frame: number } }, tube: unknown, force: number) => {
      record.push({ frame: generator.frame, rebound: false, tube: channel.tubeState.indexOf(tube) });
      strike(channel, tube, force);
    };
    generator.render(seconds);
    return record;
  };

  it('sounds its tubes together more, and closer together, the higher its unison', () => {
    // Strikes per burst: strikes separated by less than 0.4 s belong to one.
    const bursts = (unison: number) => {
      const record = strikes({ unison });
      const sizes: number[] = [];
      let size = 0;
      let last = -Infinity;
      for (const { frame } of record) {
        if (frame - last > 0.4 * 4000) {
          if (size > 0) sizes.push(size);
          size = 0;
        }
        size += 1;
        last = frame;
      }
      if (size > 0) sizes.push(size);
      return sizes.reduce((sum, value) => sum + value, 0) / sizes.length;
    };
    // At 0 only chance brings two independent strikes within 0.4 s.
    expect(bursts(0)).toBeLessThan(1.2);
    expect(bursts(1)).toBeGreaterThan(2.2);
    expect(bursts(1)).toBeGreaterThan(bursts(0.5));
  });

  it('rebounds across the ring, never onto the tube it just struck', () => {
    const generator = createProcessor([layer('chimes', { tubes: 6 })], { sampleRate: 4000 });
    const across: number[] = [];
    for (let trial = 0; trial < 2000; trial += 1) {
      const next = generator.processor.chimeRebound(2, 6);
      expect(next).not.toBe(2);
      across.push(Math.min(Math.abs(next - 2), 6 - Math.abs(next - 2)));
    }
    // Mostly the far side of a ring of six: three tubes round, give or take one.
    expect(across.filter((distance) => distance >= 2).length / across.length).toBeGreaterThan(0.8);
  });

  it('has a model for every material the settings can name', () => {
    const { constants } = createProcessor([]);
    expect(constants.CHIME_MATERIALS.map(({ name, at }: { name: string; at: number }) => ({ name, at })))
      .toEqual(SOUNDSCAPE_CHIME_MATERIALS.map(({ name, at }) => ({ name, at })));
  });

  it('knocks briefly as wood, rings long as metal, shorter and brighter as glass, and swells in as a veil', () => {
    const struck = (material: number, seconds: number) => {
      const generator = createProcessor([layer('chimes', { activity: 0, material, ringSec: 6, pitchHz: 400, distance: 0 })], { sampleRate: 16000 });
      const channel = generator.processor.channels[0];
      generator.processor.strikeTube(channel, channel.tubeState[0], 1);
      return generator.render(seconds).left;
    };
    const energyAfter = (samples: number[], fromSec: number) => samples.slice(Math.floor(fromSec * 16000)).reduce((sum, value) => sum + (value * value), 0);
    const wood = struck(0, 3);
    const metal = struck(1 / 3, 3);
    const glass = struck(2 / 3, 3);
    expect(energyAfter(wood, 0.5) / energyAfter(wood, 0)).toBeLessThan(0.01);
    expect(energyAfter(metal, 0.5) / energyAfter(metal, 0)).toBeGreaterThan(10 * (energyAfter(wood, 0.5) / energyAfter(wood, 0)));
    expect(energyAfter(glass, 0.5) / energyAfter(glass, 0)).toBeLessThan(energyAfter(metal, 0.5) / energyAfter(metal, 0));
    expect(highShare(glass, 16000, 1500)).toBeGreaterThan(highShare(metal, 16000, 1500));
    // The veil swells: its loudest 50 ms comes well after the strike.
    const veil = struck(1, 2);
    const windows: number[] = [];
    for (let at = 0; at + 800 <= veil.length; at += 800) windows.push(rms(veil.slice(at, at + 800)));
    expect(windows.indexOf(Math.max(...windows))).toBeGreaterThanOrEqual(4);
  });

  it('offers distinct scales, the domestic major pentatonic first, each by a permanent id', () => {
    expect(CHIME_SCALES[0].name).toBe('Major pentatonic');
    expect(CHIME_SCALES[0].id).toBe(0);
    expect(new Set(CHIME_SCALES.map((scale) => scale.id)).size).toBe(CHIME_SCALES.length);
    const signatures = new Set(CHIME_SCALES.map((scale) => `${scale.cents.map((value) => value.toFixed(2)).join(',')}/${scale.period}`));
    expect(signatures.size).toBe(CHIME_SCALES.length);
    for (const scale of CHIME_SCALES) {
      // Every scale's tubes climb, strictly, however many there are.
      const climb = chimeScaleCents(scale.id, 8);
      expect(climb[0]).toBe(0);
      for (let tube = 1; tube < climb.length; tube += 1) expect(climb[tube], scale.name).toBeGreaterThan(climb[tube - 1]);
    }
    expect(chimeTubeFrequencies(400, 7, 0).map((hz) => Math.round(12 * Math.log2(hz / 400)))).toEqual([0, 2, 4, 7, 9, 12, 14]);
    // Bohlen-Pierce repeats at the tritave (3:1), not the octave.
    const bohlenPierce = CHIME_SCALES.find((scale) => scale.name.startsWith('Bohlen'))!;
    expect(chimeTubeFrequencies(100, 8, bohlenPierce.id).length).toBe(8);
    expect(bohlenPierce.period).toBeCloseTo(1200 * Math.log2(3), 2);
  });

  // A retired scale is read as a mode of one still offered, and must play
  // exactly the tubes it played when it was offered: these are the old
  // definitions, by id, in semitones.
  it('plays a soundscape saved on a retired scale exactly as before', () => {
    const retired: Record<number, number[]> = {
      1: [0, 3, 5, 7, 10], 2: [0, 2, 5, 7, 10], 3: [0, 2, 5, 7, 9], 4: [0, 3, 5, 8, 10],
      6: [0, 1, 5, 7, 8], 7: [0, 1, 5, 6, 10], 9: [0, 1, 5, 7, 10], 28: [0, 1, 4, 6, 9, 11],
      31: [0, 2, 3, 5, 7, 9, 10], 32: [0, 1, 3, 5, 7, 8, 10], 33: [0, 2, 4, 6, 7, 9, 11], 34: [0, 2, 4, 5, 7, 9, 10],
      35: [0, 2, 3, 5, 7, 8, 10], 36: [0, 1, 3, 5, 6, 8, 10], 39: [0, 1, 4, 5, 7, 8, 10], 40: [0, 2, 4, 6, 7, 9, 10],
      41: [0, 1, 3, 4, 6, 8, 10], 42: [0, 2, 3, 6, 7, 8, 11],
      // Whole tone and quartal kept their ids as equal-step scales.
      22: [0, 2, 4, 6, 8, 10], 64: [0, 5],
    };
    for (const [id, semitones] of Object.entries(retired)) {
      const tubes = 8;
      const expected = Array.from({ length: tubes }, (_, index) => (
        (semitones[index % semitones.length] + (12 * Math.floor(index / semitones.length))) * 100
      ));
      const step = Number(id) === 64 ? 500 : null;
      const want = step === null ? expected : Array.from({ length: tubes }, (_, index) => index * step);
      expect(chimeScaleCents(Number(id), tubes).map((value) => Math.round(value)), id).toEqual(want);
    }
  });
});

describe('the soundscape level', () => {
  // The soundscape's own volume travels in the same `configure` as its
  // channels, so a switch to another soundscape cannot play its channels at
  // the previous one's level. Two processors with one history, told the same
  // thing at different levels, must differ by exactly the level from the
  // block after the message on, and by no more than a ramp inside it.
  it('reaches a new level within the block that carries it', () => {
    const blockSize = 128;
    const from = [layer('noise'), layer('rain')];
    const to = [layer('rain', {}, 2), layer('water')];
    const reference = createProcessor(from, { blockSize });
    const quieter = createProcessor(from, { blockSize });
    reference.render(0.5);
    quieter.render(0.5);
    reference.configure(to, undefined, 1);
    quieter.configure(to, undefined, 0.1);
    const a = reference.render(0.5);
    const b = quieter.render(0.5);
    let ramped = 1;
    for (let i = 0; i < a.left.length; i += 1) {
      for (const [x, y] of [[a.left[i], b.left[i]], [a.sendLeft[i], b.sendLeft[i]]]) {
        if (i >= blockSize) expect(y).toBeCloseTo(x * 0.1, 5);
        else if (Math.abs(x) > 1e-4) ramped = Math.min(ramped, 1 - (Math.abs(y / x) - 0.1));
      }
    }
    expect(ramped).toBeGreaterThanOrEqual(0);
    expect(peak(b.left.slice(0, blockSize))).toBeLessThanOrEqual(peak(a.left.slice(0, blockSize)));
  });
});

describe('turning a channel off or on', () => {
  const SAMPLE_RATE = 16000;
  const fadeFrames = Math.round(0.03 * SAMPLE_RATE);
  const noise = layer('noise', { distance: 0 });
  const rain = layer('rain', { intensity: 0.8 });

  it('fades only that channel out, leaving the others sample for sample as they were', () => {
    const scape = createProcessor([noise, rain], { sampleRate: SAMPLE_RATE });
    scape.render(2);
    // The reference: the same moment with the rain silenced and so never rendered.
    const off = [noise, { ...rain, enabled: false }];
    const reference = createProcessor([noise, rain], { sampleRate: SAMPLE_RATE });
    reference.render(2);
    reference.configure([noise, { ...rain, volume: 0 }]);
    scape.configure(off);
    const heard = scape.render(1);
    const expected = reference.render(1);
    // After the fade (and the few samples of the rain's distance filter
    // ringing out), exactly the noise alone, its own state never disturbed.
    const settled = 2 * fadeFrames;
    const firstDiff = heard.left.findIndex((value, index) => index >= settled && value !== expected.left[index]);
    expect(firstDiff).toBe(-1);
    const leftOver = heard.left.slice(0, fadeFrames).map((value, index) => Math.abs(value - expected.left[index]));
    // During it, the rain is still there and leaves gradually rather than being cut.
    expect(rms(leftOver.slice(0, fadeFrames / 4))).toBeGreaterThan(1e-3);
    expect(rms(leftOver.slice((3 * fadeFrames) / 4))).toBeLessThan(rms(leftOver.slice(0, fadeFrames / 4)));
    // And the channel is gone afterwards, not merely silent.
    expect(scape.processor.channels.map((channel: { id: string }) => channel.id)).toEqual([noise.id]);
  });

  it('fades a channel turned on in from silence rather than starting at full level', () => {
    const scape = createProcessor([noise], { sampleRate: SAMPLE_RATE });
    scape.render(1);
    scape.configure([noise, rain]);
    const fadingIn = scape.processor.channels.find((channel: { id: string }) => channel.id === rain.id);
    expect(fadingIn.fade).toBe(0);
    scape.render(0.1);
    expect(fadingIn.fade).toBe(1);
  });
});

describe('signals', () => {
  type Signal = { frame: number; kind: string; amplitude?: number; salience?: number; value?: number };
  /** Renders `seconds` with signals on, collecting what the generator reports. */
  function signalsOf(channels: SoundscapeChannelSettings[], seconds: number, seed = 1) {
    const generator = createProcessor(channels, { seed, sampleRate: 8000 });
    generator.processor.port.onmessage?.({ data: { type: 'signals', on: true } } as MessageEvent);
    const collected: Signal[] = [];
    const end = 8000 * seconds;
    while (generator.frame < end) {
      generator.render(2048 / 8000); // whole 128-frame blocks, as both hosts render
      collected.push(...((generator.processor.signals ?? []) as Signal[]).splice(0));
    }
    return { collected, generator };
  }

  it('keeps nothing while signals are off', () => {
    const generator = createProcessor([layer('rain', { drips: 1 })], { sampleRate: 8000 });
    generator.render(2);
    expect(generator.processor.signals).toBeNull();
  });

  it('reports every drip and chime strike, only standout drops, and the gust on a fixed cadence, each inside what was rendered', () => {
    const { collected, generator } = signalsOf([layer('rain', { drips: 1 }), layer('chimes', { activity: 1 })], 6);
    const kinds = new Set(collected.map((signal) => signal.kind));
    for (const kind of ['drip', 'chime', 'gust']) expect(kinds.has(kind)).toBe(true);
    for (const signal of collected) {
      expect(signal.frame).toBeGreaterThanOrEqual(0);
      expect(signal.frame).toBeLessThan(generator.frame);
      if (signal.kind === 'gust') expect(Math.abs(signal.value as number)).toBeLessThanOrEqual(1);
      else {
        expect(signal.amplitude).toBeGreaterThan(0);
        if (signal.kind === 'drop') expect(signal.salience).toBeGreaterThanOrEqual(2);
      }
    }
    const gusts = collected.filter((signal) => signal.kind === 'gust').map((signal) => signal.frame);
    for (let index = 1; index < gusts.length; index += 1) expect(gusts[index] - gusts[index - 1]).toBe(16 * 128);
  });

  it('reports the same signals for the same seed', () => {
    const a = signalsOf([layer('rain', { drips: 1 })], 3, 7).collected;
    const b = signalsOf([layer('rain', { drips: 1 })], 3, 7).collected;
    expect(a.length).toBeGreaterThan(0);
    expect(b).toEqual(a);
  });
});

describe('the noise loops the desktop sends once', () => {
  it('are read by every later generator of the scope, and only by one that asks', () => {
    const { loops, gains } = noiseAt(8000);
    const { exports } = hostGenerator(generatorSource, 8000, { seed: 1, noiseLoops: loops, noiseGains: gains }, '{ create: (processorOptions) => new SoundscapeGenerator({ processorOptions }) }');
    const { create } = exports as { create: (options: object) => { noiseLoops: unknown; noiseGains: unknown } };
    create({ keepNoise: true, noiseLoops: loops, noiseGains: gains });
    const later = create({ keepNoise: true });
    expect(later.noiseLoops).toBe(loops);
    expect(later.noiseGains).toBe(gains);
    expect(create({}).noiseLoops).toEqual({});
  });
});
