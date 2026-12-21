# Koala Mode (Workout Tracker)

Personal workout tracking PWA. Local folder is named `workout-tracker-app`; the
app itself, GitHub repo, and Firebase project are all named `koala-mode`.

## Accounts / Repo

- GitHub: `park-alliance/koala-mode` (https://github.com/park-alliance/koala-mode), branch `master`
- Firebase project: `koala-mode` (Auth + Firestore), config in `firebase-init.js`
- Owner account (real data, treat carefully): the repo owner's own sign-in. No email or personal data is kept in this repo (it's public).
- Local `gh` CLI is authenticated as `park-alliance`

## Structure

Everything is plain HTML/CSS/JS, no build step, no framework:
- `index.html` - markup/shell
- `style.css` - styles
- `app.js` - all app logic (~85KB, single file)
- `firebase-init.js` - Firebase config + `auth`/`db` init
- `spreadsheet-import.js` - Tools > Data spreadsheet import (loaded after `app.js`, see Import below)
- `programs.js` - Workout > Program sub-tab: multi-week programs (builder, schedule, Up next, finish story + share image); loaded after `spreadsheet-import.js`, uses app.js globals and the share-image canvas helpers
- `exercise-presets.js` - preset exercise library (`PRESET_EXERCISE_GROUPS`, ~200 names in 12 muscle groups) + `presetGroupsForCategory()`; loaded before `app.js`, never stored
- `sw.js` - service worker (network-first caching for PWA/offline)
- `manifest.json` - PWA manifest ("Koala Mode")
- `icon-192.png` / `icon-512.png` - app icons
- `icon-toolbox.png` - the Tools tab icon: the owner's own toolbox sketch (red fill, black outline, trimmed of spill), the only nav icon that's a PNG
- `scripts/generate_icon.py` - one-off local helper script
- `firestore.rules` / `firebase.json` - copy of the Firestore security rules (each user can only read/write `users/{their uid}/...`). The live rules are the ones published in the Firebase console; keep the two in sync.
- The original spreadsheet, its import script, and `data-seed.js` (the owner's real history) were removed from the repo since it's public - they're still in git history before that commit.
- `privacy.html` / `support.html` - standalone public pages (privacy policy and help, linked from Tools > Data > Account and needed for the App Store listing); support goes through GitHub issues until there's a dedicated email
- `.gitignore` ignores `server.log` (local dev server log, not committed)

## Data storage (Firestore) - READ BEFORE CHANGING DATA SHAPES

Auth: Firebase Auth, email/password or Google sign-in popup (`app.js` ~line 1890-1910).

Per-user data lives at `users/{uid}/appData/{key}`, one Firestore doc per key.
Each doc is just `{ value: <data> }`. Keys (`DATA_KEYS` in `app.js`):
`categories`, `exercises`, `logs`, `bodyweight`, `nutrition`, `reviews`,
`reviewQuestions`, `plans`, `activeSession`, `cardioCategory`,
`nutritionGoals`, `profile`, `programs`.

`nutritionGoals` = `{ calorieTarget, protein, fat, carbs }` (g targets for the
macros; calorieTarget is a manually-set daily calorie goal, editable inline
on the Weight & Nutrition tab). `profile` = `{ sex, heightIn }`, captured
(optionally) in the first-run setup wizard - `heightIn` is total inches
(feet+inches is just the input UI, see `feetInchesToTotalInches()`). Neither
is displayed as its own metric; `computeMaintenanceCalories()` (Mifflin-St
Jeor, assumes a fixed age since the wizard doesn't ask for one) uses
`profile` + the latest bodyweight only to seed a smarter one-time default
for `nutritionGoals.calorieTarget` the first time enough data exists - a
separate visible "maintenance/exercise burned" bar was tried and scrapped
as too confusing, see git history if revisiting this.

`plans` = `[{ id, name, exerciseIds, favorite?, targets? }]`. `targets`
(optional, only stored when a plan has planned sets) =
`{ [exerciseId]: { unit: 'lb' | 'pct', sets: [{ weight, reps, warmup? }] } }`
- keyed by exercise id (a plan can't hold an exercise twice); `weight` is
lb, or % of the exercise's recent best e1RM when `unit` is `'pct'`;
`weight`/`reps` may be null (decide on the day); `warmup: true` only when
on. Plans without `targets` behave as before. Copy deep-copies it.

`programs` = `[{ id, name, startDate, status: 'saved' | 'active' | 'finished' | 'ended',
phases: [{ type, weeks }], pattern: [planId|null x7, Mon first], liftIds,
goals, baseline, final?, done: [{ n, date, sets, prs, skipped? }], pins:
{ [n]: date }, missAck?, perWeek?, finishedAt?, sourceId? }]` - one active at a time.
The builder only saves (`status: 'saved'`: name, phases, pattern, liftIds,
goals, perWeek - no startDate / baseline / done). Start on a saved one
(`programBegin()`) adds a new `'active'` copy with its own id, the chosen
start date, baseline from today's maxes and `sourceId` = the saved one's id;
the saved program stays for next time. Saved ones live in "Your programs"
on the Program home (open in place: weeks strip, week, start date, Start /
Edit / Delete); while one is running, "Your programs" under its overview
shows the same list, and starting another takes a second tap.
Sessions are numbered `n` in order (weeks x the pattern's plan days); the
schedule is computed from `done` + `pins` + today, never stored, so a missed
day slides the rest. `activeSession.program = { id, n }` (optional) ties a
workout to its program; `programSessionTarget()` swaps in week-type weights
for key lifts only. Test weeks write `baseline` (week 1) / `final` (last)
from the best non-warmup e1RM.

`cardioCategory` is a pointer (defaults to `'Cardio'`) to whichever category
name currently gets the cardio log form instead of weight/reps - it's kept in
sync automatically when that specific category is renamed (see
`renameCategory()` in `app.js`), so cardio detection survives a rename instead
of breaking on a hardcoded `'Cardio'` string.

Important behaviors:
- `syncWrite(key, value)` does a full `.set({ value })` - **whole-doc overwrite,
  not a merge**. Any write path must include the entire current array/object
  for that key or it will silently drop the rest of that user's data.
- `ensureSeeded()` runs once per user, gated by a `seeded` doc - new
  accounts start empty (the setup wizard fills in exercises). If the
  `seeded` doc is missing but categories/exercises/logs already exist, it
  only restores the marker and never overwrites data.
- `cloudData` is an in-memory cache kept live via Firestore `onSnapshot`
  listeners; `save*()` functions update the cache optimistically then write
  through to Firestore in the background.
- `db.enablePersistence({ synchronizeTabs: true })` in `firebase-init.js`
  gives offline read/write support (queued writes sync once back online);
  `syncWrite()`'s `.catch()` now also calls `showToast()` so a genuine write
  failure (not just offline) is visible instead of only `console.error`.
- `localStorage` (not Firestore) is used for a couple of device-local,
  non-synced bits of UI state: the rest timer (`koala-mode-rest-timer` - an
  end timestamp, not a tick count, so it recovers correctly after the tab is
  backgrounded/closed and reopened - see `saveRestTimerState()`/
  `loadRestTimerState()`; a timer that already ran out comes back at its
  default, 2:00 unless changed in the picker, not 0:00) and the Review tab's one-time gear-icon hint
  banner (`koala-mode-review-gear-hint-dismissed`).

**Rules of thumb to avoid corrupting real user data:**
1. Adding fields to objects inside stored arrays: fine, but read code must
   tolerate missing fields on old records (`item.newField ?? default`) rather
   than assuming a migration happened.
2. Renaming a `DATA_KEYS` entry or a field name breaks reads for existing
   users until a migration is written - avoid unless necessary.
3. Test structural/destructive-feeling changes against a second, non-owner
   test account rather than the owner's real account.

## Features (as of last update)

Nav tabs, shown as an iOS-style bottom tab bar: Workout Log,
Weight & Nutrition, Tools, Calendar (plus Review, hidden). The Review tab's nav button is currently hidden
(`.hidden` on its `.tab-btn` in `index.html`) because it isn't in use - its
code, data and settings are untouched, so removing that class restores it. The bar is a normal flex child at the
bottom of a full-height flex column (`#app-shell { display:flex;
flex-direction:column; height:100dvh }`, `main { flex:1; overflow-y:auto }`),
**not** `position:fixed` - iOS Safari's fixed positioning jitters/floats
during scroll and toolbar show/hide as a home-screen PWA, so the fix was to
sidestep it structurally rather than patch around it. `env(safe-area-inset-
bottom)` padding on the nav still handles the home indicator; viewport meta
tag has `viewport-fit=cover` for that to resolve correctly. Exercise/category
management and plan management were folded into the Log tab rather than
living on their own tabs.

No tab has a header row at all - no page title, no app name, no koala
(the bottom bar already says where you are; the Santa-cap koala is the app
icon and is on the sign-in screen). Each tab starts straight with its
sub-page tabs. A page title, a koala-only header, koala + name, "Koala
Mode" alone, and a full-width navy header band were all previewed and
dropped. Every tab has `.subtabs` underline tabs (selected label and underline in
the accent, hairline under the row; left-aligned at their own width with a
24px gap - they used to split the row into equal halves) for the tab's
sub-pages: Workout = Log / Plan Workout / Program (`#workout-subtabs`,
`showWorkoutPane()`), Weight & Nutrition = Log / History
(`#body-view-toggle`), Tools = 1RM / Data, Plates and Timer hidden (`#tools-subtabs`). Deeper
levels inside a sub-page (a category's exercises, an exercise's log form,
the plan editor, an active session) use a "<- Back" link plus a plain h2;
for a category's exercises and an exercise's log form the two share one
`.step-nav-row` ("<- Categories  Push", "<- Exercises  Bench Press")
instead of stacking. On the set-log page a thick rule (`.history-divider`)
separates the log form from History. The underline tabs are only
for switching sub-pages; outlined `.bg-option` chips are for in-page
filters and options.

- Exercises are always listed A to Z (`byExerciseName()`, applied at
  render time - the stored array order is unchanged). Categories keep
  their own order.
- Workout tab opens on Log, or on Plan Workout if a planned
  workout is in progress (`resumeSessionIfAny()`). An active session
  survives switching to Log and back; only Exit/Finish ends it.
  There are no gear buttons at the top of the Workout pages anymore.
- Session-based workout logging: start a session, log sets (weight/reps),
  finish/save. Weight field pre-fills from the exercise's most recent logged
  set - "most recent" is by workout date then set number
  (`mostRecentLoggedWeight()`), not by log id, since a backdated entry gets a
  higher id than same-day entries logged earlier. The field also carries
  over (not cleared) after logging a set, since most sets of an exercise use
  the same weight. The set number auto-advances and shows as plain text
  ("Set 3", `#log-set-label`) as the first of a row of matching small outlined chips - Set N, date, "+ Note", "Failed" - with Log Set at the right of the same row (`.log-set-meta-row`); tapping it swaps in a small number input
  (`#log-set-number`) for a manual change. A 1-4 chip row + pencil was
  replaced by this.
- Under the weight/reps fields, a "% of 1RM" chip row (`#log-percent-row`,
  `renderLogPercentRow()`), labeled "% of Max", items "1: 300lb", ".9: 270lb"... as the same outlined pills as the row below, left-aligned, sitting right above the Set/Today/Note/Failed row: 100% / 90% / 80% / 70% / 60% (`ONERM_PERCENTS`, shared with the Tools table) of the
  exercise's recent best estimated 1RM (`recentBestOneRmSet()`, same as the
  Tools 1RM tab), rounded to 5 lb; tap one to fill the weight field and suggest reps with the expected count at that % (`presetRepsForPercent()`, same as the Tools table's ~reps; tapping a Tools table row does the same). The suggested reps show as grey placeholder text, not a typed value (`setLogRepsSuggestion()`, kept in `#log-reps`'s `data-suggested`); logging with the field empty uses it. Tapping the selected % chip again unchecks it, clearing the weight and suggested reps (restoring the earlier values was tried and dropped). Log Set is 36px tall, a touch taller than the 32px chips, and bottom-aligned with them (`align-self: end`) so it only sticks up. Pills read "1 - 300lb", ".9 - 270lb"... (on phones ".9 - 270", no lb; stacking ".9" over "270" on two lines, and a squashed ".9 270", were dropped). Spacing is an even 20px: fields to % of Max, to Attributes, to the History rule. Layout is one 3-column grid (`.log-actions`: row label | pills | Log Set): "% of Max" / "Attributes" labels (`.log-row-label`) in the left column, the % pills are the same size and spacing as the Effort chips, the row just carrying on for two more chips to the right (under the Log Set column; `syncEffortRowWidth()` sets the width, shrinking the chips only as far as needed when five don't fit - on a ~390px phone they come out a few px narrower than the effort chips). Stopping them at the Log Set column squashed them on phones, and Log Set sits on the Attributes row at the same 32px height as the chips. The % of Max and Effort chips are grey round pills (see Style); the Attributes chips are small rounded rectangles (6px radius). Note and Failed toggle: tap again to back out (Note clears its text; turning Failed off closes the note it auto-opened if still empty). Hidden
  for exercises with no weighted sets. (A 25-100% grid drawn on the Est.
  1RM plot itself was tried first and moved here.)
- The Log tab's category and exercise pickers are a one-column plain list
  (`.log-list` / `.log-list-row`: 44px rows straight on the page, hairlines
  between, a chevron at the right, no card), followed by small italic "New" and
  "Edit" text links, no icons (`.log-list-links`; "+ New" / gear "Edit" came first). This replaced a 2-column tile
  grid; a grouped card list, stacked row cards, a list with last-set detail
  and left-aligned tile text were previewed and not picked.
- Exercise pickers elsewhere (plan editor's "Add exercise", a planned
  workout's "+ Add exercise" / Swap) use the same flow and rows as the Log
  tab: a `.log-list` of categories with chevrons, tap one for a
  "<- Categories  Push" nav row and its exercises A to Z with a "+" at the
  right (`renderExercisePickerButtons()`, open category kept per picker in
  `pickerOpenCategory`). The plan editor stays in the category after a
  pick and drops back to the categories once it's empty. This replaced
  collapsible category labels over a 2-column grid of big tile buttons.
  The plan's own exercises in the editor are the same hairline rows with
  small up / down / x icons, and a planned workout's exercise list is
  plain hairline rows too (current one = accent bar + bold), no cards.
- Add Exercise page (Dec 2026): "New" under a category's exercise list
  opens its own iOS-style page (`#log-step-add`, `openAddExercisePage()`):
  a "Cancel | Add to Legs | Done" bar, a rounded grey search bar with a
  magnifying glass, round grey pills (the category's name = its own
  preset groups, All, then every muscle group), and the preset library
  (`exercise-presets.js`) under uppercase group headers as hairline rows
  with a navy + circle at the right. The category's groups come from
  `presetGroupsForCategory()` ("Push" -> Chest / Shoulders / Triceps,
  "Legs (Posterior)" -> Hamstrings & Glutes / Calves, the cardio category
  -> Cardio; an unmatched name opens on All). Tapping + adds the exercise
  right away and turns the circle into a solid check; tapping the check
  takes it back. Typing hides the pills and searches the whole library
  (own groups first, grouped by muscle, the typed word bold), with a
  'Create "..."' row on top for anything not in the library (all-lowercase
  input is title-cased, `tidyExerciseName()`; Return = Create). Done keeps
  the adds; Cancel removes everything added on that visit that has no
  logged sets. Exercises already in the category are left out. This
  replaced a name field with Add / Cancel and preset rows under it, which
  wasn't obviously a search; a search bar on the category page itself and
  a tick-several-then-Add pop-up sheet were mocked and not picked
  (project files, previews/add-exercise). The setup wizard lists the same
  extras, unchecked, behind a "More exercises" row on each category's page
  (`setupExtraPresets()`).
- Exercise/category management lives on the Log tab: the "New" link
  under the category list (exercises: see Add Exercise page above) swaps the links for an inline name field with Add / Cancel
  (`showInlineNewField()`; a `prompt()` pop-up was used before and is
  blocked in the preview iframe). The
  "Edit" link (`#log-edit-categories-btn`) under the categories opens a flat
  category list (closed by its "<- Done" link, `#exercise-manager-gear-btn`) - rename/delete only (pencil/x icons); no exercise listing
  or move-to there anymore. The "Edit" link (`#log-edit-exercises-btn`)
  under a category's own exercise list (e.g. under
  "Legs") opens the panel where individual exercises get renamed, deleted,
  or moved to another category (a "Done" link, `#exercise-list-gear-btn`,
  appears at the right of the nav row while it's open) (pencil / arrow+select / x, all on one row
  per exercise) - `renderExerciseListManagerPanel()` in `app.js`. 
- First-run setup wizard (Dec 2026, `#setup-wizard`, `renderSetupWizard()`):
  shown on its own while a user has zero categories - `.setup-mode` on
  `#tab-log` hides the sub-tabs, Edit panel and Sign Out around it. Three
  steps with dots: (1) "Welcome to Koala Mode", list rows Push / Pull / Legs,
  Muscle groups, Start empty (each with a muted line listing its
  categories); (2) "Back | Your exercises | Next" with one row per category
  and its count; tap one for its exercises as check-circle rows A to Z
  (all on to start) plus a "More exercises" row that lists the rest of the
  preset library for it, unchecked; (3) optional "About you" - sex, height,
  bodyweight - then Done. Sex/height save to `profile` as they change; the
  bodyweight becomes today's weigh-in on Done, so the calorie goal seeds
  from it. Nothing else is written until Done; state is in memory
  (`setupLists` / `setupChecked`), and a re-render only resets it when the
  wizard first appears (`syncSetupWizardVisibility()`). Templates: one Legs
  category (Legs (Anterior) / (Posterior) were dropped), Deadlift only
  under Legs, no Jiu-Jitsu in Cardio. Start empty (`setupSkipped`, per page
  load) leaves the category list showing a one-line hint and a "New
  category" link. Replaced: the wizard living inside the category Edit
  panel (with its "<- Done" and Sign Out), sex/height asked first, white
  template boxes, and one long page of ~60 checkboxes with two "Accept
  Exercise List" buttons. A single long list with circles (option B) was
  mocked and not picked (project files, previews/first-run). A spreadsheet
  import could be a fourth row on step 1 later.
- Set effort: an "Effort" row (`#log-effort-row`, row 2 of the set-log
  actions, between "% of Max" and "Attributes") with Warmup / Working /
  Max chips, laid out as 3 equal rectangles spanning exactly the
  Attributes chips' width (Set N left edge to Failed right edge; a
  ResizeObserver on `.log-attr-chips` sets it, since that row's width
  changes with the date label). Spreading the Attributes chips out to the
  Log Set column instead was tried and reverted. Optional: nothing is
  selected by default and tapping the selected chip again unchecks it.
  Stored as an optional `effort` on the log entry (`'warmup'`, `'working'`
  or `'max'`; absent = not marked, which is every old set - see
  `setEffort()`). Per set like Failed: cleared after each logged set, so a
  forgotten Warmup can't silently drop working sets from PRs. Warmups are
  plotted like any set but excluded from PRs and the recent-best 1RM
  (`countsTowardStats()`). History shows Warmup / Working / Max tags and
  the inline edit has an effort select. Tried and dropped: a single chip
  cycling Mod -> Max -> Warmup in the Attributes row, "Moderate" as the
  middle label, Working as an always-selected default, and effort styling
  on plot dots (paler warmups, outlined max, with a legend line).
- Failed sets: a "Failed" chip next to "+ Note" in the Log Set row stores
  `failed: true` on that log entry (field only present when true, so old
  sets read as not failed). Turning it on opens the note field. Failed sets
  show a "Failed" tag in history but are excluded from PRs
  (`computeExercisePRIds()`) and the trend plot
  (`computeExerciseTrendPoints()`). Reps are required to log a set (0 is
  fine for a failed set).
- Exercise history (`renderLogHistory()` and helpers): list/plot toggle on the History heading's line (plot icon = the owner's sketch: a zigzag trend line ending in a solid arrowhead, not bars)
  plus a time-range chip (`#log-history-range`, plot view only) at the
  end of the same line: one grey pill that cycles All (default) -> 1Y -> 3M
  -> All, navy while a range is on (`chartRanges`, `cycleChartRange()`,
  `filterToChartRange()`; in memory only, kept across exercises). The
  Weight and Nutrition charts each get the same chip at the right of their
  heading (`.chart-head`, `#bodyweight-range` / `#nutrition-range`). A row
  of 1M / 3M / 1Y / All pills (as its own "Range" row, under the chart or
  on the History line) and a labeled "Weight (lb)" / "Plot" layout with a
  segmented control were previewed first (project files,
  previews/time-range).
  Under it ONE "Weights" chip row (`#log-history-common-chips`, sorted light
  to heavy) merging two sources: the weight typed in the log form's
  weight field and the nearest logged weight below and above it
  (`historyWeightOptions()`, preferring weights with 2+ sets, falling back
  to any logged weight), plus up to 3 of the exercise's most-logged
  weights by set count (`historyCommonWeightOptions()`), de-duplicated,
  each with its set count. These used to be two rows ("Similar weights" /
  "Most logged"). Neither chip row has a label anymore (they were
  "Filter" and "Plot"); the metric chips (Plot) sit UNDER the chart.
  Plots have no caption above them - the selected Plot chip says what's
  charted.
  Chips are multi-select (`historyWeightSel` is an array): tap several to
  filter both the set list and the plot to any of those weights, tap again
  to remove one. Chips update live as
  the weight field changes; the selection resets per exercise. In plot view, metric chips pick
  what's charted per day from that day's non-failed sets
  (`computeExerciseTrendPoints(exerciseId, metric, weightFilter)`):
  Est. 1RM (default, Epley via `estimateOneRepMax()`; caption just
  "Estimated 1 rep max"), Heaviest (hidden while exactly one weight is
  selected, since it'd be a flat line; caption "Heaviest set from
  workout"; its dots use the same rep-band colors and legend as All sets,
  on a lighter line), and All sets
  (`buildAllSetsChartHTML()`: a dot per non-failed set, y = weight, dot
  color = rep band (`repBand()`: 1 berry, 2-4 gold `--rep-gold`, 5-10
  navy, 11+ teal `--rep-teal`, with a legend under the chart; it was
  three shades of navy, which read as one color; size-by-reps,
  size+color, tick-mark, a 3-band (1-3 / 4-7 / 8+) and a shape-per-band
  version were previewed and dropped); tap a day for its full set list; every other day gets a
  faint shaded column so each day's dots read as one group - a
  per-day lightest-to-heaviest range bar was previewed and dropped).
  Point labels: Est. 1RM has none; Heaviest gets a tiny rep count
  ("x3", 8px) above each point while there are 20 or fewer points,
  skipping any that would overlap the previous label. Est.
  1RM ignores >10-rep sets on days that have any <=10-rep set, so a 20-rep
  set can't inflate the line and hide a real heavy single. Bodyweight
  exercises (no weight) only get Most reps. Most reps / Volume plots and a
  weight `<select>` dropdown were tried and dropped as not useful; a "last
  3 sessions" box above the log form and a single "Only <weight>"
  checkbox were dropped in favor of the chips.
- History list = one row per weight (Dec 2026, `renderHistorySetList()` /
  `historyWeightRowsHtml()`): each day is a date line ("Thu, Dec 17",
  `formatHistoryDate()`, year added when not this year; a "4 sets ·
  e1RM 253" summary at the right was dropped as not needed), then its sets in set order grouped by weight in
  light grey normal-weight text ("205 × 5, 5"; warmups / failed sets are
  their own rows with their tag, PR trophy after the rep, notes in small
  text). Hairlines between days only. Tapping a date opens that day
  (`historyOpenDate`, one at a time, reset per exercise) as the old one-
  set-per-row list with pencils; its right side reads "Done" to close.
  Previewed: one wrapped line per day (project files, previews/ui-research).
- Logged sets can be edited inline from an opened history day (pencil icon, the
  only icon on a row - there's no separate delete x anymore):
  `saveHistoryEdit()`. The edit form mirrors the log form: Weight / Reps
  as two equal fields, a chip row Warmup / Working / Max / Failed (effort
  is one-at-a-time with tap-again-to-uncheck, Failed on/off), the note,
  then "Delete set" (red text, left) and Cancel / Save (right).
- Tapping a chart point opens its detail as a panel UNDER the chart
  (`.trend-tooltip`, no longer a dark bubble over the data) and draws a
  dashed guide line at that day (`wireTrendChart()`); tap again or tap the
  chart background to close. The tap also writes rep counts ("x3") over
  that day's marks in the chart itself (`.tap-rep-label`, removed on
  close): every All sets dot (sets at the same weight share one label,
  "x3, 3, 3"), and the Heaviest point (the set behind it) when it isn't
  already labeled - any mark with `data-rep-date` / `data-rep-label` gets
  one. Not on Est. 1RM (one estimate per day, not a set; tried and
  dropped). On exercise charts the panel is the date
  (plus the point's summary, e.g. "255 x 3") and a mini plot of that day's
  sets (`buildDaySetsMiniPlot()`: x = set order, y = weight, rep-band
  colors, "x5" above each dot; a plain scatter, no connecting line). The mini plot always shows the whole day,
  every weight; sets outside the current weight filter are faded. All sets
  day columns are one fixed width centered on each day.
- `buildTrendChartHTML()` spaces points by real calendar date, not by
  index, for every chart (exercise, bodyweight, nutrition). The y axis is
  on round steps (`niceChartScale()`: 230 / 240 / 250, not 234 / 244 /
  253) and the x axis shows month names at month starts over 50+ days,
  otherwise "Dec 6" dates. `opts.trendDays` draws the points as small pale
  dots with a navy trailing-average line over them (`addTrendValues()`),
  on every line chart: the exercise charts (Est. 1RM, Heaviest - its dots
  keep their rep-band colors - Most reps; on those two the dots stay
  full-strength and the trend line is light grey behind them, `quietTrend`) and the Tools 1RM trend use 21
  days (lifts are ~weekly, so 7 would just retrace the dots); Weight and
  Calories use 7. All sets is a scatter and has none. Est. 1RM / Heaviest / reps charts (and the
  Tools 1RM trend) get a "▲ 19 lb since Oct 12" line above them
  (`chartChangeHtml()`, trend value when there is one); a big "253 lb"
  headline there was previewed and dropped. The Weight chart keeps a
  headline: "TREND WEIGHT 180.1 lb" + "▼ 0.5 lb this week · 3.6 lb since
  Oct 12" (`bodyweightHeadlineHtml()`). Mockups: previews/ui-research.
- Tools tab (`#tab-tools`, toolbox icon, `initToolsTab()`), four sub-tools
  (1RM, Plates - hidden -, the rest timer described below, and Export),
  switched by the shared underline tabs (`#tools-subtabs`), styled
  deliberately unlike the outlined option chips inside each tool:
  - **1RM**: Bench/Squat/Deadlift/Other chips. Each lift lists the user's
    exercises whose name matches (`ONERM_LIFTS` regexes; Other = all
    non-cardio exercises) plus "Enter manually", and prefills weight/reps
    from that exercise's best estimated-1RM set in its last 30 days of
    logging, preferring sets of 10 reps or fewer (`recentBestOneRmSet()`).
    Shows the Epley estimate, a percent chart (100-60% in 10% steps - nothing under 60%, that's warm-up weight - rounded to 5 lb,
    with approximate reps), and the exercise's e1RM trend chart (tapping a point opens the same day panel + mini plot of every set that day as the Workout history charts). Tapping a
    percent row jumps to that exercise's set log on the Workout tab with
    the weight filled in (it used to load the plate loader; with "Enter
    manually" selected there's no exercise, so it still loads Plates). No caption text
    (Epley note, "Percent chart" heading, tap hint) - removed as obvious.
  - **Plates** (hidden for now: `.hidden` on its `#tools-subtabs` button,
    code untouched - remove the class to bring it back; while hidden, a
    1RM percent-row tap with "Enter manually" does nothing instead of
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
  "Export all data" row that saves a single CSV of everything
  (`buildExportCsv()`): workout sets, cardio, bodyweight and nutrition, one
  row each with a Type column (Set / Cardio / Bodyweight / Nutrition),
  sorted by date; columns that don't apply to a row are blank. On touch
  devices it uses the share sheet (`saveFile()`), since a download link in
  a home-screen PWA only opens a preview. Separate per-type CSVs, a JSON
  backup and an import (backup restore + Strong / Hevy CSVs) were built
  first and pulled back to this one file (PR 15's first commit).
- **Account** (Dec 2026, bottom of Tools > Data, `renderAccountSection()`):
  "Signed in as ...", Privacy policy / Help and support rows (open
  privacy.html / support.html), Sign Out, and a red "Delete account" row
  that opens an inline panel (counts of what goes, a password box for
  email accounts or a Google / Apple popup to re-confirm, Cancel / Delete
  account). `deleteAccount()` re-authenticates first, then deletes every
  doc under `users/{uid}/appData` (not just DATA_KEYS), then the Firebase
  user, then clears `koala-mode*` localStorage, and lands on the sign-in
  page with a navy "deleted" note. Required by App Review 5.1.1(v).
  Tested end to end on throwaway accounts, never the owner's.
- **Sign in with Apple** (Dec 2026): a black pill under the Google button
  (`#apple-signin-btn`, `OAuthProvider('apple.com')` popup), hidden while
  `APPLE_SIGN_IN_ENABLED` in app.js is false. Turning it on needs the
  Apple Developer account, a Services ID + key, and the Apple provider
  enabled in the Firebase console. Required next to Google sign-in by App
  Review 4.8. In the native app it'll need a native sign-in plugin like
  Google does.
- **Import from a spreadsheet** (Dec 2026, `spreadsheet-import.js`, a row
  under Export on the Data page): for anyone backfilling their history.
  Excel .xlsx (read with a small built-in zip/XML reader using
  `DecompressionStream`, no library; date-formatted cells come out
  YYYY-MM-DD) or CSV (comma / semicolon / tab). Google Sheets users download
  as .xlsx or .csv first. Three screens in `#import-flow`, each a "<- Back"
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
  cardio rows, a sheet per exercise, dates as columns, a Google picker.
- Calendar tab (`#tab-calendar`, far right of the nav, `renderCalendar()`):
  underline sub-tabs Month / 3 Months / Year (`#cal-view-tabs`, `calView`),
  a range label ("December", "Oct - Dec", "2026") with prev/next chevrons
  (or swipe) that move by the view's span (`CAL_VIEW_SPAN`).
  - **Month**: Sunday-first grid. Every day with anything logged is filled
    solid navy (`.cal-worked`) - just worked out or not. Shading by set
    count in 4 levels with a legend was tried first and dropped, since set
    counts aren't comparable across workout types. Past rest days are
    plain white squares, future days have no fill, today's number is bold
    + underlined, the tapped day gets a berry outline. Tapping a day opens
    a panel under the grid (same look as the chart day panels): each
    exercise that day with its sets on one line, same-weight sets grouped
    ("185 x 10, 10 - 205 x 6") (`calSetsLine()`); tapping an exercise name
    opens its set log. A mini plot per exercise was tried and made the
    panel too long.
  - **3 Months / Year**: small dot-grid months, 3 across (`calMiniMonthHtml()`),
    each with its workout count; the current month's name is berry. Tap
    one to open it in Month view. Year adds a "Workouts per month" bar
    chart (`calPerMonthChartHtml()`), bars also open their month.
  - Every view ends with a summary of its range (`calSummaryHtml()`):
    workouts, average per week (counted from the first-ever workout if
    that's later than the range start, so a part year isn't diluted), and
    days per category. A longest-streak stat was tried and removed.
  Nothing is stored - computed from `logs` on each render.
- Personal records: `computeExercisePRIds()` flags a logged set as a PR if
  it beats the heaviest weight ever logged for that exercise, or matches a
  previously-used weight with more reps than ever logged at that exact
  weight - evaluated in (date, set) order against only earlier sets, so
  history reflects what was actually a PR at the time. Shows as a trophy
  badge (`ICON_TROPHY`) next to that set in history, plus a one-time toast
  and a radiating-lines CSS burst around the Log Set button
  (`triggerPRBurst()`, `#pr-burst`) at the moment it's logged.
- Plans: saved/planned workouts, managed from the Plan Workout
  sub-page - a row of toggleable category filter chips that live-filter
  the list (OR match: a plan shows if any of its exercises are in a
  selected category) with "+ New Plan" as a ghost chip at the end of the
  same row, Favorites first (`.plan-toolbar`; the chips are round grey
  pills, see Style; New Plan led the row for a while and was moved back to
  the end at Joseph's request). The
  filter chips only show once there are 2+ plans (`syncPlanFilterVisibility()`,
  which also clears any filter left on); with none, the list says to build
  one or use "Save as plan" under Today's workout. And Start (solid) / Edit / Copy / Delete per
  plan. A star before each plan name toggles an optional `favorite: true`
  on the plan (only stored when on; `isFavoritePlan()`), favorites sort
  first, and a "Favorites" chip leads the filter row (ANDed with the
  category chips). The plan editor spreads the existing plan on save so
  `favorite` survives an edit. Start / Edit / Copy / Delete per
  plan. One flat list, no group headers: each plan's category label (e.g.
  "Push + Legs" for a plan mixing those) sits in small muted text right
  after its name, and the list is sorted by that label then name - see
  `planCategoryLabel()` in `app.js`. Nothing is stored
  for this; it's computed live so it can't go stale. Picking "New"/"Edit"
  opens the full plan editor as its own screen. Opening the plan picker
  closes any open Log step (category grid, exercise list, or set
  log form) - the two are never shown at once; backing out of the picker
  returns to the Log category grid.
  - **Expanding rows** (`planCardHtml()`, `planListOpenId`): the list is
    plain rows (star, name, category label, chevron). Tapping one opens it
    in place - each exercise with its planned sets ("2w + 3 x 5 @ 225",
    `planTargetSummary()`), then Start / Edit / Copy / Delete. One open at
    a time. Previewed against a tap-through plan page and an "Up next"
    suggestion on top.
  - **Planned sets** (optional `targets` on a plan, see Data storage):
    the editor lists exercises as rows with their summary; tapping one
    opens a set table (Set | lb | Reps | hint | x), each set its own
    `.plan-set-row`. The set label is a number, or a "W" tag for a warmup -
    tap it to switch. A "% Max" chip next to the exercise name (only when
    the exercise has a recent-best 1RM) shows the set log's % of Max chips
    (".8 - 240") under the sets (`planEditorPctOn`, not stored): tap a set
    (it highlights, `planEditorPickIdx`), tap a chip, and it fills that
    set's weight (rounded to 5 lb) and estimated reps
    (`presetRepsForPercent()`; a warmup gets 8) and moves to the next set,
    so ".6, .8, .8, .8" plans 1 warmup + 3 working sets. While on, a grey
    "80%" hint shows what each weight works out to. Sets are still stored
    in lb - the chips only help pick a weight. An lb / % of Max unit switch
    came first and was dropped; old plans saved in % open in lb when
    there's a 1RM to convert through (`setEditorTargetUnit()`), otherwise
    stay in % (the `'pct'` unit is still read everywhere). Preset chips
    ("60 / 70 / 100" filling a whole exercise), a typed % box, one chip row
    per set and a mini set-log form were mocked (project files,
    previews/plan-pct) and not picked.
    "+ Set" copies the last set, "Add warmup" inserts one warmup set at
    60% of the first working weight x 8 (a 3-set 50/70/85% ramp came
    first and was too many). A new exercise starts with 1 blank warmup +
    3 blank working sets, and typing in a working set fills later working
    sets that still match its old value, so straight sets are typed once.
    Blank weight/reps = decide on the day. Move up/down and Remove live
    in the opened exercise. Grouped warmup/working blocks and tappable set
    tiles with a bottom panel were previewed and not picked.
  - **Editor header** (`.plan-editor-header`): one row - back arrow, the
    plan name typed straight into a big 22px bold title line (no box, an
    underline; grey "Plan name" placeholder, `.plan-name-title`), and a
    solid Save at the right. Under it small uppercase "Exercises" / "Add
    exercise" labels (`.plan-editor-section`). Replaced "<- Plans", a
    labeled "Plan name" box and a Save Plan button under the exercises.
    Set fields are 32px tall with "-" placeholders and "lb / % Max" chips.
    A missing name or no exercises shows a toast instead of an alert.
    Previewed against a "<- Plans | Save" row with the title under it,
    and that plus one-line set rows.
  - **During the workout**: each exercise row shows its plan summary and
    one dot per planned set (small = warmup, filled = logged; sets done =
    that exercise's logs on the workout date, same count as Set N). The
    log form fills the planned set matching Set N
    (`applyPlannedSetToLogForm()`): weight (% resolved to lb, rounded to
    5), reps as the grey suggestion, Warmup marked for warmup sets. With
    planned sets the exercise checks itself off only once all are logged;
    without, any logged set still does. Once the last planned set is
    logged, the set form gives way to "Next up" (`#session-next-up`,
    `renderSessionNextUp()`): "<Exercise> done", a big "Next: <name> ->"
    button (first unchecked exercise after this one, wrapping) that also
    checks the finished one off, and a "Log another set" link that brings
    the form back. When everything is checked the button is "Finish
    Workout". Only for exercises with planned sets. Any time during a
    planned workout, ticking the current exercise's checkbox does the same
    move-on (`moveOnFromSessionExercise()`), however many sets were logged
    (or planned). A "Done with X - next: Y" link under the form and then a
    "Done" chip by the exercise name came first and were dropped for just
    the checkbox. Targets are read live
    from the plan, not copied into `activeSession`.
- Log Set "pop" (`popLogSetButton()`): on each logged set the button
  bounces and reads "Logged" with a check for ~0.9s (width pinned, no
  motion under reduced motion), so you can tell it saved with the keypad
  covering History. A confirm line + Undo under the form was mocked and
  not picked (project files, previews/ux-research).
- Workout summary: tapping Finish Workout on a planned workout shows a
  summary in place of the session (`finishSession()` /
  `renderWorkoutSummary()`, `#log-session-summary`): plan name and date,
  then time, sets and PR count (an "lb lifted" volume stat was tried and dropped),
  a trophy row per exercise that hit a PR, and each exercise's sets in the
  calendar day panel's format (`calExerciseLinesHtml()`, shared). "Done"
  goes back to the plan list. `activeSession` now carries optional
  `startedAt` (ms) and `logIds` (sets logged during it, via
  `noteSessionLog()`), and `completedAt` (ms per exercise, parallel to
  `completed`, null when not done; set by `setSessionDone()`). The
  session shows "Started 5:42 PM · 29 min" under the plan name
  (`renderSessionStartedLine()`, minutes up to the latest check-off, not
  a live clock) and each checked-off exercise its own minutes - from the
  previous check-off or the start (`sessionExerciseMinutes()`) - at the
  right of its row as plain grey "11 min" straight away (a navy pill
  "✓ 11 min · 29 total" flashing first was dropped; a sticky always-on
  header clock was previewed and not wanted); a session started before those existed falls back to
  that day's sets of the plan's exercises and shows no time. A duration
  over 5 hours (session left open) is hidden. Nothing is stored for the
  summary itself. Exit still ends a session with no summary.
  Workouts logged straight from the Log tab (no plan) get the same summary
  from a "Today's workout" row under the category list
  (`todaysWorkoutRowHtml()` / `openDirectWorkoutSummary()`; today's sets
  not in the active session, `directWorkoutLogs()`), titled by its
  categories ("Push + Legs"), no time, plus a "Save as plan" link (inline
  name field prefilled with that label, `saveWorkoutAsPlan()`) that saves
  the exercises in the order they were done. Once a plan with exactly
  those exercises in that order exists, the link is replaced by "Saved as
  plan ..." (checked live, nothing stored). There's no finished state, so
  the row stays all day and always shows the latest sets.
- Share image (Dec 2026): an outlined "Share image" button above Done on
  the workout summary (`shareWorkoutImage()` / `buildShareImageBlob()`)
  draws a 1080x1920 navy story image on a canvas - koala, "Workout
  complete", plan name, date, big time / sets / PRs, a white PR box (max 4
  rows, then "+ N more") and one row per exercise ("5 sets - top 205 lb",
  cardio "30 min - 2 mi"; long workouts get a smaller koala and tighter
  rows, then "+ N more exercises") - and shares only the file through the
  share sheet (a title/text can hide iOS "Save Image"); download where
  sharing files isn't supported. Lights, snow and the Santa cap are drawn
  only while `.xmas-deco` is in the page, so the seasonal header controls
  them. Option B of 3 mockups (project files, previews/share-image);
  a white card and a set-dots card weren't picked. Nothing is stored.
- Corner rest timer (Dec 2026, `#corner-timer`, `renderCornerTimer()` /
  `initCornerTimer()`): tiny 22px grey chips at the right end of the
  active tab's sub-tab row (one element, moved by `moveCornerTimer()` in
  `switchTab()`), so the timer is on every tab. Idle: clock + default rest
  ("2:00") and a play chip. Tap the time for - / + chips (15s; while idle
  they change the default itself, so it sticks; while running/paused they
  nudge the countdown; they fold away after 5 quiet seconds; while open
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
- Weight & Nutrition tab (nav icon is a flame): a `#body-view-toggle`
  Log/History segmented toggle (reusing the `.view-toggle`/`.bg-option`
  chip pattern) splits it into two views instead of one long scroll -
  History was previously always visible below the forms.
  - **Log**: a one-line Bodyweight row (`.bodyweight-log-card`, no
    longer an actual card), then a "Today" strip (`renderNutritionToday()`)
    - Calories, Protein, Fat, Carbs as full-width rows (Dec 2026; were
    side by side under Calories) against `nutritionGoals`, each bar with
    a dark tick at the goal, filling toward it; past the goal it fills
    to the tick and the extra runs on in a paler navy. The right side
    reads "44g left · 196 / 240g" or "12g over · 182 / 170g"
    (`nutritionGoalBarHtml()`), then the nutrition form - tap directly on a bar's row to edit
    that target inline (no gear icon/panel for this one). Nutrition
    entries carry an optional `meal` field (Whole Day/Breakfast/Lunch/
    Dinner/Snack chips, default Whole Day = `null`) so more than one entry
    per day is a normal, labeled thing rather than ambiguous duplicate
    rows.
  - **History**: chart-only, no list (`renderBodyweightChart()` /
    `renderNutritionChart()`, the latter plots calories/day summed across
    that day's meals) - reuses the same trend-chart code as per-exercise
    history (`buildTrendChartHTML()`/`wireTrendChart()`). Tapping a
    Weight chart point just writes its weight over the dot and draws the
    dashed guide line - no panel under the chart (`wireTrendChart`'s
    `noPanel` option; the date + weight + delete-x panel was dropped as
    unneeded). A small x beside that weight label deletes the weigh-in
    (`deleteBodyweightOnDate()`, wired through `wireTrendChart`'s
    `onDelete` option) with an Undo in the toast, no confirm. The
    Nutrition chart still opens a panel listing that date's entries with a
    delete button each (`tooltipHtml`/`onTooltipClick` options).
  - Same `.log-submit-row` date-next-to-button pattern as before is used
    for the exercise set-log form and the Review tab's "Save Review" row
    too. Weight/Nutrition boxes and their submit buttons intentionally
    share one plain color scheme now (no tinted background, no
    button-color distinction between the two forms).
- Review tab (labeled "Review" in the nav, `#tab-review` internally):
  customizable questions (activity, workout quality, water intake by
  default) - see `DEFAULT_REVIEW_QUESTIONS` in `app.js`. Grid is the only
  history view (List was removed - the grid's `<table class="habit-grid">`
  gained a trailing delete-icon column per row to keep that capability).
  Each question's answer chips render in a shared CSS grid
  (`renderReviewFormFields()`) with per-question `grid-column` offsets so
  every question's rightmost (best) option lines up in the same column,
  regardless of how many options that question has - a good day is
  tapping straight down the rightmost column. A dismissible one-time hint
  (`#review-gear-hint`, `initReviewGearHint()`) points at the settings gear
  icon until dismissed or used once.
- Offline support via service worker (network-first)
- Dialogs (Dec 2026): no browser `alert()` / `confirm()` / `prompt()`
  anywhere. `openDialog()` draws the iPhone versions: `showAlert()` (centered,
  OK), `askName()` (centered with a name field, Cancel / Save) and
  `confirmSheet()` (bottom action sheet, red action + Cancel; tapping outside
  cancels). They're async, so re-read stored data after the `await`. Deletes
  that can be put back (a set, cardio / nutrition entry, plan, empty category,
  exercise with no sets, review) skip the question and show an Undo toast
  (`deleteWithUndo()` / `showUndoToast()`); an exercise with logged sets
  still asks. A missing field shakes and gets a toast (`flagField()`).
- Opening screen (Dec 2026, `#boot-screen`, `setBootScreen()`): navy with the
  koala, up until sign-in is known and the data has loaded, so the sign-in
  page and empty lists don't flash. If loading fails it stays up with "Try
  again" - an empty-looking app could be saved over real data.
- Sign-in screen: koala + "Koala Mode", Email / Password boxes with grey
  placeholder text (no labels; `aria-label`s), then two pill-shaped
  (999px radius) buttons stacked - Sign In and an outlined "Sign in with
  Google" with the official 4-color Google "G" (inline SVG) - no "or"
  between them, and a lone "Sign up" link at the bottom
  (`#auth-toggle-mode-btn`). That link turns it into the sign-up page:
  "Create Account", the same Google button relabeled "Sign up with Google"
  (one popup call; Google creates the account on first use) and a "Back
  to sign in" link. Tried and dropped: "Need an account? Sign up" above
  "or", and a "New to Koala Mode?" section with side-by-side "Sign up with
  email" / "Sign up with Google" buttons.
  Errors are plain English (`friendlyAuthError()` maps Firebase's
  `auth/...` codes; a Google popup the user closed shows nothing), a
  "Forgot password?" link under the password (sign-in only) sends
  Firebase's reset email to the typed address and answers in a navy note
  (`showAuthMessage(text, true)`), and on sign-up the password placeholder
  reads "Password (6+ characters)".
- No persistent top header bar (removed to save vertical space on phones).
  "Sign Out" instead lives inside each of the three gear panels (Log
  Directly, a category's exercise list, Review settings) as a
  `.sign-out-link` at the bottom, below a divider - two are static HTML,
  the third is re-added on every render of
  `renderExerciseListManagerPanel()` since that panel's innerHTML is fully
  replaced each time.
- Date picker buttons: `initDatePickerButtons()` wraps each button + its `<input type="date">` in a `.date-picker-wrap` and lays the input invisibly over the button (`.date-overlay-input`, opacity 0.011, 16px font), so a tap lands on the real input and opens the native picker. Calling `showPicker()` on a hidden input from the button's click did nothing on iPhones (iOS Safari) and was replaced. The input's click still calls `showPicker()` for desktop Chrome; where that's blocked (the preview's cross-origin iframe) the field shows in place until a date is picked (`.date-fallback-input`).
- Every date picker button shows the selected date next to its calendar
  icon ("Today", "Yesterday", "Dec 9"), accent-colored when it isn't today
  (`syncDateLabel()`; set dates in code via `setDateValue()` so the label
  stays in sync). `handleDayRollover()` runs when the app returns to the
  foreground and moves any date still on the old "today" to the new day,
  since iOS keeps the PWA alive overnight.
- Date fields no longer show a "Date" label anywhere (the date picker
  itself makes that obvious) - just the bare `<input type="date">`, usually
  paired with that form's submit button via `.log-submit-row`.

## Style

- Winter theme (Dec 2026): snow-white cool-grey base (`--bg #f3f6f8`),
  navy accent (`--accent #1e3a64`, also the theme color and icon
  background; an evergreen version was previewed first and swapped for navy) and cranberry (`--berry #c8364b`) used sparingly - the
  koala's Santa cap, PR trophies and half the PR-burst lines. Was purple
  (`#6c5ce7` / `#4e3ec9` / `#f1efff`) before; the `:root` block in
  `style.css` notes how to go back. Charts and plates read `var(--accent)`
  etc. instead of hardcoded hex, so the palette lives in one place. The
  koala mascot is an inline SVG (`.koala-mark`) on the sign-in screen and, small (`.koala-in-btn`), inside the Log Set button (`.log-set-btn`; it sat at the right of the set-log nav row briefly first) (the sign-in screen also gets a gentle CSS snowfall,
  `.auth-snow`, off under reduced motion); `scripts/generate_icon.py`
  draws the same cap on the app icon. Christmas lights along the top of the
  bottom tab bar were tried and removed. A Christmas header now runs
  across the top of every tab instead (`.xmas-deco` as the first child of
  `main`): a repeating string of small red / gold / blue / green bulbs
  (an SVG data-URI tile, `.xmas-lights`) and a dozen faint snowflakes
  drifting down behind the sub-tabs (`.xmas-snow`, still under reduced
  motion). No koala in it - koala-only, koala + snow, koala + trees and
  koala + lights headers were previewed. Remove the div + its CSS block
  after the season. "Over
  target" states (e.g. a macro bar past its goal) use `--accent-dark`
  (`#11233f`, a darker shade of the same navy), never red - tried red
  first and it read as an alarming error state rather than "you went a bit
  over," which isn't actually bad. Same reasoning killed an earlier
  red/orange/green multi-segment calorie bar entirely: matching real
  nutrition apps (MyFitnessPal, Cronometer), calories now render as one
  plain bar like every other target, not a special-cased mini dashboard -
  numbers over colors when something needs to convey more than "how full."
- Few layers: forms, the 1RM tool, the Today strip and the plan list sit
  straight on the page (no card around them); sections are split by
  spacing or a hairline, and plan groups are a plain muted label, not a
  tinted bar. `.primary-btn` is solid accent so each screen's main
  action (Log Set, Log, Log Nutrition, Start) is the one strong thing;
  plan rows have one Start button with Edit/Copy as quiet text.
- Icons are inline SVGs, not emoji. Most are monochrome line icons
  (`stroke="currentColor"`, no fill). The owner sketched replacements
  (Dec 2026) and these follow the sketches in a hand-drawn style: the
  Workout (red dumbbell), Weight & Nutrition (red flame, navy shadow),
  Tools (the sketch itself, `icon-toolbox.png`) and Calendar (red with
  white day squares) tab icons are full-color - black outline, red fill -
  and stay in color on inactive tabs (the bold label marks the active one - drawn with
  `-webkit-text-stroke`, not font-weight, and every label is
  `white-space: nowrap` at `min(11px, 2.65vw)`, so "Weight & Nutrition"
  never wraps and the bar never changes height). The plot toggle (arrowhead zigzag), `ICON_PENCIL` (a real pencil
  with a squiggle) and `ICON_GEAR` (blocky hand-drawn teeth; also
  `SESSION_GEAR_ICON` and the Review gear) are the sketches in
  `currentColor`. A full catalog with the old stock icons and the mockups
  is in the project files under previews/icons. A koala-with-garland
  Christmas header was mocked from a sketch too and not picked. Shared row-action icons
  (`ICON_PENCIL` = rename, `ICON_X` = delete, `ICON_TROPHY` = personal
  record) are defined once near `escapeHtml()` in `app.js` and reused
  everywhere; delete buttons use `.icon-btn.danger-btn` (transparent, soft
  red) instead of the old solid `.danger-btn` "Delete" text button. Moving
  an exercise to another category uses a plain `<select>`, not an icon.
- Round grey pills (Dec 2026): the Plan Workout filters, the meal
  picker, the 1RM lift chips and the timer presets are 34px pills with a
  grey fill (`--chip-grey`), no outline, and solid navy with white text
  when selected (one CSS block at the end of `style.css`). Every other
  chip keeps the outlined 6px-radius look with a tinted selected state.
  On the set log, % of Max, Effort, the History list/plot toggle, Filter
  and Plot are the same grey pills, while Attributes (Set N / date / Note
  / Failed) stay square. The edit-set form's Warmup / Working / Max, the
  plan editor's lb / % of Max and the setup wizard's Female / Male are grey
  pills too (edit-set Failed stays square). The list/plot toggle sits on the History line
  (`.history-head`); moving the Filter weights up there too, as a
  sideways-scrolling row, was previewed and not picked. Previewed and not picked: tinted /
  soft-blue / outline-only pills, lighter and blue-grey fills, a
  checkmark on selected, a raised selected chip and a hairline-edged grey
  pill (project files, previews/round-chips).
- Placeholders never look like real numbers: the set log shows "lb" /
  "reps" (the reps field still shows a grey suggested count when there is
  one), the nutrition form and the setup wizard's fields show "-". A
  first-time set log hides the list/plot toggle and says "Your sets show up
  here. After a few, the chart and % of Max fill in."
- No number input in the app shows the browser's up/down spinner arrows
  (global `input[type="number"]` rule at the end of `style.css`; older
  per-class copies of it are redundant) - typing the exact
  value beats nudging it by 1 with tiny arrows, especially on mobile.
- No em dashes in any generated text (UI copy, code strings, docs) - use a
  regular hyphen.
- No build tooling - edit `app.js`/`style.css`/`index.html` directly and
  reload
