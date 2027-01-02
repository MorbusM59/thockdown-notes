# Windows desktop loop for the basic Android Auto media browser.
[CmdletBinding()]
param(
    [string]$Serial,
    # A branch on origin to build: this checkout is brought to its tip first.
    # The web build then leaves out the type check, which whoever pushed the branch runs.
    [string]$From,
    [string]$Prepare,
    [switch]$Web,
    [switch]$BuildOnly,
    [switch]$NoHeadUnit
)
$ErrorActionPreference = 'Stop'
function Import-SoundkeeperDecoder([string]$Apk) {
    # Published android-latest at cfb25778. The input must match this exact build.
    $expected = '142609448d962e21ea0111ba212e3a3ddca7ea8feee1998e2b21aa7df5efd879'
    if ((Get-FileHash -LiteralPath $Apk -Algorithm SHA256).Hash -ne $expected) {
        throw 'Unexpected decoder APK. Verify the release and refresh the pinned digest first.'
    }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $archive = [IO.Compression.ZipFile]::OpenRead((Resolve-Path -LiteralPath $Apk).Path)
    try {
        foreach ($abi in 'arm64-v8a','armeabi-v7a','x86_64') {
            $entry = $archive.GetEntry("lib/$abi/libsongfallback.so")
            if (!$entry) { throw "Missing $abi decoder" }
            $dir = New-Item -ItemType Directory -Force -Path ".dev/decoder/$abi"
            [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, (Join-Path $dir.FullName 'libsongfallback.so'), $true)
        }
    } finally { $archive.Dispose() }
}

# The keystroke sounds' player, as src/main/cpp/CMakeLists.txt builds it, with nothing but the NDK's compiler.
function Build-KeySounds([string]$Sdk) {
    $sources = 'keySoundEngine.cpp','keySoundStream.cpp','keySoundsJni.cpp' | ForEach-Object { "app/src/main/cpp/$_" }
    $newest = (Get-Item 'app/src/main/cpp/keySound*' | Measure-Object LastWriteTimeUtc -Maximum).Maximum
    $targets = [ordered]@{ 'arm64-v8a' = 'aarch64-linux-android26'; 'armeabi-v7a' = 'armv7a-linux-androideabi26'; 'x86_64' = 'x86_64-linux-android26' }
    foreach ($abi in $targets.Keys) {
        $library = ".dev/keysounds/$abi/libkeysounds.so"
        if ((Test-Path $library) -and (Get-Item $library).LastWriteTimeUtc -gt $newest) { continue }
        $compiler = Get-Item "$Sdk/ndk/*/toolchains/llvm/prebuilt/windows-x86_64/bin/clang++.exe" -ErrorAction SilentlyContinue | Sort-Object FullName -Descending | Select-Object -First 1
        if (!$compiler) { throw 'Install an NDK (Android Studio, SDK Manager, SDK Tools) for the key sounds.' }
        New-Item -ItemType Directory -Force -Path (Split-Path $library) | Out-Null
        & $compiler.FullName "--target=$($targets[$abi])" -std=c++17 -O2 -Wall -fPIC -shared -static-libstdc++ '-Wl,-z,max-page-size=16384' '-Wl,-soname,libkeysounds.so' -o $library @sources -laaudio -llog
        if ($LASTEXITCODE) { throw "Could not compile the key sounds for $abi." }
    }
}

# Brings this checkout to the tip of a branch on origin.
function Update-Checkout([string]$Branch) {
    # Line endings alone make a file "modified" without a difference in content, so the content decides.
    if (& git -c core.safecrlf=false diff HEAD --numstat) { throw 'This checkout has changes of its own. Nothing was built.' }
    & git fetch --quiet origin $Branch
    if ($LASTEXITCODE) { throw "Could not fetch $Branch." }
    & git checkout --quiet --force --detach FETCH_HEAD
    if ($LASTEXITCODE) { throw "Could not check out $Branch." }
    Write-Host ('Building {0}' -f (& git log -1 '--format=%h %s'))
}

# What adb has in one state, as it names them, but for emulators.
function Get-Connections([string]$Adb, [string]$State) {
    & $Adb devices | ForEach-Object { if ($_ -match "^(\S+)\s+$State\b" -and $Matches[1] -notlike 'emulator-*') { $Matches[1] } }
}

# The phone to install on, by the cable or by Wi-Fi: as adb names the connection, the cable where there are both.
# A phone paired with this PC is found by the name it announces, since its port changes with every start of
# wireless debugging.
function Find-Phone([string]$Adb) {
    $wireless = '_adb-tls-connect._tcp'
    $isWireless = { $_ -like "*$wireless*" -or $_ -match ':\d+$' }
    for ($try = 1; $try -le 5; $try++) {
        $ready = @(Get-Connections $Adb 'device')
        if ($ready.Count) { break }
        if ($try -eq 1) { Write-Host 'No phone is connected. Looking for a paired one on the Wi-Fi.' }
        # One that has gone stays in the list and keeps its name from being connected again.
        Get-Connections $Adb 'offline' | Where-Object $isWireless | ForEach-Object { & $Adb disconnect $_ | Out-Null }
        & $Adb mdns services | ForEach-Object {
            if ($_ -match "^(\S+)\s+$wireless") { & $Adb connect "$($Matches[1]).$wireless" | Out-Null }
        }
        Start-Sleep -Seconds 2
    }
    if (!$ready.Count) {
        if (@(Get-Connections $Adb 'unauthorized').Count) { throw 'The phone has not allowed this PC yet. Confirm the question on its screen.' }
        throw 'No phone found, neither by cable nor on the Wi-Fi. Is wireless debugging on, and is the phone on the same Wi-Fi as this PC?'
    }
    $phones = @($ready | ForEach-Object { & $Adb -s $_ shell getprop ro.serialno } | Sort-Object -Unique)
    if ($phones.Count -gt 1) { throw 'More than one phone is connected. Say which with -Serial.' }
    $cable = @($ready | Where-Object { !(& $isWireless) })
    if ($cable.Count) {
        Write-Host 'Installing by cable.'
        return $cable[0]
    }
    Write-Host 'Installing by Wi-Fi.'
    return $ready[0]
}

if ($Prepare) { $Prepare = (Resolve-Path -LiteralPath $Prepare).Path }
Push-Location $PSScriptRoot
try {
    $clock = [Diagnostics.Stopwatch]::StartNew()
    $webScript = 'build'
    # The packages the last whole build here had, so that one cut short does not count.
    $packagesMark = '.dev/packages'
    if ($From) {
        Update-Checkout $From
        $packages = & git rev-parse 'HEAD:package-lock.json'
        if (!(Test-Path $packagesMark) -or (Get-Content $packagesMark) -ne $packages) {
            # New packages can be native plugins too, so this build is the whole one.
            & npm.cmd install --no-audit --no-fund --prefix ../../..
            if ($LASTEXITCODE) { throw 'npm install failed.' }
        } else { $webScript = 'bundle:phone' }
    }
    $sdk = $env:ANDROID_HOME
    if (Test-Path local.properties) {
        $line = Get-Content local.properties | Where-Object { $_ -match '^sdk\.dir=' } | Select-Object -First 1
        if ($line) { $sdk = $line.Substring(8).Replace('\:',':').Replace('\\','\') }
    }
    if (!$sdk) { throw 'Set ANDROID_HOME or sdk.dir in android/local.properties.' }
    $adb = Join-Path $sdk 'platform-tools/adb.exe'
    # Before anything is built, which would be for nothing without one.
    if (!$Serial -and !$BuildOnly) { $Serial = Find-Phone $adb }
    $jdk = Get-ChildItem "$env:USERPROFILE\.jdks" -Directory -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -match '21\.' -and (Test-Path "$($_.FullName)\bin\javac.exe") } |
        Select-Object -First 1
    if ($jdk) { $env:JAVA_HOME = $jdk.FullName }
    if ($Prepare) { Import-SoundkeeperDecoder $Prepare }
    Build-KeySounds $sdk
    if ($Web -or $From -or $Prepare -or !(Test-Path app/src/main/assets/public/index.html)) {
        Push-Location ..
        try {
            & npm.cmd run --silent $webScript
            if ($LASTEXITCODE) { throw 'Web build or Capacitor sync failed.' }
        } finally { Pop-Location }
        if ($From -and $webScript -eq 'build') {
            New-Item -ItemType Directory -Force -Path (Split-Path $packagesMark) | Out-Null
            Set-Content $packagesMark $packages
        }
    }
    Write-Host ('Web assets ready in {0:N1}s' -f $clock.Elapsed.TotalSeconds)
    & .\gradlew.bat '-PsoundkeeperDev=true' ':app:assembleDev' --console=plain --quiet
    if ($LASTEXITCODE) { throw 'Dev build failed.' }
    $apk = 'app/build/outputs/apk/dev/app-dev.apk'
    $id = 'com.thockdown.soundscapes.dev'
    $aapt = Get-ChildItem "$sdk\build-tools\*\aapt.exe" | Sort-Object FullName -Descending | Select-Object -First 1
    $info = & $aapt.FullName dump badging $apk
    if ($LASTEXITCODE -or !$info -or !$info[0].StartsWith("package: name='$id'")) {
        throw 'Unexpected application ID. Nothing installed.'
    }
    Write-Host ('Dev APK verified in {0:N1}s' -f $clock.Elapsed.TotalSeconds)
    if ($BuildOnly) { return }
    & $adb -s $Serial install -r $apk
    if ($LASTEXITCODE) { throw 'Installation failed. No app was uninstalled.' }
    & $adb -s $Serial shell am start -n "$id/com.thockdown.soundscapes.MainActivity"
    if ($LASTEXITCODE) { throw 'Could not open Soundkeeper Dev.' }
    if (!$NoHeadUnit -and !$From) {
        if (!((& $adb forward --list) -contains "$Serial tcp:5277 tcp:5277")) {
            & $adb -s $Serial forward --no-rebind tcp:5277 tcp:5277
            if ($LASTEXITCODE) { throw 'Could not forward the head unit connection.' }
        }
        $auto = Join-Path $sdk 'extras/google/auto'
        if (!(Get-Process desktop-head-unit -ErrorAction SilentlyContinue)) {
            Start-Process -FilePath "$auto\desktop-head-unit.exe" -WorkingDirectory $auto -WindowStyle Normal
        }
    }
    Write-Host ('Soundkeeper Dev deployed in {0:N1}s' -f $clock.Elapsed.TotalSeconds)
} finally { Pop-Location }
