package com.thockdown.soundscapes;

import static org.junit.Assert.*;

import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.HashSet;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

public class PlaybackMenuTest {
    private final PlaybackMenu menu = new PlaybackMenu();

    private void build() {
        menu.build(true, false, false, true, "mix", 12, "Ada", new String[] { "A", "B", "C", "D", "E" });
    }

    @Test public void defaultUsesStandardSkipsAndEachModeFitsEightSlots() {
        build();
        assertEquals(6, menu.buttons.size());
        for (PlaybackMenu.Mode mode : PlaybackMenu.Mode.values()) {
            menu.enter(mode, 100);
            build();
            assertEquals(8, menu.buttons.size());
            Set<String> ids = new HashSet<>();
            for (PlaybackMenu.Button button : menu.buttons) {
                assertTrue(ids.add(button.id));
                assertTrue(button.icon != 0);
            }
            assertEquals("back", menu.command(menu.buttons.get(0).id, 101));
            assertEquals("forward", menu.command(menu.buttons.get(1).id, 101));
            assertEquals("exit", menu.command(menu.buttons.get(2).id, 101));
        }
    }

    @Test public void idleTimeoutAndStaleActions() {
        menu.enter(PlaybackMenu.Mode.MUSIC, 0);
        build();
        String volume = menu.buttons.get(4).id;
        menu.touch(9000);
        assertEquals("pick0", menu.command(volume, 18999));
        assertNull(menu.command(volume, 19000));
        menu.enter(PlaybackMenu.Mode.TIMER, 20000);
        build();
        assertNull(menu.command(volume, 20001));
        assertEquals(100, PlaybackMenu.volumeStep(98, 1));
        assertEquals(0, PlaybackMenu.volumeStep(2, -1));
        assertEquals(45, PlaybackMenu.volumeStep(50, -1));
    }

    @Test public void removalNeedsFreshConfirmationForTheSameArtistAndSong() {
        menu.enter(PlaybackMenu.Mode.SONG, 0);
        build();
        assertEquals("order", menu.command(menu.buttons.get(5).id, 1));
        assertEquals("like", menu.command(menu.buttons.get(6).id, 1));
        String request = menu.buttons.get(7).id;
        menu.ask(12, " ");
        build();
        assertEquals(8, menu.buttons.size());
        menu.ask(12, "Ada");
        build();
        assertEquals(2, menu.buttons.size());
        assertNull(menu.command(request, 2));
        String confirm = menu.buttons.get(1).id;
        assertNull(menu.command(confirm, 10000));
        assertFalse(menu.confirming(13, "Ada"));
        menu.ask(12, "Ada");
        build();
        assertNull(menu.command(confirm, 3));
        assertFalse(menu.confirming(12, "Ada Trio"));
        menu.enter(null, 4);
        build();
        assertNull(menu.command(confirm, 5));
    }

    private JSONObject asset(String name) throws Exception {
        return new JSONObject(new String(Files.readAllBytes(Paths.get("src/main/assets/" + name + ".json")), java.nio.charset.StandardCharsets.UTF_8));
    }

    @Test public void quickPicksExistBeforeThePageOpens() throws Exception {
        PlaybackOptions options = new PlaybackOptions(asset("playback-options"));
        JSONArray scenes = asset("factory-soundscapes").getJSONArray("entries");
        Set<String> ids = new HashSet<>();
        for (int i = 0; i < scenes.length(); i++) ids.add(scenes.getJSONObject(i).getString("id"));
        for (String id : PlaybackMenu.SCENES) assertTrue(id, ids.contains(id));
        ids.clear();
        for (int i = 0; i < options.stages.length(); i++) ids.add(options.stages.getJSONObject(i).getString("id"));
        for (String id : PlaybackMenu.STAGES) assertTrue(id, ids.contains(id));
        assertTrue(ids.contains("neutral"));
        for (int t : PlaybackMenu.TIMES) assertEquals(t, options.seconds[options.timerIndex(t)]);
        for (int i = 1; i < options.seconds.length; i++) assertTrue(options.seconds[i] > options.seconds[i - 1]);
        for (int i = 0; i <= 100; i++) assertEquals(i, options.percent(options.gains[i]));
        assertEquals(0.31623, options.gains[50], 0.00001);
    }
}
