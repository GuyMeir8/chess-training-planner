# Builds a debug APK of the app and copies it to apk\chess-training-planner.apk.
# Run from the project folder:  .\scripts\build-apk.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

# Android Studio's bundled Java and the default SDK location.
$env:JAVA_HOME = 'C:\Program Files\Android\Android Studio\jbr'
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"

npm run build
if ($LASTEXITCODE -ne 0) { throw 'Web build failed' }
npx cap sync android
if ($LASTEXITCODE -ne 0) { throw 'Capacitor sync failed' }

Push-Location android
try {
  .\gradlew.bat assembleDebug --console=plain
  if ($LASTEXITCODE -ne 0) { throw 'Gradle build failed' }
} finally {
  Pop-Location
}

New-Item -ItemType Directory -Force apk | Out-Null
Copy-Item android\app\build\outputs\apk\debug\app-debug.apk apk\chess-training-planner.apk -Force
Write-Host "APK ready: $root\apk\chess-training-planner.apk"
