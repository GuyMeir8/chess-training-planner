# Builds the release APK (signed with the permanent key in signing\) and copies it to
# apk\chess-training-planner-<version>.apk. This is the one to install on the phone.
# Run from the project folder:  .\scripts\build-release.ps1
# Before each new release, raise "version" in package.json (e.g. 1.0.0 -> 1.0.1).
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
if (-not (Test-Path signing\keystore.properties)) {
  throw 'No signing key. Restore your saved signing folder into the project, or (first time only) run .\scripts\make-signing-key.ps1'
}

# Android Studio's bundled Java and the default SDK location.
$env:JAVA_HOME = 'C:\Program Files\Android\Android Studio\jbr'
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"

npm run build
if ($LASTEXITCODE -ne 0) { throw 'Web build failed' }
npx cap sync android
if ($LASTEXITCODE -ne 0) { throw 'Capacitor sync failed' }

Push-Location android
try {
  .\gradlew.bat assembleRelease --console=plain
  if ($LASTEXITCODE -ne 0) { throw 'Gradle build failed' }
} finally {
  Pop-Location
}

$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
New-Item -ItemType Directory -Force apk | Out-Null
$out = "apk\chess-training-planner-$version.apk"
Copy-Item android\app\build\outputs\apk\release\app-release.apk $out -Force
Write-Host "Release APK ready: $root\$out"
