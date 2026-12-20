# Chess Training Planner: Spec for Claude Code

## 1. Goal
I train chess for one hour every morning. This app tells me **what today's hour should be spent on**, based on my past results.

- I define the **training types** (e.g. Tactics, Endgames, Positional).
- After each Rapid game session I log **what I most need to improve**. That feedback adds weight to training types.
- Each type's weight sets how often it should come up, e.g. "Endgames every ~10 sessions". Each morning the app picks the session that is **most overdue** relative to its ideal interval. Rapid games always get 1/3 of sessions.
- Old feedback decays, so the plan follows what I need *now*.

## 2. Owner and environment
- Owner: Guy. He's an engineer, not a software developer. Explain steps plainly, give exact commands, and push back on technically unwise ideas.
- Machine: Windows 64-bit. Use PowerShell. Keep the project path ASCII-only and outside OneDrive (e.g. `C:\dev\ChessTrainingPlanner`).
- Phone: Samsung Android. Test in the browser over Wi-Fi. The app is the installed website (see §12); the APK route (transferring the file, no USB debugging) is kept as a fallback.
- Stack (same as my repertoire app): TypeScript + React + Vite, Dexie (IndexedDB) for local storage, Capacitor for Android. No accounts, no server, no cloud.

## 3. Core concepts

### 3.1 Training types (user-defined, weighted)
Each training type has:
- **Name** (e.g. "Endgames").
- **Blocks**: an ordered list of `{ minutes, activity }`, e.g. `9 min Puzzle Rush`, `16 min TacticOrNot`, `30 min Deeper Tactics`. Show the total minutes.
- **Comes up when**: a list of triggers, e.g. "Failed to see a winning tactic for myself". These are shown in the feedback form to help me pick the right type (§3.4).
- **Description**: optional free-text notes (Markdown is fine).
- **Base weight**: a permanent weight that never decays. Default 0. Editable (§4.1).
- **Status**: active or archived. Archiving takes a type out of scheduling but keeps all its history. Never hard-delete a type that has history. Offer delete only for types that have never been used.

I can add, edit, archive, restore and reorder types from Settings. Adding or restoring a type opens the **Add type** screen (§5.6).

### 3.2 Rapid (fixed, not weighted)
- Rapid is the game session. It's built in, can't be deleted, and nothing adds weight to it.
- It has its own editable blocks and description.
- Its share is fixed at 1/3 of sessions (§5).

### 3.3 Session frame (applies to every session)
- An editable **frame** shown on every session, with a start part and an end part. For me:
  - **Start**: 5 minutes of SRS.
  - **End**: record the results and thoughts.
- Editable **general notes** shown wherever useful, e.g. "All Rapid games are 10+5, Blitz is 3+2".

### 3.4 Sessions and feedback
- **Training session**: one training type. I can mark it done, and add an optional free-text note ("what I did / how it went"). It doesn't change weights by itself. I *can* attach a manual dated weight entry to it (§4.1), e.g. after a poor session.
- **Rapid session**: when I finish it I must log **at least one feedback item** for the session as a whole. The Done screen shows **one card per game**. There are 2 cards by default (setting: games per Rapid session), and I can add or remove a card if I played more or fewer. Each card has these optional fields:
  - link (e.g. a chess.com URL)
  - result (win / draw / loss)
  - a short note
  - a **"Flag for deep analysis"** tick (§3.5)

  Session-level optional fields: rating after, free-text summary. Each feedback item can optionally be tagged with which game it came from (game 1, game 2, or both). This is tracking only and doesn't affect weights.
- **Auto-fill from chess.com** (§3.6): the Done screen lists my recent rapid games so I can tap them into the cards instead of pasting links.
- **Feedback item**:
  - **Weight split**: one or more training types with percentages summing to 100, e.g. "Endgames 100%" or "Endgames 80% / Tactics 20%".
  - **Detail text**: free text, tracking only.
  - Worth **P points** (setting, default 1), divided by the split.
- **Feedback form UI**: list each type with its "comes up when" triggers, so I can tap the trigger that matches what happened. One tap gives 100% to that type; a slider or number inputs handle splits. Deep Analysis is never offered as a split target.

### 3.5 Deep Analysis (special, unweighted, on demand)
For analysing important games properly, e.g. a weekly OTB classical game played on a weeknight, or a Rapid game I want to go deeper on.

- **Built in, like Rapid.** It can't be deleted. It has editable blocks and description (seed: 55 min "Deeply Analyze Flagged Games").
- **Never picked by the scheduler.** It has no weight, no target, no interval, and isn't in feedback splits or the threshold.
- **Flagged games backlog**: a list of games waiting for deep analysis. Games get on it in two ways:
  - ticking "Flag for deep analysis" on a game in the Rapid feedback form
  - a **Log OTB Game** button (on Today and Plan). **Minimal**: one free-text field (e.g. "R3 vs Cohen, lost. Look at the move-25 sacrifice"), any length. The date is filled in automatically and editable. The game is flagged when saved. The aim is 20 seconds on a tired evening.

  A flagged Rapid game goes on the list with its card's note and link (if I entered one) as its text, plus the session date. The app doesn't fetch games by itself; the link is only there if I pasted it.

  Each flagged game has a status: pending / partly analysed / analysed.
- **Pending games are always one tap away.** Today shows a "Flagged Games (N Pending)" link under the day's pick. It opens the list: each game's text and date, oldest first. I look through it and decide whether there's enough material to do Deep Analysis today.
- **Starting one**, all manual:
  - **On Today**: a "Deep Analysis Instead" button replaces today's frozen pick. The displaced pick isn't recorded, so it stays due.
  - **On Plan**: a "Deep Analysis Next" button queues one. It becomes the next thing Today shows, before the scheduler's pick. Each press queues one more. Queued ones can be cancelled, and the projection shows them.
  - The buttons work even with an empty backlog, but show "no flagged games" as a hint.
- **Finishing one (Done)**:
  - choose which flagged games I worked on and set their status
  - **analysis notes per game**: the main record, so make this a roomy multi-line text area. It's appended to the game, so a game analysed over two sessions keeps both sets of notes.
  - then the **feedback form**, optional here (zero items allowed, as many as I like). Feedback is dated the day of the analysis, and this is where I adjust weights from what the analysis showed.
- **Invisible to the scheduler.** A Deep Analysis session pauses the queue and resumes it exactly where it was:
  - it doesn't count in `since(x)` (§5.2)
  - it isn't "the previous session" for the no-repeat rule
  - it isn't one of "the last 2 sessions" for the Rapid guarantee
- **In history it looks like any other session**: just its name ("Deep Analysis"), with no special styling or separate section. The data still records its kind, so future statistics can tell Deep Analysis, normal sessions and genuine skips apart, but only when I explicitly ask for that.

### 3.6 chess.com integration (auto-fill Rapid games)
- **Source**: chess.com's free, read-only Published-Data API. No login or token needed, only my username (setting).
  - `GET https://api.chess.com/pub/player/{username}/games/{YYYY}/{MM}` returns the games I finished that month. Each game has `url`, `pgn`, `time_control` (e.g. "600+5"), `time_class` ("rapid"), `end_time`, and `white` / `black` with `username`, `rating`, `result`.
  - Fetch the current month, plus the previous month in the first days of a month.
- **On the Rapid Done screen**: a "Recent games" list, newest first, showing:
  - only rapid games played since the start of that session's date
  - for each game: opponent, my colour, result (win/draw/loss from my side), time control, end time

  Tapping a game assigns it to the next empty card, filling in:
  - **link** (`url`)
  - **result**
  - the **PGN**, stored with the game so it's at hand for Deep Analysis

  **Rating after** is filled from my rating in the newest assigned game. Everything stays editable.
- **Flagged games**: a flagged game fetched from chess.com shows its opponent and result on the pending list, and keeps its link and PGN.
- **Must degrade gracefully**: manual entry always works.
  - New games can appear in the API with a delay of a few minutes, so add a **Refresh** button.
  - If the fetch fails (offline, error, rate limit), show a short message and fall back to the manual fields.
  - If no username is set, hide the list and show a hint pointing to Settings.
- **Technical notes for Claude Code**:
  - Browser requests to this API have been reported to hit CORS errors. On Android, use Capacitor's native HTTP (CapacitorHttp), which avoids CORS. On desktop/web, try a normal fetch first; if CORS blocks it, tell me and propose the simplest fix before building anything bigger.
  - Send a descriptive User-Agent where possible, as chess.com asks.
  - Cache the month's response briefly, to avoid repeated calls.
  - Build this behind a small **game source** interface (e.g. `fetchRecentGames(username, since) → games[]`), with chess.com as the only implementation for now. A Lichess source may be added later; don't build it now.

## 4. Weights

For each active training type *t*, on a given date:

```
W(t) = max(0, base(t) + Σ over weight entries i:  points_i × share(i, t) × decay(age_i))
```

- `base(t)` is the type's base weight (default 0, see §4.1).
- **Weight entries** are Rapid feedback items (`points_i = P`) and manual dated entries (`points_i` = whatever I entered). Both decay the same way.
- `share(i, t)` is the fraction of entry *i* assigned to *t* (e.g. 0.8).
- `age_i` is the number of days since entry *i*'s date.
- `decay(age)`, using settings **X** (decay start, days) and **Y** (decay end, days):
  - `age ≤ X` → 1
  - `X < age < Y` → linear from 1 down to 0: `1 − (age − X) / (Y − X)`
  - `age ≥ Y` → 0
- If decay is turned off in settings, `decay = 1` always.
- The base weight never decays.
- Decay affects **calculation only**. All entries are kept permanently and stay visible in history.

### 4.1 Manual weight changes
Three ways, all available from the Plan screen (§7) and from each training type's page:

- **Manual dated entry**: add points to one or more types with a split, like a feedback item, but with:
  - any number of points (positive to boost, negative to temporarily reduce)
  - a date (defaults to today, editable)
  - an optional reason

  It **decays like feedback**, counted from its date. It can be added straight from a training session's Done screen, which links it to that session.
- **Temporary weight**: set a type's weight to a fixed value until a date I choose (e.g. "Positional = 6 until 15 Jan", for a new book or a course with a return date). While it's active, it replaces the computed `W(t)`. When it expires, the computed weight returns. I can end it early.
- **Permanent base weight**: change `base(t)` from now on, until I change it again.

Every manual change is logged in history with its date, type, old value, new value and kind. Temporary weights also record their end date. Manual dated entries appear in the weight-entry list next to feedback, marked "manual".

### 4.2 Inclusion threshold
- A type is scheduled only if its weight is **at least the inclusion threshold** (setting, default **1 point**, any value ≥ 0, decimals allowed).
- Types below the threshold are "not scheduled". This includes new types with no feedback, and types whose feedback has decayed. They still appear on the Plan screen with their current weight.
- A temporary weight counts: setting one at or above the threshold schedules the type.

## 5. The scheduler: most overdue first

### 5.1 Targets and ideal intervals
1. Compute `W(t)` for every active training type, applying any active temporary weights.
2. **Included types** are those with `W(t) ≥ threshold`.
3. Target shares:
   - **Rapid**: 1/3.
   - **Each included type t**: `(2/3) × W(t) / Σ W(included)`.
   - **No type included** (e.g. at the very start): Rapid's target is 1, so every session is Rapid until something gains weight.
4. The **ideal interval** of *x* is `1 / target(x)` sessions. For example, a target of 0.1 means every 10 sessions. Show this on the Plan screen as "every ~10 sessions"; it's the most intuitive number for me.

### 5.2 Overdue score
- `since(x)` = the number of completed sessions since *x* was last done, counting only completed training and Rapid sessions (never skips or Deep Analysis, §3.5). If *x* was the most recent session, `since(x) = 1`.
- If *x* has never been done, use its starting point (§5.6). If there's none, `since(x) = ideal interval`, which means "due now".
- A manual "last done" edit (§5.6) replaces `since(x)` until *x* is actually done again.
- `score(x) = since(x) × target(x)`, which is the same as `since(x) / interval(x)`:
  - score 1: exactly due
  - score below 1: not yet due
  - score above 1: overdue
- There's **no memory window and no session-history decay**. Only the time since last done matters. So rare types come up on schedule, e.g. every 30 sessions, and a weight change takes effect on the very next pick.

### 5.3 Picking the next session
1. **Pick** the candidate (Rapid plus included types) with the highest score. Tiebreak, in order:
   1. higher target
   2. Rapid
   3. type order in Settings
2. **No repeats**: if the pick is a training type that equals the previous training-or-Rapid session, choose the best other included training type instead, if one exists. Rapid is never swapped out by this rule.
3. **Rapid guarantee**: if neither of the last 2 completed training-or-Rapid sessions was Rapid, the pick is Rapid, overriding steps 1–2. Skip this rule until there are at least 2 sessions in history.

### 5.4 Today, overrides and refresh
- The **Today** screen shows:
  - the frame's start part
  - the pick's blocks with minutes and total
  - the pick's description
  - the frame's end part
- **Freeze**: once Today's pick is shown, it's stored and stays fixed until I mark it done. Feedback logged in the meantime doesn't change it by itself (see Refresh).
- **Done**: records the session. Rapid opens the feedback form first.
- **No Skip button**: days are a queue, not a calendar, so a day I don't train simply leaves today's pick waiting.
- **Refresh**: when a weight change means the scheduler would now pick something else than the frozen pick, a prompt appears on whatever screen I'm on: "Your next optimal session has changed: X instead of Y. Refresh today's session?" with **Refresh** and **Keep Y**. It only appears when the pick really differs, never when I chose today's session myself with Switch Session, and never for a queued Deep Analysis.
- **Switch Session** (was "Do something else"): replace today's pick with any type or Rapid. When done, it counts for the new choice. Deep Analysis is also on this list, as a shortcut for "Deep Analysis Instead".
- **Deep Analysis Instead** / **Log OTB Game**: see §3.5. A queued Deep Analysis is shown before the scheduler's pick.

### 5.5 Projection
- The Plan screen shows the **next K sessions** (setting, default 10). To get them, run the scheduler forward, assuming each projected session gets done and weights stay as they are today.
- It's a forecast, not a commitment, and it updates immediately when I log feedback or change weights.

### 5.6 Add type screen and "last done" editing
**Add type** (also used when restoring an archived type):
- Shows every current type with its weight, target share, ideal interval and sessions since last done.
- Asks for:
  - name, blocks, triggers, description
  - the **starting weight**: a base weight and/or a manual dated entry (at least one)
  - an optional **temporary boost until a date**
  - the **starting point**: how due it is now. Offer "due now" (the default), "due in N sessions", or a raw "last done N sessions ago".
- Shows a **live projection of the next K sessions** that updates as I change any number, before I save.

**Editing "last done" by hand**:
- On the Plan screen, each type's "sessions since last done" (Rapid included) is editable. Use it to push something back ("I did endgames on my own yesterday") or bring it forward.
- The projection updates live while I edit, before I confirm.
- Every edit is logged in history (date, type, old value, new value).

### 5.7 Worked examples (write these as unit tests)
These use threshold 1 and an empty history unless stated. Sequences are the first 15 picks (R = Rapid).

- **No weights**: R × 15.
- **Only Endgames, weight 1** (same with weight 7): E, R, E, E, R, E, E, R, E, E, R, E, E, R, E.
- **Tactics 4, Endgames 2, Calculation 2, Openings 1**: R, T, E, R, C, T, R, O, T, R, E, C, R, T, R.
- **Tactics 2, Endgames 1**: T, R, E, T, R, T, E, R, T, R, T, E, R, T, R.
- **New type**: 40 sessions with Tactics 2, Endgames 1, then Openings is added with weight 2 and starting point "due now". The next 15 picks: O, T, R, E, O, R, T, O, R, T, E, R, O, T, R.
- **Long-run check**: Opening 3, Positional 4, Attack 2, Defense 2, Endgames 3, Tactics 5, Visualization 1, Low Time Play 0.5. Over 300 sessions (after 60 warm-up sessions):
  - Low Time Play is below the threshold, so it never comes up.
  - Each type appears at its ideal interval: Rapid every 3, Tactics every 6, Positional every 7.5, Opening and Endgames every 10, Attack and Defense every 15, Visualization every 30.
  - Visualization's gaps are always exactly 30.
- **Decay**: X = 30, Y = 90, entry age 60 days → factor 0.5.
- **Threshold**: weights Tactics 3, Endgames 1.5, Openings 0.8 → Openings isn't included. Targets: Rapid 1/3, Tactics 4/9, Endgames 2/9.
- **Negative total**: entries summing to below 0 for a type → W = 0.
- **Deep Analysis is invisible**: with Tactics 2, Endgames 1, insert a Deep Analysis session after pick 5, and again after pick 9. Removing the Deep Analysis sessions must give exactly the same 15 picks as with none: T, R, E, T, R, T, E, R, T, R, T, E, R, T, R.
- **Queue order**: queue 2 Deep Analyses while today's pick is frozen as Endgames → Today shows Deep Analysis, then Deep Analysis, then picks again from the scheduler (Endgames is still due, so it comes up).

If the implementation produces different sequences, check the rules in §5.3 first. Change the expected values only if I confirm.

## 6. Settings
- **Decay**: on/off, X (start, days, default 30), Y (end, days, default 90). Validate X < Y.
- **Default base weight for new types** (default 0) and **points per feedback item P** (default 1).
- **Inclusion threshold**: default 1, any value ≥ 0, decimals allowed.
- **Projection length K**: default 10 sessions.
- **Games per Rapid session**: default 2 (sets how many game cards the Done screen starts with).
- **chess.com username** (optional; enables §3.6).
- **Training types**: add / edit / archive / restore / reorder.
- **Rapid**: edit its blocks and description.
- **Deep Analysis**: edit its blocks and description.
- **Session frame and general notes** (§3.3).
- **Backup**: export everything to a JSON file, and import one (replace, with a confirmation step). This is how I move data between phone and desktop.

Changes apply immediately to the next pick and the projection. They never change a pick that's already frozen on Today.

## 7. Screens
1. **Today**: as in §5.4, with Done / Switch Session, and a **Deep Analysis** card holding the flagged games link, Deep Analysis Instead and Log OTB Game.
2. **Plan**:
   - the projected next K sessions
   - for every type: its weight (split into base, feedback and manual), target share, ideal interval ("every ~N sessions"), editable sessions-since-last-done, score, and "not scheduled" if it's below the threshold
   - controls for the manual weight changes
   - everything updates live
3. **History**:
   - every past session and its notes (Deep Analysis is listed like any other session)
   - the flagged games backlog and the analysed games, with their notes
   - every weight entry (feedback and manual), filterable by type and date range
   - a chart of each type's weight over time
   - the log of manual weight changes and last-done edits
   - a count of feedback items per type over the last 30 / 90 / all days
4. **Settings**: as in §6.

## 8. Data model (suggested)
- `TrainingType { id, name, blocks: [{ minutes, activity }], triggers[], description, baseWeight, archived, order, createdAt }`
- `RapidConfig { blocks: [{ minutes, activity }], description }`
- `SessionFrame { start, end, generalNotes }`
- `TemporaryWeight { id, trainingTypeId, value, startsAt, endsAt, endedEarlyAt? }`
- `WeightChange { id, trainingTypeId, at, kind: 'temporary' | 'base', oldValue, newValue, endsAt? }`
- `LastDoneOverride { id, target: trainingTypeId | 'rapid', at, sessionsSince, atSessionCount, reason: 'newType' | 'restore' | 'manual' }`. The effective `since` grows by 1 with each completed session after it, and the override is ignored once the type is actually done.
- `Session { id, kind: 'training' | 'rapid' | 'deepAnalysis', trainingTypeId?, status: 'queued' | 'pending' | 'done' | 'skipped', analysedGameIds?, pickedAt, completedAt?, wasOverride, note?, games?: [{ link?, result?, note?, pgn?, opponent?, colour?, myRating?, endTime?, source: 'manual' | 'chesscom', flaggedGameId? }], ratingAfter?, snapshot }`
- `WeightEntry { id, source: 'feedback' | 'manual', sessionId?, date, points, splits: [{ trainingTypeId, share }], detail, gameIndexes?: number[] }`
- `DeepAnalysisConfig { blocks: [{ minutes, activity }], description }`
- `FlaggedGame { id, source: 'rapidSession' | 'otb', sessionId?, date, text, link?, pgn?, opponent?, result?, status: 'pending' | 'partial' | 'analysed', analysisNotes: [{ sessionId, date, text }] }`
- `Settings { decayEnabled, decayStartDays, decayEndDays, defaultBaseWeight, pointsPerFeedback, inclusionThreshold, projectionLength, rapidGamesPerSession, chessComUsername? }`

Store each pick's weights, targets and scores in `snapshot`, so history shows why a session was chosen.

## 9. Seed data (create on first run, all with base weight 0)
Rapid blocks: 3 Puzzle Rush, 40 2 Rapid Games, 12 Analysis.
Deep Analysis blocks: 55 Deeply Analyze Flagged Games. Description: "After serious OTB rated games, or when I want to further analyse Rapids".

| Type | Blocks (minutes, activity) | Comes up when |
|---|---|---|
| Opening | 10 Review the Line Deeply; 20 Review Model Game from the Line; 20 Rapid Game from Line; 5 Analysis | Out of the opening in a poor position; Decent position out of the opening, but don't understand how to play it |
| Positional | 55 Work with Book | Clear lack of positional understanding in middlegame |
| Attack | 55 Work with Book | Attack that should have won either fizzled out or never came to be |
| Defense | 55 Work with Book | Failed to defend against an attack, let an attack become too strong |
| Endgames | 55 Work with Book | Failed to defend or convert an endgame position |
| Tactics | 9 Puzzle Rush; 16 TacticOrNot; 30 Deeper Tactics | Failed to see a winning tactic for myself; Failed to see opponent's tactic |
| Low Time Play | 15 TacticOrNot; 30 Blitz; 10 Analysis | Played poorly when low on clock (beyond what is reasonable) |
| Visualization/Calculation | 5 Square Location; 5 Bishop Path; 5 Knight Path; 5 Position Retention; 10 Deeper Tactics; 20 Blindfold Rapid Game; 5 Analysis | Didn't visualize a position, which led to misses; Poor calculation (inability to see far enough ahead); Calculation skills are too slow |

Session frame: start "5 minutes for SRS", end "Record the results and thoughts". General notes: "All Rapid games are 10+5, Blitz is 3+2".

## 10. Build phases
1. **Core logic + tests**: weights, decay, targets, scores, the picker and the projection, as pure TypeScript, with the unit tests from §5.7. No UI yet.
2. **Foundation UI**: training-type management (blocks, triggers), seed data, Today, local persistence.
3. **Feedback loop**: the Rapid feedback form with triggers and splits, manual weight changes, the Plan screen, the Add type screen.
4. **Deep Analysis**: flagged games, Log OTB Game, queue/replace buttons, the Done flow (§3.5).
5. **chess.com auto-fill** (§3.6). Make a quick Android build at this point just to test the fetch on the phone, because CORS behaves differently on web and Android. Full Android work is still phase 8.
6. **History**: logs, filters, weight-over-time chart.
7. **Settings and backup**: all of §6, JSON export/import.
8. **Android**: Capacitor build and APK.

Keep each phase runnable before moving on. Training types that include games (e.g. Opening, Low Time Play, Visualization) are ordinary training types: no feedback form, no special treatment. Ask me before changing any rule in §4–§5.

## 11. Not yet (don't build)
- A **"last X days / sessions" review view**. I'll specify it after using the app for a while. Every completed session is stored with its type and date, so it can be added later.
- A Lichess game source for §3.6.
- iOS. (Cloud sync with a Google account was added later at Guy's request: see §12, Sync.)

## 12. Decisions made during the build
Clarifications where the spec was silent. None of them changes a rule in §4–§5.

- **Weight 0 is never scheduled**, even with threshold 0, because its target share would be 0 (Phase 1).
- **Temporary weights** apply up to and including their end date. If two overlap, the most recently started wins. Setting a new one ends the active one for that type that day (Phases 1 and 3).
- **A queued Deep Analysis displaces the frozen pick**, which is not recorded and is picked again afterwards (Phase 1).
- **The next pick is made only when Today asks for it** ("Show next session" or reopening the app), so it isn't frozen early (Phase 2).
- **Rapid feedback is dated the day the session is marked done** (Phase 3).
- **Starting point "due now"** is stored as "last done = ideal interval sessions ago", computed when the type is saved, and grows by 1 each session after that. "Due in N" is stored as interval − N. If the new type is below the threshold, "due now" and "due in N" store nothing; it is due as soon as it's included (Phase 3).
- **Restoring a type** doesn't require a new starting weight, because its old feedback may still count (Phase 3).
- **"Last done" edits** store the old value for the history log (`LastDoneOverride.oldValue`) (Phase 3).
- **The projection** starts with the pick frozen on Today, if there is one (Phase 3).
- **"Switch Session"** counts for the type you chose, not the original pick. The no-repeat rule only limits the scheduler, so you can choose the same type by hand two sessions in a row, for example to finish a chapter (after Phase 3).
- **Skip removed, Refresh added** (after Phase 3, your decision): Skip only re-picked with the current weights, so it was replaced by the Refresh prompt in §5.4. "Keep" hides the prompt until the next change that alters the pick. Refresh keeps the same session record and replaces its target and snapshot. The `skipped` status stays in the data model, unused for now.
- **Unsaved Done input is remembered** (after Phase 3): if I open Done, type, and go Back (or switch tabs or reload), the form comes back as I left it, including a half-filled feedback item. It's kept in the browser's local storage, separate from the real data, and cleared when the session is saved. Switching the session with Switch Session starts a fresh form.
- **"Flagged Games (N Pending)"** counts games still waiting: pending and partly analysed. The list shows those, oldest first; analysed games will be in History (Phase 4).
- **A flagged game can be edited** (text, date) **or removed** (flagged by mistake). Removing isn't offered once it has analysis notes. A removed Rapid game stays in its session, just unflagged (Phase 4).
- **On a Deep Analysis, Today offers Done, "Cancel Deep Analysis" and Log OTB Game.** Cancelling removes it unrecorded and Today goes back to the scheduler (Phase 4).
- **Deep Analysis Done**: a game ticked as worked on defaults to "analysed", with a choice of "partly analysed". Games, notes and feedback are all optional, so a session can be saved empty (Phase 4).
- **The projection** shows queued Deep Analyses first, each with Cancel. While any are queued, the pick frozen on Today isn't shown as fixed, because it will be displaced and picked again afresh (Phase 4).
- **Today's layout** (after Phase 4, your decision): Done and Switch Session under the session; below them a Deep Analysis card with the "Flagged Games (N Pending)" link, Deep Analysis Instead and Log OTB Game. Its "none pending" stands in for the "no flagged games" hint.
- **Buttons and headings use title case** ("Switch Session", "Training Types"); small words like "as", "with" stay lower case (after Phase 4, your decision).
- **Confirmations use an in-app box** instead of the browser's pop-up, so they look the same in the browser, on the phone and in the Android app (after Phase 4).
- **chess.com in the browser**: a normal fetch works (no CORS problem), so no proxy is needed on the web. On Android, Capacitor's native HTTP handles it (Phase 5).
- **Recent Games**: tapping a game fills the next card with no link and no chess.com game; if all are full, a card is added. Tapping it again takes it off its card (note and flag stay). Editing a card's link by hand detaches the chess.com game. Requests give up after 30 seconds (Phase 5).
- **Unknown username**: in a browser chess.com's "no such player" reply can't be read, so it shows as "didn't answer / check the username" rather than a precise message (Phase 5).
- **Android**: app id `app.chesstrainingplanner`. `.\scripts\build-release.ps1` builds the signed release APK into `apk\` (Phase 8; the debug script is gone). The app keeps its own data, separate from the phone browser's; Backup moves it between them (Phase 5, 7).
- **History** is a fourth tab with four sections: Sessions, Games, Weights, Log (Phase 6).
  - **Weights**: one filter row (type, date range with 30 days / 90 days / 1 year / All, or From–To) scopes the chart and the entry list. "All" goes back at most two years. The feedback-count table always shows 30 / 90 / all days, as specified.
  - **The chart** shows the weight the scheduler used each day (temporary if active), with the base weight as it was that day. A type's line starts on the day it was created. With all types selected, only types that had weight in the range are drawn. Colours are fixed by the type's place in Settings. Tapping shows that day's values under the chart; "Show as Table" lists the numbers.
  - **Feedback counts**: an item split between types counts for each of them.
- **Settings and backup** (Phase 7):
  - The number settings sit in one form under "Weights and Scheduling", saved with one Save button. Limits: threshold and default base weight ≥ 0; points per feedback > 0; decay start 0–3650 and end 1–3650 days, start before end (checked even when decay is off); sessions shown on Plan 1–50; games per Rapid session 1–10. A comma works as the decimal point.
  - **Save Backup** writes one JSON file with every table (`chess-training-backup-YYYY-MM-DD-HHMM.json`). In a browser it downloads; in the Android app it opens the share sheet (Drive, Gmail, Quick Share…), since the app has no downloads folder.
  - **Import Backup** checks the file first (right app, not from a newer version, nothing missing), shows what it holds, and asks before replacing everything. The replace is all-or-nothing. Unsaved Done drafts are cleared and the app restarts.
  - Each device remembers when it last saved a backup and shows it.
- **Android** (Phase 8):
  - **Icon**: a cream pawn on a green board, from `assets/icon.svg`. `node scripts/make-icons.mjs` regenerates every Android size, the splash screens (light and dark) and the browser favicon.
  - **Signing**: release builds use a permanent key in `signing\` (made once by `scripts\make-signing-key.ps1`; not in Git). Android only installs an update signed with the same key, so a copy of that folder is kept off this PC. Moving from the old debug build needed one backup → uninstall → install → import.
  - **Version**: set only in `package.json`. Android's versionCode is derived from it (1.2.3 → 10203), and Settings shows it at the bottom. Raise it before each release.
  - **Release build**: not shrunk (R8 off), because a shrunk build that breaks a plugin can't be debugged without USB; the APK is about 4 MB anyway.
  - **Back button**: presses the last visible Back/Cancel (marked `data-back`): a confirm box, an open form or a sub-screen. With none, it goes to Today; on Today it sends the app to the background.
  - **Status bar**: icons follow the phone's light/dark mode, over the app's own background colour.
- **Sync** (after Phase 8; Guy asked for it, which lifts "cloud sync, accounts" from §11):
  - A separate Firebase project for this app, Google sign-in, and the computer copy published on Firebase Hosting (`scripts\deploy-web.ps1`). Setup steps: `docs/firebase-setup.md`.
  - Each device keeps all its data locally, as before, and works offline. Every record is mirrored to Firestore under `users/{uid}/records`; changes are sent within a second and other devices apply them as they arrive. The rules let only the signed-in user reach their own records.
  - If the same record was changed on both devices before they synced, the device that syncs later wins. Deletions sync too.
  - First sign-in on a device: if the account is empty, this device's data is uploaded. If this device has nothing of its own yet (only the starting types), it takes the account's data. If both have data, the user chooses which to keep; a copy of the replaced local data is kept on that device.
  - Today waits up to 5 seconds for the first sync after opening before making a pick. If both devices still picked today's session (offline), Today shows both and asks which to keep; the other is deleted everywhere and isn't counted (Guy's choice over "earliest pick wins").
  - On Android, chess.com requests now use native HTTP per request instead of Capacitor taking over every fetch, so Firebase keeps its own connection.
- **Sharing the app with others** (Guy's request): a friend can get the code and change it freely, but can never change Guy's copy or use Guy's Firebase.
  - Guy's Firebase settings aren't in the code: they live in `.env.local`, `.firebaserc` and `android/app/google-services.json`, all kept out of Git. A copy without them shows sync as "Not set up".
  - The Firestore rules accept only accounts listed in `allowedUsers/{uid}`, which only the project owner can add, in the Firebase console. Anyone else who signs in (with Guy's APK or web address) is refused; the app shows "not approved" with the account ID and how to approve it.
  - `scripts\share-copy.ps1` zips only committed files, without the signing key, Firebase settings or Git history, and refuses if anything private slipped in. README.md explains how to set up one's own copy, key and Firebase project.
- **The installed website replaces the APK** (Guy's choice, after sync; version 1.2.0): one copy at https://chess-training-planner.web.app, installed as an app from Chrome on the phone and Edge on the computer, so every deploy reaches both devices the next time they open, with nothing to install. Code is still on GitHub (public, read-only to others: github.com/GuyMeir8/chess-training-planner).
  - **App icon and name** come from `public/manifest.webmanifest` and the PNG icons that `node scripts/make-icons.mjs --web-only` makes from `assets/icon.svg`.
  - **Offline start**: `public/sw.js` (a service worker, registered only in the built website) keeps a copy of the app's files. It always asks the server for the page first, so updates arrive on the next open; offline, or after 4 s, it uses the copy. Data is unaffected: it stays in the app's own database and syncs as before.
  - **Back button** in the website: while something can be closed or another tab is open, one extra browser-history entry catches Back and does the same step as in the Android app (close the box, else go to Today). On Today with nothing open, Back leaves the app.
  - **Keeping data**: the website asks the browser to keep its storage permanently, and sync holds a full copy in the cloud anyway.
  - The Android project and `scripts\build-release.ps1` stay in the code and still work, in case an APK is wanted again.
