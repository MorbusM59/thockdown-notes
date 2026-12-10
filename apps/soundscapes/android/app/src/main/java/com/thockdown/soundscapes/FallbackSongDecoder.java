package com.thockdown.soundscapes;

import android.content.Context;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import java.io.IOException;

/**
 * A song the phone cannot decode itself, decoded by the app's own FFmpeg
 * build (libsongfallback.so: app/src/main/cpp/songFallback.c, built with
 * only these formats by apps/soundscapes/android/ffmpeg/buildFfmpeg.sh).
 * Its output is SongDecoder's: 16-bit interleaved stereo at the file's rate
 * (DSD's at 88.2 kHz), and a seek lands on the exact frame asked for
 * (songFallback.h).
 *
 * It also serves the beat analysis's copy of the song (MusicFileServer's
 * WAV), so the analysis reads the very samples that are played.
 */
final class FallbackSongDecoder implements SongStream {
    static {
        System.loadLibrary("songfallback");
    }

    /** Frames decoded per `next`. */
    private static final int SLICE_FRAMES = 4096;

    private long handle;
    private final int rate;
    private final String codec;
    private final short[] slice = new short[SLICE_FRAMES * 2];
    private boolean finished = false;

    FallbackSongDecoder(Context context, Uri uri, long startUs) throws IOException {
        // The native side keeps its own duplicate of the descriptor; this one is closed at once.
        try (ParcelFileDescriptor file = context.getContentResolver().openFileDescriptor(uri, "r")) {
            if (file == null) throw new IOException("Cannot open " + uri);
            handle = nativeOpen(file.getFd());
        }
        rate = nativeRate(handle);
        codec = nativeCodec(handle);
        if (startUs > 0) {
            try {
                seekFrame(Math.round(startUs * (double) rate / 1_000_000.0));
            } catch (IOException failure) {
                close();
                throw failure;
            }
        }
    }

    /** Moves to output frame `frame` (the song's frame at the output rate). */
    void seekFrame(long frame) throws IOException {
        if (nativeSeek(handle, frame) < 0) throw new IOException("Cannot seek to frame " + frame);
        finished = false;
    }

    /** The song's length in output frames as its container states it, or -1. */
    long frames() {
        return nativeFrames(handle);
    }

    /** Up to `out.length / 2` frames into `out`: the count, 0 at the song's end (also on an error that ends it). */
    int read(short[] out) {
        if (finished) return 0;
        int frames = nativeRead(handle, out);
        if (frames <= 0) {
            finished = true;
            return 0;
        }
        return frames;
    }

    @Override
    public int sampleRate() {
        return rate;
    }

    @Override
    public boolean finished() {
        return finished;
    }

    @Override
    public short[] next() {
        int frames = read(slice);
        return frames == 0 ? new short[0] : java.util.Arrays.copyOf(slice, frames * 2);
    }

    @Override
    public String formatText() {
        return "ffmpeg " + codec;
    }

    @Override
    public void close() {
        if (handle != 0) nativeClose(handle);
        handle = 0;
    }

    private static native long nativeOpen(int fd) throws IOException;
    private static native int nativeRate(long handle);
    private static native long nativeFrames(long handle);
    private static native String nativeCodec(long handle);
    private static native int nativeSeek(long handle, long frame);
    private static native int nativeRead(long handle, short[] out);
    private static native void nativeClose(long handle);
}
