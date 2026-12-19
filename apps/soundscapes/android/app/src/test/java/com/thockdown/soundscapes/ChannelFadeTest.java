package com.thockdown.soundscapes;

import static org.junit.Assert.*;
import org.junit.Test;

public class ChannelFadeTest {
    @Test public void endsExactlyAtSilenceAcrossDeviceRates() {
        for (int rate : new int[] { 44100, 48000, 96000 }) {
            Fades.Silence fade = new Fades.Silence(rate);
            float gain = 0.63f;
            fade.start(gain);
            int frames = rate / 20;
            for (int i = 1; i <= frames; i++) {
                assertTrue(fade.active());
                float next = fade.next();
                assertEquals(Fades.level(0.63f, 0f, (double) i / frames), next, 1e-7f);
                assertTrue(next <= gain && next >= 0);
                gain = next;
            }
            assertEquals(0f, gain, 0f);
            assertFalse(fade.active());
            fade.start(1f);
            fade.cancel();
            assertFalse(fade.active());
        }
    }
}
