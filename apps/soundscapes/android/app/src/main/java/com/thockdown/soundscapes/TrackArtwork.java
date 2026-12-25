package com.thockdown.soundscapes;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.FutureTask;
import java.util.concurrent.Semaphore;
import java.util.function.Function;

/** One read per track shared by albums, ancestor folders and background lookahead. */
final class TrackArtwork {
    private static final byte[] MISSING = new byte[0];
    private final LinkedHashMap<String, byte[]> cache = new LinkedHashMap<>(64, .75f, true);
    private final ConcurrentHashMap<String, FutureTask<byte[]>> loading = new ConcurrentHashMap<>();
    private final Semaphore decoders = new Semaphore(2, true);
    private final Function<String, byte[]> read;
    private int bytes;

    TrackArtwork(Function<String, byte[]> read) { this.read = read; }

    private synchronized byte[] cached(String path) { return cache.get(path); }

    synchronized void clear() {
        cache.clear();
        bytes = 0;
    }

    private synchronized void remember(String path, byte[] result) {
        cache.put(path, result);
        bytes += result.length;
        while (bytes > 8 * 1024 * 1024 || cache.size() > 4096) {
            bytes -= cache.remove(cache.keySet().iterator().next()).length;
        }
    }

    private byte[] load(String path) throws InterruptedException {
        byte[] existing = cached(path);
        if (existing != null) return existing;
        decoders.acquire();
        try {
            byte[] result = read.apply(path);
            // Null means a transient read failure. Only cache confirmed missing artwork.
            if (result != null) remember(path, result);
            return result;
        } finally {
            decoders.release();
        }
    }

    private byte[] get(String path) {
        byte[] hit = cached(path);
        if (hit != null) return hit;
        FutureTask<byte[]> task = loading.computeIfAbsent(path, key -> new FutureTask<>(() -> load(key)));
        try {
            task.run(); // Only the first caller executes the decoder.
            return task.get();
        } catch (InterruptedException stopped) {
            Thread.currentThread().interrupt();
        } catch (ExecutionException unavailable) {
            // Continue to the next candidate.
        } finally {
            if (task.isDone()) loading.remove(path, task);
        }
        return null;
    }

    byte[] first(List<String> files) {
        for (String file : files) {
            if (Thread.currentThread().isInterrupted()) break;
            byte[] result = get(file);
            if (result != null && result.length > 0) return result;
        }
        return null;
    }

    // Visit one candidate per row per pass. A large untagged parent must not starve its children.
    void warm(List<CarLibrary.Row> rows, int start) {
        int count = Math.min(16, rows.size() - start);
        if (count <= 0) return;
        boolean[] done = new boolean[count];
        int budget = 64;
        for (int depth = 0; budget > 0; depth++) {
            boolean more = false;
            for (int i = 0; i < count; i++) {
                List<String> files = rows.get(start + i).tracks;
                if (done[i] || depth >= files.size()) continue;
                if (Thread.currentThread().isInterrupted() || budget == 0) return;
                String file = files.get(depth);
                if (cached(file) == null) budget--;
                byte[] result = get(file);
                done[i] = result != null && result.length > 0;
                more |= !done[i];
            }
            if (!more) break;
        }
    }

    static byte[] missing() { return MISSING; }
}
