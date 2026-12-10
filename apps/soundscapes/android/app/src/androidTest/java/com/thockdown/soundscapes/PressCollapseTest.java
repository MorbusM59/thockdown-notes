package com.thockdown.soundscapes;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import android.content.Context;
import android.media.AudioManager;
import android.media.AudioTrack;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import org.junit.Test;
import org.junit.runner.RunWith;

/**
 * THE PRESS RULE (Transport.decide, PRESS): a listener's request is heard now,
 * whoever made it. Joe, 2026-12-10: back in the app with music and a
 * soundscape playing, a song picked in the app was heard 6.3 s after the tap,
 * behind the deep background buffer still playing down, because only the
 * lock screen, the notification, the car and the widget collapsed it. Here
 * two lanes play (so the output never runs music alone; a cut is always
 * the splice crossfade), the output goes deep in the background, comes back
 * and is draining: a request of the APP's must leave the output shallow,
 * with what is written now heard within a second; a request of the
 * SCHEDULE's must not touch the depth.
 */
@RunWith(AndroidJUnit4.class)
public class PressCollapseTest {
    private volatile boolean feeding = true;

    @Test
    public void anInAppPickIsHeardAtOnceAfterAReturn() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        int rate = AudioTrack.getNativeOutputSampleRate(AudioManager.STREAM_MUSIC);
        OutputLane music = AudioOutput.openLane(() -> { });
        OutputLane soundscape = AudioOutput.openLane(() -> { });
        Thread feeder = new Thread(() -> feed(new OutputLane[] { music, soundscape }, rate), "feeder");
        feeder.start();
        try {
            AudioOutput.setBackground(true);
            Thread.sleep(7000);
            assertTrue("deep in the background: " + AudioOutput.describe(), AudioOutput.describe().startsWith("deep"));

            // Not a press: the schedule leaves the depth alone.
            Transport.request(context, Transport.Source.SCHEDULE, Transport.Intent.SCHEDULE_EVENT, "test", () -> { });
            assertTrue("a scheduled event collapsed the buffer: " + AudioOutput.describe(), AudioOutput.describe().startsWith("deep"));

            AudioOutput.setBackground(false);
            Thread.sleep(200);
            assertTrue("draining after the return: " + AudioOutput.describe(), AudioOutput.describe().startsWith("draining"));

            Transport.request(context, Transport.Source.APP, Transport.Intent.PICK_SONG, "test", () -> { });
            assertEquals("shallow", AudioOutput.describe());
            Thread.sleep(300);
            long frame = MusicRenderer.reportedFrame(music);
            long lateNanos = music.heardNanos(frame) - System.nanoTime();
            assertTrue("written now, heard " + (lateNanos / 1_000_000) + " ms later", lateNanos < 1_000_000_000L);
        } finally {
            feeding = false;
            feeder.join(2000);
            AudioOutput.setBackground(false);
            music.close();
            soundscape.close();
        }
    }

    /** Keep every lane six seconds ahead of its playhead, more than the deep buffer holds. */
    private void feed(OutputLane[] lanes, int rate) {
        long[] ends = new long[lanes.length];
        int block = rate / 10;
        short[] samples = tone(block, rate);
        try {
            while (feeding) {
                boolean wrote = false;
                for (int index = 0; index < lanes.length; index += 1) {
                    long playhead = lanes[index].playheadFrame();
                    if (ends[index] < playhead) ends[index] = playhead;
                    if (ends[index] - playhead < 6L * rate) {
                        lanes[index].write(ends[index], samples);
                        ends[index] += block;
                        wrote = true;
                    }
                }
                if (!wrote) Thread.sleep(20);
            }
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        }
    }

    /** A quiet 220 Hz block, stereo: a lane holding silence would count as not heard. */
    private static short[] tone(int frames, int rate) {
        short[] samples = new short[frames * 2];
        for (int frame = 0; frame < frames; frame += 1) {
            short value = (short) (2000 * Math.sin(2 * Math.PI * 220 * frame / rate));
            samples[frame * 2] = value;
            samples[frame * 2 + 1] = value;
        }
        return samples;
    }
}
