package com.thockdown.soundscapes;

import static org.junit.Assert.*;

import org.json.JSONObject;
import org.junit.Test;

/** A change of which songs play is another document over the same songs, and none at all when it selects what plays already. */
public class CatalogDocumentTest {
    private static final String CATALOG = "{songs:[{id:1,title:'A'},{id:2,title:'B'}],sets:[],activeSetIds:[2,1],"
        + "filter:{query:'',enabled:false},tagFilters:[{kind:'mood',name:'Calm'}],recentFilters:['x']}";

    @Test public void aSelectionReplacesOnlyWhatItSelects() throws Exception {
        CatalogDocument before = CatalogDocument.of(CATALOG);
        JSONObject selection = before.selection().put("playMode", "folder");
        selection.remove("tagFilters");
        CatalogDocument after = before.select(selection);
        assertNotSame(before, after);
        assertSame("the songs were copied", before.songs().get(1), after.songs().get(1));
        JSONObject stored = new JSONObject(after.text());
        assertEquals("folder", stored.getString("playMode"));
        assertFalse(stored.has("tagFilters"));
        assertEquals(2, stored.getJSONArray("songs").length());
        assertEquals("x", stored.getJSONArray("recentFilters").getString(0));
        assertEquals("the document changed in place", 1, before.json().getJSONArray("tagFilters").length());
    }

    @Test public void selectingWhatPlaysAlreadyIsNoChange() throws Exception {
        CatalogDocument document = CatalogDocument.of(CATALOG);
        assertSame(document, document.select(document.selection()));
        // The order the sets were switched on in is not part of it, nor is a play order left unsaid.
        assertEquals("[1,2]", document.selection().getJSONArray("activeSetIds").toString());
        assertEquals("mix", document.selection().getString("playMode"));
    }

    @Test public void aChangeReplacesFieldsAndSongsWhereTheyStand() throws Exception {
        CatalogDocument before = CatalogDocument.of(CATALOG);
        CatalogDocument after = before.change(new JSONObject("{fields:{playMode:'folder'},without:['tagFilters'],songs:[{id:1,title:'A',likes:2}]}"));
        JSONObject stored = new JSONObject(after.text());
        assertEquals("folder", stored.getString("playMode"));
        assertFalse(stored.has("tagFilters"));
        assertEquals("[2,1]", stored.getJSONArray("activeSetIds").toString());
        assertEquals(2, stored.getJSONArray("songs").getJSONObject(0).getInt("likes"));
        assertEquals("B", stored.getJSONArray("songs").getJSONObject(1).getString("title"));
        assertEquals(2, after.songs().get(1).getInt("likes"));
        assertFalse("the document changed in place", before.songs().get(1).has("likes"));

        CatalogDocument selected = after.change(new JSONObject("{fields:{activeSetIds:[1]},without:[],songs:[]}"));
        assertSame("the songs were copied", after.songs(), selected.songs());
    }

    @Test public void anUnreadableCatalogNamesNothing() {
        assertTrue(CatalogDocument.of("{broken").songs().isEmpty());
    }
}
