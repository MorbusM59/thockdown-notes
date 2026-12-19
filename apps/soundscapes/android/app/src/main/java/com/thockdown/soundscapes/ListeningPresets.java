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

    static String modeIcon(JSONObject state) throws JSONException {
        String mode = state.getString("playMode");
        return "artist".equals(mode) ? "\u2687" : "folder".equals(mode) ? "\u268f" : "\u269b";
    }

    static String musicLine(JSONObject state, LibraryView library) throws JSONException {
        if (!state.getBoolean("musicOn")) return "\u266b off";
        JSONArray ids = state.getJSONArray("activeSetIds");
        java.util.List<String> names = new java.util.ArrayList<>();
        for (int i = 0; i < ids.length(); i++) {
            for (LibraryView.SetRow row : library.sets) {
                if (row.id == ids.getInt(i)) names.add(row.name);
            }
        }
        JSONObject filter = state.getJSONObject("filter");
        String query = filter.getBoolean("enabled") ? filter.getString("query") : "";
        return "\u266b (" + state.getInt("music") + ") " + (names.isEmpty() ? "No sets" : String.join("/", names))
            + (query.isEmpty() ? "" : " \"" + query + "\"");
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

    void remove(String id, JSONObject current) throws JSONException {
        int i = match(current);
        if (i >= 0 && id(i).equals(id)) entries.remove(i);
    }
}
