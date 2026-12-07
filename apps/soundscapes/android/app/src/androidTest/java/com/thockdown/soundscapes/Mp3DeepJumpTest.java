package com.thockdown.soundscapes;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import android.content.Context;
import android.net.Uri;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import org.junit.Test;
import org.junit.runner.RunWith;

/**
 * A DEEP JUMP into a long constant-bitrate mp3 plays exactly the music a play
 * from the start reaches at that time, sample for sample, through the
 * platform's real extractor and decoder. The platform seeks such a file by
 * its Info frame's table of contents, which lands seconds away in a long file
 * while stamping the samples with the time asked for (docs/beat-sync-history.md,
 * 2026-11-29: about 10 s off at 1:21:30 of a 1:47:33 mix); SongDecoder jumps
 * to the exact frame instead (`Mp3Layout`).
 *
 * The file is built here from a short LAME seed (assets/seed-cbr128.mp3): a
 * large ID3 tag (a cover image's worth, as in the file that failed), the
 * seed's Info frame with its frame count, byte count and table of contents
 * rewritten for the long file, then the seed's audio frames over and over.
 * The reference is the same file decoded from its start, which involves no
 * seek at all.
 */
@RunWith(AndroidJUnit4.class)
public class Mp3DeepJumpTest {
    private static final int ID3_BYTES = 369_189;
    /** About 25 minutes: table-of-contents steps of 15 s, so the platform's seek misses by seconds. */
    private static final int REPEATS = 300;
    /** Whole seconds, so that the time's sample is exact: a few seconds in, minutes in, and near the end. */
    private static final int[] JUMPS_SEC = { 3, 61, 777, 1199, 1490 };
    private static final int COMPARE_FRAMES = 44100;
    /** The reference holds this much before each jump's time too, so a jump that landed elsewhere is found and its miss reported. */
    private static final int LEAD_FRAMES = 2 * 44100;

    @Test
    public void aDeepJumpPlaysWhatPlayingFromTheStartReaches() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        byte[] seed = read(InstrumentationRegistry.getInstrumentation().getContext().getAssets().open("seed-cbr128.mp3"));
        File file = new File(context.getCacheDir(), "long-cbr.mp3");
        long seconds = write(file, seed);
        assertJumpsExact(context, Uri.fromFile(file), seconds, false);
    }

    /**
     * The same for a VARIABLE-bitrate file (a Xing frame, frames of every
     * bitrate), whose frames no arithmetic finds: the jump goes by the song's
     * frame index (`Mp3FrameIndex`). The first jump is asked before anything
     * built it, so it waits for the index; every jump must be the exact one.
     */
    @Test
    public void aDeepJumpInAVariableBitrateFilePlaysWhatPlayingFromTheStartReaches() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        byte[] seed = read(InstrumentationRegistry.getInstrumentation().getContext().getAssets().open("seed-vbr.mp3"));
        File file = new File(context.getCacheDir(), "long-vbr.mp3");
        long seconds = writeVbr(file, seed);
        // Nothing has prepared this song, so the first jump comes before its index exists: it must wait for it and
        // land exactly, not fall back to the platform's seek.
        assertJumpsExact(context, Uri.fromFile(file), seconds, true);
    }

    private static void assertJumpsExact(Context context, Uri uri, long seconds, boolean requireExactSeek) throws Exception {
        int last = JUMPS_SEC[JUMPS_SEC.length - 1];
        assertTrue("file long enough", seconds > last + 2);
        short[][] reference = windowsFromStart(context, uri);
        StringBuilder report = new StringBuilder();
        boolean exact = true;
        for (int which = 0; which < JUMPS_SEC.length; which += 1) {
            int jump = JUMPS_SEC[which];
            boolean[] exactSeek = new boolean[1];
            short[] jumped = decode(context, uri, jump * 1_000_000L, COMPARE_FRAMES, exactSeek);
            short[] whole = reference[which];
            int from = LEAD_FRAMES * 2;
            int differ = 0;
            int firstDiffer = -1;
            for (int index = 0; index < COMPARE_FRAMES * 2; index += 1) {
                if (jumped[index] != whole[from + index]) {
                    differ += 1;
                    if (firstDiffer < 0) firstDiffer = index / 2;
                }
            }
            report.append(' ').append(jump).append("s:").append(differ).append(" differ from frame ").append(firstDiffer)
                .append(exactSeek[0] ? ", exact seek" : ", platform seek").append(", lands ").append(miss(jumped, whole)).append(" frames off;");
            exact &= differ == 0 && (exactSeek[0] || !requireExactSeek);
        }
        assertTrue("every jump is sample-exact:" + report, exact);
    }

    /** The music at each jump's time, `COMPARE_FRAMES` of it, from ONE decode of the file from its start (no seek). */
    private static short[][] windowsFromStart(Context context, Uri uri) throws Exception {
        short[][] windows = new short[JUMPS_SEC.length][(LEAD_FRAMES + 2 * COMPARE_FRAMES) * 2];
        long end = (long) (JUMPS_SEC[JUMPS_SEC.length - 1] * 44100 + 2 * COMPARE_FRAMES) * 2;
        long position = 0;
        try (SongDecoder decoder = new SongDecoder(context, uri, 0)) {
            while (position < end && !decoder.finished()) {
                short[] next = decoder.next();
                for (int which = 0; which < JUMPS_SEC.length; which += 1) {
                    long from = ((long) JUMPS_SEC[which] * 44100 - LEAD_FRAMES) * 2;
                    long lo = Math.max(from, position);
                    long hi = Math.min(from + windows[which].length, position + next.length);
                    for (long index = lo; index < hi; index += 1) windows[which][(int) (index - from)] = next[(int) (index - position)];
                }
                position += next.length;
            }
        }
        assertTrue("decoded to the last jump from the start", position >= end);
        return windows;
    }

    /**
     * Where in the reference window the jumped music actually is, relative to
     * where it should be: the lag at which its first 2048 frames (from frame
     * 4096 on, past any settling) are closest. Diagnostic only.
     */
    private static String miss(short[] jumped, short[] window) {
        int probe = 4096;
        int length = 2048;
        long best = Long.MAX_VALUE;
        int bestLag = 0;
        for (int start = 0; start + probe + length <= window.length / 2; start += 1) {
            long error = 0;
            for (int index = 0; index < length && error < best; index += 1) {
                long d = jumped[(probe + index) * 2] - window[(start + probe + index) * 2];
                error += d * d;
            }
            if (error < best) {
                best = error;
                bestLag = start - LEAD_FRAMES;
            }
        }
        return bestLag + " (residual " + best + ")";
    }

    /** `frames` stereo frames decoded from `startUs` on. */
    private static short[] decode(Context context, Uri uri, long startUs, long frames, boolean[] exactSeek) throws Exception {
        short[] out = new short[(int) (frames * 2)];
        int filled = 0;
        try (SongDecoder decoder = new SongDecoder(context, uri, startUs)) {
            assertEquals(44100, decoder.sampleRate());
            exactSeek[0] = decoder.jumped();
            while (filled < out.length && !decoder.finished()) {
                short[] next = decoder.next();
                int taken = Math.min(next.length, out.length - filled);
                System.arraycopy(next, 0, out, filled, taken);
                filled += taken;
            }
        }
        assertEquals("decoded enough from " + startUs + " us", out.length, filled);
        return out;
    }

    /** The long file from `seed`; returns its length in seconds. */
    private static long write(File file, byte[] seed) throws Exception {
        int info = 0;
        int infoLength = frameLength(seed, info);
        int audio = info + infoLength;
        // A whole number of the encoder's padding cycles, so the tiled file is as constant as an encoded one (each
        // frame within a byte of k x the mean length): 128 kbit/s at 44.1 kHz is 20480/49 bytes a frame, a cycle of
        // 49 frames. A tile of any other length drifts, and is a fixture the arithmetic is right to refuse.
        int perSeed = 0;
        int tileBytes = 0;
        for (int at = audio, count = 0; at < seed.length && Mp3Layout.frameAt(seed, at) != null; count += 1) {
            at += frameLength(seed, at);
            if ((count + 1) % 49 == 0) {
                perSeed = count + 1;
                tileBytes = at - audio;
            }
        }
        assertTrue("seed holds a padding cycle", perSeed >= 98);
        assertEquals(20480L * perSeed / 49, tileBytes);
        byte[] frames = new byte[tileBytes];
        System.arraycopy(seed, audio, frames, 0, frames.length);
        long frameCount = (long) perSeed * REPEATS;
        long audioBytes = (long) frames.length * REPEATS;
        long streamBytes = infoLength + audioBytes;

        byte[] infoFrame = new byte[infoLength];
        System.arraycopy(seed, info, infoFrame, 0, infoLength);
        int tag = 4 + 32;
        assertEquals("Info", new String(infoFrame, tag, 4, "ISO-8859-1"));
        assertEquals(0x0f, infoFrame[tag + 7]);
        putInt(infoFrame, tag + 8, frameCount);
        putInt(infoFrame, tag + 12, streamBytes);
        // LAME's table: the byte, as a share of 256 of the stream, where each percent of the time begins.
        for (int percent = 0; percent < 100; percent += 1) {
            long frame = (frameCount * percent) / 100;
            long byteAt = infoLength + (frame / perSeed) * frames.length + offsetOfFrame(frames, (int) (frame % perSeed));
            infoFrame[tag + 16 + percent] = (byte) Math.min(255, (byteAt * 256) / streamBytes);
        }

        try (OutputStream out = new FileOutputStream(file)) {
            byte[] id3 = new byte[ID3_BYTES];
            int size = ID3_BYTES - 10;
            id3[0] = 'I';
            id3[1] = 'D';
            id3[2] = '3';
            id3[3] = 3;
            id3[6] = (byte) ((size >> 21) & 0x7f);
            id3[7] = (byte) ((size >> 14) & 0x7f);
            id3[8] = (byte) ((size >> 7) & 0x7f);
            id3[9] = (byte) (size & 0x7f);
            out.write(id3);
            out.write(infoFrame);
            for (int repeat = 0; repeat < REPEATS; repeat += 1) out.write(frames);
        }
        return (frameCount * 1152) / 44100;
    }

    /**
     * A long VBR file from `seed` (a LAME Xing frame, then audio frames of
     * many bitrates): the seed's audio frames over and over behind the same
     * large ID3 tag, its Xing frame's frame count, byte count and table of
     * contents rewritten for the long file. Returns its length in seconds.
     */
    private static long writeVbr(File file, byte[] seed) throws Exception {
        int xingLength = frameLength(seed, 0);
        int tag = 4 + 32;
        assertEquals("Xing", new String(seed, tag, 4, "ISO-8859-1"));
        assertEquals(0x0f, seed[tag + 7]);
        int audio = xingLength;
        int perSeed = 0;
        int at = audio;
        while (at + 4 <= seed.length && Mp3Layout.frameAt(seed, at) != null) {
            at += frameLength(seed, at);
            perSeed += 1;
        }
        byte[] frames = new byte[at - audio];
        System.arraycopy(seed, audio, frames, 0, frames.length);
        int repeats = (int) Math.ceil(1505.0 * 44100 / 1152 / perSeed);
        long frameCount = (long) perSeed * repeats;
        long streamBytes = xingLength + (long) frames.length * repeats;
        byte[] xing = new byte[xingLength];
        System.arraycopy(seed, 0, xing, 0, xingLength);
        putInt(xing, tag + 8, frameCount);
        putInt(xing, tag + 12, streamBytes);
        for (int percent = 0; percent < 100; percent += 1) {
            long frame = (frameCount * percent) / 100;
            long byteAt = xingLength + (frame / perSeed) * frames.length + offsetOfFrame(frames, (int) (frame % perSeed));
            xing[tag + 16 + percent] = (byte) Math.min(255, (byteAt * 256) / streamBytes);
        }
        try (OutputStream out = new FileOutputStream(file)) {
            byte[] id3 = new byte[ID3_BYTES];
            int size = ID3_BYTES - 10;
            id3[0] = 'I';
            id3[1] = 'D';
            id3[2] = '3';
            id3[3] = 3;
            id3[6] = (byte) ((size >> 21) & 0x7f);
            id3[7] = (byte) ((size >> 14) & 0x7f);
            id3[8] = (byte) ((size >> 7) & 0x7f);
            id3[9] = (byte) (size & 0x7f);
            out.write(id3);
            out.write(xing);
            for (int repeat = 0; repeat < repeats; repeat += 1) out.write(frames);
        }
        return (frameCount * 1152) / 44100;
    }

    private static int offsetOfFrame(byte[] frames, int index) {
        int at = 0;
        for (int count = 0; count < index; count += 1) at += frameLength(frames, at);
        return at;
    }

    private static int frameLength(byte[] bytes, int at) {
        int[] frame = Mp3Layout.frameAt(bytes, at);
        if (frame == null) throw new IllegalStateException("no frame at " + at);
        return frame[4];
    }

    private static void putInt(byte[] bytes, int at, long value) {
        bytes[at] = (byte) (value >>> 24);
        bytes[at + 1] = (byte) (value >>> 16);
        bytes[at + 2] = (byte) (value >>> 8);
        bytes[at + 3] = (byte) value;
    }

    private static byte[] read(InputStream in) throws Exception {
        try (InputStream stream = in) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[65536];
            for (int read; (read = stream.read(buffer)) > 0; ) out.write(buffer, 0, read);
            return out.toByteArray();
        }
    }
}
