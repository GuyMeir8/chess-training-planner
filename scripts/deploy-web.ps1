# Publishes the computer version of the app (and the database access rules) to
# Firebase Hosting. Run from the project folder:  .\scripts\deploy-web.ps1
# Needs a one-time  npx firebase login  (docs/firebase-setup.md, step 6).
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
if (-not (Test-Path .env.local)) { throw 'No .env.local: this copy has no Firebase project yet (docs/firebase-setup.md, step 4).' }
if (-not (Test-Path .firebaserc)) { throw 'No Firebase project chosen for this folder. Run:  npx firebase use --add' }
npm run build
if ($LASTEXITCODE -ne 0) { throw 'Web build failed' }
npx firebase deploy --only "hosting,firestore:rules"
if ($LASTEXITCODE -ne 0) { throw 'Deploy failed' }
