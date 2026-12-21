package com.thockdown.soundscapes;

import org.json.JSONObject;
import org.junit.Test;
import static org.junit.Assert.*;

public class ListeningPresetsTest {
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
        LibraryView library = LibraryView.of("{}");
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
        LibraryView library = LibraryView.of("{}");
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
