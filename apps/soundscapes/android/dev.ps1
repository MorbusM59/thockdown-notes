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

# Brings this checkout to the tip of a branch on origin. Answers whether the packages changed on the way.
function Update-Checkout([string]$Branch) {
    # Line endings alone make a file "modified" without a difference in content, so the content decides.
    if (& git -c core.safecrlf=false diff HEAD --numstat) { throw 'This checkout has changes of its own. Nothing was built.' }
    $before = & git rev-parse HEAD
    & git fetch --quiet origin $Branch
    if ($LASTEXITCODE) { throw "Could not fetch $Branch." }
    & git checkout --quiet --force --detach FETCH_HEAD
    if ($LASTEXITCODE) { throw "Could not check out $Branch." }
    Write-Host ('Building {0}' -f (& git log -1 '--format=%h %s'))
    & git diff --quiet $before HEAD -- ':(top)package-lock.json'
    return [bool]$LASTEXITCODE
}

if ($Prepare) { $Prepare = (Resolve-Path -LiteralPath $Prepare).Path }
Push-Location $PSScriptRoot
try {
    $clock = [Diagnostics.Stopwatch]::StartNew()
    $webScript = 'build'
    if ($From) {
        if (Update-Checkout $From) {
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
    if (!$Serial) {
        $devices = @(& $adb devices | ForEach-Object { if ($_ -match '^(\S+)\s+device$') { $Matches[1] } })
        if ($devices.Count -ne 1) { throw 'Connect and authorize one device or specify -Serial.' }
        $Serial = $devices[0]
    }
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
