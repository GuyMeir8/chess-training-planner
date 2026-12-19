# Makes a zip of the code to give to someone else: only what's committed in Git.
# Left out on purpose: your signing key (signing\), your Firebase settings (.env.local,
# .firebaserc, android\app\google-services.json), built apps, and the Git history
# (which carries your name and email on every commit).
# Run from the project folder:  .\scripts\share-copy.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
if (git status --porcelain) { Write-Warning 'There are uncommitted changes; they are NOT in the zip. Commit first to include them.' }
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
New-Item -ItemType Directory -Force share | Out-Null
$out = "share\chess-training-planner-$version-code.zip"
git archive --format=zip --prefix=ChessTrainingPlanner/ -o $out HEAD
if ($LASTEXITCODE -ne 0) { throw 'git archive failed' }

# Double-check nothing private slipped in.
Add-Type -AssemblyName System.IO.Compression.FileSystem
$names = [System.IO.Compression.ZipFile]::OpenRead((Resolve-Path $out)).Entries.FullName
$private = $names | Where-Object { $_ -match '/signing/|\.env\.local$|\.firebaserc$|google-services\.json$|\.jks$|keystore\.properties$' }
if ($private) { Remove-Item $out; throw "Private files would be shared: $($private -join ', ')" }
Write-Host "Ready to share: $root\$out ($($names.Count) files)"
