package com.thockdown.soundscapes;

import java.util.ArrayList;
import java.util.List;

/** Session commands carry their meaning, never a screen position. A late press
 * from a previous menu can't invoke the new command in the same slot. */
final class PlaybackMenu {
    static final long TIMEOUT_MS = 10_000;
    enum Mode {
        MUSIC("Music volume", R.drawable.ic_fa_music),
        AMBIENCE("Soundscape volume", R.drawable.ic_fa_podcast),
        SONG("Song", R.drawable.ic_fa_shuffle),
        SCENE("Soundscape", R.drawable.ic_fa_podcast),
        STAGE("Soundstage", R.drawable.ic_fa_wave_square),
        TIMER("Timer", R.drawable.ic_fa_stopwatch);

        final String label;
        final int icon;
        Mode(String label, int icon) { this.label = label; this.icon = icon; }
    }

    static final class Button {
        final String id;
        final String command;
        final String label;
        final int icon;
        Button(Mode mode, String command, String label, int icon) {
            this.command = command;
            this.id = "soundkeeper." + (mode == null ? "main" : mode.name()) + "." + command;
            this.label = label;
            this.icon = icon;
        }
    }

    static final String[] STAGES = { "muted", "neutral", "crisp", "thocky" };
    Mode mode;
    // Both volume channels share one main action. Keep their command IDs distinct.
    private Mode volumeChannel = Mode.MUSIC;
    long deadline;
    final List<Button> buttons = new ArrayList<>();

    void enter(Mode next, long now) {
        mode = next;
        if (next == Mode.MUSIC || next == Mode.AMBIENCE) volumeChannel = next;
        deadline = next == null ? 0 : now + TIMEOUT_MS;
    }

    void touch(long now) {
        if (mode != null) deadline = now + TIMEOUT_MS;
    }

    static int volumeStep(int percent, int direction) {
        return Math.max(0, Math.min(100, percent + 5 * direction));
    }

    static String title(String title, long leftMs, int preview) {
        if (leftMs < 0 && preview <= 0) return title;
        long sec = leftMs >= 0 ? (leftMs + 999) / 1000 : preview;
        return String.format(java.util.Locale.ROOT, "[%02d:%02d:%02d] %s", sec / 3600, sec / 60 % 60, sec % 60, title);
    }

    static String subtitle(String artist, String album, String stage, String scene) {
        String tags = artist.isEmpty() ? album : album.isEmpty() ? artist : artist + " | " + album;
        return (tags.isEmpty() ? "" : tags + "\n")
            + (stage.isEmpty() ? "" : "[" + stage + "] ") + "\u262e\ufe0e " + scene;
    }

    static final class SongText {
        final String title, subtitle;
        SongText(String title, String subtitle) {
            this.title = title;
            this.subtitle = subtitle;
        }
    }

    static SongText songText(String order, org.json.JSONObject song, String title, String subtitle) {
        if (song == null) return new SongText(title, subtitle);
        if ("artist".equals(order)) {
            String artist = song.optString("artist", "").trim();
            String album = song.optString("album", "").trim();
            return new SongText(artist.isEmpty() ? "Unknown artist" : artist,
                album.isEmpty() ? title : album + ": " + title);
        }
        if ("folder".equals(order)) {
            // Folder jumps group by the immediate parent directory of the file.
            List<String> parts = CarLibrary.pathParts(song.optString("filePath", ""));
            int last = parts.size() - 1;
            return new SongText(last > 0 ? parts.get(last - 1) : "Unknown folder",
                last >= 0 ? parts.get(last) : title);
        }
        return new SongText(playbackTitle(order, song, title), subtitle);
    }

    /**
     * In Mix order the title carries the song's favorability ("[+2] ", "[-1] "), because
     * Mix is the one order it steers. A neutral song (0 likes) carries nothing, as on the
     * phone's song card: only a deviation is worth reading while driving.
     */
    static String playbackTitle(String order, org.json.JSONObject song, String title) {
        if (song == null || !"mix".equals(order)) return title;
        int likes = song.optInt("likes", 0);
        if (likes == 0) return title;
        return "[" + (likes > 0 ? "+" : "") + likes + "] " + title;
    }

    private void add(String command, String label, int icon) {
        buttons.add(new Button(mode, command, label, icon));
    }

    private void choice(String key, String label, boolean active, int outline, int filled) {
        add(active ? "exit." + key : key, active ? label + " · Return to playback" : label, active ? filled : outline);
    }

    /** Return a command only if the host is showing a currently valid action. */
    String command(String id, long now) {
        if (mode != null && now >= deadline) return null;
        for (Button button : buttons) {
            if (button.id.equals(id)) return button.command;
        }
        return null;
    }

    static int songIcon(String order) {
        if ("artist".equals(order)) return R.drawable.ic_fa_user;
        if ("folder".equals(order)) return R.drawable.ic_fa_folder_tree;
        return Mode.SONG.icon;
    }

    private boolean musicControls;

    boolean useStandardSkips() {
        return mode == null && !musicControls;
    }

    void buildMain(boolean music, boolean scene, String order) {
        if (music != scene) volumeChannel = music ? Mode.MUSIC : Mode.AMBIENCE;
        buttons.clear();
        // With standard skips omitted, the host uses the first two custom actions beside Play.
        musicControls = music;
        if (musicControls) {
            add("nextSong", "Next song", R.drawable.ic_fa_forward_step);
            if ("artist".equals(order)) add("nextArtist", "Next artist", R.drawable.ic_fa_forward_fast);
            else if ("folder".equals(order)) add("nextFolder", "Next folder", R.drawable.ic_fa_forward_fast);
            else add("like", "Like song", R.drawable.ic_fa_thumbs_up);
        }
        add(volumeChannel.name(), "Volume", R.drawable.ic_fa_volume_high);
        add(music ? "SONG" : "SCENE", "Source", music ? songIcon(order) : Mode.SCENE.icon);
        add("STAGE", "Soundstages", Mode.STAGE.icon);
        add("TIMER", "Timer and schedule", Mode.TIMER.icon);
    }

    private void adjustments() {
        buttons.clear();
        add("back", "Decrease", R.drawable.ic_fa_minus);
        add("forward", "Increase", R.drawable.ic_fa_plus);
    }

    void volume(boolean music, boolean scene) {
        adjustments();
        boolean adjustingMusic = mode == Mode.MUSIC;
        choice("MUSIC", "Music", music && adjustingMusic, R.drawable.ic_fa_music, R.drawable.ic_fa_music_active);
        choice("AMBIENCE", "Soundscape", scene && !adjustingMusic, R.drawable.ic_fa_podcast, R.drawable.ic_fa_podcast_active);
        add(adjustingMusic ? "musicOff" : "sceneOff", adjustingMusic ? "Disable music" : "Disable soundscape",
            R.drawable.ic_fa_ban);
        add("resetVolume", "Enable both channels at 100%", R.drawable.ic_fa_rotate_left);
    }

    void sources(String order, boolean musicOn, boolean sceneOn) {
        buttons.clear();
        boolean scene = mode == Mode.SCENE;
        boolean folder = !scene && "folder".equals(order);
        boolean artist = !scene && "artist".equals(order);
        boolean mix = !scene && !folder && !artist;
        if (scene) {
            add("back", "Previous soundscape", R.drawable.ic_fa_arrow_left);
            add("forward", "Next soundscape", R.drawable.ic_fa_arrow_right);
        } else if (mix) {
            add("dislike", "Dislike song", R.drawable.ic_fa_thumbs_down);
            add("like", "Like song", R.drawable.ic_fa_thumbs_up);
        } else {
            add(folder ? "previousFolder" : "previousArtist", "Previous " + order, R.drawable.ic_fa_backward_step);
            add(folder ? "nextFolder" : "nextArtist", "Next " + order, R.drawable.ic_fa_forward_step);
        }
        choice("mix", "Mix", musicOn && mix, R.drawable.ic_fa_shuffle, R.drawable.ic_fa_shuffle_active);
        choice("artist", "Artist", musicOn && artist, R.drawable.ic_fa_user, R.drawable.ic_fa_user_active);
        choice("folder", "Folder", musicOn && folder, R.drawable.ic_fa_folder_tree, R.drawable.ic_fa_folder_tree_active);
        choice("SCENE", "Soundscape", sceneOn && scene, R.drawable.ic_fa_podcast, R.drawable.ic_fa_podcast_active);
    }

    void stages(String[] names, String selected) {
        buttons.clear();
        add("back", "Previous soundstage", R.drawable.ic_fa_arrow_left);
        add("forward", "Next soundstage", R.drawable.ic_fa_arrow_right);
        add(STAGES[0], names[0], STAGES[0].equals(selected) ? R.drawable.ic_fa_cube_active : R.drawable.ic_stage_muted);
        add(STAGES[1], names[1], STAGES[1].equals(selected) ? R.drawable.ic_fa_box_open_active : R.drawable.ic_stage_neutral);
        add(STAGES[2], names[2], STAGES[2].equals(selected) ? R.drawable.ic_fa_apple_whole_active : R.drawable.ic_stage_crisp);
        add(STAGES[3], names[3], STAGES[3].equals(selected) ? R.drawable.ic_fa_burst_active : R.drawable.ic_stage_thocky);
    }

    void timer(boolean enabled, boolean scheduled) {
        adjustments();
        add(enabled ? "disable" : "start", enabled ? "Disable timer" : "Start timer",
            enabled ? R.drawable.ic_fa_stopwatch_active : R.drawable.ic_fa_stopwatch);
        add("save", "Save duration", R.drawable.ic_fa_floppy_disk);
        add("restore", "Restore and start", R.drawable.ic_fa_clock_rotate_left);
        add(scheduled ? "scheduleOff" : "scheduleOn", scheduled ? "Disable schedule" : "Enable schedule",
            scheduled ? R.drawable.ic_fa_calendar_days_active : R.drawable.ic_fa_calendar_days);
    }
}
