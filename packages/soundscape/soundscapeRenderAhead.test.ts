import { describe, expect, it } from 'vitest';
import { DEFAULT_SOUNDSCAPE_SETTINGS, SOUNDSCAPE_FACTORY_PRESETS } from './soundscape';
import { toGeneratorConfiguration } from './soundscapeDsp';
import { generatorSource, noiseAt } from './soundscape-generator.harness';
import { hostGenerator, type HostedGenerator } from './soundscapeGeneratorHost';
import { SoundscapeMix } from './soundscapeMix';
import { DUE_LEAD_SEC, runRenderTasks } from '@thockdown/audio/renderAhead';
import { crossfadeIn } from '@thockdown/audio/fades';
import {
  CROSSFADE_SEC,
  RENDER_CHUNK_FRAMES,
  RENDER_LEAD_SEC,
  ROOM_BUILD_LEAD_SEC,
  RenderAhead,
  SPLICE_GRID_FRAMES,
  type ConfigureMessage,
  type MixStage,
  type RenderedChunk,
} from './soundscapeRenderAhead';

const SAMPLE_RATE = 8000;
const LEAD_FRAMES = Math.round(RENDER_LEAD_SEC * SAMPLE_RATE);
const MARGIN_SEC = 0.25;
const MARGIN_FRAMES = Math.round(MARGIN_SEC * SAMPLE_RATE);
const FADE_FRAMES = Math.round(CROSSFADE_SEC * SAMPLE_RATE);
const CONFIGURE: ConfigureMessage = { type: 'configure', generator: {}, space: DEFAULT_SOUNDSCAPE_SETTINGS.space };

/** A generator whose every sample is its own frame count, so its output says when it was rendered. */
function countingGenerator(): HostedGenerator {
  let frame = 0;
  return {
    processor: { signals: null },
    exports: undefined,
    configure: () => {},
    renderBlock: (block) => {
      for (let index = 0; index < block.direct[0].length; index += 1) {
        for (const channel of [...block.direct, ...block.send]) channel[index] = frame + index;
      }
      frame += block.direct[0].length;
    },
    get frame() { return frame; },
    snapshot: () => ({ frame, state: {} }),
    restore: (snapshot) => { frame = snapshot.frame; },
  };
}

/** Passes the direct sound through untouched. */
const identityMix: MixStage = {
  setSpace: () => {},
  roomPending: false,
  roomPrepared: true,
  prepareRoom: () => {},
  buildRoom: () => {},
  process: (direct, _send, out) => { out[0].set(direct[0]); out[1].set(direct[1]); },
  snapshot: () => null,
  restore: () => {},
};

/** The first point of the splice grid a margin past `played`: where a change is heard from. */
const spliceAt = (played: number) => Math.ceil((played + MARGIN_FRAMES) / SPLICE_GRID_FRAMES) * SPLICE_GRID_FRAMES;

function setup(generator: HostedGenerator = countingGenerator(), mix: MixStage = identityMix) {
  const sent: RenderedChunk[] = [];
  const tasks: Array<() => void> = [];
  const renderer = new RenderAhead(generator, mix, SAMPLE_RATE, MARGIN_SEC, (chunk) => sent.push(chunk), (work) => tasks.push(work));
  /** Run scheduled work until none is left, as the worker's task queue would. */
  const drain = () => {
    let ran = 0;
    while (tasks.length > 0) {
      tasks.shift()!();
      ran += 1;
      if (ran > 100000) throw new Error('rendering never settled');
    }
  };
  return { renderer, sent, tasks, drain };
}

/** What an output holding these chunks plays, by the output's rule: a chunk replaces everything from its start on. */
function heard(chunks: RenderedChunk[]): Float32Array {
  const end = Math.max(...chunks.map((chunk) => chunk.startFrame + chunk.left.length));
  const out = new Float32Array(end);
  let queuedEnd = 0;
  for (const chunk of chunks) {
    out.fill(0, chunk.startFrame, queuedEnd);
    out.set(chunk.left, chunk.startFrame);
    queuedEnd = chunk.startFrame + chunk.left.length;
  }
  return out.subarray(0, queuedEnd);
}

describe('due chunks (runRenderTasks)', () => {
  /** Step as the phone's sandbox does: run tasks, at most `max` chunks, and hand out what was rendered. */
  const step = (tasks: Array<() => void>, sent: RenderedChunk[], renderer: RenderAhead, max: number) => {
    runRenderTasks(renderer, tasks, sent, max);
    return sent.splice(0);
  };

  it('hands out a change\'s first chunks one step each, until they are past where a splice can land plus the due lead, then whole steps again', () => {
    const { renderer, sent, tasks, drain } = setup();
    renderer.configure(CONFIGURE);
    drain();
    sent.length = 0;
    const played = 5 * RENDER_CHUNK_FRAMES + 300;
    renderer.played(played);
    drain();
    sent.length = 0;
    renderer.configure(CONFIGURE);
    const dueEnd = played + MARGIN_FRAMES + SPLICE_GRID_FRAMES + Math.round(DUE_LEAD_SEC * SAMPLE_RATE);
    const first = step(tasks, sent, renderer, 12);
    expect(first).toHaveLength(1);
    expect(first[0].startFrame).toBe(spliceAt(played));
    let last = first[0];
    // Every chunk that starts before the due end comes alone; the step after it is a whole one.
    for (;;) {
      const next = step(tasks, sent, renderer, 12);
      expect(next[0].startFrame).toBe(last.startFrame + RENDER_CHUNK_FRAMES);
      if (next[0].startFrame >= dueEnd) {
        expect(next).toHaveLength(12);
        break;
      }
      expect(next).toHaveLength(1);
      last = next[0];
    }
  });

  it('leaves steps whole while the lead is far ahead of the playhead', () => {
    const { renderer, sent, tasks, drain } = setup();
    renderer.configure(CONFIGURE);
    drain();
    sent.length = 0;
    renderer.played(24 * RENDER_CHUNK_FRAMES);
    const chunks = step(tasks, sent, renderer, 12);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) expect(renderer.isDue(chunk)).toBe(false);
  });
});

describe('render ahead', () => {
  it('renders nothing before the first configure', () => {
    const { tasks, sent } = setup();
    expect(tasks).toHaveLength(0);
    expect(sent).toHaveLength(0);
  });

  it('fills the lead and then stops: the queue settles at the lead, not past it', () => {
    const { renderer, sent, tasks, drain } = setup();
    renderer.configure(CONFIGURE);
    drain();
    expect(sent).toHaveLength(Math.ceil(LEAD_FRAMES / RENDER_CHUNK_FRAMES));
    expect(tasks).toHaveLength(0);
    expect(renderer.queued).toBeGreaterThanOrEqual(LEAD_FRAMES);
  });

  it('keeps the lead topped up as the output plays, in one contiguous stream', () => {
    const { renderer, sent, drain } = setup();
    renderer.configure(CONFIGURE);
    drain();
    for (let played = RENDER_CHUNK_FRAMES; played <= 50 * RENDER_CHUNK_FRAMES; played += RENDER_CHUNK_FRAMES) {
      renderer.played(played);
      drain();
      expect(renderer.queued).toBeGreaterThanOrEqual(LEAD_FRAMES);
      expect(renderer.queued).toBeLessThan(LEAD_FRAMES + RENDER_CHUNK_FRAMES);
    }
    sent.forEach((chunk, index) => {
      expect(chunk.startFrame).toBe(index * RENDER_CHUNK_FRAMES);
      expect(chunk.left[0]).toBe(index * RENDER_CHUNK_FRAMES);
    });
  });

  it('splices a settings change at the first chunk a margin past the playhead, rewinding the generator to that frame', () => {
    const { renderer, sent, drain } = setup();
    renderer.configure(CONFIGURE);
    drain();
    const played = 3 * RENDER_CHUNK_FRAMES + 100;
    renderer.played(played);
    drain();
    const before = sent.length;
    renderer.configure(CONFIGURE);
    drain();
    const splice = sent[before];
    const at = spliceAt(played);
    expect(splice.startFrame).toBe(at);
    // The generator went back to the splice frame, so the change carries on
    // the frame count rather than jumping to where rendering ahead had got:
    // what the output hears is one unbroken count, crossfade included.
    const out = heard(sent);
    expect(out.length).toBeGreaterThan(at + FADE_FRAMES);
    for (let frame = 0; frame < out.length; frame += 1) expect(out[frame]).toBeCloseTo(frame, 1);
  });

  it('turning one channel off changes nothing else: from the splice on, the rest plays exactly as if the change had been made live there', () => {
    // A soundscape with slow structure in every layer -- gusts, swells, a
    // thunder peal, chimes, rain -- where carrying on from the wrong moment is heard.
    const preset = SOUNDSCAPE_FACTORY_PRESETS.find((candidate) => candidate.id === 'stormy-night')!;
    const removed = 'rain-1';
    const without = { ...preset.settings, channels: preset.settings.channels.map((channel) => (channel.id === removed ? { ...channel, enabled: false } : channel)) };
    expect(preset.settings.channels.find((channel) => channel.id === removed)?.enabled).toBe(true);
    const message = (settings: typeof preset.settings): ConfigureMessage => ({
      type: 'configure', generator: { type: 'configure', ...toGeneratorConfiguration(settings) }, space: settings.space,
    });
    const noise = noiseAt(SAMPLE_RATE);
    const voice = () => ({
      generator: hostGenerator(generatorSource, SAMPLE_RATE, { seed: 7, noiseLoops: noise.loops, noiseGains: noise.gains }),
      mix: new SoundscapeMix(SAMPLE_RATE),
    });

    // Rendered ahead, the change arriving with a whole lead queued.
    const played = 3 * SAMPLE_RATE;
    const { generator, mix } = voice();
    const { renderer, sent, drain } = setup(generator, mix);
    renderer.configure(message(preset.settings));
    drain();
    for (let at = RENDER_CHUNK_FRAMES; at <= played; at += RENDER_CHUNK_FRAMES) { renderer.played(at); drain(); }
    renderer.played(played);
    drain();
    renderer.configure(message(without));
    for (let at = played; at <= played + LEAD_FRAMES; at += RENDER_CHUNK_FRAMES) { renderer.played(at); drain(); }
    const out = heard(sent);
    const at = spliceAt(played);

    // The same voice, the change made live at that frame.
    const start = () => {
      const started = voice();
      started.generator.configure(message(preset.settings).generator);
      started.mix.setSpace(preset.settings.space);
      started.mix.buildRoom();
      return started;
    };
    const render = (live: ReturnType<typeof voice>, frames: number, settings: typeof preset.settings | null) => {
      if (settings) { live.generator.configure(message(settings).generator); live.mix.setSpace(settings.space); }
      const result: number[] = [];
      for (let done = 0; done < frames; done += RENDER_CHUNK_FRAMES) {
        const block = { direct: [new Float32Array(RENDER_CHUNK_FRAMES), new Float32Array(RENDER_CHUNK_FRAMES)] as [Float32Array, Float32Array], send: [new Float32Array(RENDER_CHUNK_FRAMES), new Float32Array(RENDER_CHUNK_FRAMES)] as [Float32Array, Float32Array] };
        for (let offset = 0; offset < RENDER_CHUNK_FRAMES; offset += 128) {
          const view = (channel: Float32Array) => channel.subarray(offset, offset + 128);
          live.generator.renderBlock({ direct: [view(block.direct[0]), view(block.direct[1])], send: [view(block.send[0]), view(block.send[1])] });
        }
        const chunk: [Float32Array, Float32Array] = [new Float32Array(RENDER_CHUNK_FRAMES), new Float32Array(RENDER_CHUNK_FRAMES)];
        live.mix.process(block.direct, block.send, chunk);
        result.push(...chunk[0]);
      }
      return result;
    };
    const live = start();
    const before = render(live, at, null);
    const after = render(live, out.length - at, without);

    for (let frame = 0; frame < at; frame += 1) expect(out[frame]).toBe(before[frame]);
    for (let frame = at + FADE_FRAMES; frame < out.length; frame += 1) {
      if (out[frame] !== after[frame - at]) expect.fail(`frame ${frame}: ${out[frame]} rendered ahead, ${after[frame - at]} live`);
    }
    // And the channel was audible, so there was something to remove.
    expect(out.length - at).toBeGreaterThan(5 * SAMPLE_RATE);
    const kept = render(start(), out.length, null).slice(at);
    const difference = after.reduce((sum, value, index) => sum + ((value - kept[index]) ** 2), 0);
    expect(Math.sqrt(difference / after.length)).toBeGreaterThan(1e-3);
  });

  it('applies a change with no splice when nothing is queued past the margin', () => {
    const { renderer, sent, tasks } = setup();
    renderer.configure(CONFIGURE);
    tasks.shift()!();
    // Everything sent has been played: the margin reaches past it.
    renderer.played(RENDER_CHUNK_FRAMES);
    renderer.configure(CONFIGURE);
    tasks.shift()!();
    expect(sent.map((chunk) => chunk.startFrame)).toEqual([0, RENDER_CHUNK_FRAMES]);
    expect(sent[1].left[0]).toBe(RENDER_CHUNK_FRAMES);
  });

  it('renders the real soundscape finite, bounded and audible through the real mix', () => {
    const noise = noiseAt(SAMPLE_RATE);
    const generator = hostGenerator(generatorSource, SAMPLE_RATE, { seed: 7, noiseLoops: noise.loops, noiseGains: noise.gains });
    const { renderer, sent, drain } = setup(generator, new SoundscapeMix(SAMPLE_RATE));
    renderer.configure({
      type: 'configure',
      generator: { type: 'configure', ...toGeneratorConfiguration(DEFAULT_SOUNDSCAPE_SETTINGS) },
      space: DEFAULT_SOUNDSCAPE_SETTINGS.space,
    });
    drain();
    const out = heard(sent);
    expect(out.every(Number.isFinite)).toBe(true);
    const peak = Math.max(...Array.from(out, Math.abs));
    expect(peak).toBeGreaterThan(1e-3);
    expect(peak).toBeLessThan(4);
  });

  it('renders every factory soundscape finite, bounded and audible through the real mix', () => {
    const noise = noiseAt(SAMPLE_RATE);
    for (const preset of SOUNDSCAPE_FACTORY_PRESETS) {
      const generator = hostGenerator(generatorSource, SAMPLE_RATE, { seed: 7, noiseLoops: noise.loops, noiseGains: noise.gains });
      const { renderer, sent, drain } = setup(generator, new SoundscapeMix(SAMPLE_RATE));
      renderer.configure({
        type: 'configure',
        generator: { type: 'configure', ...toGeneratorConfiguration(preset.settings) },
        space: preset.settings.space,
      });
      drain();
      const out = heard(sent);
      expect(out.every(Number.isFinite), preset.id).toBe(true);
      const peak = Math.max(...Array.from(out, Math.abs));
      expect(peak, preset.id).toBeGreaterThan(1e-3);
      expect(peak, preset.id).toBeLessThan(4);
    }
  });

  it('transitions to a new voice by an equal-power crossfade spliced a margin past the playhead, then plays the new voice alone', () => {
    /** A generator whose every sample is `value`. */
    const constant = (value: number): HostedGenerator => ({
      processor: { signals: null },
      exports: undefined,
      configure: () => {},
      renderBlock: (block) => { for (const channel of [...block.direct, ...block.send]) channel.fill(value); },
      frame: 0,
      snapshot: () => ({ frame: 0, state: {} }),
      restore: () => {},
    });
    const sent: RenderedChunk[] = [];
    const tasks: Array<() => void> = [];
    const renderer = new RenderAhead(
      constant(1), identityMix, SAMPLE_RATE, MARGIN_SEC, (chunk) => sent.push(chunk), (work) => tasks.push(work),
      () => ({ generator: constant(-1), mix: identityMix }),
    );
    const drain = () => { while (tasks.length > 0) tasks.shift()!(); };
    renderer.configure(CONFIGURE);
    drain();
    const from = spliceAt(0);
    const fadeFrames = 3 * RENDER_CHUNK_FRAMES;
    renderer.transition(CONFIGURE, fadeFrames / SAMPLE_RATE);
    // Play through the fade and a little past it.
    for (let played = 0; played <= LEAD_FRAMES + fadeFrames + RENDER_CHUNK_FRAMES; played += RENDER_CHUNK_FRAMES) {
      renderer.played(played);
      drain();
    }
    const out = heard(sent);
    // Nothing before the transition point is touched.
    expect(Array.from(out.subarray(0, from)).every((value) => value === 1)).toBe(true);
    // Through the fade: the fade curve's crossfade, old * (1 - t)^3 + new * its partner, the old being 1 and the new -1.
    for (const index of [0, fadeFrames / 2, fadeFrames - 1]) {
      const t = (index + 1) / fadeFrames;
      expect(out[from + index]).toBeCloseTo(((1 - t) ** 3) - crossfadeIn(t), 5);
    }
    // After it, the new voice alone.
    expect(Array.from(out.subarray(from + fadeFrames)).every((value) => value === -1)).toBe(true);
  });

  it('a restart plays the new voice alone from the splice, with nothing of the old one faded under it', () => {
    const constant = (value: number): HostedGenerator => ({
      processor: { signals: null },
      exports: undefined,
      configure: () => {},
      renderBlock: (block) => { for (const channel of [...block.direct, ...block.send]) channel.fill(value); },
      frame: 0,
      snapshot: () => ({ frame: 0, state: {} }),
      restore: () => {},
    });
    const sent: RenderedChunk[] = [];
    const tasks: Array<() => void> = [];
    const renderer = new RenderAhead(
      constant(1), identityMix, SAMPLE_RATE, MARGIN_SEC, (chunk) => sent.push(chunk), (work) => tasks.push(work),
      () => ({ generator: constant(-1), mix: identityMix }),
    );
    const drain = () => { while (tasks.length > 0) tasks.shift()!(); };
    renderer.configure(CONFIGURE);
    drain();
    renderer.restart(CONFIGURE);
    for (let played = 0; played <= LEAD_FRAMES; played += RENDER_CHUNK_FRAMES) {
      renderer.played(played);
      drain();
    }
    const out = heard(sent);
    const from = spliceAt(0);
    expect(Array.from(out.subarray(0, from)).every((value) => value === 1)).toBe(true);
    expect(Array.from(out.subarray(from)).every((value) => value === -1)).toBe(true);
  });

  // Regression: a soundscape changed while the app was in the background (a wide margin), then any other change just
  // after coming back (a narrow one), went back past where the new voice began and threw "A voice has no checkpoint".
  it.each(['transition', 'restart'] as const)('a change under a narrower margin than the %s before it never goes back past the new voice\'s beginning', (kind) => {
    const sent: RenderedChunk[] = [];
    const tasks: Array<() => void> = [];
    const renderer = new RenderAhead(
      countingGenerator(), identityMix, SAMPLE_RATE, MARGIN_SEC, (chunk) => sent.push(chunk), (work) => tasks.push(work),
      () => ({ generator: countingGenerator(), mix: identityMix }),
    );
    const drain = () => { while (tasks.length > 0) tasks.shift()!(); };
    renderer.configure(CONFIGURE);
    drain();
    renderer.setMargin(4);
    if (kind === 'transition') renderer.transition(CONFIGURE, 1);
    else renderer.restart(CONFIGURE);
    drain();
    const began = Math.ceil((4 * SAMPLE_RATE) / SPLICE_GRID_FRAMES) * SPLICE_GRID_FRAMES;
    renderer.setMargin(MARGIN_SEC);
    sent.length = 0;
    renderer.configure(CONFIGURE);
    drain();
    expect(sent[0].startFrame).toBe(began);
  });

  // The same with less queued than the margin: the new voice begins at the end of the queue, which may lie between two
  // points of the splice grid.
  it.each((['transition', 'restart'] as const).flatMap((kind) => [12, 13].map((chunks) => [kind, chunks] as const)))('a %s begun after %i queued chunks can be changed again', (kind, chunks) => {
    const sent: RenderedChunk[] = [];
    const tasks: Array<() => void> = [];
    const renderer = new RenderAhead(
      countingGenerator(), identityMix, SAMPLE_RATE, MARGIN_SEC, (chunk) => sent.push(chunk), (work) => tasks.push(work),
      () => ({ generator: countingGenerator(), mix: identityMix }),
    );
    const drain = () => { while (tasks.length > 0) tasks.shift()!(); };
    renderer.configure(CONFIGURE);
    while (sent.length < chunks) tasks.shift()!();
    const began = sent[sent.length - 1].startFrame + RENDER_CHUNK_FRAMES;
    renderer.setMargin(4);
    if (kind === 'transition') renderer.transition(CONFIGURE, 1);
    else renderer.restart(CONFIGURE);
    drain();
    renderer.setMargin(MARGIN_SEC);
    sent.length = 0;
    renderer.configure(CONFIGURE);
    drain();
    expect(sent[0].startFrame).toBe(began);
  });

  it('a transition during a transition fades from the blend being heard, without a jump, wherever the output is', () => {
    const constant = (value: number): HostedGenerator => ({
      processor: { signals: null },
      exports: undefined,
      configure: () => {},
      renderBlock: (block) => { for (const channel of [...block.direct, ...block.send]) channel.fill(value); },
      frame: 0,
      snapshot: () => ({ frame: 0, state: {} }),
      restore: () => {},
    });
    const values = [-1, 0.5];
    const sent: RenderedChunk[] = [];
    const tasks: Array<() => void> = [];
    const renderer = new RenderAhead(
      constant(1), identityMix, SAMPLE_RATE, MARGIN_SEC, (chunk) => sent.push(chunk), (work) => tasks.push(work),
      () => ({ generator: constant(values.shift()!), mix: identityMix }),
    );
    const drain = () => { while (tasks.length > 0) tasks.shift()!(); };
    renderer.configure(CONFIGURE);
    drain();
    const longFade = 2 * LEAD_FRAMES;
    renderer.transition(CONFIGURE, longFade / SAMPLE_RATE);
    drain();
    // Part-way through the first fade, and part-way through the lead.
    const playedAt = 3 * RENDER_CHUNK_FRAMES;
    renderer.played(playedAt);
    drain();
    renderer.transition(CONFIGURE, longFade / SAMPLE_RATE);
    for (let played = playedAt; played <= 3 * LEAD_FRAMES; played += RENDER_CHUNK_FRAMES) {
      renderer.played(played);
      drain();
    }
    const out = heard(sent);
    // The rising side of a crossfade (fades.ts's crossfadeIn) leaves silence steeply, sqrt(6t), so its first frame
    // moves a sample by up to crossfadeIn(1 / frames) times the two levels' distance (at most 2 here); a jump from
    // a blend that was not heard would move it by a large share of that distance in one frame.
    let largestStep = 0;
    for (let index = 1; index < out.length; index += 1) largestStep = Math.max(largestStep, Math.abs(out[index] - out[index - 1]));
    expect(largestStep).toBeLessThan((2 * crossfadeIn(1 / longFade)) + 1e-3);
  });

  it('builds a new room only with enough queued to cover the build, then splices it in at the playhead', () => {
    /** A mix whose room is its space's size, recording how much the output held at each build. */
    const builtAtQueued: number[] = [];
    let renderer: RenderAhead | null = null;
    let playedNow = 0;
    const roomAt = new Map<number, number | null>();
    let built: number | null = null;
    let pending: number | null = null;
    const roomMix: MixStage = {
      setSpace: (space) => { pending = space.size === built ? null : space.size; },
      get roomPending() { return pending !== null; },
      roomPrepared: true,
      prepareRoom: () => {},
      buildRoom: () => {
        if (pending === null) return;
        // What the output still holds: everything sent, a splice's chunk not having replaced any of it yet.
        if (renderer) builtAtQueued.push(Math.max(0, ...sent.map((chunk) => chunk.startFrame + chunk.left.length)) - playedNow);
        built = pending;
        pending = null;
      },
      process: (direct, send, out) => {
        // The counting generator's first sample is the chunk's frame: which room each frame was last rendered in.
        roomAt.set(direct[0][0], built);
        identityMix.process(direct, send, out);
      },
      snapshot: () => ({ built, pending }),
      restore: (snapshot) => ({ built, pending } = snapshot as { built: number | null; pending: number | null }),
    };
    const sent: RenderedChunk[] = [];
    const tasks: Array<() => void> = [];
    const created = new RenderAhead(countingGenerator(), roomMix, SAMPLE_RATE, MARGIN_SEC, (chunk) => sent.push(chunk), (work) => tasks.push(work));
    renderer = created;
    const drain = () => { while (tasks.length > 0) tasks.shift()!(); };
    renderer.configure(CONFIGURE);
    drain();
    expect(builtAtQueued).toEqual([0]);
    const playedAt = 4 * RENDER_CHUNK_FRAMES;
    playedNow = playedAt;
    renderer.played(playedAt);
    drain();
    const firstAfter = sent.length;
    // A room change: nothing is built on the spot, with only the margin queued.
    renderer.configure({ ...CONFIGURE, space: { ...CONFIGURE.space, size: CONFIGURE.space.size + 0.1 } });
    expect(builtAtQueued).toHaveLength(1);
    drain();
    expect(builtAtQueued).toHaveLength(2);
    expect(builtAtQueued[1]).toBeGreaterThanOrEqual(Math.round(ROOM_BUILD_LEAD_SEC * SAMPLE_RATE));
    // Once built it is heard from the playhead's margin, not after the refilled lead.
    const newRoom = CONFIGURE.space.size + 0.1;
    const end = Math.max(...sent.map((chunk) => chunk.startFrame));
    for (let frame = 0; frame <= end; frame += RENDER_CHUNK_FRAMES) {
      expect(roomAt.get(frame), `frame ${frame}`).toBe(frame < spliceAt(playedAt) ? CONFIGURE.space.size : newRoom);
    }
    expect(sent.length).toBeGreaterThan(firstAfter);
  });
  it('installs a room only after the output reports its playhead again, so the splice never lands in audio already heard', () => {
    // Preparing a room takes long enough for the output to play on; a splice
    // placed from the playhead known before it could fall behind the real one.
    let built: number | null = null;
    let pending: number | null = null;
    let prepared: number | null = null;
    const roomMix: MixStage = {
      setSpace: (space) => { pending = space.size === built ? null : space.size; },
      get roomPending() { return pending !== null; },
      get roomPrepared() { return pending === null || prepared === pending; },
      prepareRoom: () => { prepared = pending; },
      buildRoom: () => { if (pending !== null) { built = pending; pending = null; } },
      process: (direct, send, out) => identityMix.process(direct, send, out),
      snapshot: () => ({ built, pending }),
      restore: (snapshot) => ({ built, pending } = snapshot as { built: number | null; pending: number | null }),
    };
    const sent: RenderedChunk[] = [];
    const tasks: Array<() => void> = [];
    // The room each chunk was rendered in: a chunk is sent as soon as it is rendered.
    const roomSent = new Map<RenderedChunk, number | null>();
    const renderer = new RenderAhead(countingGenerator(), roomMix, SAMPLE_RATE, MARGIN_SEC, (chunk) => { sent.push(chunk); roomSent.set(chunk, built); }, (work) => tasks.push(work));
    const drain = () => { while (tasks.length > 0) tasks.shift()!(); };
    renderer.configure(CONFIGURE);
    drain();
    renderer.played(4 * RENDER_CHUNK_FRAMES);
    drain();
    const newRoom = CONFIGURE.space.size + 0.1;
    renderer.configure({ ...CONFIGURE, space: { ...CONFIGURE.space, size: newRoom } });
    drain();
    // Prepared, not installed: everything queued is still the old room.
    expect(prepared).toBe(newRoom);
    expect(built).toBe(CONFIGURE.space.size);
    // The output has moved on meanwhile; the install splices from where it is now.
    const playedAt = 9 * RENDER_CHUNK_FRAMES;
    const before = sent.length;
    renderer.played(playedAt);
    drain();
    expect(built).toBe(newRoom);
    // Everything sent from here on is at or past the splice a margin past the
    // real playhead (nothing for audio already heard) and in the new room.
    // A chunk sent again replaces the earlier one in the output, so the last one sent for a frame is what is heard.
    const after = sent.slice(before);
    expect(after.length).toBeGreaterThan(0);
    const heard = new Map<number, RenderedChunk>();
    for (const chunk of after) {
      expect(chunk.startFrame, `chunk ${chunk.startFrame}`).toBeGreaterThanOrEqual(spliceAt(playedAt));
      heard.set(chunk.startFrame, chunk);
    }
    for (const chunk of heard.values()) expect(roomSent.get(chunk), `chunk ${chunk.startFrame}`).toBe(newRoom);
  });
});
