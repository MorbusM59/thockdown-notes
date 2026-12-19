package com.thockdown.soundscapes;

import static com.thockdown.soundscapes.BrowseRoot.useSuggestions;
import static org.junit.Assert.*;
import org.junit.Test;

public class BrowseRootTest {
    @Test public void onlyGoogleAppInDevGetsImplicitSuggestions() {
        String google = "com.google.android.googlequicksearchbox";
        String auto = "com.google.android.projection.gearhead";
        assertTrue(useSuggestions(true, google, false));
        assertFalse(useSuggestions(false, google, false));
        assertFalse(useSuggestions(true, auto, false));
        assertFalse(useSuggestions(true, google + ".other", false));
        assertTrue(useSuggestions(true, auto, true));
        assertTrue(useSuggestions(false, auto, true));
    }
}
