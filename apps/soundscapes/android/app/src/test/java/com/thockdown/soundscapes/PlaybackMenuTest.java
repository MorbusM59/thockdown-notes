package com.thockdown.soundscapes;

import static org.junit.Assert.*;

import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.HashSet;
import java.util.Set;
import org.json.JSONObject;
import org.junit.Test;

public class PlaybackMenuTest {
    private final PlaybackMenu menu = new PlaybackMenu();

    private void expect(String... commands) {
        assertEquals(commands.length, menu.buttons.size());
        for (int i = 0; i < commands.length; i++) {
            PlaybackMenu.Button button = menu.buttons.get(i);
            assertEquals(commands[i], menu.command(button.id, 100));
            assertTrue(button.icon != 0);
        }
    }

    @Test public void volumeRetainsEverySlotAndRemembersChannel() {
        menu.buildMain(true, true, "mix");
        expect("nextSong", "like", "MUSIC", "SONG", "STAGE", "TIMER");
        menu.enter(PlaybackMenu.Mode.MUSIC, 0);
        menu.volume(true, true);
        expect("back", "forward", "exit.MUSIC", "AMBIENCE", "musicOff", "resetVolume");
        assertEquals(R.drawable.ic_fa_music_active, menu.buttons.get(2).icon);
        assertEquals(R.drawable.ic_fa_ban, menu.buttons.get(4).icon);
        String oldDisable = menu.buttons.get(4).id;
        menu.enter(PlaybackMenu.Mode.AMBIENCE, 0);
        menu.volume(true, true);
        expect("back", "forward", "MUSIC", "exit.AMBIENCE", "sceneOff", "resetVolume");
        assertNull(menu.command(oldDisable, 100));
        assertEquals(R.drawable.ic_fa_podcast_active, menu.buttons.get(3).icon);
        String old = menu.buttons.get(3).id;
        menu.volume(false, false);
        expect("back", "forward", "MUSIC", "AMBIENCE", "sceneOff", "resetVolume");
        assertNull(menu.command(old, 100));
        menu.enter(null, 0);
        menu.buildMain(true, true, "mix");
        expect("nextSong", "like", "AMBIENCE", "SONG", "STAGE", "TIMER");
        menu.buildMain(true, false, "mix");
        expect("nextSong", "like", "MUSIC", "SONG", "STAGE", "TIMER");
        assertEquals(100, PlaybackMenu.volumeStep(98, 1));
        assertEquals(0, PlaybackMenu.volumeStep(3, -1));
    }

    @Test public void sourceChangesTheTwoLeftActions() {
        menu.enter(PlaybackMenu.Mode.SONG, 0);
        menu.sources("mix", true, true);
        expect("dislike", "like", "exit.mix", "artist", "folder", "SCENE");
        assertEquals(R.drawable.ic_fa_shuffle_active, menu.buttons.get(2).icon);
        String like = menu.buttons.get(1).id;
        menu.sources("folder", true, true);
        expect("previousFolder", "nextFolder", "mix", "artist", "exit.folder", "SCENE");
        assertNull(menu.command(like, 100));
        menu.sources("artist", true, true);
        expect("previousArtist", "nextArtist", "mix", "exit.artist", "folder", "SCENE");
        menu.enter(PlaybackMenu.Mode.SCENE, 0);
        menu.sources("artist", true, true);
        expect("back", "forward", "mix", "artist", "folder", "exit.SCENE");
        menu.enter(null, 0);
        menu.buildMain(true, true, "mix");
        expect("nextSong", "like", "MUSIC", "SONG", "STAGE", "TIMER");
        assertEquals(R.drawable.ic_fa_shuffle, menu.buttons.get(3).icon);
    }

    @Test public void sourceReflectsPlaybackOrderAndChannelInsteadOfLastMenu() {
        menu.buildMain(true, true, "artist");
        assertEquals(R.drawable.ic_fa_user, menu.buttons.get(3).icon);
        assertEquals(R.drawable.ic_fa_wave_square, menu.buttons.get(4).icon);
        menu.buildMain(true, true, "folder");
        assertEquals(R.drawable.ic_fa_folder_tree, menu.buttons.get(3).icon);
        menu.buildMain(false, true, "folder");
        expect("AMBIENCE", "SCENE", "STAGE", "TIMER");
        assertEquals(R.drawable.ic_fa_podcast, menu.buttons.get(1).icon);
        menu.buildMain(true, true, "folder");
        assertEquals("SONG", menu.buttons.get(3).command);
        assertEquals(R.drawable.ic_fa_folder_tree, menu.buttons.get(3).icon);
    }

    @Test public void musicActionsOnlyReplaceTheMainMusicTransport() {
        menu.buildMain(true, true, "artist");
        assertFalse(menu.useStandardSkips());
        expect("nextSong", "nextArtist", "MUSIC", "SONG", "STAGE", "TIMER");
        String artist = menu.buttons.get(1).id;
        menu.buildMain(true, false, "folder");
        assertFalse(menu.useStandardSkips());
        assertNull(menu.command(artist, 100));
        expect("nextSong", "nextFolder", "MUSIC", "SONG", "STAGE", "TIMER");
        assertNotEquals(menu.buttons.get(0).icon, menu.buttons.get(1).icon);
        String folder = menu.buttons.get(1).id;
        menu.enter(PlaybackMenu.Mode.SONG, 0);
        menu.sources("folder", true, false);
        assertNull(menu.command(folder, 100));
        assertFalse(menu.useStandardSkips());
        expect("previousFolder", "nextFolder", "mix", "artist", "exit.folder", "SCENE");
        menu.enter(null, 0);
        menu.buildMain(true, true, "mix");
        assertFalse(menu.useStandardSkips());
        assertEquals(R.drawable.ic_fa_thumbs_up, menu.buttons.get(1).icon);
        String like = menu.buttons.get(1).id;
        expect("nextSong", "like", "MUSIC", "SONG", "STAGE", "TIMER");
        menu.buildMain(false, true, "artist");
        assertNull(menu.command(like, 100));
        assertTrue(menu.useStandardSkips());
        expect("AMBIENCE", "SCENE", "STAGE", "TIMER");
    }

    @Test public void disabledSourcesCanBeSelectedInsteadOfExiting() {
        menu.enter(PlaybackMenu.Mode.SONG, 0);
        for (String mode : new String[] {"mix", "artist", "folder"}) {
            menu.sources(mode, false, false);
            for (int i = 2; i < 6; i++) assertFalse(menu.buttons.get(i).command.startsWith("exit."));
        }
        menu.enter(PlaybackMenu.Mode.SCENE, 0);
        menu.sources("mix", false, false);
        expect("back", "forward", "mix", "artist", "folder", "SCENE");
        menu.sources("mix", false, true);
        expect("back", "forward", "mix", "artist", "folder", "exit.SCENE");
    }

    @Test public void mainMixTitleFollowsLikesOnTheSameSong() throws Exception {
        JSONObject song = new JSONObject().put("likes", -1);
        assertEquals("[-1] Song", PlaybackMenu.playbackTitle("mix", song, "Song"));
        assertEquals("[+0] Song", PlaybackMenu.playbackTitle("mix", song.put("likes", 0), "Song"));
        assertEquals("[+1] Song", PlaybackMenu.playbackTitle("mix", song.put("likes", 1), "Song"));
        assertEquals("Song", PlaybackMenu.playbackTitle("artist", song, "Song"));
        assertEquals("Song", PlaybackMenu.playbackTitle("folder", song, "Song"));
        assertEquals("Scene", PlaybackMenu.playbackTitle("mix", null, "Scene"));
    }

    @Test public void sourceTextUsesTheRecordingAndItsSignedRating() throws Exception {
        JSONObject song = new JSONObject().put("artist", "Haku").put("album", "Ittle Dew OST")
            .put("filePath", "content://provider/document/primary%3AMusic%2FGame%20OST%2F01%20Boss.mp3");
        PlaybackMenu.SongText mix = PlaybackMenu.songText("mix", song.put("likes", 3), "Boss Fight", "Original");
        assertEquals("[+3] Boss Fight", mix.title);
        assertEquals("Original", mix.subtitle);
        assertEquals("[-2] Boss Fight", PlaybackMenu.songText("mix", song.put("likes", -2), "Boss Fight", "").title);
        assertEquals("[+0] Boss Fight", PlaybackMenu.songText("mix", new JSONObject(), "Boss Fight", "").title);
        PlaybackMenu.SongText artist = PlaybackMenu.songText("artist", song, "Boss Fight", "");
        assertEquals("Haku", artist.title);
        assertEquals("Ittle Dew OST: Boss Fight", artist.subtitle);
        song.remove("album");
        assertEquals("Boss Fight", PlaybackMenu.songText("artist", song, "Boss Fight", "").subtitle);
        PlaybackMenu.SongText folder = PlaybackMenu.songText("folder", song, "Boss Fight", "");
        assertEquals("Game OST", folder.title);
        assertEquals("01 Boss.mp3", folder.subtitle);
    }

    @Test public void timerAndScheduleRejectStaleCommands() {
        menu.enter(PlaybackMenu.Mode.TIMER, 0);
        menu.timer(false, false);
        expect("back", "forward", "start", "save", "restore", "scheduleOn");
        String start = menu.buttons.get(2).id;
        menu.timer(true, true);
        expect("back", "forward", "disable", "save", "restore", "scheduleOff");
        assertEquals(R.drawable.ic_fa_stopwatch_active, menu.buttons.get(2).icon);
        assertEquals(R.drawable.ic_fa_calendar_days_active, menu.buttons.get(5).icon);
        assertNull(menu.command(start, 100));
        menu.touch(200);
        assertEquals("save", menu.command(menu.buttons.get(3).id, PlaybackMenu.TIMEOUT_MS));
        assertNull(menu.command(menu.buttons.get(3).id, PlaybackMenu.TIMEOUT_MS + 200));
    }

    @Test public void countdownAndMetadata() {
        assertEquals("Song", PlaybackMenu.title("Song", -1, 0));
        assertEquals("[01:05:00] Song", PlaybackMenu.title("Song", -1, 3900));
        assertEquals("[00:00:02] Song", PlaybackMenu.title("Song", 1001, 3900));
        assertEquals("Artist | Album\n[Neutral] \u262e\ufe0e River Camp",
            PlaybackMenu.subtitle("Artist", "Album", "Neutral", "River Camp"));
        assertEquals("Album\n[Crisp] \u262e\ufe0e Off", PlaybackMenu.subtitle("", "Album", "Crisp", "Off"));
    }

    private JSONObject asset(String name) throws Exception {
        return new JSONObject(new String(Files.readAllBytes(Paths.get("src/main/assets/" + name + ".json")), java.nio.charset.StandardCharsets.UTF_8));
    }

    @Test public void stageShortcutsAndFactorySettings() throws Exception {
        PlaybackOptions options = new PlaybackOptions(asset("playback-options"));
        menu.enter(PlaybackMenu.Mode.STAGE, 0);
        menu.stages(options.namesOf(PlaybackMenu.STAGES), "muted");
        expect("back", "forward", "muted", "neutral", "crisp", "thocky");
        assertEquals(R.drawable.ic_fa_cube_active, menu.buttons.get(2).icon);
        assertEquals(R.drawable.ic_stage_neutral, menu.buttons.get(3).icon);
        assertEquals(R.drawable.ic_stage_thocky, menu.buttons.get(5).icon);
        Set<String> ids = new HashSet<>();
        for (int i = 0; i < options.stages.length(); i++) ids.add(options.stages.getJSONObject(i).getString("id"));
        for (String id : PlaybackMenu.STAGES) assertTrue(id, ids.contains(id));
        assertTrue(ids.contains("neutral"));
        for (int t : new int[] { 120, 900 }) assertEquals(t, options.seconds[options.timerIndex(t)]);
        for (int i = 1; i < options.seconds.length; i++) assertTrue(options.seconds[i] > options.seconds[i - 1]);
        for (int i = 0; i <= 100; i++) assertEquals(i, options.percent(options.gains[i]));
        assertEquals(0.31623, options.gains[50], 0.00001);
    }
}
