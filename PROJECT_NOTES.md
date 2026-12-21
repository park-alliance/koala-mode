# Koala Mode project notes (updated Dec 21, 2026)

A short, high-level summary for picking the project back up. The detailed
technical reference (data shapes, every feature, what was tried and dropped)
is in `CLAUDE.md`.

## What it is
A free personal lifting tracker web app (GitHub Pages + Firebase), used mainly
on an iPhone as a home-screen app. Tabs: Workout (Log / Plan Workout /
Program),
Weight & Nutrition, Tools (1RM, Data; Plates and Timer hidden), Calendar.
The rest timer lives as tiny chips in the corner of every tab's sub-tab row.
Review tab hidden.

**Pause point, Dec 21:** every open feature PR (33-38, then 40-44) was merged together and
tested as one app, so `master` / the live app has everything below. Nothing
is waiting in a branch. Not yet tried on Joseph's own phone: Programs, the
corner timer and Next up.

## Recently shipped (PRs 11-44, Dec 20-21)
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
- Programs, first pass (Dec 21): Workout > Program sub-tab.
  Build and save a program ahead, then Start it from "Your programs" (saved
  ones can be edited, deleted or run again).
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
  an attendance dot grid and a "N missed. Life happens." line. Calendar
  shading of program days: not wanted
- Less "vibe-coded" (Dec 21): checked the app against designers' tips. Built:
  koala opening screen instead of a sign-in flash, iPhone-style alerts /
  action sheets / Undo toasts instead of browser pop-ups, one font on every
  button. Not done: settling on 2-3 button shapes and corner sizes (mock up
  first), and a preview image + description for shared links

## Design direction
- Prompts and deletes work the way most iPhone apps do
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
- Spreadsheet import, first pass (shipped Dec 21): Tools > Data (was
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
  Joseph's Mac/Xcode 26 and Apple accounts. Web prep shipped (Dec 21):
  Delete account + Account section on Tools > Data, Sign in with Apple
  (hidden until set up in Firebase), privacy.html / support.html. Theme swap
  waits: Joseph wants to keep the Christmas theme for now
- Native iOS features after launch (Dec 21 plan, "Koala Mode: Apple Health
  and iOS features plan" doc, https://claude.ai/artifact/D5jmoyQA8f1yCBJA4u2wAW;
  mockups in project files, previews/ios-features): v1.1 = rest timer as a
  Live Activity + AlarmKit alarm (Lock Screen, Dynamic Island, Watch) and a
  Start rest control; v1.2 = workout Live Activity, 4 widgets, Siri actions,
  live HealthKit session; Watch app later. Native-only, needs the Mac
- Muscle map (tabled Dec 21): a cute sketched body, front and back, whose
  muscles turn red based on what was trained. Joseph likes the idea, but the
  drawing needs more work to look right and it might clutter the app. Mocked:
  3 drawing styles (icon sketch, marker scribble, buff koala) and 4 places
  (workout summary, share image, program week, program finish story). None
  picked. Mockups and the drawing code are in project files,
  previews/muscle-map
- Spreadsheet import could also be offered as a fourth row on the setup
  wizard's welcome screen

## Working notes
- Merge PRs one at a time and retest; several PRs often touch the same
  screens and style.css
- Usage: bundle feedback into fewer messages, and start new threads for new topics
