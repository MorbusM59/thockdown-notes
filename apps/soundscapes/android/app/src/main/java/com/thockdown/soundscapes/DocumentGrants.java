package com.thockdown.soundscapes;

import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.UriPermission;
import android.net.Uri;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * THE ONE OWNER of the lasting permissions the reader's picked folders and
 * files come with. The system keeps them per app, not per use, and a source
 * can be picked twice, as music and for notes: so each is held here in the
 * name of the uses it has, a use sees and gives up only its own, and the
 * permission goes back to the system with its last use. Without that, the
 * music's tidying at every start gives back whatever the music has no use for.
 */
final class DocumentGrants {
    private DocumentGrants() {}

    static final String MUSIC = "music";
    static final String NOTES = "notes";

    /** How many grants the system keeps for one app (Android's UriGrantsManagerService: 512 since Android 11, 128 before). */
    static final int LIMIT = android.os.Build.VERSION.SDK_INT >= 30 ? 512 : 128;

    private static final String STORE = "document-grants";
    private static final String USES = "uses";

    private static final int READ = Intent.FLAG_GRANT_READ_URI_PERMISSION;
    private static final int WRITE = Intent.FLAG_GRANT_WRITE_URI_PERMISSION;

    /**
     * What each source is held for: the stored record, as text. A source it
     * does not name is music's, the only use there was before the record.
     */
    static final class Uses {
        private final JSONObject record;

        Uses(String stored) {
            JSONObject read;
            try {
                read = new JSONObject(stored);
            } catch (JSONException unreadable) {
                read = new JSONObject();
            }
            record = read;
        }

        List<String> of(String source) {
            List<String> uses = new ArrayList<>();
            JSONArray named = record.optJSONArray(source);
            if (named == null) uses.add(MUSIC);
            else for (int index = 0; index < named.length(); index += 1) uses.add(named.optString(index));
            return uses;
        }

        /** `source` is held for `use` too; `held` is whether the app holds it already, for any use. */
        void add(String source, String use, boolean held) {
            List<String> uses = held ? of(source) : new ArrayList<>();
            if (!uses.contains(use)) uses.add(use);
            write(source, uses);
        }

        /** `source` is no longer held for `use`; what it is still held for. */
        List<String> remove(String source, String use) {
            List<String> uses = of(source);
            uses.remove(use);
            if (uses.isEmpty()) record.remove(source);
            else write(source, uses);
            return uses;
        }

        private void write(String source, List<String> uses) {
            try {
                record.put(source, new JSONArray(uses));
            } catch (JSONException impossible) {
                throw new IllegalStateException(impossible);
            }
        }

        @Override
        public String toString() {
            return record.toString();
        }
    }

    /**
     * Keep the permission for `sources` across restarts, for `use`; how many
     * were left out. The system drops the OLDEST grant to make room for one
     * more past LIMIT, without saying so: a source there is no room for is
     * left out rather than take the permission of one picked before it.
     * `writable` asks to change the files too; a provider that offers only
     * reading is held for reading.
     */
    static synchronized int keep(Context context, String use, List<Uri> sources, boolean writable) {
        ContentResolver resolver = context.getContentResolver();
        Uses uses = load(context);
        int leftOut = 0;
        for (Uri source : sources) {
            List<UriPermission> persisted = resolver.getPersistedUriPermissions();
            boolean held = holds(persisted, source);
            if (!held && persisted.size() >= LIMIT) {
                leftOut += 1;
                continue;
            }
            // Recorded before it is taken: cut off in between, a grant without a record would be music's.
            uses.add(source.toString(), use, held);
            save(context, uses);
            if (!take(resolver, source, writable) && !held) {
                uses.remove(source.toString(), use);
                save(context, uses);
                PlaybackLog.add("source picked: its provider offers no lasting permission");
            }
        }
        if (leftOut > 0) PlaybackLog.add("sources picked: " + leftOut + " left out, the system keeps no more than " + LIMIT + " permissions");
        return leftOut;
    }

    private static boolean take(ContentResolver resolver, Uri source, boolean writable) {
        if (writable) {
            try {
                resolver.takePersistableUriPermission(source, READ | WRITE);
                return true;
            } catch (SecurityException readingOnly) {
                // Offered for reading only, or not at all: the next attempt tells.
            }
        }
        try {
            resolver.takePersistableUriPermission(source, READ);
            return true;
        } catch (SecurityException notOffered) {
            return false;
        }
    }

    /** `use` gives `source` up; its permission goes back to the system unless it is held for something else. */
    static synchronized void release(Context context, String use, Uri source) {
        ContentResolver resolver = context.getContentResolver();
        Uses uses = load(context);
        if (!uses.of(source.toString()).contains(use)) return;
        List<String> left = uses.remove(source.toString(), use);
        // Changing files is for notes alone.
        if (!left.contains(NOTES)) drop(resolver, source, WRITE);
        if (left.isEmpty()) drop(resolver, source, READ);
        save(context, uses);
    }

    private static void drop(ContentResolver resolver, Uri source, int mode) {
        try {
            resolver.releasePersistableUriPermission(source, mode);
        } catch (RuntimeException notHeld) {
            // Nothing held for it: already released.
        }
    }

    /** The sources the app may read now and holds for `use`. */
    static synchronized List<String> held(Context context, String use) {
        Uses uses = load(context);
        List<String> held = new ArrayList<>();
        for (UriPermission grant : context.getContentResolver().getPersistedUriPermissions()) {
            String source = grant.getUri().toString();
            if (grant.isReadPermission() && uses.of(source).contains(use)) held.add(source);
        }
        return held;
    }

    private static boolean holds(List<UriPermission> persisted, Uri source) {
        for (UriPermission grant : persisted) if (grant.getUri().equals(source)) return true;
        return false;
    }

    private static SharedPreferences store(Context context) {
        return context.getSharedPreferences(STORE, Context.MODE_PRIVATE);
    }

    private static Uses load(Context context) {
        return new Uses(store(context).getString(USES, "{}"));
    }

    private static void save(Context context, Uses uses) {
        store(context).edit().putString(USES, uses.toString()).commit();
    }
}
