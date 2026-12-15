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
        menu.build(true, false, "mix", new String[] { "A", "B", "C", "D", "E" });
    }

    @Test public void defaultUsesStandardSkipsAndEachModeFitsEightSlots() {
        menu.buildMain(false);
        assertEquals(6, menu.buttons.size());
        for (PlaybackMenu.Mode mode : PlaybackMenu.Mode.values()) {
            menu.enter(mode, 100);
            build();
            boolean compact = mode != PlaybackMenu.Mode.SCENE && mode != PlaybackMenu.Mode.STAGE;
            assertEquals(compact ? 6 : 8, menu.buttons.size());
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

    @Test public void scheduleTogglesOnMainAndVolumeRemembersItsChannel() {
        menu.buildMain(false);
        assertEquals("Volume | Song | Soundscape | Soundstage | Timer | Schedule on", menu.choiceLabels());
        String enable = menu.buttons.get(5).id;
        assertEquals("scheduleOn", menu.command(enable, 1));
        menu.buildMain(true);
        assertNull(menu.mode);
        assertNull(menu.command(enable, 2));
        assertEquals("scheduleOff", menu.command(menu.buttons.get(5).id, 2));
        menu.enter(PlaybackMenu.Mode.MUSIC, 3);
        build();
        String muteMusic = menu.buttons.get(5).id;
        menu.enter(PlaybackMenu.Mode.valueOf(menu.command(menu.buttons.get(4).id, 4)), 4);
        build();
        assertNull(menu.command(muteMusic, 5));
        assertEquals("Music | [Soundscape] | Mute", menu.choiceLabels());
        menu.enter(null, 6);
        menu.buildMain(true);
        assertEquals("AMBIENCE", menu.command(menu.buttons.get(0).id, 7));
    }

    @Test public void subtitleFollowsCurrentChoicesInButtonOrder() {
        menu.enter(PlaybackMenu.Mode.SCENE, 0);
        build();
        assertEquals("A | B | C | D | E", menu.choiceLabels());
        menu.enter(PlaybackMenu.Mode.MUSIC, 1);
        build();
        assertEquals("[Music] | Soundscape | Mute", menu.choiceLabels());
        menu.build(false, false, "mix", null);
        assertEquals("[Music] | Soundscape | Unmute", menu.choiceLabels());
        menu.enter(PlaybackMenu.Mode.TIMER, 2);
        build();
        assertEquals("Start timer | 2 min | 15 min", menu.choiceLabels());
        menu.enter(PlaybackMenu.Mode.SONG, 3);
        build();
        assertEquals("Mix | Dislike song | Like song", menu.choiceLabels());
    }

    @Test public void idleTimeoutAndStaleActions() {
        menu.enter(PlaybackMenu.Mode.MUSIC, 0);
        build();
        String volume = menu.buttons.get(5).id;
        menu.touch(9000);
        assertEquals("off", menu.command(volume, 18999));
        assertNull(menu.command(volume, 19000));
        menu.enter(PlaybackMenu.Mode.TIMER, 20000);
        build();
        assertNull(menu.command(volume, 20001));
        assertEquals(100, PlaybackMenu.volumeStep(98, 1));
        assertEquals(0, PlaybackMenu.volumeStep(2, -1));
        assertEquals(45, PlaybackMenu.volumeStep(50, -1));
    }

    @Test public void songAndTimerKeepThreeChoicesWhenStateChanges() {
        menu.enter(PlaybackMenu.Mode.SONG, 0);
        menu.build(true, false, "folder", null);
        assertEquals("Folder | Previous folder | Next folder", menu.choiceLabels());
        assertNull(menu.command("soundkeeper.SONG.like", 1));
        String previousFolder = menu.buttons.get(4).id;
        assertEquals("previousFolder", menu.command(previousFolder, 1));
        menu.build(true, false, "artist", null);
        assertEquals("Artist | Previous artist | Next artist", menu.choiceLabels());
        assertNull(menu.command(previousFolder, 1));
        assertEquals("nextArtist", menu.command(menu.buttons.get(5).id, 1));

        menu.enter(PlaybackMenu.Mode.TIMER, 2);
        menu.build(true, true, "", null);
        assertEquals("Disable timer | 2 min | 15 min", menu.choiceLabels());
        assertEquals(R.drawable.ic_auto_preset_2m, menu.buttons.get(4).icon);
        assertEquals(R.drawable.ic_auto_preset_15m, menu.buttons.get(5).icon);
    }

    private JSONObject asset(String name) throws Exception {
        return new JSONObject(new String(Files.readAllBytes(Paths.get("src/main/assets/" + name + ".json")), java.nio.charset.StandardCharsets.UTF_8));
    }

    @Test public void quickPicksPutOverflowChoicesLast() throws Exception {
        PlaybackOptions options = new PlaybackOptions(asset("playback-options"));
        menu.enter(PlaybackMenu.Mode.SCENE, 0);
        menu.build(true, false, "mix", options.namesOf(PlaybackMenu.SCENES));
        assertEquals("Thunderstorm | Temple Grounds | Cloudburst | Stormy Night | Wild Sea", menu.choiceLabels());
        assertEquals(R.drawable.ic_auto_thunderstorm, menu.buttons.get(6).icon);
        assertEquals(R.drawable.ic_auto_waves, menu.buttons.get(7).icon);

        menu.enter(PlaybackMenu.Mode.STAGE, 1);
        menu.build(true, false, "mix", options.namesOf(PlaybackMenu.STAGES));
        assertEquals("Muted | Crisp | Thocky | Wide | Amped", menu.choiceLabels());
        assertEquals(R.drawable.ic_auto_surround_sound, menu.buttons.get(6).icon);
        assertEquals(R.drawable.ic_auto_bolt, menu.buttons.get(7).icon);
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
