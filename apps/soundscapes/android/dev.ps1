# Windows desktop loop for the basic Android Auto media browser.
[CmdletBinding()]
param(
    [string]$Serial,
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

if ($Prepare) { $Prepare = (Resolve-Path -LiteralPath $Prepare).Path }
Push-Location $PSScriptRoot
try {
    $clock = [Diagnostics.Stopwatch]::StartNew()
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
    if ($Web -or $Prepare -or !(Test-Path app/src/main/assets/public/index.html)) {
        Push-Location ..
        try {
            & npm.cmd run build
            if ($LASTEXITCODE) { throw 'Web build or Capacitor sync failed.' }
        } finally { Pop-Location }
    }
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
    if (!$NoHeadUnit) {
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
