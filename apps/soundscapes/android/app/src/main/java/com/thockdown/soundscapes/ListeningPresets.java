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

    /** The fields of a catalog that say which songs play and in what order: what a preset holds of it. */
    static final String[] SELECTION = { "activeSetIds", "filter", "tagFilters", "libraryChoice", "playMode" };

    /**
     * Which songs `from` (a catalog, or a preset) plays and in what order, in
     * one form whoever wrote it: the sets sorted, a field that says nothing
     * left out, so two selections of the same songs read the same.
     */
    static JSONObject selection(JSONObject from) throws JSONException {
        TreeSet<Integer> sets = new TreeSet<>();
        JSONArray ids = from.getJSONArray("activeSetIds");
        for (int i = 0; i < ids.length(); i++) sets.add(ids.getInt(i));
        JSONObject filter = from.getJSONObject("filter");
        return new JSONObject().put("activeSetIds", new JSONArray(sets))
            .put("filter", new JSONObject().put("query", filter.optString("query"))
                .put("enabled", filter.optBoolean("enabled", false)))
            .put("tagFilters", from.optJSONArray("tagFilters"))
            .put("libraryChoice", from.optJSONArray("libraryChoice"))
            .put("playMode", from.optString("playMode", "mix"));
    }

    static JSONObject snapshot(JSONObject catalog, String stage, String scene, int music, int ambience,
                               boolean musicOn, boolean sceneOn) throws JSONException {
        return selection(catalog).put("stage", stage).put("scene", scene)
            .put("music", music).put("ambience", ambience)
            .put("musicOn", musicOn).put("sceneOn", sceneOn);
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

    /** A preset's subtitle: its play order, then how its pool is built (PoolSources, the queue title's rule). */
    static String musicLine(JSONObject state, LibraryView library) throws JSONException {
        String mode = state.getString("playMode");
        String label = "artist".equals(mode) ? "By artist" : "folder".equals(mode) ? "By folder" : "Random";
        java.util.List<PoolSources.SetName> sets = new java.util.ArrayList<>();
        for (LibraryView.SetRow row : library.sets) sets.add(new PoolSources.SetName(row.id, row.name));
        return label + ": " + PoolSources.text(sets, state);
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

    /**
     * The phone's dock writes a preset in place (Dashboard.tsx, a hold of
     * play): `current` replaces the settings at `index`, keeping its id, or
     * past the last preset is added after it. Unlike `save` it writes even
     * when another preset holds the same settings: the listener chose the slot.
     */
    void write(int index, JSONObject current) throws JSONException {
        if (index >= 0 && index < size()) entries.getJSONObject(index).put("settings", current);
        else entries.put(new JSONObject().put("id", UUID.randomUUID().toString()).put("settings", current));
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
