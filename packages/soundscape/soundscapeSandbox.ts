/**
 * The soundscape renderer as a self-contained script for a bare JavaScript
 * engine: Android's JavaScriptSandbox (androidx.javascriptengine), run by
 * the app's native service (SoundscapeRenderer.java), where nothing about a
 * web page's lifecycle can pause it. It is the same render-ahead the
 * desktop's worker runs (soundscapeRenderAhead.ts: the generator, the mix,
 * splicing), only driven by calls instead of messages.
 *
 * Built by apps/soundscapes/vite.renderer.config.ts into one IIFE in the Android
 * app's assets. The engine it runs in has no DOM and no web APIs beyond the
 * language itself (no btoa, no MessageChannel), and its calls exchange
 * strings only, so audio is returned as base64.
 *
 * The functions it defines on globalThis:
 * - soundscapeInit(json): `{ sampleRate, seed, spliceMarginSec }`;
 * - soundscapeConfigure(json): a ConfigureMessage, spliced in a margin past
 *   the last position reported;
 * - soundscapeTransition(json, seconds): a ConfigureMessage reached by a
 *   crossfade of `seconds` from what is playing (RenderAhead's transition);
 * - soundscapeStep(playedFrame, maxChunks, spliceMarginSec?): report how
 *   far the output has played (and, when given, how far past it the output
 *   has now committed audio, RenderAheadEngine's setMargin), render what the lead allows (at most `maxChunks`), and return
 *   them as JSON `[{ "s": startFrame, "d": base64 }]`, the samples 16-bit
 *   interleaved stereo at half scale (the output applies the volume and
 *   doubles them back). An empty array means the lead is full.
 */
import generatorSource from './soundscape-generator?raw';
import { buildNoiseLoops, noiseLoopGains } from './soundscapeNoiseLoops';
import { encodeHalfScaleStereo } from './halfScalePcm';
import { hostGenerator } from './soundscapeGeneratorHost';
import { SoundscapeMix } from './soundscapeMix';
import { RenderAhead, type ConfigureMessage, type RenderedChunk } from './soundscapeRenderAhead';
import { runRenderTasks } from '@thockdown/audio/renderAhead';

let renderer: RenderAhead | null = null;
const tasks: Array<() => void> = [];
const rendered: RenderedChunk[] = [];

const scope = globalThis as unknown as Record<string, unknown>;

/** Whoever reads the rendered audio besides the output (the app's visualizer spectrum), each chunk as it is handed out. */
let observer: ((chunk: RenderedChunk) => void) | null = null;

export function observeRenderedChunks(next: ((chunk: RenderedChunk) => void) | null): void {
  observer = next;
}

/** Hand out again what is queued from near the playhead, unchanged (renderAhead.ts's `rerender`), for an observer just started. */
export function rerenderSoundscape(): void {
  renderer?.rerender();
}

scope.soundscapeInit = (json: string): string => {
  const { sampleRate, seed, spliceMarginSec } = JSON.parse(json) as { sampleRate: number; seed: number; spliceMarginSec: number };
  const noiseLoops = buildNoiseLoops(sampleRate);
  const noiseGains = noiseLoopGains(noiseLoops, sampleRate);
  let voices = 0;
  // Each voice its own seed, so two voices of one soundscape are not one take.
  const createVoice = () => {
    voices += 1;
    const generator = hostGenerator(generatorSource, sampleRate, { seed: (seed + (voices * 0x9e3779b1)) >>> 0, noiseLoops, noiseGains });
    // Always reported: a few small objects a second, and a voice made before
    // the visualizer asked would otherwise have none to give it. They reach
    // the page only while it asks (soundscapeRenderer.ts).
    generator.configure({ type: 'signals', on: true });
    return {
      generator,
      mix: new SoundscapeMix(sampleRate),
    };
  };
  const first = createVoice();
  tasks.length = 0;
  rendered.length = 0;
  renderer = new RenderAhead(
    first.generator,
    first.mix,
    sampleRate,
    spliceMarginSec,
    (chunk) => rendered.push(chunk),
    (work) => tasks.push(work),
    createVoice,
  );
  return 'ok';
};

scope.soundscapeConfigure = (json: string): string => {
  renderer?.configure(JSON.parse(json) as ConfigureMessage);
  return 'ok';
};

scope.soundscapeTransition = (json: string, seconds: number): string => {
  renderer?.transition(JSON.parse(json) as ConfigureMessage, seconds);
  return 'ok';
};

scope.soundscapeRestart = (json: string): string => {
  renderer?.restart(JSON.parse(json) as ConfigureMessage);
  return 'ok';
};

/** Render again from the playhead, nothing from before a silence carried over (RenderAheadEngine.enter). */
scope.soundscapeEnter = (): string => {
  renderer?.enter();
  return 'ok';
};

scope.soundscapeStep = (playedFrame: number, maxChunks: number, spliceMarginSec?: number): string => {
  if (!renderer) return '[]';
  if (spliceMarginSec !== undefined) renderer.setMargin(spliceMarginSec);
  renderer.played(playedFrame);
  // Each task renders at most one chunk and schedules the next while the
  // lead allows; what is left waits for the next step. A chunk due near the
  // playhead (a change's first ones) is handed out on its own, at once.
  runRenderTasks(renderer, tasks, rendered, maxChunks);
  const out = rendered.splice(0).map((chunk) => {
    observer?.(chunk);
    return { s: chunk.startFrame, d: encodeHalfScaleStereo(chunk.left, chunk.right) };
  });
  return JSON.stringify(out);
};
