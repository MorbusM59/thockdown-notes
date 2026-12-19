package com.thockdown.soundscapes;

import org.json.JSONObject;
import org.junit.Test;
import static org.junit.Assert.*;

public class ListeningPresetsTest {
    @Test public void snapshotsIgnoreRotationAndKeepStableIds() throws Exception {
        JSONObject c = new JSONObject("{activeSetIds:[2,1],filter:{query:'rain',enabled:true},playMode:'folder',songs:[]}");
        JSONObject a = ListeningPresets.snapshot(c,"neutral","sea",77,44,true,false);
        ListeningPresets list = new ListeningPresets("[]");
        list.save(a);
        list.save(a);
        assertEquals(1, list.size());
        assertEquals("\u268f", ListeningPresets.modeIcon(a));
        c.put("playMode","artist");
        JSONObject b = ListeningPresets.snapshot(c,"neutral","sea",77,44,true,false);
        assertEquals("\u2687", ListeningPresets.modeIcon(b));
        list.save(b);
        String id = list.id(1);
        list.remove(list.id(0), a);
        assertEquals(id, list.id(0));
        assertEquals(0, list.match(b));
        ListeningPresets.applyPool(c,a);
        assertEquals("folder",c.getString("playMode"));
        assertTrue(c.has("songs"));
        assertFalse(a.has("songs"));
    }
}
