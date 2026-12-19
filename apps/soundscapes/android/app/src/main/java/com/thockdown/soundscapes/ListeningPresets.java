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
            .put("tagFilters", catalog.optJSONArray("tagFilters"))
            .put("libraryChoice", catalog.optJSONArray("libraryChoice"))
            .put("playMode", catalog.optString("playMode", "mix"))
            .put("stage", stage).put("scene", scene)
            .put("music", music).put("ambience", ambience)
            .put("musicOn", musicOn).put("sceneOn", sceneOn);
    }

    static void applyPool(JSONObject catalog, JSONObject snapshot) throws JSONException {
        catalog.put("tagFilters", snapshot.optJSONArray("tagFilters"));
        catalog.put("libraryChoice", snapshot.optJSONArray("libraryChoice"));
        for (String key : new String[]{"activeSetIds", "filter", "playMode"}) {
            catalog.put(key, snapshot.get(key));
        }
    }

    int size() { return entries.length(); }

    private static final int DASHBOARD_SLOTS = 3;
    int suggestedCount() { return Math.min(size(), DASHBOARD_SLOTS); }
    boolean suggestResume() { return size() < DASHBOARD_SLOTS; }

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
        String sets = !names.isEmpty() && names.size() == library.sets.size()
            ? "All sets" : String.join(" | ", names);
        JSONArray filters = state.optJSONArray("tagFilters");
        java.util.List<String> tags = new java.util.ArrayList<>();
        for (int i = 0; filters != null && i < filters.length(); i++) {
            tags.add("#" + filters.getJSONObject(i).getString("name"));
        }
        return label + ": " + sets + (tags.isEmpty() ? "" : " (" + String.join("/", tags) + ")");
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
}
