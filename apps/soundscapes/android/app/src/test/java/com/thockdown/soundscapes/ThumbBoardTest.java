package com.thockdown.soundscapes;

import static org.junit.Assert.assertEquals;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

/** A touch is heard as the key the page types: ThumbBoard.keyAt against the cases keyboard.test.ts holds keyboardLayout.ts to. */
public class ThumbBoardTest {
    private static JSONObject file() throws Exception {
        for (Path dir = Paths.get("").toAbsolutePath(); dir != null; dir = dir.getParent()) {
            Path file = dir.resolve("apps/soundscapes/src/thumbKeyboard/keyTouchCases.json");
            if (Files.exists(file)) return new JSONObject(new String(Files.readAllBytes(file), StandardCharsets.UTF_8));
        }
        throw new IllegalStateException("keyTouchCases.json not found above " + Paths.get("").toAbsolutePath());
    }

    @Test
    public void aTouchLandsOnTheKeyThePageGivesItTo() throws Exception {
        JSONObject file = file();
        JSONArray given = file.getJSONArray("keys");
        ThumbBoard.Key[] keys = new ThumbBoard.Key[given.length()];
        for (int i = 0; i < keys.length; i++) {
            JSONObject key = given.getJSONObject(i);
            keys[i] = new ThumbBoard.Key(key.getDouble("x"), key.getDouble("y"), key.getDouble("halfHeight"), key.getDouble("stretch"), key.getDouble("turn"));
        }
        // A board 360 wide, 12 in and 500 down.
        ThumbBoard board = new ThumbBoard(12, 500, 360, 240, keys, file.getDouble("reach"), new float[keys.length][], null);
        JSONArray touches = file.getJSONArray("touches");
        for (int i = 0; i < touches.length(); i++) {
            JSONObject touch = touches.getJSONObject(i);
            assertEquals(touch.getString("name"), touch.getInt("key"), board.keyAt(12 + touch.getDouble("x") * 3.6, 500 + touch.getDouble("y") * 3.6));
        }
    }

    @Test
    public void aTouchBesideTheBoardIsNoKeysHoweverNear() {
        ThumbBoard board = new ThumbBoard(0, 500, 100, 40, new ThumbBoard.Key[] { new ThumbBoard.Key(5, 5, 4, 0, 0) }, 7, new float[1][], null);
        assertEquals(0, board.keyAt(5, 500.5));
        assertEquals(-1, board.keyAt(5, 499.5));
        assertEquals(-1, board.keyAt(-0.5, 505));
    }
}
