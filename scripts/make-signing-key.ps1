# One-time: creates the permanent key that signs release builds of the app.
# Android only installs an update over the app if both are signed with the same key,
# so keep a copy of the whole signing folder somewhere safe (e.g. Google Drive).
# Run from the project folder:  .\scripts\make-signing-key.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$dir = Join-Path $root 'signing'
$store = Join-Path $dir 'release.jks'
if (Test-Path $store) { throw "A key already exists at $store. Keep using it; never replace it." }
New-Item -ItemType Directory -Force $dir | Out-Null

# Random 32-character password, saved next to the key (both stay out of Git).
$chars = [char[]]'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'
$bytes = New-Object byte[] 32
[System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
$password = -join ($bytes | ForEach-Object { $chars[$_ % $chars.Length] })

$keytool = 'C:\Program Files\Android\Android Studio\jbr\bin\keytool.exe'
# keytool reports progress on the error stream, so don't treat that as failure; check the exit code.
$ErrorActionPreference = 'Continue'
& $keytool -genkeypair -keystore $store -alias release -keyalg RSA -keysize 4096 -validity 36500 `
  -storepass $password -keypass $password -dname 'CN=Chess Training Planner' *> $null
$code = $LASTEXITCODE
$ErrorActionPreference = 'Stop'
if ($code -ne 0 -or -not (Test-Path $store)) { throw "keytool failed (exit $code)" }

@"
storeFile=release.jks
storePassword=$password
keyAlias=release
keyPassword=$password
"@ | Set-Content -Encoding ascii (Join-Path $dir 'keystore.properties')
Write-Host "Key created in $dir. Copy that whole folder somewhere safe."
