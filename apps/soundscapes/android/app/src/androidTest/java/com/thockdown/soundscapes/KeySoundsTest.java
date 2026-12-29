package com.thockdown.soundscapes;

import static org.junit.Assert.assertTrue;

import android.content.Context;
import android.util.Base64;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import org.junit.Test;
import org.junit.runner.RunWith;

/** The keystroke sounds' player on a device: its library loads, its output opens, and a press is reported heard. */
@RunWith(AndroidJUnit4.class)
public class KeySoundsTest {
    @Test
    public void aPressIsHeard() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        KeySounds sounds = KeySounds.get(context);
        sounds.setInFront(true);
        sounds.setVolume(1);
        sounds.setReverb(0.3f, 0.5f);
        sounds.setOn(true, Collections.singletonList("data:audio/wav;base64," + Base64.encodeToString(click(), Base64.NO_WRAP)));
        String[] report = report(sounds);
        assertTrue("the output did not open: " + report[0], report[0].startsWith("device "));
        // Whatever the emulator needs to get going.
        Thread.sleep(2000);
        sounds.play(new float[] {0, 0, 0, 0, 1, 0.5f, 0}, System.nanoTime());
        Thread.sleep(500);
        report = report(sounds);
        assertTrue("not heard: " + report[0] + "\n" + report[1], report[1].matches("(?s).*player \\S+ ms, heard \\S+ ms\n"));
        sounds.setOn(false, Collections.emptyList());
        report = report(sounds);
        assertTrue("still open: " + report[0], report[0].equals("closed"));
    }

    private static String[] report(KeySounds sounds) throws Exception {
        CompletableFuture<String[]> report = new CompletableFuture<>();
        sounds.report((stream, presses) -> report.complete(new String[] {stream, presses}));
        return report.get(10, TimeUnit.SECONDS);
    }

    /** A WAV file of 100 quiet mono samples at 44.1 kHz. */
    private static byte[] click() {
        ByteBuffer wav = ByteBuffer.allocate(44 + 200).order(ByteOrder.LITTLE_ENDIAN);
        wav.put("RIFF".getBytes(StandardCharsets.US_ASCII)).putInt(36 + 200).put("WAVEfmt ".getBytes(StandardCharsets.US_ASCII));
        wav.putInt(16).putShort((short) 1).putShort((short) 1).putInt(44100).putInt(88200).putShort((short) 2).putShort((short) 16);
        wav.put("data".getBytes(StandardCharsets.US_ASCII)).putInt(200);
        for (int i = 0; i < 100; i++) wav.putShort((short) (1000 - 10 * i));
        return wav.array();
    }
}
