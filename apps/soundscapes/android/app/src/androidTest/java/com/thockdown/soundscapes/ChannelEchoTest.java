package com.thockdown.soundscapes;

import static org.junit.Assert.assertEquals;

import android.content.Context;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.util.ArrayList;
import java.util.List;
import org.junit.Test;
import org.junit.runner.RunWith;

/**
 * The page's own channel switch is not echoed back to it
 * (SoundscapeSession.setChannel's `announce`). The page switches the channel
 * in together with a play whose native half arrives only once its engine has
 * opened a playback; an echo sent before that carried the regular mode from
 * before the play, the page followed it back to paused, and a soundscape
 * switched into a playing mix stayed silent until play was pressed twice.
 * A switch from the car or a widget, which the page did not make, is
 * announced.
 */
@RunWith(AndroidJUnit4.class)
public class ChannelEchoTest {
    @Test
    public void thePagesOwnSwitchIsNotEchoedAndAControlsIs() {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        SoundscapeSession session = SoundscapeSession.get(context);
        List<Boolean> reported = new ArrayList<>();
        SoundscapeSession.Listener listener = new SoundscapeSession.Listener() {
            @Override public void onChanged(SoundscapeSession.State state) { reported.add(state.channel); }
            @Override public void onCountdown(long endsAtMs) {}
            @Override public void onFailure(String message) {}
            @Override public void onVisuals(String visualsJson, long playheadFrame, int sampleRate, long heardNanos) {}
        };
        boolean before = session.channelOn();
        session.setListener(listener);
        try {
            session.setChannel(false, false);
            session.setChannel(true, false);
            assertEquals("the page's own switches were echoed", 0, reported.size());
            session.setChannel(false, true);
            assertEquals("a control's switch was not announced", 1, reported.size());
            assertEquals(false, reported.get(0));
        } finally {
            session.clearListener(listener);
            session.setChannel(before, false);
        }
    }
}
