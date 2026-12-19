# Firebase setup for Chess Training Planner (one time, about 15 minutes)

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
   **Copy that `firebaseConfig` block and paste it to me in the chat.** It isn't a secret:
   it only names the project, and the access rules protect your data.

## 5. Register the Android app (for the phone)
1. Project Overview → **Add app** → the **Android** icon.
2. Package name: `app.chesstrainingplanner`
3. App nickname: `phone`
4. Debug signing certificate SHA-1 (it says "optional", but Google sign-in needs it). Paste:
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
Then tell me "done".
