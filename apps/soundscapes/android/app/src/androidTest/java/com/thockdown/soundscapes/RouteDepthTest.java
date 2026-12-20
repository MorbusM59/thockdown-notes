package com.thockdown.soundscapes;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import android.content.Context;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.media.AudioTrack;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.lang.reflect.Field;
import org.junit.Test;
import org.junit.runner.RunWith;

/**
 * THE DEPTH BELONGS TO THE NATIVE TRACK (AudioOutput): a change of route
 * recreates the native track behind the AudioTrack at its full capacity,
 * seconds deep. Joe, 2026-12-20: after picking an output, presets took five
 * to six seconds to be heard, while the output still believed it was
 * shallow. Here a lane plays in the foreground through a route picked in
 * the app, one the system moves by itself (the track's device changed with
 * the output not told), and several in a row: each time the device itself
 * must hold no more than the shallow depth, the output must know what it
 * holds, and playback must go on.
 */
@RunWith(AndroidJUnit4.class)
public class RouteDepthTest {
    private volatile boolean feeding = true;

    @Test
    public void aRouteChangeKeepsTheShallowDepth() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        AudioDeviceInfo speaker = speaker(context);
        int rate = AudioTrack.getNativeOutputSampleRate(AudioManager.STREAM_MUSIC);
        AudioOutput.setBackground(false);
        OutputLane lane = AudioOutput.openLane(() -> { });
        lane.setVolume(1f, 0);
        Thread feeder = new Thread(() -> feed(lane, rate), "feeder");
        feeder.start();
        try {
            Thread.sleep(1500);
            assertShallow(lane, rate, "before any change");

            AudioOutput.setPreferredDevice(speaker);
            Thread.sleep(2500);
            assertShallow(lane, rate, "after a pick");

            track().setPreferredDevice(null);
            Thread.sleep(2500);
            assertShallow(lane, rate, "after the system moved media");

            for (int round = 0; round < 4; round += 1) {
                track().setPreferredDevice(round % 2 == 0 ? speaker : null);
                Thread.sleep(300);
            }
            Thread.sleep(2500);
            assertShallow(lane, rate, "after several moves");
        } finally {
            feeding = false;
            feeder.join(2000);
            AudioOutput.setPreferredDevice(null);
            lane.close();
        }
    }

    private static void assertShallow(OutputLane lane, int rate, String when) throws Exception {
        AudioOutput output = output();
        int shallow = (int) field("shallowFrames").get(output);
        int believed = (int) field("depthFrames").get(output);
        int actual = track().getBufferSizeInFrames();
        assertTrue(when + " the device holds " + actual + " frames, shallow is " + shallow, actual <= shallow);
        assertEquals(when + " the output knows its depth", actual, believed);
        long before = lane.playheadFrame();
        Thread.sleep(1000);
        long moved = lane.playheadFrame() - before;
        assertTrue(when + " the playhead moved " + moved + " frames in a second", moved > rate / 2);
    }

    private static Field field(String name) throws NoSuchFieldException {
        Field field = AudioOutput.class.getDeclaredField(name);
        field.setAccessible(true);
        return field;
    }

    private static AudioOutput output() throws Exception {
        return (AudioOutput) field("shared").get(null);
    }

    private static AudioTrack track() throws Exception {
        return (AudioTrack) field("track").get(output());
    }

    private static AudioDeviceInfo speaker(Context context) {
        AudioManager manager = context.getSystemService(AudioManager.class);
        AudioDeviceInfo[] devices = manager.getDevices(AudioManager.GET_DEVICES_OUTPUTS);
        for (AudioDeviceInfo device : devices) if (device.getType() == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER) return device;
        throw new AssertionError("no speaker among " + devices.length + " outputs");
    }

    /** Keep the lane six seconds ahead of its playhead, more than the deep buffer holds. */
    private void feed(OutputLane lane, int rate) {
        long end = 0;
        int block = rate / 10;
        short[] samples = tone(block, rate);
        try {
            while (feeding) {
                long playhead = lane.playheadFrame();
                if (end < playhead) end = playhead;
                if (end - playhead < 6L * rate) {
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
