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

    @Test public void anUnreadableCatalogNamesNothing() {
        assertTrue(CatalogDocument.of("{broken").songs().isEmpty());
    }
}
