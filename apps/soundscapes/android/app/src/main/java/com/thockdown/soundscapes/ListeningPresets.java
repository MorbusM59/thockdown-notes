package com.thockdown.soundscapes;

import android.content.Context;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.util.TreeSet;
import java.util.UUID;

/**
 * Shared listening snapshots in SLOTS fixed slots, numbered 1..SLOTS the
 * same on the phone's dock and in the car; a slot is empty (null) or holds
 * `{ id, settings }`. A list stored before the slots (no holes, any length)
 * reads as its first SLOTS entries in slots 1..N.
 * No active pointer, song, position, timer or rotation belongs to a snapshot.
 * The desktop keeps its slots by the same rules in TypeScript
 * (packages/visualizer/soundkeeper/playPresetSlots.ts); both are held to
 * packages/visualizer/soundkeeper/playPresetCases.json (ListeningPresetsTest).
 */
final class ListeningPresets {
    static final int SLOTS = 6;
    private final JSONArray entries = new JSONArray();

    ListeningPresets(String json) throws JSONException {
        JSONArray stored = new JSONArray(json);
        for (int i = 0; i < SLOTS; i++) {
            JSONObject entry = i < stored.length() ? stored.optJSONObject(i) : null;
            entries.put(entry != null && entry.has("id") && entry.has("settings") ? entry : JSONObject.NULL);
        }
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
            .put("tagFilters", saysSomething(from.optJSONArray("tagFilters")))
            .put("libraryChoice", saysSomething(from.optJSONArray("libraryChoice")))
            .put("playMode", from.optString("playMode", "mix"));
    }

    /** `list`, or null (left out) when it is empty: an empty tag list or library choice narrows nothing. */
    private static JSONArray saysSomething(JSONArray list) {
        return list == null || list.length() == 0 ? null : list;
    }

    static JSONObject snapshot(JSONObject catalog, String stage, String scene, int music, int ambience,
                               boolean musicOn, boolean sceneOn) throws JSONException {
        return selection(catalog).put("stage", stage).put("scene", scene)
            .put("music", music).put("ambience", ambience)
            .put("musicOn", musicOn).put("sceneOn", sceneOn);
    }

    /** Whether slot `index` (0-based) holds a preset. */
    boolean filled(int index) { return index >= 0 && index < SLOTS && !entries.isNull(index); }

    /** The filled slots, in slot order. */
    java.util.List<Integer> filledSlots() {
        java.util.List<Integer> slots = new java.util.ArrayList<>();
        for (int i = 0; i < SLOTS; i++) if (filled(i)) slots.add(i);
        return slots;
    }

    private static final int DASHBOARD_SLOTS = 3;
    /** The car's dashboard suggestions: the first DASHBOARD_SLOTS filled slots. */
    java.util.List<Integer> suggested() {
        java.util.List<Integer> slots = filledSlots();
        return slots.subList(0, Math.min(slots.size(), DASHBOARD_SLOTS));
    }
    boolean suggestResume() { return filledSlots().size() < DASHBOARD_SLOTS; }

    String id(int index) throws JSONException { return entries.getJSONObject(index).getString("id"); }

    JSONObject find(String id) throws JSONException {
        for (int i : filledSlots()) if (id(i).equals(id)) return settings(i);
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

    /** The slot whose settings are `current`, or -1. */
    int match(JSONObject current) throws JSONException {
        String key = current.toString();
        for (int i : filledSlots()) if (settings(i).toString().equals(key)) return i;
        return -1;
    }

    /**
     * Saves `current` to slot `index`, the listener's choice (the phone's dock,
     * the car's "Save to a slot"): a filled slot keeps its id, an empty one gets
     * a new one. It writes even when another slot holds the same settings.
     */
    void write(int index, JSONObject current) throws JSONException {
        if (index < 0 || index >= SLOTS) return;
        if (filled(index)) entries.getJSONObject(index).put("settings", current);
        else entries.put(index, new JSONObject().put("id", UUID.randomUUID().toString()).put("settings", current));
    }

    /** Empties the slot holding the preset `id`; the other slots keep their numbers. */
    void remove(String id) throws JSONException {
        for (int i : filledSlots()) {
            if (id(i).equals(id)) {
                entries.put(i, JSONObject.NULL);
                return;
            }
        }
    }
}
