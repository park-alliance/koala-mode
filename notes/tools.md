# Tools: 1RM, Plates, Data (export, account, import), rest timer

- Tools tab (`#tab-tools`, toolbox icon, `initToolsTab()`), five sub-tools
  (1RM, Plates - hidden -, the rest timer described below, Data and Feedback),
  switched by the shared underline tabs (`#tools-subtabs`), styled
  deliberately unlike the outlined option chips inside each tool:
  - **1RM** (answer first since Dec 22, 2026; option A of
    previews/weight-tools): Bench/Squat/Deadlift/Other chips, the exercise's
    name (a native `<select>` laid see-through over it, so a tap opens the
    phone's picker), its estimate big, how the trend moved, and the set it
    comes from ("200 × 8 on Fri, Dec 4"). That set is the best estimated 1RM of the
    exercise's last 30 days of logging, preferring sets of 10 reps or fewer
    (`recentBestOneRmSet()`, Epley plus the set's RPE, see
    `history-charts.md`). Numbers typed by hand have no RPE.
    - The chips follow your log until you pick an exercise yourself
      (`defaultOneRmExercise()`, `oneRmPicked`): the lift's main exercise
      (`ONERM_LIFTS` regexes) or, for Other, the heaviest lift of your last
      day that the first three chips don't show. Other used to open blank.
    - "Try another set" opens the Weight / Reps boxes with that set in them
      (`oneRmOpen`); "Back to 200 × 8" closes them. Typed numbers stay when
      you leave the page and come back (`oneRmTyped`). With nothing logged the
      boxes are open from the start. "Enter manually" in the picker = no
      exercise.
    - Percent rows (100-60% in 10% steps - nothing under 60%, that's warm-up
      weight - rounded to 5 lb, with approximate reps). A tap opens that
      exercise's set log with the weight filled in; no exercise, no arrow.
    - The e1RM trend chart; a point opens the same day panel + mini plot as
      the Workout history charts. No captions or headings (removed as obvious).
    - Not picked: a list of every lift (close to the tabled Progress tab), and
      Tools as one menu without sub-tabs (previews/weight-tools).
  - **Plates** (hidden for now: `.hidden` on its `#tools-subtabs` button,
    code untouched - remove the class to bring it back; while hidden,
    1RM percent rows with "Enter manually" are plain text instead of
    loading Plates): no instruction text (the tap hints and "tap to add a
    pair" label were removed as obvious). Total (incl. bar) top-left, no per-side breakdown, with a "Target lb" box
    top-right that fills plates greedily. Tap the bar on the drawing
    (`.bar-hit`) (its tiny "45 lb bar" label) to cycle its weight 45 (default) / 35 / 25 / 15 / none -
    no separate bar picker. Add-plate buttons are circles sized roughly in
    proportion to the plate (`PLATE_BUTTON_SIZE`); each tap adds a pair.
    SVG shows the loaded bar (plates heaviest-inside, auto-sorted); tap a
    plate on it to remove that pair (transparent `.bar-plate-hit` rects,
    min 12 units wide so thin plates are tappable). Clear empties it. A
    "Remove last" button and a bar chip row were tried and dropped. Bar/plates persist in
    localStorage (`koala-mode-plate-loader`), not Firestore.
- **Data** (Tools sub-page, labeled "Data", was "Export"; `#tool-data`, `renderExportTool()`): one
  "Export sets, weigh-ins and food" row (says saved workouts and programs aren't in it) that saves a single CSV
  (`buildExportCsv()`): workout sets, cardio, bodyweight, nutrition, recipes and saved foods,
  one row each with a Type column (Set / Cardio / Bodyweight / Nutrition /
  Recipe), sorted by date, recipes last (whole-recipe numbers, ingredients in
  Note); columns that don't apply to a row are blank (sets have
  "RPE (1-5)", plus "Effort" for the older Warmup / Working / Max tags;
  cardio has "Zones", like "20 min Zone 2, 5 min Zone 4"). On touch
  devices it uses the share sheet (`saveFile()`), since a download link in
  a home-screen PWA only opens a preview. Separate per-type CSVs, a JSON
  backup and an import (backup restore + Strong / Hevy CSVs) were built
  first and pulled back to this one file (PR 15's first commit).
- **Account** (Dec 2026, bottom of Tools > Data, `renderAccountSection()`):
  "Signed in as ...", with "Changes waiting for signal" under it when something
  hasn't reached the server (`checkWaitingChanges()`; Firestore can't say how
  many). An "About you" row opens sex and height on its own page
  (`showAboutYou()`), then Privacy policy / Help and support rows (open
  privacy.html / support.html), Sign out, and a red "Delete account" row
  that opens an inline panel (counts of what goes, a password box for
  email accounts or a Google / Apple popup to re-confirm, Cancel / Delete
  account). `deleteAccount()` re-authenticates first, then deletes every
  doc under `users/{uid}/appData` (not just DATA_KEYS), then the Firebase
  user, then clears `koala-mode*` localStorage, and lands on the sign-in
  page with a navy "deleted" note. Required by App Review 5.1.1(v).
  Tested end to end on throwaway accounts, never the owner's.
- **Import from a spreadsheet** (Dec 2026, `spreadsheet-import.js`, a row
  under Export on the Data page): for anyone backfilling their history.
  Excel .xlsx (read with a small built-in zip/XML reader using
  `DecompressionStream`, no library; date-formatted cells come out
  YYYY-MM-DD) or CSV (comma / semicolon / tab). Google Sheets users download
  as .xlsx or .csv first. **Paste workouts** (Dec 23, a row under it) takes the
  same things as text, so notes or a copied table need no file; Back keeps the
  text. Three screens in `#import-flow`, each a "<- Back"
  nav row: **Columns** (Date and Exercise required; Weight, Reps, Sets
  count, Set # and Notes optional; header guesses cover Strong and Hevy
  exports; a plain `<select>` per role with sample values; grey pills for
  Sheet - "All sheets" picks the biggest group of sheets sharing one header
  row, so an "Exercise List" or "Notes" sheet is left out - and lb / kg),
  **Exercises** (each name in the file -> one of your exercises, a library
  preset created on import, a new exercise, or Skip. New ones go in the
  category named by their sheet when a file has several sheets ("Legs",
  "Chest"; `sheetCategoryName()`, skipping "Sheet1" or names with digits),
  else the category whose preset groups fit, else "Imported"; guessed by `guessImportExercise()` with
  normalizing and `IMPORT_ALIASES` like BP / OHP / RDL; only equipment
  suffixes like "(Barbell)" are dropped for matching, so "Dumbbell Press
  (Incline)" and "(Flat)" stay two exercises), **Review** (set count, date
  range, new exercises, duplicates skipped, and rows with an unreadable
  date such as "02/72/26", quoted so they can be fixed). Rows that look
  like a set but won't import (bad date, no date / exercise / reps) are
  listed one by one with their sheet and reason (`importProblemsHtml()`), on
  Review and again on an "Import done" page after importing
  (`renderImportResult()`, only when some rows were left out): Keep (log
  the rest by hand) or "Undo and try again" (undoes the import and reopens
  the file picker). Clean imports just get a toast with Undo. Shorthand handled:
  "3x5 @ 225", "225x5", "3x5" or "5, 5, 4" in Reps, "BW", Strong "W" sets
  (Warmup) and rest-timer rows, and a date / exercise only on a block's
  first row (carried down). Duplicates = same date, exercise, weight and
  reps, one-for-one. Imported sets and created exercises carry an optional
  `importId` ('imp-<ms>'); "Undo last import" (two taps, no confirm())
  removes those sets, any created exercise left with none, and any
  category those exercises leave empty. Tested against the owner's own
  multi-sheet tracker (not committed - the repo is public). Not yet:
  cardio rows (counted and left out), a Google picker.
  - **Layouts** (`import-layouts.js`, Dec 23): anything that isn't a plain table
    is turned into one first: a column per set, exercises or dates across the
    top, a sheet per exercise or day, a dated block per day, and typed notes
    (which skip the column list). The aim is the common ones, not everything:
    what can't be read is listed on Review or gets a message saying what to do,
    never guessed. To add a layout, add its sample to `tests/import-samples.js` first.
  - **Weeks but no dates** (Dec 29, option B of previews/import-start-date): a program with
    "Week 1" and "Monday" (sheet names, headings or columns) opens on "When did Week 1
    start?" before Columns (`importWeekPlan()`, `renderImportWeeks()`). Each week with a done
    set then shows its dates; tapping one moves it and the weeks after it. Planned sets with
    no reps are one line on Review, not a list. No weekdays ("Day 1"), or week numbers that
    start over: stops at "Pick the Date column", and a date typed in front of each day's
    heading is enough. Turned down: the question on the Columns page, and a pop-up.
  - "\u21b3 Squat" rows count as Squat.
  - Dates: day or month first is worked out from the whole file; when nothing
    tells, the Columns step asks ("11/2/2026 is: Nov 2 / Feb 11"). No year = the
    last one that isn't in the future.
  - Weights take a unit from the cell, a Unit column, or the lb / kg pills.
  - "(Dumbbell)", "(Machine)" and so on keep the main barbell lifts apart
    (`IMPORT_BARBELL_LIFTS`): "Bench Press (Dumbbell)" is Dumbbell Press. Before
    Dec 23 it was added to Bench Press.
  - Our own export keeps RPE, Failed, warmup and each exercise's category; its
    weigh-in, food and recipe rows are counted as left out. Other apps' RPE (6-10) is left out.
- **Feedback** (Tools sub-page, Dec 25, 2026; `feedback.js`, `#tool-feedback`): one box and Send
  (option A of previews/feedback; B had Idea / Bug / Question chips). It posts to the Google Form
  "Koala Mode feedback" in Joseph's Drive, with the sender's sign-in email under the text; no
  email of Joseph's is in the repo. Nothing is stored in Firebase, so no rules to publish. No signal: the text
  stays in the box. Google's answer can't be read from another site, so if the form is closed, its question
  is replaced or sign-in is turned on, comments are lost with no error: send a test after any change to it.
  Turned down: comments in Firestore with an in-app list for Joseph (commit dec8e67 in PR 138), since it needed new rules.
- Corner rest timer (Dec 2026, `#corner-timer`, `renderCornerTimer()` /
  `initCornerTimer()`): tiny 22px grey chips at the right end of the
  active tab's sub-tab row (one element, moved by `moveCornerTimer()` in
  `switchTab()`), so the timer is on every tab. Idle: clock + default rest
  ("2:00", or the open exercise's own rest, see "More tools" in programs.md) and a play chip. Tap the time for - / + chips (15s; while idle
  they change the default itself, so it sticks; while running/paused they
  nudge the countdown, and reaching 0 goes back to the default; they fold away after 5 quiet seconds; while open
  `.open` lays them over the end of the tab row, since Log / Plan Workout /
  Program leave no room for them on a phone); paused
  mid-count adds a reset chip. Running: the time chip goes navy with a
  thin bar draining along its bottom, play becomes pause. At 0:00 it turns
  berry for 3s with the beeps, then back to idle; the "Rest is up" toast
  only shows when the chips are scrolled out of view. Long-press the time
  (not running) for the scroll-wheel picker (its overlay now lives after
  `</main>`, outside the tabs). Never auto-starts after Log Set, by choice
  - Joseph wants it tap-to-start. Same timer state as below. Mockup:
  project files, previews/timer-corner. A floating pill above the tab bar,
  a clock chip in the Attributes row and a "Rest 2:00" prompt after Log
  Set were discussed and not picked.
- The old Tools > Timer page (hidden now: `.hidden` on its `#tools-subtabs`
  button, code untouched, still driven by the same state) (`#tool-timer`): one big centered clock inside a
  progress ring (`.rest-timer-ring`, navy arc shrinks as time runs down,
  red at 0:00), with -15s / Start-Pause / reset / +15s under it
  (`nudgeRestTimer()`), then preset chips 0:30 / 1:00 / 1:30 / 2:00 / 3:00
  / 5:00 (tap = make it the default and start now). At 0:00 it always
  beeps 3 times via Web Audio (unlocked on each timer tap, since iOS needs
  a tap first), plus `navigator.vibrate` where supported - not iPhones;
  only for a timer that just ran out, not one that ended while the app was
  closed; and a "Rest is up" toast when you're not on the Timer page.
  `restTimerTotal` (for the ring) is saved with the timer, read with a `??`
  default. "Sound when done" and "Start after each set" option chips were
  tried and dropped. It used to sit in the Workout tab's header. The
  timer keeps running while you switch tabs. Tapping the current time (when not
  running) opens a scroll-wheel minutes/seconds picker (`#rest-timer-
  picker-overlay`) instead of a text field - deliberate, since `inputmode=
  "numeric"` gives mobile keyboards no ":" or "." key, making M:SS/fractional
  entry effectively untypeable on a phone.
