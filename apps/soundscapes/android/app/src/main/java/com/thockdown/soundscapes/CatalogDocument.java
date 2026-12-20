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
        JSONObject from = json();
        JSONObject next = new JSONObject();
        for (Iterator<String> keys = from.keys(); keys.hasNext(); ) {
            String key = keys.next();
            next.put(key, from.get(key));
        }
        for (String key : ListeningPresets.SELECTION) {
            next.remove(key);
            if (selection.has(key)) next.put(key, selection.get(key));
        }
        return new CatalogDocument(null, next, songs());
    }
}
