package com.thockdown.soundscapes;

import android.content.ContentResolver;
import android.content.Context;
import android.content.UriPermission;
import android.content.res.AssetFileDescriptor;
import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;

/**
 * Serves the reader's music files to the page, so the visualizer's beat
 * analysis (packages/visualizer/sound/musicDecodeStream.ts) reads and decodes
 * a song exactly as it does on the desktop: by range requests on a URL. The
 * URL is the page's own origin, `PATH` and the song's content URI
 * (`nativeMusicListening.ts`'s `songUrl`), answered here rather than by
 * Capacitor's local server.
 *
 * Only a document under a folder the reader picked (a persisted read grant,
 * MusicFolders) is served; anything else is a 404.
 */
final class MusicFileServer extends BridgeWebViewClient {
    /** Must match nativeMusicListening.ts's SONG_PATH. */
    static final String PATH = "/_music";

    private final Context context;
    private final Bridge bridge;

    MusicFileServer(Bridge bridge) {
        super(bridge);
        this.bridge = bridge;
        context = bridge.getContext().getApplicationContext();
    }

    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        Uri url = request.getUrl();
        NoteDatabase notes = NoteDatabasePlugin.current;
        WebResourceResponse answer = notes == null ? null : notes.respond(url.getPath());
        if (answer != null) return answer;
        if (!PATH.equals(url.getPath())) return super.shouldInterceptRequest(view, request);
        String song = url.getQueryParameter("uri");
        if (song == null || !granted(Uri.parse(song))) return status(404, "Not Found");
        try {
            Uri document = Uri.parse(song);
            String range = request.getRequestHeaders().get("Range");
            if (!SongFormats.platformDecodes(context, document)) return respondWav(context, document, range);
            return respond(context.getContentResolver(), document, range);
        } catch (Exception unreadable) {
            return status(404, "Not Found");
        }
    }

    /** When the page's renderer last crashed (elapsed time), across activities. */
    private static long lastCrashMs = Long.MIN_VALUE / 2;
    /** A renderer that crashes again this soon after a crash is not brought back: the page itself crashes it. */
    private static final long CRASH_AGAIN_MS = 60_000;

    /**
     * The page's renderer process is gone: the system took it back while the
     * app was in the background (it is the first thing it takes), or it
     * crashed. Left unanswered, Android ends the whole app, and with it the
     * music and the soundscape, which play in this process and need no page.
     * So it is answered, and the activity is made anew with a new page.
     */
    @Override
    public boolean onRenderProcessGone(WebView view, android.webkit.RenderProcessGoneDetail detail) {
        super.onRenderProcessGone(view, detail);
        PlaybackLog.add("the page's process is gone, " + (detail.didCrash() ? "crashed" : "taken back by the system"));
        if (detail.didCrash()) {
            long now = android.os.SystemClock.elapsedRealtime();
            boolean again = now - lastCrashMs < CRASH_AGAIN_MS;
            lastCrashMs = now;
            if (again) return false;
        }
        bridge.getActivity().recreate();
        return true;
    }

    /** Whether `document` lies under a tree the reader granted, or is a file granted on its own. */
    private boolean granted(Uri document) {
        String path = document.toString();
        for (UriPermission permission : context.getContentResolver().getPersistedUriPermissions()) {
            if (!permission.isReadPermission()) continue;
            String held = permission.getUri().toString();
            if (path.equals(held) || path.startsWith(held + "/")) return true;
        }
        return false;
    }

    /** The response to a request for `document` with Range header `range` (null for the whole file). */
    static WebResourceResponse respond(ContentResolver resolver, Uri document, String range) throws IOException {
        long length;
        try (AssetFileDescriptor file = resolver.openAssetFileDescriptor(document, "r")) {
            if (file == null) return status(404, "Not Found");
            length = file.getLength();
        }
        if (length < 0) return status(404, "Not Found");
        String type = resolver.getType(document);
        return ranged(length, range, () -> resolver.openInputStream(document), type == null ? "application/octet-stream" : type);
    }

    /**
     * The response for a song the phone cannot decode: the song as a WAV of the
     * decoder playback uses (FallbackWavStream), so the analysis reads the samples
     * that are played.
     */
    static WebResourceResponse respondWav(Context context, Uri document, String range) throws IOException {
        FallbackWavStream wav = new FallbackWavStream(context, document);
        try {
            return ranged(wav.length(), range, () -> {
                wav.handedOver = true;
                return wav;
            }, "audio/wav");
        } finally {
            // A refused range never handed the stream over.
            if (!wav.handedOver) wav.close();
        }
    }

    private interface Opener {
        InputStream open() throws IOException;
    }

    /** A response of `length` bytes for Range header `range`, its stream opened by `opener` at byte 0. */
    private static WebResourceResponse ranged(long length, String range, Opener opener, String type) throws IOException {
        long first = 0;
        long last = length - 1;
        boolean partial = range != null && range.startsWith("bytes=");
        if (partial) {
            String[] bounds = range.substring("bytes=".length()).split(",")[0].split("-", 2);
            String start = bounds[0].trim();
            String end = bounds.length > 1 ? bounds[1].trim() : "";
            if (start.isEmpty()) {
                // A suffix: the last `end` bytes.
                first = Math.max(0, length - Long.parseLong(end));
            } else {
                first = Long.parseLong(start);
                if (!end.isEmpty()) last = Math.min(last, Long.parseLong(end));
            }
            if (first > last) {
                Map<String, String> headers = new HashMap<>();
                headers.put("Content-Range", "bytes */" + length);
                return new WebResourceResponse(null, null, 416, "Range Not Satisfiable", headers, null);
            }
        }
        // The stream is handed over at the file's START: the WebView applies the
        // request's Range to an intercepted response's stream itself (it skips
        // to the first byte), so a stream we had positioned was skipped twice
        // and every range came from twice as deep (MusicFileServerRangeTest).
        // It ends after the range's last byte.
        InputStream in = opener.open();
        if (in == null) return status(404, "Not Found");
        long count = last - first + 1;
        Map<String, String> headers = new HashMap<>();
        headers.put("Accept-Ranges", "bytes");
        headers.put("Content-Length", Long.toString(count));
        if (partial) headers.put("Content-Range", "bytes " + first + "-" + last + "/" + length);
        return new WebResourceResponse(
            type,
            null,
            partial ? 206 : 200,
            partial ? "Partial Content" : "OK",
            headers,
            new Limited(in, last + 1)
        );
    }

    private static WebResourceResponse status(int code, String reason) {
        return new WebResourceResponse("text/plain", null, code, reason, new HashMap<>(), null);
    }

    /** At most `remaining` bytes of `in`, then its end. */
    private static final class Limited extends FilterInputStream {
        private long remaining;

        Limited(InputStream in, long remaining) {
            super(in);
            this.remaining = remaining;
        }

        @Override
        public int read() throws IOException {
            if (remaining <= 0) return -1;
            int value = super.read();
            if (value >= 0) remaining -= 1;
            return value;
        }

        @Override
        public int available() throws IOException {
            return (int) Math.min(super.available(), Math.max(0, remaining));
        }

        @Override
        public long skip(long count) throws IOException {
            long skipped = super.skip(Math.min(count, Math.max(0, remaining)));
            if (skipped > 0) remaining -= skipped;
            return skipped;
        }

        @Override
        public int read(byte[] buffer, int offset, int length) throws IOException {
            if (remaining <= 0) return -1;
            int read = super.read(buffer, offset, (int) Math.min(length, remaining));
            if (read > 0) remaining -= read;
            return read;
        }
    }
}
