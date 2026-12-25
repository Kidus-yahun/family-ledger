param(
    [Parameter(Mandatory = $true)]
    [string]$ServerUrl,
    [string]$OutputDir = "dist-apk"
)

$ErrorActionPreference = "Stop"

$frontend = Split-Path -Parent $MyInvocation.MyCommand.Path
$jdk21 = "C:\Program Files\Microsoft\jdk-21.0.13.103-hotspot"
$sdk = Join-Path $env:LOCALAPPDATA "Android\Sdk"

if (-not (Test-Path $jdk21)) { throw "JDK 21 not found at $jdk21" }
if (-not (Test-Path $sdk)) { throw "Android SDK not found at $sdk" }

$env:JAVA_HOME = $jdk21
$env:ANDROID_HOME = $sdk
$env:ANDROID_SDK_ROOT = $sdk
$env:CAPACITOR_SERVER_URL = $ServerUrl.TrimEnd("/")

$manifest = Join-Path $frontend "android\app\src\main\AndroidManifest.xml"
$manifestText = Get-Content $manifest -Raw
if ($ServerUrl.StartsWith("http://")) {
    if ($manifestText -notmatch "usesCleartextTraffic") {
        $manifestText = $manifestText -replace "(<application\s)", "`$1`n        android:usesCleartextTraffic=`"true`""
        Set-Content $manifest -Value $manifestText -Encoding UTF8 -NoNewline
    }
} elseif ($manifestText -match "usesCleartextTraffic") {
    $manifestText = $manifestText -replace "\s*android:usesCleartextTraffic=`"true`"", ""
    Set-Content $manifest -Value $manifestText -Encoding UTF8 -NoNewline
}

Push-Location $frontend
try {
    npm run build
    if ($LASTEXITCODE -ne 0) { throw "Frontend build failed" }
    npx cap sync android
    if ($LASTEXITCODE -ne 0) { throw "Capacitor sync failed" }

    $log = Join-Path $frontend "android\build.log"
    $proc = Start-Process -FilePath "cmd.exe" `
        -ArgumentList "/c", ".\gradlew.bat assembleDebug --console=plain --no-daemon > build.log 2>&1" `
        -WorkingDirectory (Join-Path $frontend "android") -WindowStyle Hidden -PassThru
    if (-not $proc.WaitForExit(540000)) { $proc.Kill(); throw "Gradle build timed out" }
    if ($proc.ExitCode -ne 0) {
        Get-Content $log -Tail 30
        throw "Gradle build failed"
    }

    $apk = Join-Path $frontend "android\app\build\outputs\apk\debug\app-debug.apk"
    if (-not (Test-Path $apk)) { throw "APK not found at $apk" }
    $out = Join-Path $frontend $OutputDir
    New-Item -ItemType Directory -Force -Path $out | Out-Null
    $target = Join-Path $out "FamilyLedger.apk"
    Copy-Item $apk $target -Force
    Write-Output "APK built: $target"
} finally {
    Pop-Location
}
