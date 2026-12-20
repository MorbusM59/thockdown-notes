package com.thockdown.soundscapes;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotEquals;

import android.content.Context;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import org.junit.Test;
import org.junit.runner.RunWith;

/**
 * The page following a soundscape chosen outside it (a preset, next from the
 * car) sends that soundscape as a pick of its own (SoundscapeEngine's
 * transition): the session has it in force already and starts nothing again.
 * Read from the timer, which every start of a soundscape begins afresh; a
 * pick of another soundscape must still do so.
 */
@RunWith(AndroidJUnit4.class)
public class SceneFollowTest {
    @Test
    public void thePagesEchoOfAChosenSoundscapeIsNoNewStart() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        SoundscapeSession session = SoundscapeSession.get(context);
        try {
            session.setChannel(true, false);
            session.setTimer(600, 5);
            SoundscapeSession.Entry chosen = session.entries().get(1);
            SoundscapeSession.Entry other = session.entries().get(2);
            session.restoreScene(chosen.id);
            long endsAt = session.state().endsAtMs;
            assertNotEquals("the soundscape did not start", -1, endsAt);
            Thread.sleep(1500);
            session.configure(chosen.configuration, 2);
            assertEquals("the page's echo started the soundscape again", endsAt, session.state().endsAtMs, 100.0);
            session.configure(other.configuration, 2);
            assertEquals("another soundscape picked did not start", endsAt + 1500, session.state().endsAtMs, 1000.0);
        } finally {
            session.setTimer(0, 0);
            session.controlStop();
        }
    }
}
