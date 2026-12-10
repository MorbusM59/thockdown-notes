package com.thockdown.soundscapes;

import android.content.Context;
import android.net.Uri;
import java.io.IOException;
import java.io.InputStream;

/**
 * A song the phone cannot decode itself, as a 16-bit stereo WAV file read
 * from its first byte: what MusicFileServer serves the beat analysis for
 * such a song, since the WebView's decoders cannot read it either. The PCM
 * is FallbackSongDecoder's, the decoder playback uses, so the analysis reads
 * the samples that are played; and in a WAV a byte position IS a sample
 * position, so the analysis's range requests land exactly where they ask.
 *
 * The length is fixed by the container's stated duration before anything is
 * decoded (a WAV header must state it): audio past it is left out and audio
 * ending short of it is followed by silence, neither of which moves a sample.
 *
 * The WebView applies a request's range by SKIPPING the stream to its first
 * byte (MusicFileServer), so `skip` only moves the position and decoding
 * starts where the first byte is read, by an exact seek.
 */
final class FallbackWavStream extends InputStream {
    static final int HEADER_BYTES = 44;

    private final FallbackSongDecoder decoder;
    private final byte[] header;
    private final long length;
    /** The byte the next read returns. */
    private long position = 0;
    /** The output frame the decoder reads next, or -1 before its first seek. */
    private long decoderFrame = -1;
    private final short[] slice = new short[4096 * 2];
    /** Decoded frames held, as bytes, from frame `bufferFrame`. */
    private final byte[] buffer = new byte[4096 * 4];
    private long bufferFrame = 0;
    private int bufferBytes = 0;

    /** The WAV's total length in bytes for `decoder`, or -1 when its container states no duration. */
    static long lengthOf(FallbackSongDecoder decoder) {
        long frames = decoder.frames();
        return frames < 0 ? -1 : HEADER_BYTES + frames * 4;
    }

    FallbackWavStream(Context context, Uri uri) throws IOException {
        decoder = new FallbackSongDecoder(context, uri, 0);
        length = lengthOf(decoder);
        if (length < 0) {
            decoder.close();
            throw new IOException("No stated duration: " + uri);
        }
        header = headerOf(decoder.sampleRate(), length - HEADER_BYTES);
    }

    /** Whether a response took this stream (MusicFileServer closes it otherwise). */
    boolean handedOver = false;

    long length() {
        return length;
    }

    private static byte[] headerOf(int rate, long dataBytes) {
        java.nio.ByteBuffer bytes = java.nio.ByteBuffer.allocate(HEADER_BYTES).order(java.nio.ByteOrder.LITTLE_ENDIAN);
        int data = (int) Math.min(dataBytes, 0xFFFFFFFFL - 36);
        bytes.put(new byte[] { 'R', 'I', 'F', 'F' }).putInt(36 + data).put(new byte[] { 'W', 'A', 'V', 'E' });
        bytes.put(new byte[] { 'f', 'm', 't', ' ' }).putInt(16).putShort((short) 1).putShort((short) 2);
        bytes.putInt(rate).putInt(rate * 4).putShort((short) 4).putShort((short) 16);
        bytes.put(new byte[] { 'd', 'a', 't', 'a' }).putInt(data);
        return bytes.array();
    }

    @Override
    public int read() throws IOException {
        byte[] one = new byte[1];
        return read(one, 0, 1) < 1 ? -1 : one[0] & 0xFF;
    }

    @Override
    public int read(byte[] out, int offset, int count) throws IOException {
        if (position >= length) return -1;
        count = (int) Math.min(count, length - position);
        int written = 0;
        while (written < count) {
            if (position < HEADER_BYTES) {
                out[offset + written] = header[(int) position];
                position += 1;
                written += 1;
                continue;
            }
            long frame = (position - HEADER_BYTES) / 4;
            if (frame < bufferFrame || frame >= bufferFrame + bufferBytes / 4) fill(frame);
            int at = (int) (position - HEADER_BYTES - bufferFrame * 4);
            int take = Math.min(count - written, bufferBytes - at);
            System.arraycopy(buffer, at, out, offset + written, take);
            position += take;
            written += take;
        }
        return written;
    }

    /** Fills the buffer from `frame`: seeking only where reading on would not get there. */
    private void fill(long frame) throws IOException {
        if (decoderFrame != frame) {
            decoder.seekFrame(frame);
            decoderFrame = frame;
        }
        int frames = decoder.read(slice);
        // Past the decoded end: silence up to the stated length.
        if (frames == 0) {
            frames = slice.length / 2;
            java.util.Arrays.fill(slice, (short) 0);
        }
        for (int index = 0; index < frames * 2; index += 1) {
            buffer[index * 2] = (byte) slice[index];
            buffer[index * 2 + 1] = (byte) (slice[index] >> 8);
        }
        bufferFrame = frame;
        bufferBytes = frames * 4;
        decoderFrame = frame + frames;
    }

    @Override
    public long skip(long count) {
        long skipped = Math.max(0, Math.min(count, length - position));
        position += skipped;
        return skipped;
    }

    @Override
    public int available() {
        return (int) Math.min(Integer.MAX_VALUE, Math.max(0, length - position));
    }

    @Override
    public void close() {
        decoder.close();
    }
}
