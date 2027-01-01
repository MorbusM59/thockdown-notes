/**
 * A room (room.ts) played LIVE through the browser's own ConvolverNode: what
 * every desktop consumer of a room uses (the soundscape's voices, the music
 * player's reverb). Android's soundscape renders ahead and convolves in
 * JavaScript instead (@thockdown/soundscape/soundscapeMix.ts), from the same
 * impulse response and the same ROOM_CROSSFADE_SEC.
 *
 *   input -> convolver A -> gain A -> output
 *         -> convolver B -> gain B ->
 *
 * A playing convolver's buffer cannot be swapped without a click, so a new
 * room is built into the convolver NOT heard and crossfaded in over
 * ROOM_CROSSFADE_SEC. It is built on the main thread (a long room is several
 * milliseconds of arithmetic), so a changed room waits until the control has
 * rested for ROOM_REBUILD_DELAY_MS: a drag or a run of wheel notches would
 * otherwise build dozens. The FIRST room is built at once, because nothing
 * is heard until it is there. A room whose key (roomKey) has not changed is
 * not rebuilt at all. A room asked for while the last crossfade still runs
 * waits for its end (`fadeEnd`), because until then BOTH convolvers are heard
 * and neither can take a new buffer.
 *
 * Costs: one convolution, two during a crossfade. The convolver faded out is
 * then cut from the input and gives its room back: left connected it went on
 * convolving everything played, into a gain of zero, until the app closed. The
 * live one runs whatever its consumer does with the return, so an idle
 * consumer should zero its own send rather than rely on this to be free.
 */
import { buildRoomImpulseResponse, roomKey, ROOM_CROSSFADE_SEC, type RoomShape } from './room';

/** How long a room control must rest before its room is built. */
export const ROOM_REBUILD_DELAY_MS = 120;

export class LiveRoom {
  /** What is sent into the room. */
  readonly input: GainNode;
  /** The room's return, the wet signal alone. */
  readonly output: GainNode;
  private readonly rooms: Array<{ convolver: ConvolverNode; gain: GainNode }>;
  private liveRoom = 0;
  private builtKey: string | null = null;
  private pendingTimer: ReturnType<typeof setTimeout> | null = null;
  /** A silent source that stops when the running crossfade does, so its end is the audio clock's own signal; null between crossfades. */
  private fadeEnd: ConstantSourceNode | null = null;
  /** The room to build once the running crossfade has ended. */
  private waiting: { shape: RoomShape; key: string } | null = null;

  constructor(private readonly context: BaseAudioContext) {
    this.input = context.createGain();
    this.output = context.createGain();
    this.rooms = [0, 1].map(() => {
      const convolver = context.createConvolver();
      // The response is calibrated by buildRoomImpulseResponse; the
      // browser's normalisation would rescale away what foliage takes away.
      // Must be set before a buffer is assigned.
      convolver.normalize = false;
      const gain = context.createGain();
      gain.gain.value = 0;
      convolver.connect(gain);
      gain.connect(this.output);
      return { convolver, gain };
    });
  }

  /** Move to `shape`: at once for the first room, otherwise once the control has rested, crossfaded. */
  setRoom(shape: RoomShape): void {
    const key = roomKey(shape);
    if (this.pendingTimer !== null) clearTimeout(this.pendingTimer);
    this.pendingTimer = null;
    this.waiting = null;
    if (key === this.builtKey) return;
    if (this.builtKey === null) {
      this.install(shape, key);
      return;
    }
    const target = { ...shape };
    this.pendingTimer = setTimeout(() => {
      this.pendingTimer = null;
      if (this.fadeEnd !== null) this.waiting = { shape: target, key };
      else this.install(target, key);
    }, ROOM_REBUILD_DELAY_MS);
  }

  private watchFadeEnd(at: number): void {
    const source = this.context.createConstantSource();
    // Connected so that every browser runs it; its value is silence.
    source.offset.value = 0;
    source.connect(this.output);
    source.onended = () => {
      source.disconnect();
      this.fadeEnd = null;
      const silent = this.rooms[1 - this.liveRoom].convolver;
      this.input.disconnect(silent);
      silent.buffer = null;
      const next = this.waiting;
      this.waiting = null;
      if (next) this.install(next.shape, next.key);
    };
    source.start();
    source.stop(at);
    this.fadeEnd = source;
  }

  private install(shape: RoomShape, key: string): void {
    const context = this.context;
    const [left, right] = buildRoomImpulseResponse(shape, context.sampleRate);
    const buffer = context.createBuffer(2, left.length, context.sampleRate);
    buffer.copyToChannel(left, 0);
    buffer.copyToChannel(right, 1);
    const first = this.builtKey === null;
    const incoming = first ? this.liveRoom : 1 - this.liveRoom;
    const now = context.currentTime;
    this.rooms[incoming].convolver.buffer = buffer;
    this.input.connect(this.rooms[incoming].convolver);
    for (const [index, room] of this.rooms.entries()) {
      const target = index === incoming ? 1 : 0;
      room.gain.gain.cancelScheduledValues(now);
      if (first) {
        room.gain.gain.setValueAtTime(target, now);
      } else {
        room.gain.gain.setValueAtTime(room.gain.gain.value, now);
        room.gain.gain.linearRampToValueAtTime(target, now + ROOM_CROSSFADE_SEC);
      }
    }
    if (!first) this.watchFadeEnd(now + ROOM_CROSSFADE_SEC);
    this.liveRoom = incoming;
    this.builtKey = key;
  }

  /** Cancel a pending build and take the room's nodes down. */
  dispose(): void {
    if (this.pendingTimer !== null) clearTimeout(this.pendingTimer);
    this.pendingTimer = null;
    this.waiting = null;
    if (this.fadeEnd !== null) {
      this.fadeEnd.onended = null;
      this.fadeEnd.disconnect();
      this.fadeEnd = null;
    }
    this.input.disconnect();
    for (const room of this.rooms) {
      room.convolver.disconnect();
      room.gain.disconnect();
    }
    this.output.disconnect();
  }
}
