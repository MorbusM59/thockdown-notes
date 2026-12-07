package com.thockdown.soundscapes;

/**
 * Where a CONSTANT-bitrate mp3's frames are, so that a seek can land on the
 * exact frame by arithmetic. The platform's mp3 extractor seeks a file that
 * carries a LAME Info (or Xing) frame by that frame's table of contents: a
 * hundred entries, each a byte position rounded to 1/256 of the file, which
 * in a long mix is tens of seconds a step. It lands seconds away from the
 * time asked for and still stamps its samples with that time, so what was
 * heard and what the visuals were placed at disagreed by up to ten seconds
 * after a deep jump (docs/beat-sync-history.md, 2026-11-29).
 *
 * In a constant-bitrate file every frame has the same length but for one
 * padding byte, spread by the encoder so that audio frame k starts within a
 * byte or two of `k x` the mean length; the frame header found there (with a
 * second one a frame later) is the frame's byte exactly. This is the same
 * arithmetic as the beat analysis's `packages/visualizer/sound/mp3Seek.ts`.
 *
 * A file is taken as constant when it says so (an Info frame, LAME's mark for
 * CBR) or carries no Info/Xing frame at all (the convention for CBR). A Xing
 * frame means variable bitrate, whose frames have no arithmetic position:
 * `constant` is false, and the frame's byte comes from the song's frame index
 * instead (`Mp3FrameIndex`), built once per song off the playback path.
 */
final class Mp3Layout {
    private static final int[][] SAMPLE_RATES = { { 11025, 12000, 8000 }, null, { 22050, 24000, 16000 }, { 44100, 48000, 32000 } };
    private static final int[] BITRATES_V1 = { 0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320 };
    private static final int[] BITRATES_V2 = { 0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160 };
    /** How far either side of the arithmetic position a frame's header is looked for. */
    static final int SEARCH_BYTES = 16;
    /** Bytes read after the ID3 tag: the tag frame and the first audio frame after it. */
    static final int HEAD_BYTES = 4096;

    /** The first AUDIO frame's byte in the file (past the ID3 tag and any Info frame). */
    final long audioStart;
    final double meanFrameBytes;
    final int samplesPerFrame;
    final int sampleRate;
    final int bitrateKbps;
    final int version;
    /** Whether every frame has the same length but for padding (`expected`, `frameStart`); false for a Xing (VBR) file. */
    final boolean constant;

    private Mp3Layout(long audioStart, double meanFrameBytes, int samplesPerFrame, int sampleRate, int bitrateKbps, int version, boolean constant) {
        this.audioStart = audioStart;
        this.meanFrameBytes = meanFrameBytes;
        this.samplesPerFrame = samplesPerFrame;
        this.sampleRate = sampleRate;
        this.bitrateKbps = bitrateKbps;
        this.version = version;
        this.constant = constant;
    }

    /** The ID3v2 tag's length from the file's first 10 bytes (0 when there is none): where the frames begin. */
    static long id3Length(byte[] head) {
        if (head.length < 10 || head[0] != 'I' || head[1] != 'D' || head[2] != '3') return 0;
        long size = ((head[6] & 0x7fL) << 21) | ((head[7] & 0x7fL) << 14) | ((head[8] & 0x7fL) << 7) | (head[9] & 0x7fL);
        boolean footer = (head[5] & 0x10) != 0;
        return 10 + size + (footer ? 10 : 0);
    }

    /** A Layer III frame header at `at`: {version, sampleRate, bitrateKbps, samplesPerFrame, bytes, mono}, or null. */
    static int[] frameAt(byte[] bytes, int at) {
        if (at < 0 || at + 4 > bytes.length) return null;
        if ((bytes[at] & 0xff) != 0xff || (bytes[at + 1] & 0xe0) != 0xe0) return null;
        int version = (bytes[at + 1] >> 3) & 0x03;
        int layer = (bytes[at + 1] >> 1) & 0x03;
        int bitrateIndex = (bytes[at + 2] >> 4) & 0x0f;
        int rateIndex = (bytes[at + 2] >> 2) & 0x03;
        int padding = (bytes[at + 2] >> 1) & 0x01;
        int[] rates = SAMPLE_RATES[version];
        if (rates == null || layer != 1 || rateIndex == 3 || bitrateIndex == 0 || bitrateIndex == 15) return null;
        int sampleRate = rates[rateIndex];
        int bitrate = (version == 3 ? BITRATES_V1 : BITRATES_V2)[bitrateIndex];
        int samples = version == 3 ? 1152 : 576;
        int length = (int) (((samples / 8L) * bitrate * 1000) / sampleRate) + padding;
        int mono = ((bytes[at + 3] >> 6) & 0x03) == 3 ? 1 : 0;
        return new int[] { version, sampleRate, bitrate, samples, length, mono };
    }

    /**
     * The layout of the file from `head`, bytes read from `headStart` (the end
     * of the ID3 tag) on, or null for a head that holds no frame. A Xing (VBR)
     * file's is not `constant`: its bitrate and mean frame length describe
     * only its first audio frame.
     */
    static Mp3Layout read(byte[] head, long headStart) {
        int at = 0;
        while (at + 4 <= head.length && frameAt(head, at) == null) at += 1;
        int[] first = frameAt(head, at);
        if (first == null) return null;
        boolean mono = first[5] == 1;
        int sideInfo = first[0] == 3 ? (mono ? 17 : 32) : (mono ? 9 : 17);
        String tag = tagAt(head, at + 4 + sideInfo);
        // An Info or Xing frame holds no audio: the music starts at the frame after it, whose bitrate is the file's (LAME
        // writes the tag frame at whatever bitrate holds the tag).
        boolean tagged = "Info".equals(tag) || "Xing".equals(tag);
        int[] audio = tagged ? frameAt(head, at + first[4]) : first;
        if (audio == null || audio[1] != first[1] || audio[0] != first[0]) return null;
        double mean = ((audio[3] / 8.0) * audio[2] * 1000) / audio[1];
        return new Mp3Layout(headStart + at + (tagged ? first[4] : 0), mean, audio[3], audio[1], audio[2], audio[0], !"Xing".equals(tag));
    }

    private static String tagAt(byte[] head, int at) {
        if (at < 0 || at + 4 > head.length) return "";
        return new String(head, at, 4, java.nio.charset.StandardCharsets.ISO_8859_1);
    }

    /** Where audio frame `k`'s header is expected; a window from `expected(k) - SEARCH_BYTES` of `windowBytes()` holds it. */
    long expected(long k) {
        return audioStart + (long) Math.floor(k * meanFrameBytes);
    }

    int windowBytes() {
        return 2 * SEARCH_BYTES + 3 * (int) Math.ceil(meanFrameBytes) + 8;
    }

    /**
     * The byte where audio frame `k` starts, found in `window` (bytes read
     * from `windowStart`): the header nearest the arithmetic position whose
     * parameters are the file's, with a second such header one frame later.
     * -1 when there is none, which a constant file never gives.
     */
    long frameStart(long k, byte[] window, long windowStart) {
        long expected = expected(k);
        long best = -1;
        for (int d = -SEARCH_BYTES; d <= SEARCH_BYTES; d += 1) {
            int at = (int) (expected + d - windowStart);
            int[] frame = frameAt(window, at);
            if (frame == null || frame[2] != bitrateKbps || frame[1] != sampleRate) continue;
            int[] next = frameAt(window, at + frame[4]);
            if (next == null || next[2] != bitrateKbps || next[1] != sampleRate) continue;
            if (best < 0 || Math.abs(d) < Math.abs(best - expected)) best = expected + d;
        }
        return best;
    }

    /** Audio frame `k`'s start time, in microseconds from the first audio frame. */
    long frameUs(long k) {
        return (k * samplesPerFrame * 1_000_000L) / sampleRate;
    }

    /** The audio frame holding `us` microseconds from the first audio frame. */
    long frameOf(long us) {
        return Math.max(0, (us * sampleRate) / (samplesPerFrame * 1_000_000L));
    }
}
