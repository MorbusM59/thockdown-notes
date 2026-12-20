package com.thockdown.soundscapes;

import static org.junit.Assert.assertEquals;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

/** PoolSources.text against the cases poolSources.test.ts runs poolSourcesText on. */
public class PoolSourcesTest {
    private static JSONObject file() throws Exception {
        Path dir = Paths.get("").toAbsolutePath();
        while (dir != null) {
            Path file = dir.resolve("packages/visualizer/shared/poolSourcesCases.json");
            if (Files.exists(file)) return new JSONObject(new String(Files.readAllBytes(file), StandardCharsets.UTF_8));
            dir = dir.getParent();
        }
        throw new IllegalStateException("poolSourcesCases.json not found above " + Paths.get("").toAbsolutePath());
    }

    @Test
    public void everyCaseIsNamedAsTheSharedRuleNamesIt() throws Exception {
        JSONObject file = file();
        List<PoolSources.SetName> sets = new ArrayList<>();
        JSONArray rows = file.getJSONArray("sets");
        for (int i = 0; i < rows.length(); i++) sets.add(new PoolSources.SetName(rows.getJSONObject(i).getInt("slot"), rows.getJSONObject(i).getString("name")));
        JSONArray cases = file.getJSONArray("cases");
        for (int i = 0; i < cases.length(); i++) {
            JSONObject c = cases.getJSONObject(i);
            JSONObject facts = new JSONObject(c.getJSONObject("facts").toString());
            // The TypeScript facts name the choice and tags as the catalog does in Java: libraryChoice, tagFilters.
            if (facts.has("choice")) facts.put("libraryChoice", facts.remove("choice"));
            if (facts.has("tags")) facts.put("tagFilters", facts.remove("tags"));
            assertEquals("case " + i, c.getString("text"), PoolSources.text(sets, facts));
        }
    }
}
