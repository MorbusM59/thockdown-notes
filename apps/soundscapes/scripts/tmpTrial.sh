cd "$(dirname "$0")/../android"
./gradlew :app:installDebug :app:installDebugAndroidTest --no-daemon -q
adb shell "echo '_ --disable-gpu --disable-webgl --disable-webgl2' > /data/local/tmp/webview-command-line"
timeout 420 node ../scripts/tryLosingNotes.mjs app/build/outputs/apk/debug/app-debug.apk adb com.thockdown.soundscapes
pgrep -fa qemu | cut -c1-80
