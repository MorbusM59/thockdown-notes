import { afterEach, describe, expect, it, vi } from 'vitest';
import { SoundscapeEngine, SOUNDSCAPE_SWITCH_SEC } from './SoundscapeEngine';
import { FADE_INSTANT_SEC } from '@thockdown/audio/fades';
import { DEFAULT_SOUNDSCAPE_PREFERENCES, SOUNDSCAPE_FACTORY_PRESETS, applySoundscapePreset, editSoundscape, type SoundscapePreferences } from './soundscape';

async function engineWithLog() {
  const transitions: number[] = [];
  const engine = new SoundscapeEngine();
  engine.usePlayback(async () => ({
    configure: (_configuration, transitionSec) => { transitions.push(transitionSec); },
    setVolume: () => {},
    close: () => {},
  }));
  return { engine, transitions };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function withChannel(preferences: SoundscapePreferences, enabled: boolean): SoundscapePreferences {
  const [first, ...rest] = preferences.settings.channels;
  return editSoundscape(preferences, { ...preferences.settings, channels: [{ ...first, enabled }, ...rest] });
}

describe('SoundscapeEngine: a change of soundscape against a change of settings', () => {
  const preset = SOUNDSCAPE_FACTORY_PRESETS[0];
  const start = applySoundscapePreset({ ...DEFAULT_SOUNDSCAPE_PREFERENCES, enabled: true }, preset);

  it('turning a channel off and on again is a settings change both ways, never a crossfade into a new voice', async () => {
    const { engine, transitions } = await engineWithLog();
    engine.apply(start);
    await flush();
    engine.apply(withChannel(start, false));
    engine.apply(withChannel(start, true));
    expect(transitions).toEqual([0, 0, 0]);
  });

  it('choosing another preset, also after editing one, is a transition', async () => {
    const { engine, transitions } = await engineWithLog();
    engine.apply(start);
    await flush();
    engine.apply(withChannel(start, false));
    engine.apply(applySoundscapePreset(start, SOUNDSCAPE_FACTORY_PRESETS[1]));
    expect(transitions).toEqual([0, 0, SOUNDSCAPE_SWITCH_SEC]);
  });
});

describe('SoundscapeEngine: a stop', () => {
  afterEach(() => { vi.useRealTimers(); });
  const playing = applySoundscapePreset({ ...DEFAULT_SOUNDSCAPE_PREFERENCES, enabled: true }, SOUNDSCAPE_FACTORY_PRESETS[0]);
  const stopped = { ...playing, enabled: false };

  async function playingEngine() {
    vi.useFakeTimers();
    vi.stubGlobal('window', globalThis);
    const fades: Array<number | undefined> = [];
    const close = vi.fn();
    const engine = new SoundscapeEngine();
    engine.usePlayback(async () => ({
      configure: () => {},
      setVolume: (volume, _glide, fadeOutSec) => { if (volume === 0) fades.push(fadeOutSec); },
      close,
    }));
    engine.apply(playing);
    await vi.advanceTimersByTimeAsync(0);
    return { engine, fades, close };
  }

  it('closes the output only once its fade-out has ended, a scheduled entry\'s long one too', async () => {
    const { engine, fades, close } = await playingEngine();
    engine.apply(stopped, 15);
    // The same stop applied again (another preference changed) leaves the fade alone.
    await vi.advanceTimersByTimeAsync(5000);
    engine.apply(stopped, 15);
    expect(fades).toEqual([15]);
    await vi.advanceTimersByTimeAsync(9900);
    expect(close).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(500);
    expect(close).toHaveBeenCalledOnce();
  });

  it('is cut short by a stop that is to be silent sooner', async () => {
    const { engine, fades, close } = await playingEngine();
    engine.apply(stopped, 15);
    engine.apply(stopped);
    expect(fades).toEqual([15, FADE_INSTANT_SEC]);
    await vi.advanceTimersByTimeAsync(500);
    expect(close).toHaveBeenCalledOnce();
  });
});
