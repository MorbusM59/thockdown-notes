package com.thockdown.soundscapes;

import org.json.JSONObject;
import org.junit.Test;
import static org.junit.Assert.*;

public class ListeningPresetsTest {
    /** The cases playPresetSlots.test.ts runs the desktop's slots on, found above the Gradle project. */
    private static JSONObject sharedCases() throws Exception {
        java.nio.file.Path dir = java.nio.file.Paths.get("").toAbsolutePath();
        while (dir != null) {
            java.nio.file.Path file = dir.resolve("packages/visualizer/soundkeeper/playPresetCases.json");
            if (java.nio.file.Files.exists(file)) {
                return new JSONObject(new String(java.nio.file.Files.readAllBytes(file), java.nio.charset.StandardCharsets.UTF_8));
            }
            dir = dir.getParent();
        }
        throw new IllegalStateException("playPresetCases.json not found above " + java.nio.file.Paths.get("").toAbsolutePath());
    }

    private static JSONObject snapshotOf(JSONObject facts) throws Exception {
        return ListeningPresets.snapshot(facts, facts.getString("stage"), facts.getString("scene"),
            facts.getInt("music"), facts.getInt("ambience"), facts.getBoolean("musicOn"), facts.getBoolean("sceneOn"));
    }

    /**
     * Whether two JSON values are equal, key order aside. Not JSONObject.similar:
     * the unit tests compile against android.jar's org.json, which lacks it.
     */
    private static boolean same(Object a, Object b) throws Exception {
        if (a instanceof JSONObject && b instanceof JSONObject) {
            JSONObject x = (JSONObject) a, y = (JSONObject) b;
            if (x.length() != y.length()) return false;
            for (java.util.Iterator<String> keys = x.keys(); keys.hasNext(); ) {
                String key = keys.next();
                if (!y.has(key) || !same(x.get(key), y.get(key))) return false;
            }
            return true;
        }
        if (a instanceof org.json.JSONArray && b instanceof org.json.JSONArray) {
            org.json.JSONArray x = (org.json.JSONArray) a, y = (org.json.JSONArray) b;
            if (x.length() != y.length()) return false;
            for (int i = 0; i < x.length(); i++) if (!same(x.get(i), y.get(i))) return false;
            return true;
        }
        if (a instanceof Number && b instanceof Number) return ((Number) a).doubleValue() == ((Number) b).doubleValue();
        return a.equals(b);
    }

    private static Object idAt(ListeningPresets list, int slot) throws Exception {
        return list.filled(slot) ? list.id(slot) : JSONObject.NULL;
    }

    @Test public void theSharedCasesReadSnapshotMatchAndWriteAsTheDesktopDoes() throws Exception {
        JSONObject file = sharedCases();
        org.json.JSONArray read = file.getJSONArray("read");
        for (int i = 0; i < read.length(); i++) {
            JSONObject c = read.getJSONObject(i);
            ListeningPresets list = new ListeningPresets(c.getJSONArray("stored").toString());
            for (int slot = 0; slot < ListeningPresets.SLOTS; slot++) {
                assertEquals("read " + i + " slot " + slot, c.getJSONArray("ids").get(slot), idAt(list, slot));
            }
        }
        org.json.JSONArray snapshots = file.getJSONArray("snapshot");
        for (int i = 0; i < snapshots.length(); i++) {
            JSONObject c = snapshots.getJSONObject(i);
            JSONObject taken = snapshotOf(c.getJSONObject("facts"));
            assertTrue("snapshot " + i + ": " + taken, same(taken, c.getJSONObject("settings")));
        }
        org.json.JSONArray matches = file.getJSONArray("match");
        for (int i = 0; i < matches.length(); i++) {
            JSONObject c = matches.getJSONObject(i);
            ListeningPresets list = new ListeningPresets("[]");
            org.json.JSONArray slots = c.getJSONArray("slots");
            for (int slot = 0; slot < slots.length(); slot++) {
                if (!slots.isNull(slot)) list.write(slot, snapshotOf(slots.getJSONObject(slot)));
            }
            assertEquals(c.getString("about"), c.getInt("active"), list.match(snapshotOf(c.getJSONObject("current"))));
        }
        org.json.JSONArray writes = file.getJSONArray("write");
        for (int i = 0; i < writes.length(); i++) {
            JSONObject c = writes.getJSONObject(i);
            ListeningPresets list = new ListeningPresets(c.getJSONArray("stored").toString());
            int index = c.getInt("index");
            list.write(index, new JSONObject().put("music", 9));
            for (int slot = 0; slot < ListeningPresets.SLOTS; slot++) {
                Object expected = c.getJSONArray("ids").get(slot);
                // "new" stands for an id the write made up: present, and not one the list held before.
                if ("new".equals(expected)) {
                    assertTrue("write " + i + " slot " + slot, list.filled(slot));
                    assertNotEquals("write " + i, "a", list.id(slot));
                } else {
                    assertEquals("write " + i + " slot " + slot, expected, idAt(list, slot));
                }
            }
            if (index >= 0 && index < ListeningPresets.SLOTS) assertEquals(9, list.settings(index).getInt("music"));
        }
    }

    @Test public void dashboardSuggestsTheFirstThreeFilledSlotsAndResumeUntilThreeAreFilled() throws Exception {
        ListeningPresets list = new ListeningPresets("[]");
        assertTrue(list.suggestResume());
        list.write(4, new JSONObject().put("music", 4));
        list.write(1, new JSONObject().put("music", 1));
        assertTrue(list.suggestResume());
        list.write(5, new JSONObject().put("music", 5));
        list.write(0, new JSONObject().put("music", 0));
        assertFalse(list.suggestResume());
        assertEquals(java.util.Arrays.asList(0, 1, 4), list.suggested());
        list.remove(list.id(1));
        assertEquals(java.util.Arrays.asList(0, 4, 5), list.suggested());
    }

    @Test public void slotsKeepTheirNumbersAcrossDeletesAndAListFromBeforeTheSlotsFillsTheFirstOnes() throws Exception {
        ListeningPresets old = new ListeningPresets("[{id:'a',settings:{music:1}},{id:'b',settings:{music:2}},"
            + "{id:'c',settings:{}},{id:'d',settings:{}},{id:'e',settings:{}},{id:'f',settings:{}},{id:'g',settings:{}}]");
        assertEquals(java.util.Arrays.asList(0, 1, 2, 3, 4, 5), old.filledSlots());
        assertNull(old.find("g"));
        old.remove("a");
        assertFalse(old.filled(0));
        assertEquals("b", old.id(1));
        ListeningPresets reread = new ListeningPresets(persisted(old));
        assertFalse(reread.filled(0));
        assertEquals(2, reread.settings(1).getInt("music"));
        reread.write(0, new JSONObject().put("music", 9));
        assertEquals(0, reread.match(new JSONObject().put("music", 9)));
        reread.write(6, new JSONObject());
        reread.write(-1, new JSONObject());
        assertEquals(6, reread.filledSlots().size());
    }

    private static String persisted(ListeningPresets list) throws Exception {
        org.json.JSONArray out = new org.json.JSONArray();
        for (int i = 0; i < ListeningPresets.SLOTS; i++) {
            out.put(list.filled(i) ? new JSONObject().put("id", list.id(i)).put("settings", list.settings(i)) : JSONObject.NULL);
        }
        return out.toString();
    }

    @Test public void presetRestoresOrderedTagsAndLabelsOnlyTheFullLibraryAsAllSets() throws Exception {
        JSONObject catalog = new JSONObject("{activeSetIds:[1,2],filter:{},tagFilters:["
            + "{kind:'genre',name:'Rock'},{kind:'mood',name:'Calm'}]}");
        ListeningPresets presets = new ListeningPresets("[]");
        presets.write(0, ListeningPresets.snapshot(catalog,"neutral","sea",77,44,true,false));
        JSONObject saved = new JSONObject(presets.settings(0).toString());
        catalog.remove("tagFilters");
        JSONObject unfiltered = ListeningPresets.snapshot(catalog,"neutral","sea",77,44,true,false);
        catalog = recalled(catalog, saved);
        assertEquals("genre", catalog.getJSONArray("tagFilters").getJSONObject(0).getString("kind"));
        assertEquals("Calm", catalog.getJSONArray("tagFilters").getJSONObject(1).getString("name"));
        LibraryView library = LibraryView.of(new JSONObject());
        library.sets.add(new LibraryView.SetRow(1,"Set A",true));
        library.sets.add(new LibraryView.SetRow(2,"Set B",true));
        assertEquals("Random: All sets | <Rock> <Calm>", ListeningPresets.musicLine(saved,library));
        library.sets.add(new LibraryView.SetRow(3,"Set C",false));
        assertEquals("Random: Set A, Set B | <Rock> <Calm>", ListeningPresets.musicLine(saved,library));
        catalog = recalled(catalog, unfiltered);
        assertFalse(catalog.has("tagFilters"));
    }

    @Test public void snapshotsIgnoreRotationAndKeepStableIds() throws Exception {
        JSONObject c = new JSONObject("{activeSetIds:[2,1],filter:{query:'rain',enabled:true},playMode:'folder',songs:[]}");
        JSONObject a = ListeningPresets.snapshot(c,"neutral","sea",77,44,true,false);
        ListeningPresets list = new ListeningPresets("[]");
        list.write(0, a);
        assertEquals("[Thocky] | \u266b (77) | \u262e off", ListeningPresets.title(a,"Thocky","Sea"));
        LibraryView library = LibraryView.of(new JSONObject());
        library.sets.add(new LibraryView.SetRow(1,"SetA",true));
        library.sets.add(new LibraryView.SetRow(2,"SetB",true));
        assertEquals("By folder: All sets | \"rain\"", ListeningPresets.musicLine(a,library));
        c.put("playMode","artist");
        JSONObject b = ListeningPresets.snapshot(c,"neutral","sea",77,44,true,false);
        assertEquals("By artist: All sets | \"rain\"", ListeningPresets.musicLine(b,library));
        list.write(1, b);
        String id = list.id(1);
        String deleted = list.id(0);
        list.remove(deleted);
        list.remove(deleted); // A stale row deletes nothing: the slot is already empty.
        assertEquals(java.util.Arrays.asList(1), list.filledSlots());
        assertEquals(id, list.id(1));
        assertEquals(1, list.match(b));
        c = recalled(c, a);
        assertEquals("folder",c.getString("playMode"));
        assertTrue(c.has("songs"));
        assertFalse(a.has("songs"));
    }

    private static JSONObject recalled(JSONObject catalog, JSONObject preset) throws Exception {
        return new JSONObject(CatalogDocument.of(catalog.toString()).select(ListeningPresets.selection(preset)).text());
    }

    @Test public void writeReplacesInPlaceKeepingItsIdAndFillsAnEmptySlotWithANewOne() throws Exception {
        ListeningPresets list = new ListeningPresets("[]");
        list.write(0, new JSONObject().put("music", 1));
        String id = list.id(0);
        list.write(0, new JSONObject().put("music", 2));
        assertEquals(id, list.id(0));
        assertEquals(2, list.settings(0).getInt("music"));
        list.write(4, new JSONObject().put("music", 2));
        assertEquals(java.util.Arrays.asList(0, 4), list.filledSlots());
        assertNotEquals(id, list.id(4));
    }
}
