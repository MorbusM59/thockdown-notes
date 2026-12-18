package com.thockdown.soundscapes;

import java.util.ArrayList;
import java.util.List;

/** Session commands carry their meaning, never a screen position. A late press
 * from a previous menu can't invoke the new command in the same slot. */
final class PlaybackMenu {
    static final long TIMEOUT_MS = 10_000;
    enum Mode {
        MUSIC("Music volume", R.drawable.ic_auto_music_video_fill),
        AMBIENCE("Soundscape volume", R.drawable.ic_auto_surround_sound_fill),
        SONG("Song", R.drawable.ic_auto_music_cast),
        SCENE("Soundscape", R.drawable.ic_auto_surround_sound_fill),
        STAGE("Soundstage", R.drawable.ic_auto_equalizer),
        TIMER("Timer", R.drawable.ic_auto_timer);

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

    static final String[] STAGES = { "neutral", "muted", "crisp", "thocky" };
    private Mode source = Mode.SONG;
    Mode mode;
    // Both volume channels share one main action. Keep their command IDs distinct.
    private Mode volumeChannel = Mode.MUSIC;
    long deadline;
    final List<Button> buttons = new ArrayList<>();

    void enter(Mode next, long now) {
        mode = next;
        if (next == Mode.MUSIC || next == Mode.AMBIENCE) volumeChannel = next;
        if (next == Mode.SONG || next == Mode.SCENE) source = next;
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

    void buildMain() {
        buttons.clear();
        add(volumeChannel.name(), "Volume", R.drawable.ic_auto_volume_up);
        add(source.name(), "Source", R.drawable.ic_auto_music_cast);
        add("STAGE", "Soundstages", Mode.STAGE.icon);
        add("TIMER", "Timer and schedule", Mode.TIMER.icon);
    }

    private void adjustments() {
        buttons.clear();
        add("back", "Decrease", R.drawable.ic_auto_remove);
        add("forward", "Increase", R.drawable.ic_auto_add);
    }

    void volume(boolean music, boolean scene) {
        adjustments();
        choice("MUSIC", "Music", music && mode == Mode.MUSIC, R.drawable.ic_auto_music_video, Mode.MUSIC.icon);
        if (music) add("musicOff", "Disable music", R.drawable.ic_auto_music_off);
        choice("AMBIENCE", "Soundscape", scene && mode == Mode.AMBIENCE, R.drawable.ic_auto_surround_sound, Mode.AMBIENCE.icon);
        if (scene) add("sceneOff", "Disable soundscape", R.drawable.ic_auto_sensors_krx_off_fill);
    }

    void sources(String order) {
        buttons.clear();
        boolean scene = mode == Mode.SCENE;
        boolean folder = !scene && "folder".equals(order);
        boolean artist = !scene && "artist".equals(order);
        boolean mix = !scene && !folder && !artist;
        if (scene) {
            add("back", "Previous soundscape", R.drawable.ic_auto_arrow_circle_left);
            add("forward", "Next soundscape", R.drawable.ic_auto_arrow_circle_right);
        } else if (mix) {
            add("dislike", "Dislike song", R.drawable.ic_auto_thumb_down);
            add("like", "Like song", R.drawable.ic_auto_thumb_up);
        } else {
            add(folder ? "previousFolder" : "previousArtist", "Previous " + order, R.drawable.ic_auto_text_select_jump_to_beginning);
            add(folder ? "nextFolder" : "nextArtist", "Next " + order, R.drawable.ic_auto_text_select_jump_to_end);
        }
        choice("mix", "Mix", mix, R.drawable.ic_auto_shuffle, R.drawable.ic_auto_shuffle_on);
        choice("artist", "Artist", artist, R.drawable.ic_auto_person, R.drawable.ic_auto_person_fill);
        choice("folder", "Folder", folder, R.drawable.ic_auto_folder, R.drawable.ic_auto_folder_fill);
        choice("SCENE", "Soundscape", scene, R.drawable.ic_auto_surround_sound, Mode.SCENE.icon);
    }

    void stages(String active, String[] names) {
        buttons.clear();
        add("back", "Previous soundstage", R.drawable.ic_auto_arrow_back);
        add("forward", "Next soundstage", R.drawable.ic_auto_arrow_forward);
        choice(STAGES[0], names[0], STAGES[0].equals(active), R.drawable.ic_auto_circle, R.drawable.ic_auto_circle_fill);
        choice(STAGES[1], names[1], STAGES[1].equals(active), R.drawable.ic_auto_volume_off, R.drawable.ic_auto_volume_off_fill);
        choice(STAGES[2], names[2], STAGES[2].equals(active), R.drawable.ic_auto_stars, R.drawable.ic_auto_stars_fill);
        choice(STAGES[3], names[3], STAGES[3].equals(active), R.drawable.ic_auto_piano, R.drawable.ic_auto_piano_fill);
    }

    void timer(boolean enabled, boolean scheduled) {
        adjustments();
        add(enabled ? "disable" : "start", enabled ? "Disable timer" : "Start timer",
            enabled ? R.drawable.ic_auto_timer_off_fill : R.drawable.ic_auto_timer);
        add("save", "Save duration", R.drawable.ic_auto_save_clock);
        add("restore", "Restore and start", R.drawable.ic_auto_timer_arrow_up);
        add(scheduled ? "scheduleOff" : "scheduleOn", scheduled ? "Disable schedule" : "Enable schedule",
            scheduled ? R.drawable.ic_auto_history_toggle_off : R.drawable.ic_auto_schedule_fill);
    }
}
