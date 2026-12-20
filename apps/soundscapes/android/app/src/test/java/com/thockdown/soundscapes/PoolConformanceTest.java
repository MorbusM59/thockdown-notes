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

/**
 * THE SHARED POOL CASES (apps/soundscapes/src/poolCases.json), run through
 * CarTags.members: the Java copy of the pool rule Android Auto's tag menus
 * use must admit exactly the songs musicLibrary.ts's membersOf admits, which
 * poolCases.test.ts checks against the same file.
 */
public class PoolConformanceTest {
    private static JSONObject file() throws Exception {
        Path dir = Paths.get("").toAbsolutePath();
        while (dir != null) {
            Path file = dir.resolve("apps/soundscapes/src/poolCases.json");
            if (Files.exists(file)) return new JSONObject(new String(Files.readAllBytes(file), StandardCharsets.UTF_8));
            dir = dir.getParent();
        }
        throw new IllegalStateException("poolCases.json not found above " + Paths.get("").toAbsolutePath());
    }

    @Test
    public void everyCaseAdmitsWhatTheSharedRuleAdmits() throws Exception {
        JSONObject file = file();
        JSONArray cases = file.getJSONArray("cases");
        for (int i = 0; i < cases.length(); i++) {
            JSONObject poolCase = cases.getJSONObject(i);
            JSONObject catalog = new JSONObject(poolCase.getJSONObject("catalog").toString());
            catalog.put("songs", file.getJSONArray("songs"));
            List<Integer> expected = new ArrayList<>();
            JSONArray members = poolCase.getJSONArray("members");
            for (int j = 0; j < members.length(); j++) expected.add(members.getInt(j));
            assertEquals(poolCase.getString("name"), expected, CarTags.members(catalog.toString()));
        }
    }
}
