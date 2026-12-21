# Koala Mode project notes (updated Dec 21, 2026)

A short, high-level summary for picking the project back up. The detailed
technical reference (data shapes, every feature, what was tried and dropped)
is in `CLAUDE.md`.

## What it is
A free personal lifting tracker web app (GitHub Pages + Firebase), used mainly
on an iPhone as a home-screen app. Tabs: Workout (Log / Plan Workout),
Weight & Nutrition, Tools (1RM, Timer, Export; Plates hidden), Calendar.
Review tab hidden.

## Recently shipped (PRs 11-21, Dec 20-21)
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
- "+ New Plan" now leads the Plan Workout chip row so it doesn't wrap alone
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

## Design direction
- Consistent flow across tabs; plain list rows over big tiles or cards
- Round grey pills for choices/filters (plan filters, meals, 1RM lifts, timer
  presets, % of Max, Effort, Filter/Plot, edit-set Warmup/Working/Max,
  plan editor % Max, setup wizard)
- Square chips for annotations/labels: set-log Attributes (Set, date, Note,
  Failed), history tags
- Navy main color; hand-drawn icon style (black outline, red fill);
  winter/Christmas theme with the original light header (keep it)
- Prefers mockups to compare before building; keep things simple and
  uncluttered; dislikes "or" dividers and extra labels
- Mascot redesign was tried and dropped for now

## To-do / ideas
- Import (Koala Mode backups, Strong/Hevy CSVs): on hold, earlier code is in
  PR 15's first commit
- From the competitor comparison: optional RIR/RPE effort chips. (A "last
  time" line + next-weight suggestion on the set log was mocked up Dec 21 and
  shelved: the history plot already covers it. Mockups in project files,
  previews/last-time)
- Possibly take down the Christmas theme after the holidays
- App Store must-haves found in the first-run pass (not built): in-app
  account deletion (Apple guideline 5.1.1(v)), and a privacy-friendly login
  next to Google such as Sign in with Apple (4.8). Sign Out is only inside
  the Edit panels today
- When import is built, it could be a fourth row on the welcome screen

## Working notes
- Merge PRs one at a time and retest; several PRs often touch the same
  screens and style.css
- Usage: bundle feedback into fewer messages, and start new threads for new topics
