param(
    [string]$ApiBase = "",
    [string]$Notes = "Manual build"
)

$ErrorActionPreference = "Stop"

$frontend = $PSScriptRoot
$jdk21 = "C:\Program Files\Microsoft\jdk-21.0.13.103-hotspot"
$sdk = Join-Path $env:LOCALAPPDATA "Android\Sdk"

if (-not (Test-Path $jdk21)) { throw "JDK 21 not found at $jdk21" }
if (-not (Test-Path $sdk)) { throw "Android SDK not found at $sdk" }

$env:JAVA_HOME = $jdk21
$env:ANDROID_HOME = $sdk
$env:ANDROID_SDK_ROOT = $sdk
if (-not $ApiBase) {
    $ApiBase = if ($env:VITE_API_BASE) { $env:VITE_API_BASE } else { "http://192.168.1.9:8000/api" }
}
$env:VITE_API_BASE = $ApiBase.TrimEnd("/")
Write-Output "Bundling web UI; default API server = $env:VITE_API_BASE"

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

    if ($Notes -eq "Manual build") { $Notes = "Family Ledger Android app update." }
    node scripts/prepare-update.mjs $Notes
    if ($LASTEXITCODE -ne 0) { throw "Publish step failed" }
    Write-Output "APK built and published."
} finally {
    Pop-Location
}
