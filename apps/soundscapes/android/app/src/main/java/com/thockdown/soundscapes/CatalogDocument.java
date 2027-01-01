package com.thockdown.soundscapes;

import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * One state of the music catalog (musicLibrary.ts's MusicCatalog), held in
 * memory: its JSON text and its parsed form, each made from the other the
 * first time it is asked for. A library of two thousand songs is over a
 * megabyte of text, and reading, parsing or writing it takes 100 to 200 ms on
 * a phone, so MusicSession keeps the current one rather than its file.
 *
 * NEVER CHANGED IN PLACE: a change is another document, sharing the songs it
 * did not touch. What `json` and `songs` return is for reading only.
 */
final class CatalogDocument {
    private String text;
    private JSONObject json;
    private Map<Integer, JSONObject> songs;

    private CatalogDocument(String text, JSONObject json, Map<Integer, JSONObject> songs) {
        this.text = text;
        this.json = json;
        this.songs = songs;
    }

    static CatalogDocument of(String text) {
        return new CatalogDocument(text, null, null);
    }

    synchronized String text() {
        if (text == null) text = json.toString();
        return text;
    }

    /** The catalog parsed, for reading only; one that cannot be parsed names nothing. */
    synchronized JSONObject json() {
        if (json == null) {
            try {
                json = new JSONObject(text);
            } catch (JSONException unreadable) {
                json = new JSONObject();
            }
        }
        return json;
    }

    /** The songs by id, for reading only. */
    synchronized Map<Integer, JSONObject> songs() {
        if (songs != null) return songs;
        songs = new HashMap<>();
        JSONArray list = json().optJSONArray("songs");
        for (int at = 0; list != null && at < list.length(); at += 1) {
            JSONObject song = list.optJSONObject(at);
            if (song != null) songs.put(song.optInt("id"), song);
        }
        return songs;
    }

    /** `json` with its fields in an object of its own, for a caller that replaces some; the values are shared, for reading only. */
    static JSONObject shallowCopy(JSONObject json) throws JSONException {
        JSONObject copy = new JSONObject();
        for (Iterator<String> keys = json.keys(); keys.hasNext(); ) {
            String key = keys.next();
            copy.put(key, json.get(key));
        }
        return copy;
    }

    /**
     * This catalog after `change` (musicLibrary.ts's CatalogChange): `fields`
     * replaced, `without` removed, and each of `songs` in place of the one
     * with its id. Songs are neither added, removed nor moved by a change.
     */
    CatalogDocument change(JSONObject change) throws JSONException {
        JSONObject next = shallowCopy(json());
        JSONObject fields = change.getJSONObject("fields");
        for (Iterator<String> keys = fields.keys(); keys.hasNext(); ) {
            String key = keys.next();
            next.put(key, fields.get(key));
        }
        JSONArray without = change.getJSONArray("without");
        for (int at = 0; at < without.length(); at += 1) next.remove(without.getString(at));
        JSONArray changed = change.getJSONArray("songs");
        if (changed.length() == 0) return new CatalogDocument(null, next, songs());
        Map<Integer, JSONObject> byId = new HashMap<>(songs());
        for (int at = 0; at < changed.length(); at += 1) {
            JSONObject song = changed.getJSONObject(at);
            byId.put(song.getInt("id"), song);
        }
        JSONArray list = new JSONArray();
        JSONArray before = json().getJSONArray("songs");
        for (int at = 0; at < before.length(); at += 1) list.put(byId.get(before.getJSONObject(at).getInt("id")));
        next.put("songs", list);
        return new CatalogDocument(null, next, byId);
    }

    /** Which songs play, and in what order (ListeningPresets.selection). */
    JSONObject selection() throws JSONException {
        return ListeningPresets.selection(json());
    }

    /**
     * This catalog with `selection` (ListeningPresets.selection) in place of
     * its own: a field the selection lacks is cleared. This same document when
     * it already selects exactly that.
     */
    CatalogDocument select(JSONObject selection) throws JSONException {
        if (selection().toString().equals(selection.toString())) return this;
        JSONObject next = shallowCopy(json());
        for (String key : ListeningPresets.SELECTION) {
            next.remove(key);
            if (selection.has(key)) next.put(key, selection.get(key));
        }
        return new CatalogDocument(null, next, songs());
    }
}
