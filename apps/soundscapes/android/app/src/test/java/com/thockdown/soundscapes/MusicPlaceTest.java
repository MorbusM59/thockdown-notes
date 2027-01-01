package com.thockdown.soundscapes;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

/** When the place in the music is written (MusicPlace.isDue). */
public class MusicPlaceTest {
    @Test
    public void anotherSongAndASeekAreWrittenAtOnce() {
        MusicPlace at = new MusicPlace(1, 100);
        assertTrue(MusicPlace.isDue(null, 1, 0));
        assertTrue(MusicPlace.isDue(at, 2, 100));
        assertTrue(MusicPlace.isDue(at, 1, 20));
        assertTrue(MusicPlace.isDue(at, 1, 300));
        assertFalse(MusicPlace.isDue(at, 1, 101));
    }

    /** Reported every second for ten minutes, the place on disk is never far behind and seldom written. */
    @Test
    public void aSongPlayingIsNeverFarAheadOfItsPlace() {
        MusicPlace written = null;
        int writes = 0;
        for (int second = 0; second <= 600; second += 1) {
            if (MusicPlace.isDue(written, 1, second)) {
                written = new MusicPlace(1, second);
                writes += 1;
            }
            assertTrue(second - written.seconds < MusicPlace.WRITE_EVERY_SEC);
        }
        assertEquals(41, writes);
    }
}
