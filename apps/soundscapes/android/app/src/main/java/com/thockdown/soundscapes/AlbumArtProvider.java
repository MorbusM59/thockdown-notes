package com.thockdown.soundscapes;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import java.io.ByteArrayOutputStream;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.OutputStream;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** Serves published browse thumbnails and playback artwork. Never accepts a file path from a client. */
public final class AlbumArtProvider extends ContentProvider {
    private static final int SIDE = 256;
    private static final String SPLASH = "splash";
    // A refresh of one list must not invalidate artwork still visible in the other.
    private static final Map<String, Map<List<String>, String>> byList = new HashMap<>();
    private static Map<List<String>, String> tokens = Collections.emptyMap();
    private static volatile Map<String, List<String>> tracks = Collections.emptyMap();
    private static volatile TrackArtwork artwork;
    private static final ExecutorService worker = Executors.newSingleThreadExecutor(job -> new Thread(() -> {
        android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_BACKGROUND);
        job.run();
    }, "FolderArt"));
    private static Future<?> pending;
    private static List<CarLibrary.Row> folders = Collections.emptyList();
    private static final Map<String, Integer> positions = new HashMap<>();
    private static int page = -1;
    private byte[] splash;

    static synchronized void stopWarming() {
        if (pending != null) pending.cancel(true);
        pending = null;
        page = -1;
    }

    /** Lets go of everything read and listed for a media browser: up to 8 MB of pictures, and every folder's songs. The next one's lists fill it again. */
    static synchronized void release() {
        stopWarming();
        folders = Collections.emptyList();
        positions.clear();
        byList.clear();
        tokens = Collections.emptyMap();
        tracks = Collections.emptyMap();
        playing.evictAll();
        if (artwork != null) artwork.clear();
    }

    static synchronized void prepareFolders(MusicSession music) {
        if (artwork == null || (pending != null && !pending.isDone())) return;
        pending = worker.submit(() -> {
            try {
                artwork.warm(new CarLibrary(music.library()).folders(), 0);
            } catch (org.json.JSONException invalid) {
                android.util.Log.w("Soundkeeper", "Cannot prepare folder artwork", invalid);
            }
        });
    }

    static synchronized void folderRows(List<CarLibrary.Row> rows) {
        folders = rows;
        positions.clear();
        page = -1;
        for (int i = 0; i < rows.size(); i++) positions.put(tokens.get(rows.get(i).tracks), i);
    }

    private static synchronized void lookAhead(String key) {
        Integer position = positions.get(key);
        if (position == null || position / 8 == page) return;
        int next = position / 8;
        stopWarming();
        page = next;
        List<CarLibrary.Row> rows = folders;
        pending = worker.submit(() -> artwork.warm(rows, next * 8));
    }

    // Keep the previous image available for a host finishing a request across a song change.
    private static final String NOW = "now-" + UUID.randomUUID() + "-";
    private static final android.util.LruCache<String, Bitmap> playing = new android.util.LruCache<>(2);

    static Uri playingUri(Context context, Bitmap image) {
        if (image == null) {
            return Uri.parse("android.resource://" + context.getPackageName() + "/" + R.drawable.launch_sphere);
        }
        // Reuse the same URI across timer ticks. A late cover replaces the splash with a new URI.
        String key = NOW + image.getGenerationId();
        playing.put(key, image);
        return root(context).buildUpon().appendPath(key).build();
    }

    private static Uri root(Context context) {
        return Uri.parse("content://" + context.getPackageName() + ".albumart/covers");
    }

    static void allowAndroidAuto(Context context, String client) {
        if ("com.google.android.projection.gearhead".equals(client)) {
            context.grantUriPermission(client, root(context),
                Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
        }
    }

    // Only the browser service main thread publishes rows and creates their URIs.
    static void publish(String listId, List<CarLibrary.Row> rows) {
        Map<List<String>, String> next = new HashMap<>();

        for (CarLibrary.Row row : rows) {
            if (row.tracks.isEmpty()) continue;
            next.computeIfAbsent(row.tracks, files -> {
                String token = tokens.get(files);
                return token != null ? token : UUID.randomUUID().toString();
            });
        }
        byList.put(listId, next);
        Map<List<String>, String> combined = new HashMap<>();
        for (Map<List<String>, String> list : byList.values()) combined.putAll(list);
        Map<String, List<String>> sources = new HashMap<>();
        combined.forEach((files, token) -> sources.put(token, files));
        tracks = sources;
        tokens = combined;
    }

    static Uri uri(Context context, List<String> files) {
        return root(context).buildUpon().appendPath(files.isEmpty() ? SPLASH : tokens.get(files)).build();
    }

    @Override public boolean onCreate() {
        artwork = new TrackArtwork(this::extract);
        return true;
    }
    @Override public String getType(Uri uri) { return "image/png"; }

    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        String key = uri.getLastPathSegment();
        if (!"r".equals(mode) || key == null || !uri.getPath().equals("/covers/" + key)) {
            throw new FileNotFoundException();
        }
        if (key.startsWith(NOW)) {
            Bitmap image = playing.get(key);
            if (image == null) throw new FileNotFoundException();
            return openPipeHelper(uri, getType(uri), null, image, (pipe, source, type, options, cover) -> {
                try (OutputStream out = new ParcelFileDescriptor.AutoCloseOutputStream(pipe)) {
                    cover.compress(Bitmap.CompressFormat.PNG, 100, out);
                } catch (IOException ignored) {
                    // Host moved on to the next track.
                }
            });
        }
        List<String> files = SPLASH.equals(key) ? Collections.emptyList() : tracks.get(key);
        if (files == null) throw new FileNotFoundException();
        lookAhead(key);
        return openPipeHelper(uri, getType(uri), null, files, (pipe, source, type, options, album) -> {
            try (OutputStream out = new ParcelFileDescriptor.AutoCloseOutputStream(pipe)) {
                byte[] cover = artwork.first(album);
                out.write(cover != null ? cover : fallback());
            } catch (IOException ignored) {
                // A scrolling host can close its end before the image is ready.
            }
        });
    }

    private byte[] extract(String file) {
        MediaMetadataRetriever reader = new MediaMetadataRetriever();
        try {
            reader.setDataSource(getContext(), Uri.parse(file));
            Bitmap cover = MusicRenderer.coverOf(reader.getEmbeddedPicture(), SIDE);
            return cover == null ? TrackArtwork.missing() : encode(cover);
        } catch (RuntimeException unavailable) {
            return null;
        } finally {
            try { reader.release(); } catch (IOException | RuntimeException ignored) {}
        }
    }

    private synchronized byte[] fallback() {
        if (splash == null) {
            Bitmap image = SoundscapePlaybackService.splash(getContext().getResources(), SIDE);
            splash = encode(Bitmap.createScaledBitmap(image, SIDE, SIDE, true));
        }
        return splash;
    }

    private static byte[] encode(Bitmap bitmap) {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        bitmap.compress(Bitmap.CompressFormat.PNG, 100, bytes);
        return bytes.toByteArray();
    }

    @Override public Cursor query(Uri uri, String[] columns, String where, String[] args, String order) { return null; }
    @Override public Uri insert(Uri uri, ContentValues values) { throw new UnsupportedOperationException(); }
    @Override public int update(Uri uri, ContentValues values, String where, String[] args) { throw new UnsupportedOperationException(); }
    @Override public int delete(Uri uri, String where, String[] args) { throw new UnsupportedOperationException(); }
}
