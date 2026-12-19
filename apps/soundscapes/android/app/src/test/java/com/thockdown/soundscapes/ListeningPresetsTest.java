package com.thockdown.soundscapes;

import org.json.JSONObject;
import org.junit.Test;
import static org.junit.Assert.*;

public class ListeningPresetsTest {
    @Test public void reloadsCannotAdvancePresetTaps() {
        ListeningPresets.BrowseRows rows = new ListeningPresets.BrowseRows();
        String first = rows.row("a");
        String sibling = rows.row("b");
        assertEquals(first, rows.row("a"));
        assertEquals("a", rows.consume(first));
        assertNull(rows.consume(first));
        assertNull(rows.consume(sibling));
        String second = rows.row("a");
        assertNull(new ListeningPresets.BrowseRows().consume(second));
        assertEquals("a", rows.consume(second));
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
        assertEquals("By folder: SetA | SetB", ListeningPresets.musicLine(a,library));
        c.put("playMode","artist");
        JSONObject b = ListeningPresets.snapshot(c,"neutral","sea",77,44,true,false);
        assertEquals("By artist: SetA | SetB", ListeningPresets.musicLine(b,library));
        list.save(b);
        String id = list.id(1);
        list.remove(list.id(0));
        assertEquals(id, list.id(0));
        assertEquals(0, list.match(b));
        ListeningPresets.applyPool(c,a);
        assertEquals("folder",c.getString("playMode"));
        assertTrue(c.has("songs"));
        assertFalse(a.has("songs"));
    }

    @Test public void onlyThreeConsecutiveTapsDelete() {
        ListeningPresets.Taps taps = new ListeningPresets.Taps();
        assertEquals(ListeningPresets.Taps.Action.RECALL, taps.tap("a"));
        assertEquals(ListeningPresets.Taps.Action.CONFIRM, taps.tap("a"));
        assertTrue(taps.prompt("a"));
        assertEquals(ListeningPresets.Taps.Action.RECALL, taps.tap("b"));
        assertFalse(taps.prompt("a"));
        assertEquals(ListeningPresets.Taps.Action.CONFIRM, taps.tap("b"));
        assertEquals(ListeningPresets.Taps.Action.DELETE, taps.tap("b"));
        assertFalse(taps.prompt("b"));
    }
}
