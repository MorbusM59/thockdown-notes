package com.thockdown.soundscapes;

import static org.junit.Assert.assertEquals;

import org.junit.Test;

/** SongDecoder.atRate: an HE-AAC song stated at half the rate it decodes to ends at its end, not halfway. */
public class SongDecoderRateTest {
    @Test
    public void aFrameCountIsTheSameMomentAtAnotherRate() {
        assertEquals(480_000, SongDecoder.atRate(240_000, 24_000, 48_000));
        assertEquals(240_000, SongDecoder.atRate(240_000, 44_100, 44_100));
        assertEquals(0, SongDecoder.atRate(0, 22_050, 44_100));
    }
}
