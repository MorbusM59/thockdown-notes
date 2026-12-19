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
import android.util.LruCache;

import java.io.ByteArrayOutputStream;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.OutputStream;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** Only returns thumbnails for the published Artists and Folders lists. Never accepts a file path from a client. */
public final class AlbumArtProvider extends ContentProvider {
    private static final int SIDE = 256;
    private static final String SPLASH = "splash";
    // A refresh of one list must not invalidate artwork still visible in the other.
    private static final Map<String, Map<List<String>, String>> byList = new HashMap<>();
    private static Map<List<String>, String> tokens = Collections.emptyMap();
    private static volatile Map<String, List<String>> tracks = Collections.emptyMap();
    private final LruCache<String, byte[]> thumbnails = new LruCache<>(32);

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

    @Override public boolean onCreate() { return true; }
    @Override public String getType(Uri uri) { return "image/png"; }

    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        String key = uri.getLastPathSegment();
        if (!"r".equals(mode) || key == null || !uri.getPath().equals("/covers/" + key)) {
            throw new FileNotFoundException();
        }
        List<String> files = SPLASH.equals(key) ? Collections.emptyList() : tracks.get(key);
        if (files == null) throw new FileNotFoundException();
        // Open and sample media off the main thread, only when the host requests this row.
        return openPipeHelper(uri, getType(uri), null, files, (pipe, source, type, options, album) -> {
            try (OutputStream out = new ParcelFileDescriptor.AutoCloseOutputStream(pipe)) {
                out.write(thumbnail(key, album));
            } catch (IOException ignored) {
                // A scrolling host can close its end before the image is ready.
            }
        });
    }

    // Serialize decoding so scrolling cannot allocate many full embedded pictures at once.
    private synchronized byte[] thumbnail(String key, List<String> files) {
        byte[] cached = thumbnails.get(key);
        if (cached != null) return cached;
        for (String file : files) {
            MediaMetadataRetriever reader = new MediaMetadataRetriever();
            try {
                reader.setDataSource(getContext(), Uri.parse(file));
                Bitmap cover = MusicRenderer.coverOf(reader.getEmbeddedPicture(), SIDE);
                if (cover != null) return remember(key, cover);
            } catch (RuntimeException ignored) {
                // Missing grant, corrupt tag or unavailable song: try another track on this album.
            } finally {
                // close() requires API 29. release() also works on older phones.
                try { reader.release(); } catch (IOException | RuntimeException ignored) {}
            }
        }
        byte[] fallback = thumbnails.get(SPLASH);
        if (fallback == null) {
            Bitmap splash = SoundscapePlaybackService.splash(getContext().getResources(), SIDE);
            fallback = remember(SPLASH, Bitmap.createScaledBitmap(splash, SIDE, SIDE, true));
        }
        thumbnails.put(key, fallback);
        return fallback;
    }

    private byte[] remember(String key, Bitmap bitmap) {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        bitmap.compress(Bitmap.CompressFormat.PNG, 100, bytes);
        byte[] image = bytes.toByteArray();
        thumbnails.put(key, image);
        return image;
    }

    @Override public Cursor query(Uri uri, String[] columns, String where, String[] args, String order) { return null; }
    @Override public Uri insert(Uri uri, ContentValues values) { throw new UnsupportedOperationException(); }
    @Override public int update(Uri uri, ContentValues values, String where, String[] args) { throw new UnsupportedOperationException(); }
    @Override public int delete(Uri uri, String where, String[] args) { throw new UnsupportedOperationException(); }
}
