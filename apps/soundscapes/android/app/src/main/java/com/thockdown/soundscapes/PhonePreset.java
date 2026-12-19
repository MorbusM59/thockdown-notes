package com.thockdown.soundscapes;

import org.json.JSONException;
import org.json.JSONObject;

/** The serialized snapshot doubles as the pending restore marker across process restarts. */
final class PhonePreset {
    interface Read { JSONObject current() throws JSONException; }
    interface Restore { void apply(JSONObject settings) throws JSONException; }

    static String transition(boolean projected, String pending, Read read, Restore restore) throws JSONException {
        if (projected) return pending == null ? read.current().toString() : pending;
        if (pending != null && !pending.equals(read.current().toString())) restore.apply(new JSONObject(pending));
        return null;
    }
}
