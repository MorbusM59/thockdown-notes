package com.thockdown.soundscapes;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.net.URLDecoder;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;

/** Browser rows depend on the base sets only. The optional libraryChoice narrows playback, never siblings. */
final class CarLibrary {
    static final String PREFIX = "library:pick:";
    static final String SET_PREFIX = "set:";
    static final String ALL = "all";
    private static final Comparator<String> ORDER = String.CASE_INSENSITIVE_ORDER.thenComparing(Comparator.naturalOrder());

    static final class Row {
        final String label, subtitle, id;
        final List<String> tracks = new ArrayList<>();
        Row(String label, String subtitle, String... choice) {
            this.label = label;
            this.subtitle = subtitle;
            id = PREFIX + new JSONArray(Arrays.asList(choice));
        }
    }

    private final JSONObject catalog;
    private final Set<Integer> slots = new TreeSet<>();
    private final Set<Integer> active = new TreeSet<>();
    private final List<JSONObject> songs = new ArrayList<>();

    /** `catalog` is read, never changed: it is the session's own (MusicSession.library). */
    CarLibrary(JSONObject catalog) throws JSONException {
        this.catalog = catalog;
        JSONArray sets = catalog.optJSONArray("sets");
        for (int i = 0; sets != null && i < sets.length(); i++) slots.add(sets.getJSONObject(i).getInt("slot"));
        JSONArray selected = catalog.optJSONArray("activeSetIds");
        for (int i = 0; selected != null && i < selected.length(); i++) active.add(selected.getInt(i));
        active.retainAll(slots);
        if (active.isEmpty()) active.addAll(slots);
        JSONArray entries = catalog.getJSONArray("songs");
        for (int i = 0; i < entries.length(); i++) {
            JSONObject song = entries.getJSONObject(i);
            JSONArray ids = song.getJSONArray("setIds");
            for (int j = 0; j < ids.length(); j++) {
                if (active.contains(ids.getInt(j))) {
                    songs.add(song);
                    break;
                }
            }
        }
    }

    static String tag(JSONObject song, String key) {
        String value = song.optString(key, "").replaceAll("[\\r\\n]+", " ").trim();
        return value.isEmpty() ? "no " + key : value;
    }

    List<Row> artists() {
        TreeMap<String, TreeMap<String, Row>> groups = new TreeMap<>(ORDER);
        for (JSONObject song : songs) {
            String artist = tag(song, "artist");
            String album = tag(song, "album");
            Row row = groups.computeIfAbsent(artist, ignored -> new TreeMap<>(ORDER))
                .computeIfAbsent(album, ignored -> new Row(artist, album, "artist", artist, album));
            String path = song.optString("filePath");
            if (!path.isEmpty()) row.tracks.add(path);
        }
        List<Row> rows = new ArrayList<>();
        for (String artist : groups.keySet()) {
            rows.add(new Row(artist, "All songs", "artist", artist));
            rows.addAll(groups.get(artist).values());
        }
        return rows;
    }

    // Same path components as songPathParts in audioPlayer.ts, including SAF document IDs.
    static List<String> pathParts(String path) {
        int at = path.startsWith("content://") ? path.lastIndexOf("/document/") : -1;
        if (at >= 0) {
            path = path.substring(at + "/document/".length());
            try {
                path = URLDecoder.decode(path.replace("+", "%2B"), "UTF-8");
            } catch (IllegalArgumentException | java.io.UnsupportedEncodingException ignored) {
                // Keep the original document ID on a bad escape.
            }
            path = path.substring(path.indexOf(':') + 1);
        }
        List<String> parts = new ArrayList<>();
        for (String part : path.split("[/\\\\]+")) if (!part.isEmpty()) parts.add(part);
        return parts;
    }

    static List<String> directory(String path) {
        List<String> parts = pathParts(path);
        if (!parts.isEmpty()) parts.remove(parts.size() - 1);
        return parts;
    }

    private static final class Folder {
        final TreeMap<String, Folder> children = new TreeMap<>(ORDER);
        final List<String> direct = new ArrayList<>();

        void append(List<Row> rows, String parent, String indent, Row parentRow) {
            for (String name : children.keySet()) {
                String full = parent.isEmpty() ? name : parent + "/" + name;
                Folder child = children.get(name);
                Row row = new Row(indent + name, null, "folder", full);
                rows.add(row);
                // Prefer local tracks, then descendants in the same order as the list.
                row.tracks.addAll(child.direct);
                child.append(rows, full, indent + ".../", row);
                if (parentRow != null) parentRow.tracks.addAll(row.tracks);
            }
        }
    }

    List<Row> folders() {
        Folder root = new Folder();
        for (JSONObject song : songs) {
            Folder node = root;
            for (String part : directory(song.optString("filePath"))) {
                node = node.children.computeIfAbsent(part, ignored -> new Folder());
            }
            node.direct.add(song.optString("filePath"));
        }
        List<Row> rows = new ArrayList<>();
        // Hide the common container, keeping its children even when only one artist exists.
        if (root.children.size() == 1 && root.direct.isEmpty()) {
            String name = root.children.firstKey();
            Folder only = root.children.get(name);
            if (!only.children.isEmpty()) {
                only.append(rows, name, "", null);
                return rows;
            }
        }
        root.append(rows, "", "", null);
        return rows;
    }

    /** The catalog with a cached row's choice made in it, or null for a row today's catalog no longer has. */
    JSONObject select(String id) throws JSONException {
        JSONObject next = CatalogDocument.shallowCopy(catalog);
        if (id.startsWith(SET_PREFIX)) {
            String key = id.substring(SET_PREFIX.length());
            active.clear();
            if (ALL.equals(key)) active.addAll(slots);
            else {
                int slot;
                try { slot = Integer.parseInt(key); } catch (NumberFormatException bad) { return null; }
                if (!slots.contains(slot)) return null;
                active.add(slot);
            }
            // The play order stays as it is: an artist or folder pick set it to that grouping, and
            // the order is the reader's own control (the playback menu's Source button shows and
            // switches it), so a set picked afterwards plays in whatever order is showing.
            next.remove("libraryChoice");
        } else {
            JSONArray choice = new JSONArray(id.substring(PREFIX.length()));
            boolean artist = "artist".equals(choice.optString(0));
            boolean valid = false;
            for (Row row : artist ? artists() : folders()) {
                if (row.id.equals(id)) { valid = true; break; }
            }
            if (!valid) return null;
            next.put("libraryChoice", choice);
            next.put("playMode", artist ? "artist" : "folder");
        }
        if (active.isEmpty()) return null;
        next.remove("tagFilters");
        next.put("activeSetIds", new JSONArray(active));
        JSONObject filter = catalog.optJSONObject("filter");
        if (filter != null) next.put("filter", CatalogDocument.shallowCopy(filter).put("enabled", false));
        return next;
    }
}
