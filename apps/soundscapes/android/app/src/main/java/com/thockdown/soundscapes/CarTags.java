package com.thockdown.soundscapes;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Tag choices within the current pool, in display order. Never writes to audio files. */
final class CarTags {
    static final String PREFIX = "tag:";
    static final String CLEAR = PREFIX + "clear";
    enum Kind {
        GENRE("genre", "Genres", "fa-guitar"),
        SUBGENRE("subgenre", "Subgenres", "fa-code-branch"),
        MOOD("mood", "Mood", "fa-face-smile"),
        GROUPING("grouping", "Grouping", "fa-layer-group"),
        PERSONAL("soundkeeper", "Soundkeeper tags", null);

        final String key, heading, icon;
        Kind(String key, String heading, String icon) {
            this.key = key;
            this.heading = heading;
            this.icon = icon;
        }
    }

    // Mood remains valid in saved filters, but isn't a browse destination.
    static final List<Kind> MENUS = java.util.Collections.unmodifiableList(
        java.util.Arrays.asList(Kind.GENRE, Kind.SUBGENRE, Kind.GROUPING, Kind.PERSONAL));

    static String menuId(Kind kind) { return "filters:" + kind.key; }

    static Kind menuKind(String id) {
        for (Kind kind : MENUS) if (menuId(kind).equals(id)) return kind;
        return null;
    }

    List<Row> choices(Kind kind) {
        List<Row> choices = new ArrayList<>();
        for (Row row : rows) if (row.kind == kind) choices.add(row);
        java.text.Collator order = java.text.Collator.getInstance();
        order.setStrength(java.text.Collator.SECONDARY);
        choices.sort((a, b) -> order.compare(a.name, b.name));
        return choices;
    }

    static final class Row {
        final Kind kind;
        final String name, id;
        Row(Kind kind, String name) {
            this.kind = kind;
            this.name = name;
            id = key(kind.key, name);
        }
    }

    private static String key(String kind, String name) {
        return PREFIX + kind + ":" + name.trim().toLowerCase(Locale.ROOT);
    }

    private final JSONObject catalog;
    private final List<Row> rows = new ArrayList<>();
    private final JSONArray filters;

    CarTags(String json) throws JSONException {
        catalog = new JSONObject(json);
        filters = catalog.has("tagFilters") ? catalog.getJSONArray("tagFilters") : new JSONArray();
        Set<String> selected = new HashSet<>();
        for (int i = 0; i < filters.length(); i++) {
            JSONObject filter = filters.getJSONObject(i);
            selected.add(key(filter.getString("kind"), filter.getString("name")));
        }
        Set<Integer> slots = new HashSet<>();
        JSONArray active = catalog.getJSONArray("activeSetIds");
        for (int i = 0; i < active.length(); i++) slots.add(active.getInt(i));
        JSONArray choice = catalog.optJSONArray("libraryChoice");
        Search search = new Search(catalog.optJSONObject("filter"));
        Map<String, Row> available = new TreeMap<>();
        JSONArray songs = catalog.getJSONArray("songs");
        for (int i = 0; i < songs.length(); i++) {
            JSONObject song = songs.getJSONObject(i);
            if (!inPool(song, slots, choice) || !search.matches(song)) continue;
            Map<String, Row> labels = new java.util.HashMap<>();
            JSONObject embedded = song.optJSONObject("embeddedTags");
            for (Kind kind : Kind.values()) {
                JSONArray values = kind == Kind.PERSONAL ? song.optJSONArray("customTags")
                    : embedded == null ? null : embedded.optJSONArray(kind.key);
                for (int j = 0; values != null && j < values.length(); j++) {
                    String name = values.optString(j).trim();
                    if (name.isEmpty()) continue;
                    Row row = new Row(kind, name);
                    labels.putIfAbsent(row.id, row);
                }
            }
            if (!labels.keySet().containsAll(selected)) continue;
            for (Row row : labels.values()) if (!selected.contains(row.id)) available.putIfAbsent(row.id, row);
        }
        for (Kind kind : Kind.values()) {
            for (Row row : available.values()) if (row.kind == kind) rows.add(row);
        }
    }

    String clearLabel() throws JSONException {
        if (filters.length() == 0) return null;
        List<String> names = new ArrayList<>();
        for (int i = 0; i < filters.length(); i++) {
            names.add(filters.getJSONObject(i).getString("name"));
        }
        return String.join(" | ", names);
    }

    List<Row> rows() { return rows; }

    String select(String id) throws JSONException {
        if (CLEAR.equals(id)) {
            catalog.remove("tagFilters");
            return catalog.toString();
        }
        for (Row row : rows) {
            if (!row.id.equals(id)) continue;
            filters.put(new JSONObject().put("kind", row.kind.key).put("name", row.name));
            return catalog.put("tagFilters", filters).toString();
        }
        return null; // A cached button from a different pool.
    }

    private static boolean inPool(JSONObject song, Set<Integer> slots, JSONArray choice) throws JSONException {
        JSONArray ids = song.getJSONArray("setIds");
        boolean member = false;
        for (int i = 0; i < ids.length(); i++) if (slots.contains(ids.getInt(i))) { member = true; break; }
        if (!member || choice == null) return member;
        if ("artist".equals(choice.optString(0))) {
            return CarLibrary.tag(song, "artist").equals(choice.optString(1))
                && (choice.length() == 2 || CarLibrary.tag(song, "album").equals(choice.optString(2)));
        }
        String folder = String.join("/", CarLibrary.directory(song.optString("filePath")));
        String selected = choice.optString(1);
        return folder.equals(selected) || folder.startsWith(selected + "/");
    }

    // Mirror the mobile text search for browsing while the phone UI is closed.
    private static final class Search {
        private static final Pattern TERMS = Pattern.compile("\"((?:\\\\.|[^\"\\\\])*)\"|\\S+");
        final List<String> terms = new ArrayList<>();
        char field;
        Search(JSONObject filter) {
            if (filter == null || !filter.optBoolean("enabled")) return;
            String query = filter.optString("query").toLowerCase(Locale.ROOT);
            if (!query.isEmpty() && "$§#".indexOf(query.charAt(0)) >= 0) {
                field = query.charAt(0);
                query = query.substring(1);
            }
            Matcher matcher = TERMS.matcher(query);
            while (matcher.find()) terms.add(matcher.group(1) == null ? matcher.group()
                : matcher.group(1).replace("\\\"", "\"").replace("\\\\", "\\"));
        }

        boolean matches(JSONObject song) {
            if (terms.isEmpty()) return true;
            String path = song.optString("filePath");
            String title = song.optString("title").trim();
            if (title.isEmpty()) {
                List<String> parts = CarLibrary.pathParts(path);
                if (!parts.isEmpty()) title = parts.get(parts.size() - 1).replaceFirst("\\.[^.]+$", "");
            }
            String artist = song.optString("artist"), album = song.optString("album");
            String text = field == '$' ? artist : field == '§' ? album : field == '#' ? title
                : String.join("\n", artist, album, title, path);
            text = text.toLowerCase(Locale.ROOT);
            for (String term : terms) if (!text.contains(term)) return false;
            return true;
        }
    }
}
