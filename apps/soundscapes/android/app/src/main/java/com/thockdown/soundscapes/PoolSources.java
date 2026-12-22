package com.thockdown.soundscapes;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * How a pool was built, in one line: packages/visualizer/shared/poolSources.ts's
 * poolSourcesText, for what the car names in Java (ListeningPresets' preset
 * subtitles). Both are held to packages/visualizer/shared/poolSourcesCases.json
 * (PoolSourcesTest.java, poolSources.test.ts), so a preset and the queue title
 * name one pool one way.
 */
final class PoolSources {
    private PoolSources() {}

    static final class SetName {
        final int slot;
        final String name;
        SetName(int slot, String name) { this.slot = slot; this.name = name; }
    }

    /** `state` holds activeSetIds, and optionally libraryChoice, tagFilters ([{name}]) and filter ({enabled, query}). */
    static String text(List<SetName> sets, JSONObject state) {
        List<String> parts = new ArrayList<>();
        parts.add(setsText(sets, state.optJSONArray("activeSetIds")));
        JSONArray choice = state.optJSONArray("libraryChoice");
        if (choice != null && choice.length() >= 2) parts.add(choiceText(choice));
        JSONArray filters = state.optJSONArray("tagFilters");
        List<String> tags = new ArrayList<>();
        for (int i = 0; filters != null && i < filters.length(); i++) {
            Object tag = filters.opt(i);
            String name = (tag instanceof JSONObject ? ((JSONObject) tag).optString("name") : String.valueOf(tag)).trim();
            if (!name.isEmpty()) tags.add("<" + name + ">");
        }
        if (!tags.isEmpty()) parts.add(String.join(" ", tags));
        JSONObject filter = state.optJSONObject("filter");
        String query = filter != null && filter.optBoolean("enabled", false) ? filter.optString("query", "").trim() : "";
        if (!query.isEmpty()) parts.add("\"" + query + "\"");
        return String.join(" | ", parts);
    }

    private static String setsText(List<SetName> sets, JSONArray activeIds) {
        Set<Integer> active = new HashSet<>();
        for (int i = 0; activeIds != null && i < activeIds.length(); i++) active.add(activeIds.optInt(i));
        List<String> named = new ArrayList<>();
        for (SetName set : sets) {
            if (!active.contains(set.slot)) continue;
            String name = set.name == null ? "" : set.name.trim();
            named.add(name.isEmpty() ? "Untitled" : name);
        }
        if (named.isEmpty()) return "No sets";
        if (named.size() == sets.size()) return "All sets";
        return String.join(", ", named);
    }

    private static String choiceText(JSONArray choice) {
        if ("artist".equals(choice.optString(0))) {
            return choice.length() > 2 && !choice.isNull(2) ? choice.optString(1) + " (" + choice.optString(2) + ")" : choice.optString(1);
        }
        String[] parts = choice.optString(1).split("/");
        String last = "";
        for (String part : parts) if (!part.isEmpty()) last = part;
        return "/" + last;
    }
}
