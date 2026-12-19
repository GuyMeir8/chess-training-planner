# Firebase setup for Chess Training Planner (one time, about 20 minutes)

This is for whoever owns this copy of the app: you, or a friend setting up their own copy
(see README.md).

You do these steps in the browser, signed in to your own Google account. Nothing here
costs money: stay on the free **Spark** plan and never add a billing account.

## 1. Create the project
1. Go to https://console.firebase.google.com and click **Create a project**.
2. Name: `chess-training-planner` (Firebase may add a few letters to the ID; that's fine).
3. Google Analytics: **turn it off**. Click **Create project**.

## 2. Turn on Google sign-in
1. Left menu: **Build → Authentication → Get started**.
2. **Sign-in method** tab → **Google** → switch **Enable** on → pick your email as the
   support email → **Save**.

## 3. Create the database
1. Left menu: **Build → Firestore Database → Create database**.
2. Location: **me-west1 (Tel Aviv)**, or `europe-west1` if it's not offered. This can't
   be changed later.
3. Choose **Start in production mode** (locked). I'll upload the access rules that let
   only you read your own data.

## 4. Register the web app (for the computer)
1. Project Overview (top left) → the **</>** (Web) icon.
2. Nickname: `web`. Leave "Firebase Hosting" **unticked** (I'll set it up). Click **Register app**.
3. It shows a block of code with `const firebaseConfig = { apiKey: ..., authDomain: ..., projectId: ..., ... }`.
   Put those values in a file named `.env.local` in the project folder, using `.env.example`
   as the pattern (or paste the block to Claude, who will do it). That file is never part of
   the shared code, so a copy of the code given to someone else doesn't point at your project.

## 5. Register the Android app (for the phone)
1. Project Overview → **Add app** → the **Android** icon.
2. Package name: `app.chesstrainingplanner`
3. App nickname: `phone`
4. Debug signing certificate SHA-1 (it says "optional", but Google sign-in needs it): your
   signing key's SHA-1 (README.md shows how to read it). For Guy's copy it is
   `C1:9E:62:87:3B:DB:06:DD:63:1E:E5:9A:D7:23:FC:33:05:18:20:FE`
5. **Register app** → **Download google-services.json** → move that file to
   `C:\dev\ChessTrainingPlanner\android\app\google-services.json`
6. Skip the remaining steps on that page ("Next", "Next", "Continue to console").

## 6. Let me deploy for you (Firebase command-line login)
In a PowerShell window, run these two commands. The second opens your browser to sign in to Google:

```powershell
cd C:\dev\ChessTrainingPlanner
```

```powershell
npx firebase login
```

Answer **No** to "Allow Firebase to collect CLI usage information?", then sign in and allow access.
Then pick your project for this folder (choose it from the list, alias `default`):

```powershell
npx firebase use --add
```

Then publish the access rules and the computer version:

```powershell
.\scripts\deploy-web.ps1
```

## 7. Approve your own account (only approved accounts can sync)
The database refuses every account until you approve it here. That's what stops anyone
else who gets a copy of your app, or your web address, from syncing into your project.

1. Open the app (phone or computer) → **Settings → Sync → Sign In with Google**.
2. It says your account isn't approved yet and shows your **account ID** with a **Copy** button.
3. Firebase console → **Firestore Database** → **+ Start collection**.
   Collection ID: `allowedUsers`. Document ID: paste your account ID. Leave the fields
   empty (or add any field, e.g. `name` = `me`). **Save**.
4. Back in the app, tap **Check Again**. It starts syncing.

Do this once per Google account (the same account on your phone and computer is one entry).
