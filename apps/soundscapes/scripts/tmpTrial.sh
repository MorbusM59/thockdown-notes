cd "$(dirname "$0")/../android"
./gradlew :app:installDebug :app:installDebugAndroidTest --no-daemon -q
adb shell am instrument -w -e class com.thockdown.soundscapes.NoteBackupsTest com.thockdown.soundscapes.test/androidx.test.runner.AndroidJUnitRunner
node ../scripts/tryLosingNotes.mjs app/build/outputs/apk/debug/app-debug.apk adb com.thockdown.soundscapes
