# Shipped history (PRs 11-47, Dec 20-21, 2026)

What was built when, and which options were picked. Only needed when asking
"when or why did we do that". Programs is in `programs.md`.

- Timer: progress ring, +/-15s, presets, beep when done (always on; no
  auto-start after sets, by choice)
- Sign-in page: grey placeholders in boxes, pill buttons, Google "G" icon,
  single "Sign up" link at the bottom; sign-up page offers "Sign up with Google"
- Charts: rep colors 1 red / 2-4 gold / 5-10 navy / 11+ teal; tapping a day
  shows "x3" rep labels on All sets and Heaviest (not on Est. 1RM)
- Workout summary on Finish (time, sets, PRs); unplanned workouts get a
  "Today's workout" summary with Save as plan
- ~200 preset exercises; "New" under a category opens an iOS-style Add
  Exercise page (search bar, group pills, + per row, Create for your own).
  Picked option A of 3 mockups on Dec 21 (previews/add-exercise)
- Plan Workout: list-view exercise picker, expanding plan rows, per-set
  targets (set-by-set table, W tag for warmups, lb or % of Max), single
  "Add warmup" set at ~60% x 8; editor header = back arrow / big plan name / Save
- Plan editor % Max chip (Dec 21): shows the set log's % of Max chips under
  the sets; tap a set, tap a chip, it fills weight + estimated reps and moves
  on. Replaced the lb / % of Max switch. New exercises start 1 warmup + 3
  working. Presets ("60 / 70 / 100") were mocked and dropped for this
- Export: one combined CSV with a Type column
- Joseph's own hand-drawn icons for the tab bar, graph toggle, pencil and gear (PR 18)
- Chips: grey round pills, solid navy when selected (style "4A")
- Weight chart: tapping a day labels the dot with its weight, no panel
  plus a small x beside it to delete that weigh-in (with Undo)
- Plan Workout chip row: Favorites first, "+ New Plan" at the end (Dec 21;
  it briefly led the row)
- Share image on the workout summary (Dec 21): navy 9:16 story image
  (koala, stats, PR box, exercise rows) via the iPhone share sheet (Save
  Image / Messages / Instagram). Picked option B of 3 (previews/share-image).
  Christmas touches follow the seasonal header. Native app would add direct
  Instagram-story posting
- Chart time range: one chip that cycles All / 1Y / 3M, on the History line
  (plot view) and next to the Weight / Nutrition headings; set-log Filter and
  Plot labels dropped, Plot chips moved under the chart

- First-time experience (Dec 21): setup wizard rebuilt as 3 steps (pick a
  split from list rows incl. Start empty / category rows with counts, tap one
  to check exercises on or off ("option A") / optional About you incl.
  bodyweight); one Legs category in templates, no Jiu-Jitsu; plain-English
  sign-in errors, Forgot password?, "6+ characters" on sign-up; Plan Workout
  filters hidden until 2+ plans; placeholders that looked like real numbers
  replaced; "Weight & Nutrition" tab label no longer wraps. Mockups in
  project files, previews/first-run

- UI research round (Dec 21, project files previews/ui-research and the
  "Koala Mode UI improvements" doc): built the picks - history as one row
  per weight per day (tap a day to edit), "▲ X lb since date" over the
  exercise charts with round-number axes, trend lines on Weight (7-day,
  with a trend-weight headline) and Est. 1RM (21-day), per-exercise
  times on check-off in a planned workout (grey text, no flash), macro bars with a
  goal tick and "left / over", and the squashed Effort chips fix.
  Dark mode: decided to wait until closer to the App Store launch.
  Workout home "Last 7 days / Up next": mocked, no decision yet
- Workout logging UX (Dec 21, research doc "Koala Mode: logging UX research",
  https://claude.ai/artifact/NQ3uqUzDWsmpcc7PcmCeYq, mockups in
  previews/ux-research): built the Log Set "pop" and planned-workout "Next up".
  Liked, not built yet: exercise chips across the top of a planned workout
  instead of the big list (previews/ux-research/6-session-chips.png). Ticking
  the current exercise's checkbox moves on early (a "Done" chip was
  dropped), so a workout can be finished without every planned set
- Corner rest timer (Dec 21): tiny "2:00" + play chips at the right of every
  tab's sub-tab row; tap the time for -/+15s, navy countdown while running,
  berry flash + beeps at 0:00, long-press for the picker. Tap-to-start only
  (no auto-start after Log Set). Tools > Timer hidden. Mockup in project
  files, previews/timer-corner. Opened, it lies over the end of the tab row
  when the Workout tab's three labels leave no room. Later: rest per exercise in plans, iOS Lock
  Screen / Dynamic Island timer in the native app
- Less "vibe-coded" (Dec 21, PR 47): checked the app against designers' tips.
  Built: koala opening screen instead of a sign-in flash, iPhone-style alerts /
  action sheets / Undo toasts instead of browser pop-ups, one font on every
  button. Screens in project files, previews/iphone-prompts
- Planned workout take 2 (Dec 21, refinement round, previews/refine): one
  header line (back, plan name, minutes, Finish any time), exercises as round
  pills that wrap (tap the next one to move on; the one you leave is checked
  off if it has sets), and the current exercise's name / gear above the set log. Option A of 2. The same round also mocked a Progress tab, one Plans
  page (Plan Workout + Program), a quieter set log and first-time tips
  (doc "Koala Mode: refinement round and self-audit",
  https://claude.ai/artifact/QA7tgETP9tZVUz3srA3wUC); no decision on those yet
- Deleting logged sets made easy to find again (Dec 22): a tiny grey pencil on every
  history day, a red x on each set, "Delete all N sets" for the day, all
  with Undo. Screens in project files, previews/history-delete
- Bug hunt (Dec 22): every screen checked with demo data at 390 and 320px wide,
  about 25 fixes, no layout changes. Lasting rules are in each topic file
- One set of corners (Dec 22): action buttons are all 10px rounded rectangles,
  chips stay pills, panels 14px. Option B of 3, previews/button-shapes
- New Calendar month view (Dec 22): shorter grid, category pills, the month's
  workouts as a list, "Log a workout" for a past day, a Today link and a
  one-line program row. Picked from 6 options after 3 audits; previews/calendar
- RPE 1-5 on the set log (Dec 22) replaced Warmup / Working / Max; old sets
  keep their old tag. Just the numbers; an explaining line under them, words inside the
  pills and words at the ends were mocked and not picked, previews/rpe. The
  first-time tour says what RPE stands for
- Second bug hunt (Dec 22, 2026), tested on a local copy of Firebase: two
  devices no longer overwrite each other's sets, the app opens offline for
  new accounts and right after an update, quotes in names and notes, decimals
  the forms refused, Calendar days logging to today, slow weight / nutrition
  charts, clock-change date errors
- Automatic checks (Dec 22): about 40 checks of logging, programs, sync, import
  and export run on every pull request. See `tests/README.md`
- Tools > 1RM, answer first (Dec 22): your 1RM on top, "Try another set" opens
  the boxes, Other starts on your latest other lift. Option A of 3,
  previews/weight-tools
- New Weight & Nutrition page (Dec 22): one day at a time, foods with names you
  can edit, one typed or spoken line, about 330 common foods built in, and
  recipes split into portions. Option B1 of 6, previews/nutrition
- Offline edits to saved workouts, programs, exercises and categories (Dec 22)
  no longer erase what another device added. Adds `order` to those records, see
  `data.md`
- % of Max chips run light to heavy, .6 to 1 (Dec 22), the same way as RPE, in
  the set log and the plan editor. They ran 1 to .6 before
- Exercise history in two columns (Dec 22): date on the left, sets on the right,
  tighter rows, dates like 12/17/26, not bold. From Joseph's sketch,
  previews/history-columns
- Import (Dec 23): about 50 sample files, more layouts, Paste workouts, and dumbbell / machine
  versions from other apps kept apart from the barbell lift
- Calendar Month (Dec 23): a tiny green check on workout days instead of navy
  squares, so the program's week bars stand out, and no marks on upcoming days
- Overnight bug fixes (Dec 23): about 30, found by a check of everything outside
  Workouts and Programs. No layout changes; 17 new automatic checks
- From Joseph's markups (Dec 23, previews/overnight-improve): starting goals
  whose macros add up to the calories, with one line saying they're a guess
  (option A; an activity question was not picked); About you, "Changes waiting
  for signal" and clearer export wording on Tools > Data; a Home Screen card at
  the top of sign-in on iPhones
- Dragging rows works with touch events (Dec 23), after it failed on Joseph's
  iPhone. Tapping a week opens its changes; the "Change" button is gone
- One week's workouts can be dragged into their own order, and a swapped
  workout just shows its exercises (Dec 23)
- Workouts and Programs, part 1 (Dec 23, PR 97): workouts no longer lost or
  miscounted, handles on the Workouts page, Finish on the Log offers to save a
  new workout
- Part 2 (Dec 23): two-tap swaps that say how long they last, Programs opens on
  this week with everything changed in place, a workout from a past day
- Part 3 (Dec 23): in the builder, tap a week to change it, add one after it or
  take it out
- Part 4 (Dec 23): swap arrows on every workout, one workouts list in the builder that
  stays put from week to week, changed ones can go to the Workouts list, sets start as
  1 warmup + 3 working with suggestions for the week
- Calendar (Dec 23): program weeks are bands of color in every view, green checks in
  3 Months and Year too, workout totals and the per-month bars removed
- Skip or extend a program week that runs over, and delete programs from their lists (Dec 23)
- Bigger set history, first half (Dec 23): the app can read and save sets and food across up
  to 15 records, but doesn't start a second one yet. See `storage-plan.md`
- Bigger set history switched on: a second record starts by itself when one is nearly full
- Automatic backup before the second record starts, and a check of every set after (Dec 23).
  See `storage-plan.md`
- Add Food takes several foods on one line, and a logged food's amount can be changed
- Saved foods, favorites and recipes as tabs on Add Food, and picking how much before logging (Dec 23,
  PR 110). Checked by a code reviewer and a design reviewer before it went live
- Copy a meal from yesterday or another day in 2 taps, recipes weighed after cooking and logged in
  grams, the last amount offered again, Add Food always in reach (Dec 23, pictures in
  previews/nutrition/round-4)
- Nutrition round 5 (Dec 24): usual meals in one tap on the day page, foods grouped by meal, number
  boxes only when needed, and History with goals, protein and what holds your weight
