package com.thockdown.soundscapes;

import org.json.JSONObject;
import org.junit.Test;
import static org.junit.Assert.*;

public class ListeningPresetsTest {
    @Test public void dashboardUsesFirstThreeAndOnlyFillsSpareSlotWithResume() throws Exception {
        ListeningPresets list = new ListeningPresets("[]");
        for (int count = 0; count <= 4; count++) {
            assertEquals(count < 3, list.suggestResume());
            assertEquals(Math.min(count, 3), list.suggestedCount());
            if (count < 4) list.save(new JSONObject().put("music", count));
        }
        String fourth = list.id(3);
        list.remove(list.id(0));
        assertEquals(fourth, list.id(2));
        assertFalse(list.suggestResume());
        list.remove(fourth);
        assertTrue(list.suggestResume());
    }

    @Test public void presetRestoresOrderedTagsAndLabelsOnlyTheFullLibraryAsAllSets() throws Exception {
        JSONObject catalog = new JSONObject("{activeSetIds:[1,2],filter:{},tagFilters:["
            + "{kind:'genre',name:'Rock'},{kind:'mood',name:'Calm'}]}");
        ListeningPresets presets = new ListeningPresets("[]");
        presets.save(ListeningPresets.snapshot(catalog,"neutral","sea",77,44,true,false));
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
        list.save(a);
        list.save(a);
        assertEquals(1, list.size());
        assertEquals("[Thocky] | \u266b (77) | \u262e off", ListeningPresets.title(a,"Thocky","Sea"));
        LibraryView library = LibraryView.of("{}");
        library.sets.add(new LibraryView.SetRow(1,"SetA",true));
        library.sets.add(new LibraryView.SetRow(2,"SetB",true));
        assertEquals("By folder: All sets | \"rain\"", ListeningPresets.musicLine(a,library));
        c.put("playMode","artist");
        JSONObject b = ListeningPresets.snapshot(c,"neutral","sea",77,44,true,false);
        assertEquals("By artist: All sets | \"rain\"", ListeningPresets.musicLine(b,library));
        list.save(b);
        String id = list.id(1);
        String deleted = list.id(0);
        list.remove(deleted);
        list.remove(deleted); // A stale row cannot delete the preset now at index zero.
        assertEquals(1, list.size());
        assertEquals(id, list.id(0));
        assertEquals(0, list.match(b));
        c = recalled(c, a);
        assertEquals("folder",c.getString("playMode"));
        assertTrue(c.has("songs"));
        assertFalse(a.has("songs"));
    }

    private static JSONObject recalled(JSONObject catalog, JSONObject preset) throws Exception {
        return new JSONObject(CatalogDocument.of(catalog.toString()).select(ListeningPresets.selection(preset)).text());
    }

    @Test public void writeReplacesInPlaceKeepingItsIdAndAppendsPastTheEnd() throws Exception {
        ListeningPresets list = new ListeningPresets("[]");
        list.save(new JSONObject().put("music", 1));
        String id = list.id(0);
        list.write(0, new JSONObject().put("music", 2));
        assertEquals(1, list.size());
        assertEquals(id, list.id(0));
        assertEquals(2, list.settings(0).getInt("music"));
        list.write(5, new JSONObject().put("music", 2));
        assertEquals(2, list.size());
        assertNotEquals(id, list.id(1));
    }
}
