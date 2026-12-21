# Koala Mode project notes (updated Dec 21, 2026)

A short, high-level summary for picking the project back up. The detailed
technical reference (data shapes, every feature, what was tried and dropped)
is in `CLAUDE.md`.

## What it is
A free personal lifting tracker web app (GitHub Pages + Firebase), used mainly
on an iPhone as a home-screen app. Tabs: Workout (Log / Plan Workout),
Weight & Nutrition, Tools (1RM, Timer, Data; Plates hidden), Calendar.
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

- Programs, first pass (Dec 21, in review): Workout > Program sub-tab.
  Multi-week programs built on top of existing plans: phases of week types
  (Test / Build / Push / Peak / Off), a repeating week of plans, key lifts
  with goals. Weights for key lifts follow the week type as % of max; other
  exercises keep the plan's sets (halved in Off weeks). Workouts run in
  order, so a missed day slides the rest (Do it today / Skip); single days
  can be moved and workout days changed. Test weeks set baseline and final
  maxes. Finishing opens a Wrapped-style story of 3 cards: done +
  workouts / sets / PRs; your new maxes (a weekly best e1RM plot per key
  lift, +lb, biggest jump tag); the share image (biggest jump, stats and
  the same new-max plots). Plan doc
  https://claude.ai/artifact/Y8kLZTi3794KRWBdNmzKxs, prototype
  https://claude.ai/artifact/NPozfuYTCXhsqhAyERSsKd. Dropped: a "+X%
  stronger" headline (swapped for New maxes), a plot of every exercise on
  the finish story, 6 sparse one-stat cards, a sets-per-week bar chart,
  an attendance dot grid and a "N missed. Life happens." line. Calendar shading of program days: not wanted. Not yet:
  finishing a workout before every planned set is logged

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
- Spreadsheet import, first pass (Dec 21, in review): Tools > Data (was
  "Export") > "Import from a spreadsheet". Excel or CSV, read in the browser;
  match columns, match exercise names to your list or the library, review,
  import, undo. Screens in project files, previews/import. Next ideas: a
  Google Sheets picker (needs Google's app review), cardio rows, one sheet per
  exercise layouts, JSON backup restore (old code in PR 15's first commit)
- From the competitor comparison: optional RIR/RPE effort chips. (A "last
  time" line + next-weight suggestion on the set log was mocked up Dec 21 and
  shelved: the history plot already covers it. Mockups in project files,
  previews/last-time)
- Retire the Christmas theme after the holidays (no date set); a spring
  theme comes next (keep navy, grey round pills and the hand-drawn icons)
- App Store launch (Dec 21 plan, "Koala Mode App Store launch plan" doc,
  https://claude.ai/artifact/22Cd1BiGdfQB2q1WJwMBQD): wrap with Capacitor 8
  (files bundled, not the Pages URL), custom HealthKit plugin (bodyweight
  read/write, workout + nutrition write), add Delete account and Sign in
  with Apple, privacy.html + support.html, TestFlight, then submit. Needs
  Joseph's Mac/Xcode 26 and Apple accounts. Not started
- Spreadsheet import could also be offered as a fourth row on the setup
  wizard's welcome screen

## Working notes
- Merge PRs one at a time and retest; several PRs often touch the same
  screens and style.css
- Usage: bundle feedback into fewer messages, and start new threads for new topics
