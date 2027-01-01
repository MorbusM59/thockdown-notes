package com.thockdown.soundscapes;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import android.annotation.SuppressLint;
import android.content.Context;
import android.net.Uri;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;

/**
 * The app's own decoder for the formats the phone cannot read
 * (FallbackSongDecoder, libsongfallback.so) on a real device:
 * - each format is taken by it (SongFormats), and an mp3 is not;
 * - a file that could not be read when first asked for is asked about again;
 * - a SEEK is exact: reading from frame s is, sample for sample, the
 *   whole-file decode from s, which is what keeps the beat map on the music
 *   after a jump (docs/beat-sync-history.md);
 * - the WAV the beat analysis reads (MusicFileServer, FallbackWavStream),
 *   fetched by range through a real WebView as the page fetches it, holds
 *   exactly those samples at every byte, so the analysis reads what is played.
 * The fixtures are three seconds of a tone over noise (one of DSD), written by
 * FFmpeg and apps/soundscapes/android/ffmpeg/makeDsf.py.
 */
@RunWith(AndroidJUnit4.class)
public class FallbackDecodeTest {
    private static final String[] FORMATS = { "wma", "aiff", "wv", "tta", "dsf", "m4a" };

    @Test
    public void theFormatsTheirDecoderAndAnMp3Not() throws Exception {
        Context context = context();
        for (String format : FORMATS) {
            // ALAC (m4a) is the platform's on a phone that has its decoder.
            if (format.equals("m4a")) continue;
            assertFalse(format + " is the fallback's", SongFormats.platformDecodes(context, asset("fallback." + format)));
        }
        assertTrue("an mp3 is the platform's", SongFormats.platformDecodes(context, asset("gap-a.mp3")));
    }

    @Test
    public void aSongThatCouldNotBeReadOnceIsAskedAboutAgain() throws Exception {
        Context context = context();
        File song = new File(context.getCacheDir(), "unreadable-once.mp3");
        song.delete();
        Uri uri = Uri.fromFile(song);
        assertThrows(IOException.class, () -> SongFormats.platformDecodes(context, uri));
        java.nio.file.Files.copy(new File(asset("gap-a.mp3").getPath()).toPath(), song.toPath());
        try {
            assertTrue("the mp3 is the platform's once it can be read", SongFormats.platformDecodes(context, uri));
            try (SongStream stream = SongStream.open(context, uri, 0)) {
                assertTrue("it plays on the platform's decoder", stream instanceof SongDecoder);
            }
        } finally {
            song.delete();
        }
    }

    @Test
    public void everySeekLandsOnTheExactFrame() throws Exception {
        Context context = context();
        for (String format : FORMATS) {
            Uri uri = asset("fallback." + format);
            short[] whole = decodeAll(context, uri);
            int frames = whole.length / 2;
            assertTrue(format + " decoded " + frames + " frames", frames > 20_000);
            for (long start : new long[] { 1, 4096, frames / 3 + 7, frames / 2, frames - 5000 }) {
                try (FallbackSongDecoder decoder = new FallbackSongDecoder(context, uri, 0)) {
                    decoder.seekFrame(start);
                    short[] read = new short[2048 * 2];
                    int got = decoder.read(read);
                    assertTrue(format + " at " + start + " read " + got, got > 0);
                    for (int index = 0; index < got * 2; index += 1) {
                        assertEquals(format + " at frame " + start + ", sample " + index, whole[(int) (start * 2) + index], read[index]);
                    }
                }
            }
        }
    }

    @SuppressLint({ "SetJavaScriptEnabled", "AddJavascriptInterface" })
    @Test
    public void theAnalysisWavHoldsThePlayedSamples() throws Exception {
        Context context = context();
        for (String format : FORMATS) {
            Uri uri = asset("fallback." + format);
            short[] whole = decodeAll(context, uri);
            long length;
            try (FallbackSongDecoder decoder = new FallbackSongDecoder(context, uri, 0)) {
                length = FallbackWavStream.lengthOf(decoder);
            }
            long data = length - FallbackWavStream.HEADER_BYTES;
            // The header, a range inside, one starting mid-frame, and the end, asked past it.
            long[][] ranges = {
                { 0, 99 },
                { 44 + data / 3 / 4 * 4, 44 + data / 3 / 4 * 4 + 8191 },
                { 44 + data / 2 + 1, 44 + data / 2 + 1 + 4095 },
                { length - 400, length + 4095 },
            };
            JSONArray results = fetch(context, uri, ranges);
            for (int index = 0; index < ranges.length; index += 1) {
                long first = ranges[index][0];
                long last = Math.min(ranges[index][1], length - 1);
                JSONObject result = results.getJSONObject(index);
                String what = format + " range " + first + "-" + ranges[index][1] + " of " + length + ": " + result.optString("error");
                assertEquals(what, 206, result.optInt("status"));
                JSONArray bytes = result.getJSONArray("bytes");
                assertEquals(what, last - first + 1, bytes.length());
                for (int at = 0; at < bytes.length(); at += 1) {
                    long position = first + at;
                    if (position < FallbackWavStream.HEADER_BYTES) continue;
                    long sample = (position - FallbackWavStream.HEADER_BYTES) / 2;
                    int value = sample < whole.length ? whole[(int) sample] : 0;
                    int expected = ((position - FallbackWavStream.HEADER_BYTES) % 2 == 0 ? value : value >> 8) & 0xff;
                    assertEquals(what + " at byte " + position, expected, bytes.getInt(at));
                }
            }
            JSONArray head = results.getJSONObject(0).getJSONArray("bytes");
            assertEquals(format + " is a RIFF", 'R', head.getInt(0));
            assertEquals(format + " is a WAVE", 'W', head.getInt(8));
        }
    }

    private static Context context() {
        return InstrumentationRegistry.getInstrumentation().getTargetContext();
    }

    /** The test asset `name`, copied where the app can open it. */
    private static Uri asset(String name) throws Exception {
        Context context = context();
        File file = new File(context.getCacheDir(), name);
        try (InputStream in = InstrumentationRegistry.getInstrumentation().getContext().getAssets().open(name);
             FileOutputStream out = new FileOutputStream(file)) {
            byte[] buffer = new byte[16384];
            for (int read; (read = in.read(buffer)) > 0; ) out.write(buffer, 0, read);
        }
        return Uri.fromFile(file);
    }

    private static short[] decodeAll(Context context, Uri uri) throws Exception {
        short[] all = new short[1 << 16];
        int length = 0;
        try (FallbackSongDecoder decoder = new FallbackSongDecoder(context, uri, 0)) {
            short[] slice = new short[4096 * 2];
            for (int got; (got = decoder.read(slice)) > 0; ) {
                if (length + got * 2 > all.length) all = java.util.Arrays.copyOf(all, (length + got * 2) * 2);
                System.arraycopy(slice, 0, all, length, got * 2);
                length += got * 2;
            }
        }
        return java.util.Arrays.copyOf(all, length);
    }

    /** `ranges` of the song's analysis WAV, fetched by a real WebView's page. */
    @SuppressLint({ "SetJavaScriptEnabled", "AddJavascriptInterface" })
    private static JSONArray fetch(Context context, Uri uri, long[][] ranges) throws Exception {
        CountDownLatch done = new CountDownLatch(1);
        String[] report = new String[1];
        String page = "<script>(async () => { const out = []; for (const [a, b] of "
            + new JSONArray(ranges).toString().replace("\"", "")
            + ") { try { const r = await fetch('/_music', { headers: { Range: `bytes=${a}-${b}` } });"
            + " out.push({ status: r.status, bytes: Array.from(new Uint8Array(await r.arrayBuffer())) });"
            + " } catch (e) { out.push({ error: String(e) }) } } probe.report(JSON.stringify(out)) })()</script>";
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> {
            WebView web = new WebView(context);
            web.getSettings().setJavaScriptEnabled(true);
            web.addJavascriptInterface(new Object() {
                @JavascriptInterface
                public void report(String json) {
                    report[0] = json;
                    done.countDown();
                }
            }, "probe");
            web.setWebViewClient(new WebViewClient() {
                @Override
                public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                    if (MusicFileServer.PATH.equals(request.getUrl().getPath())) {
                        try {
                            return MusicFileServer.respondWav(context, uri, request.getRequestHeaders().get("Range"));
                        } catch (Exception failure) {
                            throw new RuntimeException(failure);
                        }
                    }
                    return new WebResourceResponse("text/html", "utf-8", new ByteArrayInputStream(page.getBytes(StandardCharsets.UTF_8)));
                }
            });
            web.loadUrl("https://probe.test/");
        });
        assertTrue("the page reported", done.await(120, TimeUnit.SECONDS));
        return new JSONArray(report[0]);
    }
}
