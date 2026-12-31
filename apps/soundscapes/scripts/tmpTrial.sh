cd "$(dirname "$0")/../android"
./gradlew :app:installDebug --no-daemon -q
{ echo 'set -euo pipefail; APP=com.thockdown.soundscapes'; sed -n '/^# Android.s own cloud backup/,$p' deviceTests.sh; } > /tmp/cloud.sh
code=0
bash /tmp/cloud.sh || { echo CLOUD FAILED; code=1; }
adb shell "echo '_ --disable-3d-apis' > /data/local/tmp/webview-command-line"
timeout 700 node ../scripts/tryLosingNotes.mjs app/build/outputs/apk/debug/app-debug.apk adb com.thockdown.soundscapes || code=1
exit $code
