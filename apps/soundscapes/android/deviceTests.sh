#!/usr/bin/env bash
# The instrumented tests that need a device (CI's emulator, .github/workflows/ci.yml):
# what Android can take away underneath the app, which no reading of the code
# can check. Each step puts the device in a state and runs the test class
# that asserts the app's behaviour in it. `am instrument` exits 0 whatever
# the result, so the output is read for JUnit's OK line.
set -euo pipefail
cd "$(dirname "$0")"

APP=com.thockdown.soundscapes
RUNNER=$APP.test/androidx.test.runner.AndroidJUnitRunner

# Signed with the machine's own debug key: the emulator starts empty, so the
# shared key the published APK needs buys nothing here.
env -u SOUNDSCAPES_KEYSTORE ./gradlew :app:installDebug :app:installDebugAndroidTest --no-daemon

run() {
  echo "== $1"
  output=$(adb shell am instrument -w -e class "$APP.$1" "$RUNNER")
  echo "$output"
  grep -q '^OK (' <<<"$output"
}

# A fresh install: Android 14 denies exact alarms until the listener grants them.
run ScheduleWithoutExactAlarmsTest || { adb shell dumpsys alarm | grep -n -i "soundscapes\|history" | head -40; exit 1; }
adb shell appops set "$APP" SCHEDULE_EXACT_ALARM allow
run ScheduleWithExactAlarmsTest
# Along a chain of three entries the phone volume only steps up, the rest made up in the mix (needs exact alarms: the schedule is in force).
run ScheduleChainVolumeTest
# The timer's end keeps the song and the place in it, as a pause does, and a run in force still takes over (exact alarms again).
run TimerEndTest
# Revoked in the system settings: the system cancels the alarm, and the schedule must read off.
adb shell appops set "$APP" SCHEDULE_EXACT_ALARM deny
run ScheduleWithoutExactAlarmsTest || { adb shell dumpsys alarm | grep -n -i "soundscapes\|history" | head -40; exit 1; }

# The music files the beat analysis reads by range, through a real WebView.
run MusicFileServerRangeTest

# The frame the music reports its position with is heard now, through a real AudioTrack.
run MusicReportClockTest

# A listener's request from the app collapses a deep or draining buffer, as the lock screen's does; the schedule's does not.
run PressCollapseTest

# The output keeps its shallow depth through a route picked in the app and one the system moves by itself.
run RouteDepthTest

# A car's skip keys work while the published state leaves the skip actions out, which the platform's own handling drops.
run MediaKeySessionTest

# A deep jump into a long constant-bitrate mp3 plays what playing from the start reaches, sample for sample.
run Mp3DeepJumpTest

# A halt (disconnected) freezes the reported frame, is announced, and resumes from the frozen frame.
run OutputHaltTest

# Nothing queued before a silence (a pause, a halt) is heard after it: every start renders afresh.
run CleanEntryTest

# A soundscape at volume 0 (its channel switched out) holds rather than being rendered, and carries on from there.
run UnheardLaneTest


# A change of sound and of the phone's volume is made where nothing is heard, through a real AudioTrack.
run SilentChangeTest

# A song changed while the visualizer reads the music is heard as soon as a flat-out one, and the paced refill never runs dry.
run PacedRefillTest

# A preset's songs and soundstage land as one change, and the page following a soundscape chosen outside it starts nothing again.
run PresetRecallTest
run SceneFollowTest

# Songs chained with no fade decode to exactly their own frames (encoder delay and padding trimmed).
run GaplessDecodeTest

# The app's own decoder for formats the phone cannot read: exact seeks, and the analysis WAV holds the played samples.
run FallbackDecodeTest

# The note database keeps exactly what the page gave it, through a real WebView and the app's own SQLite.
run NoteDatabaseTest

# The notes' backups, into a folder that fails the way a storage does: what is cut off never passes for a backup.
run NoteBackupsTest

# Removing a filter leaves the song playing, one started since the filter emptied the renderer included.
run FilterRemovalTest

# A picked song that cannot be opened stops the music rather than playing another.
run PickedSongTest

# Leaving a song previewed in the song sets brings regular playback back as it was, a device gone or the timer's end included.
run SongPreviewTest

# A start with the app in the background, fed less than the deep buffer, is heard (the track's start threshold is ours).
run DeepStartTest

# The keystroke sounds' own output opens, and a press is reported heard.
run KeySoundsTest

# Exercise AndroidX host constraints on Home, browse tabs and playback.

# Android's own cloud backup, here into the device's stand-in for the cloud, brings the app's files back but not the notes.
echo "== the cloud backup leaves the notes out"
# What the tests above left is more than Android takes (25 MB).
adb shell pm clear "$APP"
# Android backs up no app that was never opened since it was stopped. WebGL is kept off: the emulator ends over it.
adb shell "echo '_ --disable-3d-apis' > /data/local/tmp/webview-command-line"
adb shell am start -W -n "$APP/.MainActivity"
sleep 5
adb shell input keyevent HOME
adb shell bmgr enable true
adb shell bmgr transport com.android.localtransport/.LocalTransport
adb shell "run-as $APP sh -c 'mkdir -p files/notes && echo note > files/notes/cloud-test.db && echo setting > files/cloud-test'"
said=$(adb shell bmgr backupnow "$APP")
echo "$said"
grep -q "Package $APP with result: Success" <<<"$said"
adb shell pm clear "$APP"
adb shell bmgr restore 1 "$APP"
there=$(adb shell "run-as $APP sh -c 'ls files files/notes 2>/dev/null; true'")
echo "$there"
grep -qx 'cloud-test' <<<"$there"
if grep -q 'cloud-test.db' <<<"$there"; then exit 1; fi
