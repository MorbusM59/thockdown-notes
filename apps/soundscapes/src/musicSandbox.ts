/**
 * The music renderer as a self-contained script for the bare JavaScript
 * engine the app's native service runs (MusicRenderer.java), beside the
 * soundscape's (packages/soundscape/soundscapeSandbox.ts): the render-ahead
 * engine (@thockdown/audio/renderAhead.ts) over a music voice
 * (@thockdown/audio/musicVoice.ts), driven by calls instead of messages.
 *
 * Songs are decoded natively and handed over as they are needed, at the
 * file's own rate; they are resampled here (@thockdown/audio/resampler.ts)
 * to the output's. Calls exchange strings only, so audio crosses as base64
 * (halfScalePcm.ts): 16-bit full scale in, half scale out.
 *
 * Built by apps/soundscapes/vite.music-renderer.config.ts into one IIFE in
 * the Android app's assets.
 *
 * The functions it defines on globalThis:
 * - musicInit(json): `{ sampleRate, spliceMarginSec }`; the EQ bands are the
 *   desktop's (musicEqCurve.ts's EQ_BAND_FREQUENCIES_HZ at EQ_BAND_Q);
 * - musicClear(): drop the stream (the pool emptied), as a fresh init.
 * - musicConfigure(json): MusicSettings (the soundstage; `cut` for a skip or
 *   a seek, which drops the stream from the splice on);
 * - musicSong(songId, sourceRate, offsetFrames): the audio appended next is
 *   that song, from `offsetFrames` (output frames) into it;
 * - musicAppend(base64): the current song's next decoded samples;
 * - musicEnd(): nothing more follows what was appended (the queue is empty);
 * - musicCatalog(json) / musicRotation(json): the library's two documents
 *   (musicLibrary.ts), the catalog whenever the page changes it, the
 *   rotation as stored;
 * - musicSelect(json): which of the catalog's songs play and in what order,
 *   changed away from the page (a listening preset), without the songs;
 * - musicCatalogChange(json): what the page changed in the catalog given
 *   last (musicLibrary.ts's CatalogChange), a like or a filter;
 * - musicPoolSet(setId): the song set the schedule plays, the pool while
 *   it is set (-1 for none: the catalog's own sets);
 * - musicNext(previousId): NEXT, the song to play after `previousId` (-1 at
 *   the start), which goes back into the queue (musicLibrary.ts's
 *   `nextSong`), as `{ "id", "uri" }` or null;
 * - musicChoose(songId, currentId): the same for a song chosen from the
 *   list (`chooseSong`), `currentId` (-1 for none) going back in as NEXT
 *   would put it;
 * - musicJump(currentId, direction, grouping?): NEXT from `currentId` (1), or
 *   PREVIOUS (-1): the song before it in the history of what this renderer
 *   played (musicPlayHistory.ts, the desktop's), null when there is none.
 *   With a grouping, jump to the adjacent folder or artist in queue order;
 * - musicQueueJson(limit), musicPoolHolds(songId), musicEditCatalog(json):
 *   the queue (`{ title, songs }`, the title naming how the pool was built), whether the pool holds a song, and the car's edits (below);
 * - musicRotationChanged(): the rotation, for the service to store after a
 *   musicNext, musicJump or musicChoose, or '' when it is as last handed out;
 * - musicStep(playedFrame, maxChunks, spliceMarginSec?, heardFrame?): report
 *   how far the output has played (and, when given, its committed margin,
 *   as the soundscape's step takes it, and the frame its device is playing,
 *   which `at` describes), render what the lead allows (at most
 *   `maxChunks`), and return `{ "chunks": [{ "s", "d" }], "ahead": frames
 *   of input held past the playhead, "at": { "songId", "offsetFrames" } |
 *   null, "next": output frame the next queued song is heard from, or -1 }`,
 *   `at` being what is heard at `heardFrame` (else the playhead), and, while the spectrum is on, `"spectrum"`:
 *   the frames computed from those chunks, `[{ "from", "first", "hop",
 *   "l" }]` (spectrumFrames.ts's SpectrumFrameBatch, `l` its levels in
 *   base64);
 * - musicSpectrum(bands): compute the visualizer's spectrum in `bands` log
 *   bands (0 stops it). Turning it on re-renders from a splice margin past
 *   the playhead with nothing changed (renderAhead.ts's `rerender`), which reproduces the audio
 *   already queued sample for sample (renderAhead.ts's rewind), so the
 *   frames start there rather than a render lead later.
 */
import { MusicVoice, type MusicSettings } from '@thockdown/audio/musicVoice';
import { RenderAheadEngine, runRenderTasks, type RenderedChunk } from '@thockdown/audio/renderAhead';
import { StreamResampler } from '@thockdown/audio/resampler';
import { getNextActiveSlotsForSelection, songArtistText, songTitleText } from '@thockdown/visualizer/shared/audioPlayer';
import { EQ_BAND_FREQUENCIES_HZ, EQ_BAND_Q } from '@thockdown/visualizer/shared/musicEqCurve';
import { adjacentGroup, chooseSong, likeSong, EMPTY_CATALOG, nextSong, pooledId, poolAdmits, poolOf, poolSourcesOf, sanitizeCatalog, withPoolFilter, withCatalogChange, withSelection, sanitizeRotation, settleRotation, stepBackRotation, type MusicCatalog, type MusicRotation, type RotationMove } from './musicLibrary';
import { currentHistorySongId, emptyPlayHistory, forgetSong, pushPlayed, stepBack as stepBackHistory } from '@thockdown/visualizer/shared/musicPlayHistory';
import { decodeFullScaleStereo, encodeHalfScaleStereo, toBase64 } from '@thockdown/soundscape/halfScalePcm';
import { SpectrumFrames } from '@thockdown/visualizer/visualizer/spectrumFrames';
import { logBandEdges } from '@thockdown/visualizer/visualizer/spectrumBands';

let engine: RenderAheadEngine<MusicSettings> | null = null;
let voice: MusicVoice | null = null;
let resampler: StreamResampler | null = null;
let outputRate = 48000;
let marginSec = 0;
let spectrumBands = 0;
let catalog: MusicCatalog = EMPTY_CATALOG;
let rotation: MusicRotation = [];
const tasks: Array<() => void> = [];
const rendered: RenderedChunk[] = [];
let spectrum: SpectrumFrames | null = null;

const scope = globalThis as unknown as Record<string, unknown>;

scope.musicInit = (json: string): string => {
  const { sampleRate, spliceMarginSec: margin } = JSON.parse(json) as { sampleRate: number; spliceMarginSec: number };
  const bands = EQ_BAND_FREQUENCIES_HZ.map((frequencyHz) => ({ frequencyHz, q: EQ_BAND_Q }));
  outputRate = sampleRate;
  marginSec = margin;
  voice = new MusicVoice(sampleRate, bands);
  resampler = null;
  spectrum = null;
  tasks.length = 0;
  rendered.length = 0;
  engine = new RenderAheadEngine<MusicSettings>(voice, sampleRate, margin, (chunk) => rendered.push(chunk), (work) => tasks.push(work));
  return 'ok';
};

/**
 * Clear the stream (the pool emptied): a new voice and engine, as at init,
 * so nothing queued or rendered of the last song is played or named again.
 * The spectrum is kept; the soundstage is configured again by the caller.
 */
scope.musicClear = (): string => {
  const bands = spectrum ? spectrumBands : 0;
  (scope.musicInit as (json: string) => string)(JSON.stringify({ sampleRate: outputRate, spliceMarginSec: marginSec }));
  if (bands > 0) (scope.musicSpectrum as (bands: number) => string)(bands);
  return 'ok';
};

scope.musicConfigure = (json: string): string => {
  const settings = JSON.parse(json) as MusicSettings;
  // A cut drops the stream from the splice on: what the old song's resampler still holds goes with it.
  if (settings.cut) resampler = null;
  engine?.configure(settings);
  // What follows a cut is another song: an entry from silence (musicEnter) may not go back past it.
  if (settings.cut) engine?.markCut();
  return 'ok';
};

/** Render again from the playhead, nothing from before a silence carried over (RenderAheadEngine.enter). */
scope.musicEnter = (): string => {
  engine?.enter();
  return 'ok';
};

/** What the current song's resampler still holds, into the stream. */
function finishSong(): void {
  if (!voice || !resampler) return;
  const [left, right] = resampler.finish();
  voice.input.append(left, right);
  resampler = null;
}

scope.musicSong = (songId: number, sourceRate: number, offsetFrames: number): string => {
  if (!voice) return 'ok';
  finishSong();
  voice.input.cue(songId, offsetFrames);
  resampler = new StreamResampler(sourceRate, outputRate);
  return 'ok';
};

scope.musicAppend = (base64: string): string => {
  if (!voice || !resampler) return 'ok';
  const [left, right] = resampler.push(...decodeFullScaleStereo(base64));
  voice.input.append(left, right);
  engine?.poke();
  return 'ok';
};

scope.musicEnd = (): string => {
  if (!voice) return 'ok';
  finishSong();
  voice.input.ended = true;
  engine?.poke();
  return 'ok';
};

scope.musicStep = (playedFrame: number, maxChunks: number, spliceMarginSec?: number, heardFrame?: number): string => {
  if (!engine || !voice) return '{"chunks":[],"ahead":0,"at":null,"next":-1}';
  if (spliceMarginSec !== undefined) {
    marginSec = spliceMarginSec;
    engine.setMargin(spliceMarginSec);
  }
  engine.played(playedFrame);
  // The stream frame heard at the playhead: the voice reads the stream in
  // order, one chunk per chunk rendered, so the two differ by a constant
  // (musicVoice.ts), which changes only where the engine resumed after the
  // output ran dry (renderAhead.ts's `played`).
  const heard = voice.position - (engine.written - playedFrame);
  // What is HEARD, which a deep device buffer puts seconds behind the
  // playhead: the song the lock screen names, and its position.
  const heardNow = heard - (playedFrame - Math.min(heardFrame ?? playedFrame, playedFrame));
  // Nothing before what is heard is asked about again (nothing before the
  // playhead is read again). Forgetting up to the playhead dropped the cue
  // of the song still heard behind it, so `at` named no song for the
  // seconds the device held past a song's end, and PREVIOUS, with no song
  // heard, stepped back to the song playing.
  voice.input.forget(Math.min(heardNow, voice.position));
  // A chunk due near the playhead (a change's or a cut's first ones) is
  // handed out on its own, at once; `due` tells the renderer to step again
  // before it decodes further ahead.
  const due = runRenderTasks(engine, tasks, rendered, maxChunks);
  const done = rendered.splice(0);
  const chunks = done.map((chunk) => ({ s: chunk.startFrame, d: encodeHalfScaleStereo(chunk.left, chunk.right) }));
  const at = voice.input.at(heardNow);
  // The output frame the next song is heard from, so the output can report
  // exactly then rather than by polling (-1: none queued).
  const cue = voice.input.nextCue(heard);
  const next = cue === null ? -1 : playedFrame + (cue - heard);
  if (!spectrum) return JSON.stringify({ chunks, ahead: voice.input.end - heard, at, next, due });
  const frames = [];
  for (const chunk of done) {
    const batch = spectrum.push(chunk.startFrame, chunk.left, chunk.right);
    if (batch) frames.push({ from: batch.from, first: batch.first, hop: batch.hop, l: toBase64(batch.levels) });
  }
  return JSON.stringify({ chunks, ahead: voice.input.end - heard, at, next, due, spectrum: frames });
};

scope.musicSpectrum = (bands: number): string => {
  spectrumBands = bands;
  spectrum = bands > 0 ? new SpectrumFrames(outputRate, logBandEdges(bands)) : null;
  if (spectrum) engine?.rerender();
  return 'ok';
};

scope.musicCatalog = (json: string): string => {
  catalog = sanitizeCatalog(JSON.parse(json));
  return 'ok';
};

/** What the page changed in the catalog given last (musicLibrary.ts's CatalogChange). */
scope.musicCatalogChange = (json: string): string => {
  catalog = withCatalogChange(catalog, JSON.parse(json));
  return 'ok';
};

/** Only which songs play, the catalog's songs as they are (musicLibrary.ts's withSelection). */
scope.musicSelect = (json: string): string => {
  catalog = withSelection(catalog, JSON.parse(json));
  return 'ok';
};

/** The rotation the session has: as it was stored, then as last handed out. A move that changes no due leaves the same one. */
let toldRotation: MusicRotation | null = null;

scope.musicRotation = (json: string): string => {
  rotation = toldRotation = sanitizeRotation(JSON.parse(json));
  return 'ok';
};

/** The rotation when it is not the one the session has, else ''. */
scope.musicRotationChanged = (): string => {
  if (rotation === toldRotation) return '';
  toldRotation = rotation;
  return JSON.stringify(rotation);
};

/**
 * The QUEUE as a media session shows it (Android Auto's Up next): the
 * pool in queue order, from the song playing, at most `limit` songs, as
 * `[{ "id", "title", "artist" }]`, the same list the page's song list draws.
 */
scope.musicQueueJson = (limit: number, heardId?: number): string => {
  const catalog = poolCatalog();
  const pool = poolOf(catalog, rotation);
  // Ordered libraries can exceed the car queue limit. Start at the heard song
  // before truncating. Mix already keeps upcoming picks in due order.
  const heardSongId = pooledId(pool, catalog, heardId ?? null);
  const at = catalog.playMode === 'mix' || heardId == null ? 0 : Math.max(0, pool.findIndex(song => song.id === heardSongId));
  const queue = pool.slice(at, at + limit);
  if (queue.length < limit && at > 0) queue.push(...pool.slice(0, Math.min(at, limit - queue.length)));
  // The title names how the pool was built (poolSources.ts), so the car's
  // queue says why these songs and no others.
  return JSON.stringify({
    title: poolSourcesOf(catalog),
    songs: queue.map(song => ({
      id: song.id,
      title: songTitleText(song),
      artist: songArtistText(song),
    })),
  });
};

/** How many songs the pool holds: how many a start may pass over before nothing in it can be played. */
/**
 * Why the pool is what it is, for the Playback log when a pick finds nothing
 * (MusicRenderer.java's next): the catalog's songs and sets, which sets are
 * active, the filter, the schedule's set and the pool's size.
 */
scope.musicPoolReport = (): string => {
  const pooled = poolCatalog();
  const inActive = pooled.songs.filter((song) => song.setIds.some((id) => pooled.activeSetIds.includes(id))).length;
  return `catalog ${catalog.songs.length} songs, ${catalog.sets.length} sets, active [${pooled.activeSetIds.join(', ')}]`
    + `, ${inActive} songs in them, filter ${pooled.filter.enabled ? JSON.stringify(pooled.filter.query) : 'off'}`
    + `, schedule set ${poolSet}, mode ${pooled.playMode}, pool ${poolOf(pooled, rotation).length}`;
};

scope.musicPoolSize = (): string => String(poolOf(poolCatalog(), rotation).length);

// Home recall changes the starting point only. musicChoose advances the normal rotation.
scope.musicHomePick = (current: number, randomStart: boolean): string => {
  const pool = poolOf(poolCatalog(), rotation);
  if (!pool.length) return 'empty';
  if (poolAdmits(poolCatalog(), current)) return 'keep';
  return randomStart ? String(pool[Math.floor(Math.random() * pool.length)]!.id) : 'next';
};

/**
 * Whether the pool holds the song `songId` (any copy it admits, poolAdmits),
 * or any song at all (-1): MusicRenderer.java's followPool, which plays what
 * the pool holds.
 */
scope.musicPoolHolds = (songId: number): string =>
  String(songId < 0 ? poolOf(poolCatalog(), rotation).length > 0 : poolAdmits(poolCatalog(), songId));

/**
 * A change to the listener's choice made away from the page (Android
 * Auto), by the page's own rules, returning the whole catalog for the
 * service to store and hand to the page:
 * `{ "set": id }` toggles a set in the pool (a click on its button), and
 * `{ "filter": query }` makes `query` the pool filter, switched on ('' switches it off).
 */
scope.musicEditCatalog = (json: string): string => {
  const edit = JSON.parse(json) as {
    set?: number; filter?: string; order?: 'mix' | 'artist' | 'folder'; like?: number; dislike?: number;
  };
  if (typeof edit.set === 'number') {
    catalog = { ...catalog, libraryChoice: undefined, tagFilters: undefined, activeSetIds: getNextActiveSlotsForSelection(catalog.activeSetIds, edit.set, 'toggle') };
  } else if (typeof edit.filter === 'string') {
    catalog = withPoolFilter(catalog, edit.filter === '' ? { ...catalog.filter, enabled: false } : { query: edit.filter, enabled: true });
  } else if (edit.order === 'mix' || edit.order === 'folder' || edit.order === 'artist') {
    catalog = { ...catalog, playMode: edit.order };
  } else if (catalog.playMode === 'mix' && typeof edit.like === 'number') {
    catalog = likeSong(catalog, edit.like, 1);
  } else if (catalog.playMode === 'mix' && typeof edit.dislike === 'number') {
    catalog = likeSong(catalog, edit.dislike, -1);
  }
  return JSON.stringify(catalog);
};

/**
 * The song set the SCHEDULE plays (schedule.ts's music channel), or -1 for
 * none. While one is set the pool is that set alone, unfiltered, without
 * touching the listener's own choice of sets in the catalog.
 */
let poolSet = -1;
scope.musicPoolSet = (setId: number): string => {
  poolSet = setId;
  return 'ok';
};

/** The schedule's catalog, built once per catalog and set, so the pool computed from it is kept (musicLibrary.ts's poolOf). */
let scheduled: { from: MusicCatalog; set: number; catalog: MusicCatalog } | null = null;
const poolCatalog = (): MusicCatalog => {
  if (poolSet < 0) return catalog;
  if (!scheduled || scheduled.from !== catalog || scheduled.set !== poolSet) {
    scheduled = { from: catalog, set: poolSet, catalog: { ...catalog, libraryChoice: undefined, tagFilters: undefined, activeSetIds: [poolSet], filter: EMPTY_CATALOG.filter } };
  }
  return scheduled.catalog;
};

/**
 * What this renderer played, for PREVIOUS: kept for as long as the renderer
 * lives, as the desktop keeps its for a session.
 */
let history = emptyPlayHistory();

/** The rotation with every catalog song placed, before any move reads it. */
function settle(): void {
  rotation = settleRotation(catalog, rotation);
}

/** A move's rotation kept and its song recorded as playing. */
function played(move: RotationMove): string {
  rotation = move.rotation;
  if (!move.song) return 'null';
  history = pushPlayed(history, move.song.id);
  return JSON.stringify({ id: move.song.id, uri: move.song.filePath });
}

scope.musicNext = (previousId: number): string => {
  settle();
  return played(nextSong(poolCatalog(), rotation, previousId < 0 ? null : previousId));
};

/**
 * The song NEXT would play after `currentId`, without playing it: the
 * rotation and the history are left as they are. MusicRenderer.java opens
 * that song's file ahead of time (`prepareNext`), so a press of next does not
 * wait on Android opening it.
 */
scope.musicPeekNext = (currentId: number): string => {
  settle();
  const song = nextSong(poolCatalog(), rotation, currentId < 0 ? null : currentId).song;
  return song ? JSON.stringify({ id: song.id, uri: song.filePath }) : 'null';
};

scope.musicJump = (currentId: number, direction: number, grouping?: 'folder' | 'artist'): string => {
  settle();
  if (grouping) {
    const pool = poolCatalog();
    if (pool.playMode !== grouping) return 'null';
    const target = adjacentGroup(pool, rotation, currentId, direction);
    return target === null ? 'null' : played(chooseSong(pool, rotation, currentId, target));
  }
  const current = currentId < 0 ? null : currentId;
  if (direction > 0) return played(nextSong(poolCatalog(), rotation, current));
  // The renderer picks the next song as soon as the current one is decoded,
  // so the history can already hold a song not yet heard: back is measured
  // from the song heard, so those are stepped past first.
  const heardAt = current === null ? -1 : history.entries.lastIndexOf(current);
  if (heardAt >= 0 && currentHistorySongId(history) !== current) history = { entries: history.entries, cursor: heardAt };
  // Back through the history; a song no longer in the catalog is stepped over.
  for (;;) {
    const step = stepBackHistory(history);
    if (!step) return 'null';
    const song = catalog.songs.find((entry) => entry.id === step.songId);
    if (!song) {
      history = forgetSong(history, step.songId);
      continue;
    }
    history = step.history;
    rotation = stepBackRotation(poolCatalog(), rotation, current, song.id);
    return JSON.stringify({ id: song.id, uri: song.filePath });
  }
};

scope.musicChoose = (songId: number, currentId: number): string => {
  settle();
  return played(chooseSong(poolCatalog(), rotation, currentId < 0 ? null : currentId, songId));
};
