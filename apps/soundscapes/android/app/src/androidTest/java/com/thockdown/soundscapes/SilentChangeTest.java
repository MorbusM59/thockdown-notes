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
 * (DeviceVolume.inSilence) waits until no lane is heard -- after a plain
 * fade-out too, which is how ending an audition restored a louder phone
 * volume under music still fading out, heard as a spike.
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
                heardAtChange.set(AudioOutput.anyHeard());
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
                heardAtChange.set(AudioOutput.anyHeard());
                ran.countDown();
            });
            assertFalse("changed at once under audio still heard", ran.await(200, TimeUnit.MILLISECONDS));
            assertTrue("the change never ran", ran.await(3, TimeUnit.SECONDS));
            assertFalse("the phone volume changed while the lane was heard", heardAtChange.get());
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
            assertTrue("the lane is not heard before the change", AudioOutput.anyHeard());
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
