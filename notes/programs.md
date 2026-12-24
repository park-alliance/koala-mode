# Programs

The stored shape and scheduling rules are in `data.md`; the code is `programs.js`.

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
- Simple program defaults (Dec 2026): a "Work" week type (3 x 5 from
  70% of max, +2.5% a week up to 85%; a later Work phase after a deload picks
  up at the last one's top weight, see `programWeeks()`, so the heaviest week
  comes right before the test. It was 4 x 5 at 75-85% and peaked in week 5), and three
  starting points with one pattern in three lengths (Dec 22, Joseph picked A, E and G
  of previews/program-splits): 6 weeks (Work 5, Test), 12 (Work 5, Deload,
  Work 5, Test) and 18 (Work 5, Deload, Work 5, Deload, Work 5, Test), plus
  Start from scratch.
  Three types in those lengths since Dec 24 (nine, see below).
  They replaced the simple and Build / Push / Peak ones; those week types are
  still in the builder. Test weeks in a row count as one test: the better max is kept. The "Off" week type now reads "Deload" (stored
  type is still `'off'`).
- No fixed days (Dec 2026, option A of previews/refine/6-flexible-program-days;
  a "flexible week" option B was turned down): a program is an ordered list
  of workouts plus "N workouts a week". Up next is available any day; a
  program week ends once its workouts are done, so nothing is ever missed
  (since Dec 23 it asks about one that takes over 7 days, see below).
  Builder step 2 "Your workouts" (reorder / remove / + Add a workout, and a
  workouts-a-week stepper). Running view: one week at a time, see below. Dropped: the weekday schedule grid, Change
  workout days, moving one workout, the missed-day banner. Storage is
  unchanged: the order lives packed at the front of `pattern`; old
  programs with weekday slots (and `days` / `pins`) still read, those two
  fields are just ignored now. Dates are only projected
  (`programSchedule()` spaces open workouts 7 / perWeek days apart from
  today) for "ends ~" and the Calendar.
- Up next card on Workout > Log (`#program-up-next`, `programUpNextCardHtml()`)
  sits at the top of the Log page while a program runs.
- Retests (Dec 2026): any test after week 1 adds a last single at the lift's
  goal after the one at the starting max, so the test can beat it. Research
  and the refine / organize plan (shorter builder, who sets each weight): https://claude.ai/artifact/5GAM3wikqrMVfhNvhuBHAe
- One-screen builder (Dec 2026, previews/plans-page): name, then week strip,
  workouts in order and optional strength goals, in white cards
  (`.prog-form-card`, option B of round 2), and Save. There's one workouts list
  (Dec 23): it shows every week, a tapped week shows its own in the very same
  spot, and tapping it again goes back (the "Every week" link was taken out, Joseph
  didn't need it). Held and dragged, a week goes to another place
  (`initHoldDrag()` in app.js, `programMoveWeek()`, no arrows or handle): its type
  and its own changes go with it, every other week keeps its workouts, and
  started or extended weeks of a running program stay put. What a week has of its
  own goes under the list ("+ Week after 6" and "Remove week"), so nothing above
  it moves. Over the weeks is what the colors mean
  (`programTypeKeyHtml()`); with a week open, the Work / Deload / Test buttons
  are in that same spot, just as tall and across the whole width. Under the weeks is a row for each
  stretch, "Work - 5 wk +" (`programLengthsHtml()`, asked for back by Joseph):
  + adds a week at its end, - takes the last one off, with Undo, and at 0 the
  stretch is gone. Weeks can also be changed one by one (`programPhaseEdit()`, still stored as
  blocks in `phases`), and what was planned for later weeks moves along
  (`programMoveWeeks()`). In a running program, started weeks keep their type.
  Changing a workout leaves weeks that have their own alone;
  a saved program's weeks go straight there too. "+ Add a workout" lists the saved ones, and under the list
  a dashed "+ New Workout" chip (just "+ New" on the Workouts page) picks its exercises, asks for a name
  (`programBuildWorkout()`) and comes back with the new one added; it's saved under
  Workouts too. With no saved workouts it goes straight there. Work / Deload / Test show first, Build / Push / Peak behind
  "More". "+ Set a strength goal"
  picks a lift from a plain list (pills were tried there and looked off; none
  picked by default, `liftIds` empty). Only lifts with a goal follow
  the week types and get tested; with none, weights follow the plans and a
  Deload just halves the sets. A goal is a weight and reps, like 225 lb x 5
  (Dec 23, `programGoals()`, 5 reps to start with), with what you can do now for
  as many reps next to it. A Test week then has warmups and one set of that
  many reps (singles keep the ladder), and the program's page and a completed
  one show the goal the same way. A lift can have up to 5 goals, like 405 x 1 and
  315 x 5 (Dec 24, Joseph's ask): "+ Another goal" under it in the builder, a bar
  for each on the program's page, and a Test week that ends with a set for each,
  fewest reps first. The graph button next to a goal's exercise turns on its
  estimated max over your whole history (Dec 24, Joseph: it was 6 months; the All / 1Y / 3M
  chip narrows it, for all of them at once), with a dashed line to each goal at the
  program's last day (`programGoalPlotHtml()`, Dec 24, Joseph's ask). It follows
  what is typed, and which ones are on isn't saved. Work weeks still go by % of the max. Each goal row shows its first and heaviest sets
  (`programLiftSummary()`). Replaced 3 steps with a workouts-a-week stepper
  and a preview by week type. `perWeek` is now just the number of workouts.
- Swap arrows in the builder (Dec 23): each workout (`programDraftCardHtml()`)
  has them, for a saved or new workout in its place; tap the workout and its
  exercises have them too. In a week they change just that week. The running
  program's page has them on its workouts as well (`programSwapWorkoutInWeek()`:
  that week, with "From Week 3 On" in the message).
- Saving a program asks "Add ... to your workouts?" (`programOfferWorkouts()`)
  for a workout that was renamed or has other exercises than the saved one,
  in every week or in one. Order and sets alone don't ask, nor does one that
  was already like that when the program was opened.
- A week that runs over (`programWeekNow()`): the program stays on it until its workouts are done or
  skipped, and the weeks after it move along (Dec 24, Joseph: "stay on the existing week and extend
  (flagged with a color maybe)"; it asked to skip or extend before). It's gold on the week strip and says
  "extended"; Up next and the program's page show what's left with Skip (`programSkipLate()`, Undo), and the
  Calendar's bar says "Week 4 Work, extended". It's worked out from the dates, nothing is stored. A week has 7 days from
  its first workout; one not started, or started after they were up, counts from the end of the week before.
  "Extend week" under this week's workouts still gives it 7 more days ahead of time
  (`programExtendWeek()`, `extended` in data.md); the next week then starts after it.
- The circle on a workout: Start Workout, Mark as Done or Skip This Week (`programMark()`; Start added Dec 24, Joseph).
- "Remove" by Your programs and Completed puts an X on each row (Dec 23); a
  completed one's page has Delete too. Only the program goes, its sets stay.
- Programs page (`programHomeHtml()`): with no program yet, one line on what a
  program is and the starting points right away (Dec 2026). Otherwise a "Running now" card that opens the
  running program's own page, your saved programs, "+ New Program" (the
  starting points; the "How it's laid out" page is hidden for now, `programNewHtml()`), then
  Completed ones. The "A program is a run of weeks..." note was removed. Plans and
  programs stay on two pages: one shared Plans page was mocked and turned
  down. So were program cards with their own Start, and climbing bars for
  the weeks (round2-B / round2-C). The Workout tabs now read Log / Workouts / Programs.

- Days that differ week to week (Dec 22, previews/program-vary, A by default
  with C as the option): a program's days are types of day (Push, Pull, Legs)
  that start from a saved workout and can be named in the builder. Each comes
  up as it was last time (`programDay()`), including exercises swapped, added
  or removed during the workout. "Change exercises" on Up next goes to that
  workout, open on the program's page. A week that differs shows two pills,
  "Just week 4" (default in the builder, and for a deload's sets) and "From week 4
  on" (default on the running program). Its arrows also offer "The usual" and the
  weeks before (`programDayChoices()`). Saved workouts are never changed by
  it. A strength goal never puts its exercise in a workout or keeps it there
  (Dec 24, Joseph: it used to be forced back into every week). Goals are offered
  for exercises in the workouts still to come. The builder list now reads "Each week, in this order" /
  "Repeats for N weeks" ("Workouts, in order" didn't say it was one week).
  Not picked: B, several workouts per day taking turns.

- Planning a program's workouts (Dec 22): a day is changed right in its card (next
  point). It's kept in the program (`dayPlans`), so the saved workout stays as it was. "Remove"
  shows an X on each day (with Undo). Back asks when there are
  unsaved changes. Replaced names typed in the row (a tap only renamed the
  day, which read as broken), arrows always showing, a "Plan week by week"
  link and tapping the W / D / T strip.

- A workout in a program is edited in place (Dec 24, Joseph: "it shouldn't take you to
  a whole new page"), the same in the builder and on the running program's page
  (`programCardBodyHtml()`). Tap an exercise and its sets open under it, one at a time
  (`programToggleSets()`, `wireSetRows()`); they're
  saved while you type. A pen on the open workout and on each exercise turns that one
  name into a box; tap away or Enter keeps it (Joseph drew them in, they replaced an
  "Edit names" link). An exercise's new name shows everywhere. "Save as new" adds a copy
  to Workouts. Only the lists to pick from take over the page. The day page
  ("Edit workout") and the workout editor opened from a program are gone.

- Sets in a program are reps (one number or a range) and an RPE, never a weight (Dec 24,
  Joseph). The RPE is 1-5, the same as in the log: Joseph turned down 7-10 for both.
  On the day `recommendedWeight()` fills in a weight from the estimated max: what you
  could do for those reps plus the ones left over at that RPE (`RPE_REPS_LEFT`), a range
  counts as its middle. Sets as long as the planned ones count in full, so 12 reps of
  8-12 brings more weight next time (they were capped at 12 with the reps left, and it never went up). No max yet: no weight, log it once. Goal lifts keep the
  weights worked out from the goal. Weights typed before this stay until those sets are
  changed. A saved workout can have weights, reps and RPE or nothing. In a program with a `style`, a saved
  workout's own RPE sets don't count, the program's do (`programPlannedSets()`).
- Reps and RPE for a whole workout (Dec 24, Joseph: "chest days maybe i go lower reps but
  legs i go higher"): "Reps / RPE" under an open workout opens one line, Sets, Reps from - to
  and RPE, and "Set all 5" puts it on every exercise (with Undo). Goal lifts and cardio
  keep theirs, a box left empty changes nothing. One exercise: tap it. With no RPE typed,
  the reps are yours and the RPE stays the program's, week by week (`byWeek`).
- Start on a new program's own page (Dec 24, Joseph picked 2A from previews program-audit): saves it and
  starts it today, asking first when one is running. "Save for later" under it is the old Save. Editing one
  that exists keeps Save. The lengths are two to a line from 375px wide.
- Workouts tab while a program with a style runs (Dec 24, Joseph on program-audit 5, no flag there: "just use
  default rep ranges based on program selected but you can manually edit still"): an exercise with nothing
  typed shows and uses the program's reps and RPE (`programDefaultTarget()`), also in a workout that isn't in
  the program. Typed sets win. With no program it's "Same as last time" as before. Nothing is stored for it.
- "+ Add a workout" in the builder (Dec 24, Joseph: "pull from list of existing, make a new one, or use
  premade"): opens in place on your workouts, with "+ New Workout" and "Ready-made" under them.
  Ready-made has the days-a-week row below (new programs only, it replaces the whole week) and each
  workout to add by itself (`READY_ONES`, `programAddReady()`).
- Ready-made workouts (Dec 24, Joseph picked it from the new-person audit; previews
  new-person-audit): with no saved workouts the row is at the top of a new program ("only have that as
  an option if the person has no saved workouts"), else behind "Ready-made" above. It's a row, 2-6 days a week, that fills in the workouts
  (`programReadyHtml()`, `READY_WORKOUTS` in `exercise-presets.js`). 2-3 days are full
  body (Push / Pull / Legs for 3 if you have those categories), 4 upper / lower, 5 upper / lower / push /
  pull / legs, 6 push / pull / legs twice. With no saved workouts it starts on 3; with some, on yours,
  and a tap replaces them (Undo). They use your own exercises, also under another name
  (`READY_ALSO`). One you don't have is left out, unless a workout would have fewer than 4: then
  it's added to your list. Until Save they only live in the draft (`ready`, `programPlans()`),
  then `programKeepReady()` puts them under Workouts, as changed.
- "More tools" (Dec 24, Joseph on previews typical-programs 5 and 6: "hide these functions behind a tiny
  more tools button", "good to have this as an option but dont need to clutter with it"): a small grey link at
  the end of an open exercise's "+ Set + Warmup" row, in programs and Workouts (`programMoreTools()`). It opens a sheet with where each one is
  at. Nothing of it shows on an exercise that doesn't use it. What's on is said after the sets on its row (`planToolsText()`).
  - How the Weight Goes Up: By Effort (the default: RPE and estimated max), +2.5 / +5 / +10 lb Each Time
    (`addedWeight()`) or % of Max (a % per set; with Every 3 weeks that's a 5/3/1-like wave). With a rule there's no RPE
    column. Each time: every set hit adds it (a range: its top), missed 3 times in a row at one weight takes 10% off, a
    Deload takes 15% off and doesn't count. "Last time" is the last day at about those reps, so 5s and 12s of one exercise go up on their own.
    On the day it's only filled in: Joseph turned down a line about last time or a +5 lb tag.
  - 5+ and Drop Sets: as many as you can on the last set (or another), and a drop set at the end (20% lighter).
  - Rest Time: the corner timer is set to it while that exercise is open (`setRestTimerOwn()`). It still never starts by itself.
  - Superset: with another exercise of the workout, which moves next to it. In the workout a logged set goes to the other one, back and forth.
  - Count Seconds: that exercise's reps are seconds, everywhere in the app (`timed` on the exercise). For planks and holds.
- A flag on each workout (Dec 24, Joseph: "have a little flag that is like strength/hypertrophy and that leads the rep range
  and rpe"): Strength, Hypertrophy or Hybrid, next to Weekly in the builder and at the top of an open workout in a running program
  (`programFlagHtml()`, `programAskFlag()`). It starts as the program's own type. A tap changes that workout's reps and RPE, in
  every week, one version or one week, like any other change (Undo). Reps and RPEs typed before go; a weight rule, rest or superset stays.
  In a program from scratch it says "Your own sets" until one is picked. `programStyle()` reads it.
- Typical programs (Dec 24, Joseph; previews typical-programs 1, option A; the 3-question page B was turned down, and later that day
  "can we hide the typical programs"): behind a small link at the bottom of the New program page, which starts with Strength / Hypertrophy / Hybrid. Each with its workouts, sets and weight rules filled in (`TYPICAL_PROGRAMS` in `exercise-presets.js`,
  `programTypicalDraft()`). Exercises you lack are added to your list, and go again if you leave without saving. On Save
  its workouts go under Workouts with their sets. Where the numbers come from (names are ours, "style" where it follows a known one):
  - Beginner 5x5: https://stronglifts.com/stronglifts-5x5/workout-program/ A / B / A, then B / A / B, +5 lb each time.
  - Push / pull / legs: https://www.liftosaur.com/programs/metallicadpappl heavy 5s with a 5+, the rest 8-12.
  - Upper / lower: 2 heavy days of 3-5, 2 lighter of 8-12, all by RPE.
  - 5/3/1 style: https://thefitness.wiki/5-3-1-primer/ Its percents are of 90% of your max; ours are the same weights as % of the full max (60 / 70 / 75+, 65 / 70 / 80+, 70 / 75 / 85+), then 3 easy sets of 5.
    The max is the app's estimated one, so it goes up with the 5+ sets rather than by a fixed 5 or 10 lb.
  - GZCL style: https://thefitness.wiki/routines/gzclp/ 5x3+, 3x10, 3x15-20. After 3 misses it's 10% off. The real one goes to 6x2 and 10x1 instead (not built).
- How often a workout is the same (Dec 24, Joseph; previews round-2 A4 and round-3 S1): a tag under
  its name says Weekly, Every other week or Varies (`programRepeatHtml()`), and a tap
  changes it (`programAskRepeat()`). It's worked out from the weeks, not stored
  (`programVersions()`, `programTurns()`).
  - Every other week: another workout on the other weeks, or nothing ("4 workouts one week, 3 the
    next": `off: true` on those weeks, `programIsOff()`; they're not counted and never come up). Both
    show as two tabs with their weeks; tap or slide between them. Added, moved and removed weeks keep the turns
    (`programKeepTurns()`).
  - Every 3 weeks (Dec 24, Joseph: "good" on previews typical-programs/4-repeat-weeks), for 5/3/1-like
    waves: the same exercises, with sets of their own in week 1, 2 and 3 (`programSetThree()`, `turn: 1 | 2`
    on the weeks that aren't the first). It counts training weeks; a Deload or Test has the first one's.
    An exercise added, removed, moved or swapped in one is in all three (`programSameList()`).
  - "Copy week" under an open week: tap the weeks that get its workouts, then Copy (`programCopyWeek()`, Undo).
    Their type stays.
  - One set of week buttons, the strip on top. An open workout that isn't weekly has its weeks
    outlined there, and that's what a change goes to. A tap picks one week, more taps pick more, and what
    changes under them goes to all of them (Dec 24, Joseph: "tap and select multiple weeks to group edit"):
    `programOpenWeeks()`, `programGroupWeeks()`. A second tap lets a week go; with none left it's every week again.
    Where the weeks differ, the first one shows, a line says so, and each keeps what else it has. Weeks
    that aren't picked don't change (`programKeepAfter()`). Their type and Remove are for all of them too.
  - A week changed back to match is Weekly again (Dec 24, Joseph): `programSameAsUsual()` compares what
    you see (numbers typed back count as the grey ones), after each change and when a program is opened to edit
    (`programTidyWeeks()`). An exercise taken out and added again goes back to its place.
  - Turned down: outlines that touch, a second row of week buttons in the workout, pills per version,
    "Make every week like this" (now Every Week in the sheet, with Undo).
- The New program page lists them once, 6, 12 and 18 weeks, with Strength / Hypertrophy / Hybrid
  buttons on top that change the list and its line of text (Dec 24, Joseph: "dont need to list 3 times").
- Nine starting points (Dec 24, Joseph): strength, hypertrophy and hybrid, each 6, 12 or
  18 weeks, plus from scratch. The program's `style` picks the sets (`PROGRAM_STYLES`,
  `programExTarget()`) for any exercise with no RPE typed in the program. The first two
  big lifts of a workout are "main"; one-joint lifts never are.
  | Type | Main lifts | The rest | RPE over a 5-week block | Ends in |
  |---|---|---|---|---|
  | Strength | 3-5 | 6-10 | 3, 3, 3, 4, 4 | Test |
  | Hypertrophy | 6-10 | 10-15 | 3, 4, 4, 4, 4 | Deload |
  | Hybrid | 3-5 | 10-15 | main as strength, rest as hypertrophy | Test |

  All 1 warmup + 3 sets; deload is 2 sets at RPE 2. From the research: strength wants
  heavy loads early in the session, stopping about 3-5 reps short; size grows across a wide
  range of loads and more the closer to failure, without needing to reach it (ACSM 2026
  https://pmc.ncbi.nlm.nih.gov/articles/PMC12965823, Robinson 2024
  https://www.eurekalert.org/news-releases/1053119, Schoenfeld 2021
  https://pmc.ncbi.nlm.nih.gov/articles/PMC7927075/, the RPE / reps left scale
  https://pmc.ncbi.nlm.nih.gov/articles/PMC5877330). The week-by-week steps are ours, not from a study.

- Starting points show their length as small bars under the name: one per
  block, as wide as its weeks, with the count on it, and a color key above
  (`programPhaseBarsHtml()`, Dec 22). The words ("Work 5, Test") are now only
  read by screen readers. Turned down: one block per week in a row, a six-week
  grid, a koala branch with a leaf per week (previews/program-length-icons).
- Editing a running program (Dec 22): "Edit" beside its name opens the same
  builder on a draft (`programDraftFrom()`). Finished workouts stay as they
  were: `from` on the draft remembers which slot each day came from, and
  `programDraftDone()` renumbers `done` when days are moved, added or removed
  (an added day counts as skipped in the weeks already past). A changed day
  counts "From now on"; weeks that started keep their type
  (`programKeepStarted()`). Removing a day with finished workouts asks first,
  since they leave the program's count (the logs stay). Not while one of its
  workouts is under way.
- Completed (Dec 22, `programPastHtml()`): finished programs, and ones ended
  early with something done. Workouts, sets, PRs, estimated max over the
  program's dates per exercise, tested max before and after, the weeks, "Watch
  the recap" and "Run again" (a new copy starting today; a goal already
  reached goes up 8% from today's max).

- The running program's page is one week at a time (Dec 23, my-pick, B's week page
  in A's look; `programOverviewHtml()`), and Programs opens on it; the arrow goes to all
  programs. Numbered weeks on top (done ones pale, tap one to look at it), then a
  card per workout. The next one is open: tap an exercise for its sets, the arrows
  to swap or remove it, the three lines to move it, + Add. Changes go on in the
  weeks after, unless you tap Just Week 4 (`programSayWeek()`, `today`). The circle marks a workout done, skips it, or
  brings it back (`programMark()`). It took the place of the Up next card, This
  week and Weeks, which showed the same week three times.
- A small red x on each exercise takes it out of the workout, in the builder and on
  the running program's page (Dec 24, Joseph's ask): from that week on, or just the
  week open in the builder, with Undo. The last exercise has none.
- A goal lift swapped during a workout is only swapped for that day (Dec 23):
  its weights keep climbing and the Test week needs it. It used to come back next
  to the new one.
- Names and dragging in a program (Dec 22): a day's name goes along with its
  exercises until one is typed (`programDayName()`, `programAutoName()`). A
  saved workout picked for a week brings its name, "Squat Day" with Leg Press
  instead of Squat is "Leg Press Day", and "Push" with a Legs exercise added
  is "Push + Legs" when Push is a category. A name like "Friday" stays unless
  every exercise is replaced. It's worked out when shown; only typed names
  are stored, for every week (`dayNames`) or one (`weekPlans[...].name`).
  Order is dragged by three lines at the right of a row, exercises and days
  alike (`initDragRows()` in app.js, arrow keys on the handle too), in place of
  up / down arrows. A finger is followed with touch events, not pointer events,
  which iPhone Safari can lose (Dec 23). One week's workouts can be dragged
  too, in the builder and on the running program's page; only that week
  changes (`weekOrder`). A changed day just shows its exercises, no "Changed:
  + Deadlift, no Squat" or "New" tag (Joseph, Dec 23). "Save as new" on a day saves a copy under Workouts
  with a name of its own; the day takes that name. Back on a changed day asks
  first, and leaving a day goes back to where the page was scrolled.
