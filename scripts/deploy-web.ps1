# Publishes the computer version of the app (and the database access rules) to
# Firebase Hosting. Run from the project folder:  .\scripts\deploy-web.ps1
# Needs a one-time  npx firebase login  (docs/firebase-setup.md, step 6).
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
npm run build
if ($LASTEXITCODE -ne 0) { throw 'Web build failed' }
npx firebase deploy --only "hosting,firestore:rules"
if ($LASTEXITCODE -ne 0) { throw 'Deploy failed' }
