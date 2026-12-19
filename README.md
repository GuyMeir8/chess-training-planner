# Chess Training Planner

A personal app that picks each day's chess training session, records how it went, and
adjusts what comes next. Runs in a browser and as an Android app. `SPEC.md` describes
exactly how it works; `CLAUDE.md` has notes for working on it with Claude.

## Making your own copy

You're welcome to take this code and change it however you like. Your copy is completely
separate from the original:

- **Code:** changes you make stay in your copy. You can't change the original, and it can't change yours.
- **Data:** each device keeps its own data. Nothing is shared with the original owner.
- **Sync:** the original owner's Firebase project isn't in the code, and it only accepts
  accounts its owner approved. To sync your own devices, set up your own free Firebase
  project (below). Until then the app works normally; Settings → Sync just says "Not set up".
- **Android app:** you build it with your own signing key. It installs as its own app and
  can never replace someone else's installed copy, or the other way round.

### Steps (Windows)
1. Install [Node.js](https://nodejs.org) (LTS) and, for the Android app, [Android Studio](https://developer.android.com/studio).
2. In the project folder: `npm install`, then `npm run dev` to try it in the browser.
3. Android signing key (once): `.\scripts\make-signing-key.ps1`. Keep a copy of the `signing` folder it makes somewhere safe.
4. Sync (optional): follow `docs/firebase-setup.md` with your own Google account. For the
   Android app's SHA-1 in step 5, use your key's, from:
   `& 'C:\Program Files\Android\Android Studio\jbr\bin\keytool.exe' -list -v -keystore signing\release.jks -alias release`
   (the password is in `signing\keystore.properties`).
5. Android app: `.\scripts\build-release.ps1` → `apk\chess-training-planner-<version>.apk`.
6. Computer version on the web: `.\scripts\deploy-web.ps1`.

If you change the app id (`appId` in `capacitor.config.ts` and `applicationId` in
`android/app/build.gradle`), use the new one when registering the Android app in Firebase.

## Sharing this code with someone
Run `.\scripts\share-copy.ps1` and send the zip it makes (in `share\`). Don't zip the
project folder yourself: it holds your signing key and Firebase settings, which the
script leaves out.

## Tests
`npm test` runs the tests; `npm run lint` checks the code.
