package com.thockdown.soundscapes;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.Test;
import static org.junit.Assert.*;

public class TrackArtworkTest {
    @Test public void warmSharesPositiveAndMissingResultsAcrossFolders() {
        List<String> reads = new ArrayList<>();
        byte[] image = {1};
        TrackArtwork cache = new TrackArtwork(path -> {
            reads.add(path);
            return path.equals("cover") ? image : TrackArtwork.missing();
        });
        CarLibrary.Row parent = new CarLibrary.Row("parent", null, "folder", "parent");
        CarLibrary.Row child = new CarLibrary.Row("child", null, "folder", "child");
        parent.tracks.addAll(Arrays.asList("none", "second", "cover", "later"));
        child.tracks.addAll(Arrays.asList("cover", "later"));
        cache.warm(Arrays.asList(parent, child), 0);
        assertEquals(Arrays.asList("none", "cover", "second"), reads);
        assertSame(image, cache.first(parent.tracks));
        assertSame(image, cache.first(child.tracks));
        assertEquals(3, reads.size());
    }

    @Test public void slowFolderDoesNotBlockAnotherAndSameFileIsShared() throws Exception {
        CountDownLatch started = new CountDownLatch(1), release = new CountDownLatch(1);
        AtomicInteger slowReads = new AtomicInteger();
        TrackArtwork cache = new TrackArtwork(path -> {
            if ("slow".equals(path)) {
                slowReads.incrementAndGet();
                started.countDown();
                try { release.await(5, TimeUnit.SECONDS); } catch (InterruptedException stopped) { return null; }
            }
            return new byte[]{1};
        });
        FutureTask<byte[]> first = new FutureTask<>(() -> cache.first(Arrays.asList("slow")));
        FutureTask<byte[]> same = new FutureTask<>(() -> cache.first(Arrays.asList("slow")));
        FutureTask<byte[]> fast = new FutureTask<>(() -> cache.first(Arrays.asList("fast")));
        new Thread(first).start();
        try {
            assertTrue(started.await(2, TimeUnit.SECONDS));
            new Thread(same).start();
            new Thread(fast).start();
            assertNotNull(fast.get(2, TimeUnit.SECONDS));
        } finally {
            release.countDown();
        }
        assertSame(first.get(), same.get());
        assertEquals(1, slowReads.get());
    }

    @Test public void speculativeReadsAreBounded() {
        AtomicInteger reads = new AtomicInteger();
        TrackArtwork cache = new TrackArtwork(path -> {
            reads.incrementAndGet();
            return TrackArtwork.missing();
        });
        CarLibrary.Row row = new CarLibrary.Row("folder", null, "folder", "folder");
        for (int i = 0; i < 1000; i++) row.tracks.add("file" + i);
        cache.warm(Arrays.asList(row), 0);
        assertEquals(64, reads.get());
    }
}
