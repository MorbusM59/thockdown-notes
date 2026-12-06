package com.thockdown.soundscapes;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import android.media.AudioManager;
import android.media.AudioTrack;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import org.junit.Test;
import org.junit.runner.RunWith;

/**
 * A change of what is heard is made where NOTHING IS HEARD, through a real
 * AudioTrack: a transition's change (OutputLane.fadeOutThen) runs once its
 * lane has faded to zero, and a change of the phone's volume
 * (DeviceVolume.inSilence) waits for a fade-out under way to end -- which
 * is how ending an audition restored a louder phone volume under music
 * still fading out, heard as a spike -- and is made at once under steady
 * audio, where waiting for no audio at all never made it.
 */
@RunWith(AndroidJUnit4.class)
public class SilentChangeTest {
    private volatile boolean feeding = true;

    @Test
    public void aTransitionsChangeRunsInSilence() throws Exception {
        withPlayingLane(lane -> {
            CountDownLatch ran = new CountDownLatch(1);
            AtomicBoolean heardAtChange = new AtomicBoolean(true);
            lane.fadeOutThen(0.5, () -> {
                heardAtChange.set(AudioOutput.anyFadingOut());
                ran.countDown();
            });
            assertTrue("the change never ran", ran.await(3, TimeUnit.SECONDS));
            assertFalse("the change ran while the lane was heard", heardAtChange.get());
        });
    }

    @Test
    public void thePhoneVolumeWaitsForAFadeOutToEnd() throws Exception {
        withPlayingLane(lane -> {
            CountDownLatch ran = new CountDownLatch(1);
            AtomicBoolean heardAtChange = new AtomicBoolean(true);
            lane.setFade(0f, 0.5);
            DeviceVolume.inSilence(() -> {
                heardAtChange.set(AudioOutput.anyFadingOut());
                ran.countDown();
            });
            assertFalse("changed at once under audio still heard", ran.await(200, TimeUnit.MILLISECONDS));
            assertTrue("the change never ran", ran.await(3, TimeUnit.SECONDS));
            assertFalse("the phone volume changed while the lane was heard", heardAtChange.get());
        });
    }

    /** With nothing fading out (an entry playing, its volume edited), the phone's volume IS changed, at once. */
    @Test
    public void thePhoneVolumeChangesAtOnceUnderSteadyAudio() throws Exception {
        withPlayingLane(lane -> {
            CountDownLatch ran = new CountDownLatch(1);
            DeviceVolume.inSilence(ran::countDown);
            assertTrue("the phone volume was never changed", ran.await(100, TimeUnit.MILLISECONDS));
        });
    }

    /** A cut (MusicRenderer.cutTo) waits for its instant fade-out to reach silence before it holds and cuts. */
    @Test
    public void aCutWaitsForItsFadeOutThenHoldsSilent() throws Exception {
        withPlayingLane(lane -> {
            lane.fadeOutForCut(0.2);
            assertTrue("no fade-out under way", AudioOutput.anyFadingOut());
            lane.awaitFadedOut(2000);
            assertFalse("returned while still heard", AudioOutput.anyFadingOut());
            assertTrue("a playing lane is held for the cut", lane.holdForCut(Fades.INSTANT_SEC));
            assertFalse("held, nothing is heard", lane.audibleNow());
        });
    }

    /** A lane whose queue runs out fades out rather than stopping on a waveform (LaneFade.starving). */
    @Test
    public void runningDryIsAFadeNotAStop() throws Exception {
        withPlayingLane(lane -> {
            feeding = false;
            // The feeder kept two seconds queued: by four the lane has run dry. The fade
            // runs inside one mixed block, too quick to catch under way, so its end state
            // is asserted: faded to silence, where a hard stop leaves the fade at full.
            Thread.sleep(4000);
            assertFalse("the lane ran dry without fading out", lane.audibleNow());
        });
    }

    private interface LaneTest {
        void run(OutputLane lane) throws Exception;
    }

    private void withPlayingLane(LaneTest test) throws Exception {
        int rate = AudioTrack.getNativeOutputSampleRate(AudioManager.STREAM_MUSIC);
        OutputLane lane = AudioOutput.openLane(() -> { });
        feeding = true;
        Thread feeder = new Thread(() -> feed(lane, rate), "feeder");
        feeder.start();
        try {
            AudioOutput.setBackground(false);
            lane.setVolume(1f, 0.01);
            Thread.sleep(1000);
            assertFalse("the lane is fading before the change", AudioOutput.anyFadingOut());
            test.run(lane);
        } finally {
            feeding = false;
            feeder.join(2000);
            lane.close();
        }
    }

    /** Keep the lane two seconds of a quiet tone ahead of its playhead. */
    private void feed(OutputLane lane, int rate) {
        long end = 0;
        int block = rate / 10;
        try {
            while (feeding) {
                if (end - lane.playheadFrame() < 2L * rate) {
                    short[] samples = new short[block * 2];
                    for (int index = 0; index < block; index += 1) {
                        short value = (short) (Math.sin(2 * Math.PI * 220 * (end + index) / rate) * 2000);
                        samples[index * 2] = value;
                        samples[(index * 2) + 1] = value;
                    }
                    lane.write(end, samples);
                    end += block;
                } else {
                    Thread.sleep(20);
                }
            }
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        }
    }
}
