package com.thockdown.soundscapes;

final class BrowseRoot {
    // Dev experiment: the Google app sends dashboard taps without EXTRA_SUGGESTED.
    static boolean useSuggestions(boolean dev, String client, boolean requested) {
        return requested || (dev && "com.google.android.googlequicksearchbox".equals(client));
    }
}
