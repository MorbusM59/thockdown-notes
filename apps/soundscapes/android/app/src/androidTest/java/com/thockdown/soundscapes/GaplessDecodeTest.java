package com.thockdown.soundscapes;

import static org.junit.Assert.assertTrue;

import android.content.Context;
import android.net.Uri;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import org.junit.Test;
import org.junit.runner.RunWith;

/**
 * Songs chained with NO FADE (docs/fades.md) play straight through: a 440 Hz
 * tone of 4 s, cut at 88,204 frames into two files and encoded by ffmpeg
 * (LAME for MP3, the AAC encoder for M4A), decodes to exactly the frames it
 * was cut into, so the second file's first sample follows the first file's
 * last. Encoders add silence at both ends of a file (their delay and
 * padding) and record how much, and an untrimmed decode is heard as a gap.
 */
@RunWith(AndroidJUnit4.class)
public class GaplessDecodeTest {
    private static final int FIRST_FRAMES = 88204;
    private static final int SECOND_FRAMES = 88196;

    @Test
    public void mp3() throws Exception {
        check("mp3");
    }

    @Test
    public void m4a() throws Exception {
        check("m4a");
    }

    private void check(String extension) throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        String[] formatA = new String[1];
        String[] formatB = new String[1];
        int a = frames(context, "gap-a." + extension, formatA);
        int b = frames(context, "gap-b." + extension, formatB);
        assertTrue(extension + ": decoded " + a + " and " + b + " frames, cut into " + FIRST_FRAMES + " and " + SECOND_FRAMES + " (" + formatA[0] + " / " + formatB[0] + ")",
            a == FIRST_FRAMES && b == SECOND_FRAMES);
    }

    private static int frames(Context context, String asset, String[] format) throws Exception {
        File file = new File(context.getCacheDir(), asset);
        try (InputStream in = InstrumentationRegistry.getInstrumentation().getContext().getAssets().open(asset);
             FileOutputStream out = new FileOutputStream(file)) {
            byte[] buffer = new byte[16384];
            for (int read; (read = in.read(buffer)) > 0; ) out.write(buffer, 0, read);
        }
        int frames = 0;
        try (SongDecoder decoder = new SongDecoder(context, Uri.fromFile(file), 0)) {
            format[0] = decoder.formatText();
            while (!decoder.finished()) {
                short[] chunk = decoder.next();
                if (chunk != null) frames += chunk.length / 2;
            }
        }
        return frames;
    }
}
