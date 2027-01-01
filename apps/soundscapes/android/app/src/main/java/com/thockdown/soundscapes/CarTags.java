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

    /** `catalog` is read, never changed: it is the session's own (MusicSession.library). */
    CarTags(JSONObject catalog) throws JSONException {
        this.catalog = catalog;
        filters = catalog.has("tagFilters") ? catalog.getJSONArray("tagFilters") : new JSONArray();
        Pool pool = new Pool(catalog);
        Map<String, Row> available = new TreeMap<>();
        JSONArray songs = catalog.getJSONArray("songs");
        for (int i = 0; i < songs.length(); i++) {
            JSONObject song = songs.getJSONObject(i);
            if (!pool.admits(song)) continue;
            for (Row row : labels(song).values()) if (!pool.tags.contains(row.id)) available.putIfAbsent(row.id, row);
        }
        for (Kind kind : Kind.values()) {
            for (Row row : available.values()) if (row.kind == kind) rows.add(row);
        }
    }

    /**
     * The ids of the songs the pool admits: the rule musicLibrary.ts's
     * membersOf applies (sets, library choice, text filter, tag filters),
     * before one-entry-per-recording. The car lists only tags these songs
     * carry, so a tag it offers never leads to an empty pool. Held equal to
     * membersOf by the shared cases in apps/soundscapes/src/poolCases.json
     * (PoolConformanceTest.java, poolCases.test.ts).
     */
    static List<Integer> members(String json) throws JSONException {
        JSONObject catalog = new JSONObject(json);
        Pool pool = new Pool(catalog);
        List<Integer> ids = new ArrayList<>();
        JSONArray songs = catalog.getJSONArray("songs");
        for (int i = 0; i < songs.length(); i++) {
            JSONObject song = songs.getJSONObject(i);
            if (pool.admits(song)) ids.add(song.getInt("id"));
        }
        return ids;
    }

    /** A song's tags, every kind, keyed as a row's id is. */
    private static Map<String, Row> labels(JSONObject song) {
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
        return labels;
    }

    /** What a catalog admits to its pool, read once per catalog. */
    private static final class Pool {
        final Set<Integer> slots = new HashSet<>();
        final JSONArray choice;
        final Search search;
        final Set<String> tags = new HashSet<>();

        Pool(JSONObject catalog) throws JSONException {
            JSONArray active = catalog.getJSONArray("activeSetIds");
            for (int i = 0; i < active.length(); i++) slots.add(active.getInt(i));
            choice = catalog.optJSONArray("libraryChoice");
            search = new Search(catalog.optJSONObject("filter"));
            JSONArray filters = catalog.optJSONArray("tagFilters");
            for (int i = 0; filters != null && i < filters.length(); i++) {
                JSONObject filter = filters.getJSONObject(i);
                tags.add(key(filter.getString("kind"), filter.getString("name")));
            }
        }

        boolean admits(JSONObject song) throws JSONException {
            return inPool(song, slots, choice) && search.matches(song) && labels(song).keySet().containsAll(tags);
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

    /** The catalog narrowed by the tag `id` names too, or by none for CLEAR; null for a tag this pool does not offer. */
    JSONObject select(String id) throws JSONException {
        JSONObject next = CatalogDocument.shallowCopy(catalog);
        if (CLEAR.equals(id)) {
            next.remove("tagFilters");
            return next;
        }
        for (Row row : rows) {
            if (!row.id.equals(id)) continue;
            JSONArray narrowed = new JSONArray();
            for (int i = 0; i < filters.length(); i++) narrowed.put(filters.get(i));
            narrowed.put(new JSONObject().put("kind", row.kind.key).put("name", row.name));
            return next.put("tagFilters", narrowed);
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

    /**
     * audioPlayer.ts's pool filter (poolSearchFor, createPoolFilterMatcher),
     * read the same way: a leading $, § or # narrows it to one tag, a quoted
     * phrase is one term (\" and \\ escaped, an unclosed quote running to
     * the end, an empty one dropped), every term must appear.
     */
    private static final class Search {
        final List<String> terms = new ArrayList<>();
        char field;
        Search(JSONObject filter) {
            if (filter == null || !filter.optBoolean("enabled")) return;
            String query = filter.optString("query");
            if (!query.isEmpty() && "$§#".indexOf(query.charAt(0)) >= 0) {
                field = query.charAt(0);
                query = query.substring(1);
            }
            int index = 0;
            while (index < query.length()) {
                while (index < query.length() && isSpace(query.charAt(index))) index++;
                if (index >= query.length()) break;
                if (query.charAt(index) == '"') {
                    index++;
                    StringBuilder phrase = new StringBuilder();
                    while (index < query.length() && query.charAt(index) != '"') {
                        if (query.charAt(index) == '\\' && index + 1 < query.length()
                            && (query.charAt(index + 1) == '"' || query.charAt(index + 1) == '\\')) index++;
                        phrase.append(query.charAt(index));
                        index++;
                    }
                    if (index < query.length()) index++;
                    if (phrase.length() > 0) terms.add(phrase.toString().toLowerCase(Locale.ROOT));
                } else {
                    int start = index;
                    while (index < query.length() && !isSpace(query.charAt(index))) index++;
                    terms.add(query.substring(start, index).toLowerCase(Locale.ROOT));
                }
            }
        }

        /** JavaScript's \s: Unicode white space and the byte-order mark. */
        private static boolean isSpace(char c) {
            return Character.isWhitespace(c) || Character.isSpaceChar(c) || c == '\uFEFF';
        }

        /** audioPlayer.ts's songTagText for a tag read from storage: one line, trimmed. */
        private static String text(String value) {
            return value.replaceAll("[\\r\\n]+", " ").trim();
        }

        boolean matches(JSONObject song) {
            if (terms.isEmpty()) return true;
            String path = song.optString("filePath");
            String title = text(song.optString("title"));
            if (title.isEmpty()) {
                List<String> parts = CarLibrary.pathParts(path);
                if (!parts.isEmpty()) title = text(parts.get(parts.size() - 1).replaceFirst("\\.[^.]+$", ""));
            }
            String artist = text(song.optString("artist")), album = text(song.optString("album"));
            String[] fields = field == '$' ? new String[]{artist} : field == '§' ? new String[]{album}
                : field == '#' ? new String[]{title} : new String[]{artist, album, title, path};
            for (int i = 0; i < fields.length; i++) fields[i] = fields[i].toLowerCase(Locale.ROOT);
            for (String term : terms) {
                boolean found = false;
                for (String text : fields) if (text.contains(term)) { found = true; break; }
                if (!found) return false;
            }
            return true;
        }
    }
}
