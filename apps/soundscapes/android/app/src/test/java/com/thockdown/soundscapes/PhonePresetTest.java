package com.thockdown.soundscapes;

import org.json.JSONObject;
import org.junit.Test;
import static org.junit.Assert.*;

public class PhonePresetTest {
    @Test public void capturesOnceAcrossBrowserAndProcessRestartsAndRestoresOnce() throws Exception {
        JSONObject original = new JSONObject("{stage:'muted',tagFilters:[{kind:'genre',name:'Rock'}]}");
        String saved = PhonePreset.transition(true, null, () -> original, s -> fail());
        original.put("stage", "crisp");
        original.getJSONArray("tagFilters").remove(0);
        String resumed = PhonePreset.transition(true, saved, () -> original, s -> fail());
        assertEquals(saved, resumed);
        JSONObject[] restored = new JSONObject[1];
        String cleared = PhonePreset.transition(false, resumed, () -> original, s -> restored[0] = s);
        assertNull(cleared);
        assertEquals("muted", restored[0].getString("stage"));
        assertEquals("Rock", restored[0].getJSONArray("tagFilters").getJSONObject(0).getString("name"));
        assertNull(PhonePreset.transition(false, cleared, () -> original, s -> fail()));
        assertEquals(original.toString(), PhonePreset.transition(true, cleared, () -> original, s -> fail()));
    }

    @Test public void noSessionOrUnchangedSettingsNeverReapplyPlayback() throws Exception {
        assertNull(PhonePreset.transition(false, null, () -> { throw new AssertionError(); }, s -> fail()));
        assertNull(PhonePreset.transition(false, "{}", JSONObject::new, s -> fail()));
    }
}
