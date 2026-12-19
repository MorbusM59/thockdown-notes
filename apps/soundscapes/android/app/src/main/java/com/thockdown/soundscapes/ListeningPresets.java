package com.thockdown.soundscapes;

import android.content.Context;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.util.TreeSet;
import java.util.UUID;

/** Shared listening snapshots. Storage order determines the displayed number.
 * No active pointer, song, position, timer or rotation belongs to a snapshot. */
final class ListeningPresets {
    private final JSONArray entries;

    ListeningPresets(String json) throws JSONException {
        entries = new JSONArray(json);
    }

    static ListeningPresets load(Context context) throws JSONException {
        return new ListeningPresets(context.getSharedPreferences("listening", 0).getString("presets", "[]"));
    }

    void persist(Context context) {
        context.getSharedPreferences("listening", 0).edit().putString("presets", entries.toString()).apply();
    }

    static JSONObject snapshot(JSONObject catalog, String stage, String scene, int music, int ambience,
                               boolean musicOn, boolean sceneOn) throws JSONException {
        TreeSet<Integer> sets = new TreeSet<>();
        JSONArray ids = catalog.getJSONArray("activeSetIds");
        for (int i = 0; i < ids.length(); i++) sets.add(ids.getInt(i));
        JSONObject filter = catalog.getJSONObject("filter");
        return new JSONObject().put("activeSetIds", new JSONArray(sets))
            .put("filter", new JSONObject().put("query", filter.optString("query"))
                .put("enabled", filter.optBoolean("enabled", false)))
            .put("playMode", catalog.optString("playMode", "mix"))
            .put("stage", stage).put("scene", scene)
            .put("music", music).put("ambience", ambience)
            .put("musicOn", musicOn).put("sceneOn", sceneOn);
    }

    static void applyPool(JSONObject catalog, JSONObject snapshot) throws JSONException {
        for (String key : new String[]{"activeSetIds", "filter", "playMode"}) {
            catalog.put(key, snapshot.get(key));
        }
    }

    int size() { return entries.length(); }
    String id(int index) throws JSONException { return entries.getJSONObject(index).getString("id"); }

    JSONObject find(String id) throws JSONException {
        for (int i = 0; i < size(); i++) if (id(i).equals(id)) return settings(i);
        return null;
    }

    static String title(JSONObject state, String stage, String scene) throws JSONException {
        return "[" + stage + "] | \u266b " + (state.getBoolean("musicOn") ? "(" + state.getInt("music") + ")" : "off")
            + " | \u262e " + (state.getBoolean("sceneOn") ? "(" + state.getInt("ambience") + ") " + scene : "off");
    }

    static String musicLine(JSONObject state, LibraryView library) throws JSONException {
        String mode = state.getString("playMode");
        String label = "artist".equals(mode) ? "By artist" : "folder".equals(mode) ? "By folder" : "Random";
        JSONArray ids = state.getJSONArray("activeSetIds");
        java.util.List<String> names = new java.util.ArrayList<>();
        for (int i = 0; i < ids.length(); i++) {
            for (LibraryView.SetRow row : library.sets) {
                if (row.id == ids.getInt(i)) names.add(row.name);
            }
        }
        return label + ": " + String.join(" | ", names);
    }

    JSONObject settings(int index) throws JSONException {
        return entries.getJSONObject(index).getJSONObject("settings");
    }

    int match(JSONObject current) throws JSONException {
        String key = current.toString();
        for (int i = 0; i < size(); i++) if (settings(i).toString().equals(key)) return i;
        return -1;
    }

    void save(JSONObject current) throws JSONException {
        if (match(current) < 0) entries.put(new JSONObject().put("id", UUID.randomUUID().toString()).put("settings", current));
    }

    void remove(String id) throws JSONException {
        for (int i = 0; i < size(); i++) {
            if (id(i).equals(id)) {
                entries.remove(i);
                return;
            }
        }
    }

    /** Only the first load of a displayed generation can advance the experiment.
     * Returning to a cached parent or reconnecting must not repeat its action. */
    static final class BrowseRows {
        private String generation = UUID.randomUUID().toString() + ":";
        private final java.util.Set<String> offered = new java.util.HashSet<>();

        String row(String key) {
            offered.add(key);
            return generation + key;
        }

        void reset() {
            offered.clear();
            generation = UUID.randomUUID().toString() + ":";
        }

        String consume(String row) {
            if (!row.startsWith(generation)) return null;
            String key = row.substring(generation.length());
            if (!offered.contains(key)) return null;
            reset();
            return key;
        }
    }

    static final class Taps {
        enum Action { RECALL, CONFIRM, DELETE }
        private String last;
        private boolean confirming;

        void clear() { last = null; confirming = false; }

        boolean prompt(String id) { return confirming && id.equals(last); }

        Action tap(String id) {
            if (!id.equals(last)) {
                last = id;
                confirming = false;
                return Action.RECALL;
            }
            if (!confirming) {
                confirming = true;
                return Action.CONFIRM;
            }
            clear();
            return Action.DELETE;
        }
    }
}
