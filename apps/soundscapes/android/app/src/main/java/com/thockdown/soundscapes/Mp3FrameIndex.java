package com.thockdown.soundscapes;

import android.content.Context;
import android.net.Uri;
import android.os.ParcelFileDescriptor;

import java.io.FileInputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Where a VARIABLE-bitrate mp3's audio frames are, so that a jump lands on the
 * exact frame. A Xing file's frames differ in length, so no arithmetic finds
 * frame k (`Mp3Layout`'s is for constant files), and the platform's seek goes
 * by the Xing frame's 100-step table of contents, landing more than a second
 * from the time asked for while stamping the samples with that time
 * (docs/beat-sync-history.md, 2026-12-07).
 *
 * The index is built ONCE per song, off the playback path, when the song is
 * started or prepared as the next one (`prepare`): one pass over the frame
 * headers, each read for its length and skipped. It keeps the byte of every
 * `STRIDE`th frame, about one a second, so a jump looks up its second and
 * steps at most `STRIDE - 1` headers from there. A jump before the index is
 * ready uses the platform's seek, as before; only the last few songs' indexes
 * are kept (`KEPT`). Constant-bitrate files and other formats are not indexed:
 * their first bytes say so, and nothing more is read.
 */
final class Mp3FrameIndex {
    /** Frames between kept entries: 32 frames of 1152 samples is 0.84 s at 44.1 kHz. */
    static final int STRIDE = 32;
    /** Indexes kept: the playing song, the next, and the one before (a jump back after a skip). */
    private static final int KEPT = 3;
    /** Bytes read at a time while walking the headers. */
    private static final int CHUNK = 64 * 1024;

    private static final ExecutorService BUILD = Executors.newSingleThreadExecutor(runnable -> {
        Thread thread = new Thread(runnable, "mp3-frame-index");
        thread.setPriority(Thread.MIN_PRIORITY);
        return thread;
    });
    private static final Map<String, Mp3FrameIndex> READY = new LinkedHashMap<String, Mp3FrameIndex>(KEPT + 1, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, Mp3FrameIndex> eldest) {
            return size() > KEPT;
        }
    };
    /** Songs queued or being built, so that a song prepared and then started is walked once. */
    private static final java.util.Set<String> PENDING = new java.util.HashSet<>();

    /** Waits for every index queued so far to be built: for tests, which must jump only once the index is there. */
    static void awaitBuilds() throws Exception {
        BUILD.submit(() -> { }).get();
    }

    /** The byte of audio frame `k x STRIDE`, for every k up to the last whole frame walked. */
    private final long[] strideBytes;
    /** Audio frames walked: frame `frames - 1` is the last whose length the file holds in full. */
    final long frames;

    private Mp3FrameIndex(long[] strideBytes, long frames) {
        this.strideBytes = strideBytes;
        this.frames = frames;
    }

    /** The song's index if it is built, else null (the jump then uses the platform's seek). */
    static Mp3FrameIndex ready(Uri uri) {
        synchronized (READY) {
            return READY.get(uri.toString());
        }
    }

    /** Builds the song's index in the background if it is a Xing mp3 and is neither built nor queued. */
    static void prepare(Context context, Uri uri) {
        String key = uri.toString();
        synchronized (READY) {
            if (READY.containsKey(key) || !PENDING.add(key)) return;
        }
        Context app = context.getApplicationContext();
        BUILD.execute(() -> {
            Mp3FrameIndex built = null;
            try {
                built = build(app, uri);
            } catch (Exception unreadable) {
                // No index: a jump in this song uses the platform's seek.
            }
            synchronized (READY) {
                PENDING.remove(key);
                if (built != null) READY.put(key, built);
            }
        });
    }

    private static Mp3FrameIndex build(Context context, Uri uri) throws IOException {
        try (ParcelFileDescriptor file = context.getContentResolver().openFileDescriptor(uri, "r")) {
            if (file == null) return null;
            try (FileInputStream stream = new FileInputStream(file.getFileDescriptor())) {
                FileChannel channel = stream.getChannel();
                long tagEnd = Mp3Layout.id3Length(read(channel, 0, 10));
                Mp3Layout layout = Mp3Layout.read(read(channel, tagEnd, Mp3Layout.HEAD_BYTES), tagEnd);
                if (layout == null || layout.constant) return null;
                return walk(channel, layout);
            }
        }
    }

    /**
     * Walks the frame headers from the first audio frame, each of the file's
     * version and sample rate and whole within the file, and stops at the
     * first that is not (an ID3v1 or APE tag at the end, or damage).
     */
    static Mp3FrameIndex walk(FileChannel channel, Mp3Layout layout) throws IOException {
        long size = channel.size();
        long[] kept = new long[1024];
        long frames = 0;
        long at = layout.audioStart;
        byte[] chunk = new byte[CHUNK];
        long chunkStart = -1;
        int chunkLength = 0;
        while (at + 4 <= size) {
            if (chunkStart < 0 || at < chunkStart || at + 4 > chunkStart + chunkLength) {
                ByteBuffer buffer = ByteBuffer.wrap(chunk);
                chunkStart = at;
                chunkLength = 0;
                while (buffer.hasRemaining()) {
                    int read = channel.read(buffer, chunkStart + buffer.position());
                    if (read <= 0) break;
                }
                chunkLength = buffer.position();
                if (chunkLength < 4) break;
            }
            int[] frame = Mp3Layout.frameAt(chunk, (int) (at - chunkStart));
            if (frame == null || frame[0] != layout.version || frame[1] != layout.sampleRate || at + frame[4] > size) break;
            if (frames % STRIDE == 0) {
                int slot = (int) (frames / STRIDE);
                if (slot == kept.length) kept = java.util.Arrays.copyOf(kept, kept.length * 2);
                kept[slot] = at;
            }
            frames += 1;
            at += frame[4];
        }
        if (frames == 0) return null;
        return new Mp3FrameIndex(java.util.Arrays.copyOf(kept, (int) ((frames + STRIDE - 1) / STRIDE)), frames);
    }

    /**
     * The byte where audio frame `k` starts: its stride entry, then the headers
     * after it stepped over, read from `channel`. -1 past the frames walked.
     */
    long frameStart(long k, FileChannel channel) throws IOException {
        if (k < 0 || k >= frames) return -1;
        long at = strideBytes[(int) (k / STRIDE)];
        for (long step = k % STRIDE; step > 0; step -= 1) {
            int[] frame = Mp3Layout.frameAt(read(channel, at, 4), 0);
            if (frame == null) return -1;
            at += frame[4];
        }
        return at;
    }

    private static byte[] read(FileChannel channel, long position, int length) throws IOException {
        ByteBuffer buffer = ByteBuffer.allocate(length);
        while (buffer.hasRemaining()) {
            int read = channel.read(buffer, position + buffer.position());
            if (read <= 0) break;
        }
        return java.util.Arrays.copyOf(buffer.array(), buffer.position());
    }
}
