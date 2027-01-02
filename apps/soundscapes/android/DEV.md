# Soundkeeper Dev on Windows

Open this Android directory in Android Studio. Use JDK 21 for Gradle.
With `soundkeeperDev=true` in the ignored `local.properties` beside
`sdk.dir`, sync shows the debuggable `dev` app variant. Run it on the phone.
It has its own data, a teal waveform icon and only the basic Android Auto
media browser. Choose a music folder separately in Dev if needed.

For the full local loop, start the head unit server on the phone, connect
USB and run `.\dev.ps1` from this directory. The script builds, checks the
package ID, updates Dev without clearing data, opens it and connects the
Desktop Head Unit. Select the teal icon. If the launcher was already open
on first install, close the head unit and run the script again.

- Use `-Web` after web, Capacitor or generated asset changes.
- Use `-From claude/soundkeeper-dev` to put the newest commit of a branch on
  the phone: it brings the checkout to that commit, builds the web assets
  without the type check (whoever pushed runs it), installs and opens Dev,
  without the head unit. It stops if the checkout has changes of its own.
- The phone is found by cable or, with wireless debugging on and the phone
  paired once (`adb pair`), on the same Wi-Fi; the cable goes first. A paired
  phone that is not connected is looked for by its name.
- Use `-BuildOnly` without a phone, `-Serial ID` with multiple devices,
  or `-NoHeadUnit` to skip projection.
- Run `.\gradlew.bat :app:testDevUnitTest` for the native tests.
- Remove the local property or pass `-PsoundkeeperDev=false` for the
  original debug and release builds. They still require the native toolchain.
- The script compiles the keystroke sounds' player (`libkeysounds.so`) itself
  whenever its sources changed, into the ignored `.dev/keysounds`. That needs
  an NDK installed, but no CMake.

## Decoder setup

Dev reuses the three compiled decoder libraries from the signed
`thockdown-soundscapes.apk` built at `cfb25778`. To populate the ignored
`.dev/decoder` cache, run `.\dev.ps1 -Prepare C:\path\to\that.apk -BuildOnly`.
The script checks its pinned SHA-256 before extraction and syncs web assets.
Use the normal native build for FFmpeg or decoder changes. The
`android-latest` asset changes over time. Verify any replacement against
the repository release digest and native sources before updating the pin.
