# Workouts (saved plans), workout summary, share image, Programs

- Naming (Dec 2026): the Plans sub-tab is now "Workouts" and a saved plan is
  a "workout" everywhere it shows, because Plans and Programs read alike.
  Code, ids and the stored `plans` key still say plan (no data rename). Below,
  "plan" means a saved workout, and "Save as plan" now reads "Save to Workouts".

- Plans: saved/planned workouts, managed from the Plan Workout
  sub-page - a row of toggleable category filter chips that live-filter
  the list (OR match: a plan shows if any of its exercises are in a
  selected category) with "+ New" as a ghost chip at the end of the
  same row, Favorites first (`.plan-toolbar`; the chips are round grey
  pills, see `design.md`; New Plan led the row for a while and was moved back to
  the end at Joseph's request). The
  filter chips show once there are 2+ plans (`PLAN_FILTER_MIN`; it was 7 for a while and
  Joseph asked for them back, Dec 22; `syncPlanFilterVisibility()`,
  which also clears any filter left on); with none, the list says to build
  one or use "Save as plan" under Today's workout. A star before each plan name toggles an optional `favorite: true`
  on the plan (only stored when on; `isFavoritePlan()`), favorites sort
  first, and a "Favorites" chip leads the filter row (ANDed with the
  category chips). Every change spreads the existing workout, so
  `favorite` survives an edit. One flat list, no group headers: each plan's category label (e.g.
  "Push + Legs" for a plan mixing those) sits in small muted text right
  after its name, and the list is sorted by that label then name - see
  `planCategoryLabel()` in `app.js`. Nothing is stored
  for this; it's computed live so it can't go stale. Opening the plan picker
  closes any open Log step (category grid, exercise list, or set
  log form) - the two are never shown at once; backing out of the picker
  returns to the Log category grid.
  - **Expanding rows** (`planCardHtml()`, `planListOpenId`): the list is
    plain rows (star, name, and under it the category, unless the
    name says it, with when it was last done (`planLastDone()`, Dec 23), chevron, and a bold "Start" at the
    right, `.plan-start-link`; it was a button inside the opened row until
    Dec 2026, previews/streamline 4). Tapping the name opens it
    in place, and that's also where it's changed (see the next point). One open at
    a time. Previewed against a tap-through plan page and an "Up next"
    suggestion on top.
  - **Changing a workout** (Dec 24, Joseph: "they should be the same"): there's no Edit page.
    The open workout is the same card as in a program (`programCardBodyHtml('saved', ...)`,
    `planCard()`): a pen, swap arrows, x and three lines on each exercise, then + Add,
    Reps / RPE, Save as new and Delete. Everything is saved as you go
    (`planChange()`), a remove and "Set all" have Undo. Picked from three
    (previews/workouts-programs-overnight/round-2, W1; "clean rows" with the buttons
    inside the exercise, and boxes on each row, were not picked).
    When the running program uses the workout, two pills come up after a change: "In
    <program> too" (as it was) or "Just this workout" (`planInProgramHtml()`).
  - **+ New** asks Pick Exercises or Copy one of the last 3 days (`planNew()`), only picks
    when there's nothing to copy, and the workout lands in the list with its name ready to type (`planAdd()`).
  - **Planned sets** (optional `targets` on a plan, see `data.md`): tap an exercise and its
    sets open under it: reps (one number or a range) and RPE 1-5. The weight on the day then
    comes from the estimated max. "+ Weight" adds a column for typing your own (only
    here, a program has none), and with a max "% of Max" shows the set log's chips
    (".8 - 240") under the sets (`planEditorPctOn`, not stored): tap a set, tap a chip, and it
    fills that set's weight and reps and moves on. The set label is a number, or a "W" tag for a
    warmup, tap to switch. Old workouts saved in % open in lb when there's a 1RM
    (`setEditorTargetUnit()`); `'pct'` is still read everywhere.
    "+ Set" copies the last set, "+ Warmup" puts one before the working sets. Typing in a working
    set fills the later ones that still match its old value.
    An exercise with nothing planned reads "Same as last time" and does that on the
    day. It opens with 1 warmup and 3 working sets in grey; nothing is saved
    until something is typed. Cardio has no sets to plan.
  - **During the workout** (layout reworked Dec 2026, "planned workout
    take 2", previews/refine/3-planned-workout-chips-v2.png, option A):
    one header line - back arrow (exit, asks first), plan name, minutes so
    far ("8 min", worked out on each re-render, not a ticking clock) and a
    "Finish" link that works any time (asks first when exercises aren't
    checked off). Under it the exercises are round grey pills in one row
    that scrolls sideways, the current one kept in view (wrapping to
    several rows came first; the current pill used to go bold, which
    made pills resize) (`renderSessionStrip()`, `.session-ex-pill`): current = navy ring,
    done = solid navy with a check and its minutes, others "2/4" sets;
    "+ Add" is the last pill. Tapping another pill moves on;
    the one you leave is checked off only when its sets are all in
    (`checkOffCurrentIfLogged()`). Then the current exercise's own
    heading (`renderSessionExerciseHead()`, `#session-ex-head`): name,
    the swap arrows, gear (a bottom sheet: Add / Remove Exercise, `chooseSheet()`), and "1w + 3 x 5 @ 200 · set 3 of 4" with one dot
    per planned set (small = warmup, filled = logged; sets done (small = warmup, filled = logged; sets done =
    that exercise's logs on the workout date, same count as Set N). The
    log form fills the planned set matching Set N
    (`fillLogFormForSet()`): weight (% resolved to lb, rounded to
    5), reps as the grey suggestion, RPE 1 marked for warmup sets. With
    planned sets the exercise checks itself off only once all are logged.
    With none planned it aims for last time's sets the same way (dots, 0/4,
    "set 1 of 4", `fromLast` in `sessionTargetFor()`, Dec 2026); only an
    exercise never done before is checked off by any one set. In a program,
    deload days are skipped when looking up last time, and a deload week
    halves those sets. Once the last planned set is
    logged, the set form gives way to "Next up" (`#session-next-up`,
    `renderSessionNextUp()`): "<Exercise> done", a big "Next: <name> ->"
    button (first unchecked exercise after this one, wrapping) that also
    checks the finished one off, and a "Log another set" link that brings
    the form back. When everything is checked the button is "Finish
    Workout". Once everything is checked and the form is showing, "Finish
    Workout" sits under the form, above History (`syncSessionFinishRow()`);
    it used to squeeze in above the exercise name and push the boxes down.
    "+ Add" and Swap open a page of their own (`openPickPage()`: Cancel, search,
    category pills, + rows; see `workout-log.md`); adding stays
    on the current exercise and says "X added". Any time during a
    planned workout, tapping another exercise's pill moves on, however
    many sets were logged (or planned); the checkbox by the name was
    built first and dropped for this. A "Done with X - next: Y" link under the form and then a
    "Done" chip by the exercise name came first and were dropped for just
    the checkbox. The set log's own nav row is hidden in a session
    (`.in-session` on `#log-step-detail`). Replaced: a hairline list with a
    checkbox + gear per row, "<- Exit planned workout" and a separate
    "Started 5:42 PM" line; square chips that cut off the last exercise
    were mocked first. Targets are read live
    from the plan, not copied into `activeSession`.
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
  session header shows the minutes so far (`renderSessionStartedLine()`)
  and each checked-off exercise's pill its own minutes - from the
  previous check-off or the start (`sessionExerciseMinutes()`) - as
  small "11 min" straight away (a navy pill
  "✓ 11 min · 29 total" flashing first was dropped; a sticky always-on
  header clock was previewed and not wanted); a session started before those existed falls back to
  that day's sets of the plan's exercises and shows no time. A duration
  over 5 hours (session left open) is hidden. Nothing is stored for the
  summary itself. Exit still ends a session with no summary.
  Workouts logged straight from the Log tab (no plan) get the same summary
  from a "Today" row under the category list (was "Today's workout" until Dec 2026)
  (`todaysWorkoutRowHtml()` / `openDirectWorkoutSummary()`; today's sets
  not in the active session, `directWorkoutLogs()`), titled by its
  categories ("Push + Legs"), no time, plus a "Save as plan" link (inline
  name field prefilled with that label, `saveWorkoutAsPlan()`) that saves
  the exercises in the order they were done. Once a plan with exactly
  those exercises in that order exists, the link is replaced by "Saved as
  plan ..." (checked live, nothing stored). The row stays all day and always
  shows the latest sets. The summary
  after Finish shows only the sets of that workout.
- Finish on the Log (`syncLogFinish()`, Dec 22, Joseph's ask): the same
  "Finish" as in a planned workout, at the right end of the search line and of
  an open exercise's title line. It shows from the first set, opens the splash
  and goes away; another set brings it back. It collects the sets logged less
  than 4 hours apart (`currentWorkoutLogs()`, by when they were logged, which is
  the set's id), so two workouts in one day stay apart, one past midnight
  stays whole, and sets typed in for another day are left out. After 4 hours
  without a set it's gone. Which sets were finished is kept on that phone only
  (`koala-mode-finished-sets` in localStorage). Hidden while a planned workout
  is running. It replaced a big "Finish workout" button under "Today".
- Splash / share screen (Dec 22, `splash.js`, `#splash`): opens by itself when
  a workout (planned, or Finish on the Log) or a whole program is finished, nowhere else. Swipe between three
  cards (or tap the one behind), pick a color, Share; Done goes to the summary. The summary's "Share
  Image" button opens it again (also from the "Today" row).
  - Three color buttons under the cards: dark blue, light blue, pink. The last
    one picked is kept in localStorage (`koalaSplashColor`), on that phone only.
  - First card: the high five. Second: your own koala lifting, the girl for "Female" in the setup, else the guy
    (also when setup was skipped; there's no other place to set it yet).
  - Workout: "Workout complete" with time, sets, PRs. With PRs the lifting
    card shows them instead: one PR has its weight big; more make a list (3,
    then "+ N more"), heaviest PR per exercise.
  - Program: "Program complete" on both. The last workout shows only this
    one, then the finish story from its second card.
  - The cards are 1080x1920 canvases and are shared exactly as shown, file only
    (a title or text can hide iOS "Save Image"); download where sharing files
    isn't supported. The crayon look is done pixel by pixel
    (`splashCrayon()`), since Safari has no canvas filters.
  - The cards are a deck: the one behind sticks out, slightly tilted, and a
    swipe slides the front one out and in behind it, like stacked photos in
    iMessage (Joseph's ask). It follows the finger (`syncSplashPage()`); with
    reduced motion on they just change places.
  - Photo (Dec 23, Joseph's ask): the third card has a print taped to it, with
    the high five under it and a round badge for the workout (the photo frame he
    approved, see `design.md`). A camera sits in it until you take or pick a
    photo. No camera button on the other cards (Joseph's ask): on the empty frame
    the main button says "Add photo", so it's never shared empty, and once there
    is a photo a small Photo button next to Share swaps it. The frame follows the
    photo's shape, from 4:5 to 6:5. The photo stays on the phone, isn't saved,
    and is gone after Done. The phone's own menu offers the camera or the
    library (`accept="image/*"`, no `capture`; Android also gets `android/allowCamera`, a
    known workaround, since Chrome on Android 14+ leaves the camera out).
  - Colors centered above a full-width Share (Joseph's pick over colors on the
    left and Share on the right), Done at the top, no heading. One button, since the phone's own menu already has
    Instagram, Messages, Save Image and Copy.
  - A picture can't be tapped, so Share also copies the website's address to
    paste in a text or Instagram's link sticker, as Strava does.
  - Drawings are `splash/*.webp`, see-through, drawn at their own size:
    replace a file to replace the art. Lettering is Darumadrop One (SIL OFL).
  - Replaced the navy share image with one row per exercise. Paused: yellow
    and eucalyptus green backgrounds, the group looking at the camera, the
    see-through picture. Turned down: middle blues, gradient or brighter rays
    on dark blue. Six cards to swipe, one per color and drawing, was too many.

- Bugs from the overnight audit (Dec 23):
  - A workout counts its own sets (`logIds`), not the day's. Start takes along sets
    already logged on the Log in the same go (`takeLoggedSets()`), and a second
    workout the same day starts from nothing.
  - An exercise is checked off only when all its sets are in, not by moving on
    after one, so going back and forth between two works.
  - Back in a workout asks: Finish and Count It / Finish Later / End Without
    Counting It (`leaveSession()`). Finish Later leaves a Continue card at the top
    of the Log. Finish with no sets asks before it counts for a program.
  - Back in a new or edited saved workout offers to save it.
  - Changing a saved workout that a running program uses asks whether to change
    both; deleting one leaves the program its own copy (`programKeepWorkout()`).
- Order (Dec 23, Joseph's ask): the three lines are always there on the Workouts
  page, for the workouts and for the exercises of an open one. No Reorder button
  anywhere.
- "Save as a New Workout", one button, sits right under the numbers after Finish
  on the Log (Dec 23, Joseph's ask); a "Do this again?" card came first.
- A saved workout that's also this week's program day counts for the program by
  itself; one from the Log is offered (`programMatchSession()`). The check on the
  summary turns it on and off, also for one started from the program.

- Swapping (Dec 23, my-pick in previews/workouts-programs-overnight): the two
  arrows beside an exercise's name open the pick page on its own category, so
  it's two taps (Dec 24, "yess" to `1-pick-exercises.png`; a sheet of four with All
  Exercises under it came first). "Most like it" is on top (`likelySwaps()`: the same
  movement first, `exerciseMove()` in exercise-presets.js, then done lately), then the
  rest of the category. Nothing from the library that isn't in your list (Joseph).
  No Remove there: each row has its own x. A message says how long it lasts. In a program
  that's "from now on" with a Just Today button (`sayHowLong()`); from a saved
  workout it's just for today; a goal lift is always just for today.
- "+ Add a workout" on the running program's page opens its list right there (Dec 24,
  "yea thats cool" to `3-add-in-place.png`; it used to jump to the Edit page):
  yours, + New Workout, Ready-made. `programAddHere()` adds it to just the week
  showing, with Undo; "Just week 4 / From week 4 on" sits under it
  (`programAddedScope()`). It's stored as a new slot that's `off` in the other weeks, so
  no new kind of data. One that's in a single week (`programExtraWeek()`) doesn't count
  toward workouts a week, takes no time in the weeks it's off, and doesn't show as "Off this week" elsewhere.
- New workout (Dec 23): "Use a day you already did" fills in a past day's
  exercises (`pastWorkoutDays()`). It's also on the page before there are any.

## Programs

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
- A week that runs over (Dec 23, `programWeekNow()`): 7 days after a week's
  first workout, with some left, Up next and the program's page ask to skip
  what's left (`programSkipLate()`, with Undo) or extend the week 7 days
  (`programExtendWeek()`, `extended` in data.md). "Extend week" is also always
  there under this week's workouts. The next week then starts after it, the
  Calendar's bar says "Week 4 Work, extended", and so does a completed
  program's week list. Weeks nobody touched never ask: they just move along,
  since workouts have no set days.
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
    outlined there, and that's what a change goes to. A week that isn't outlined goes to what that week has, an
    outlined one is changed on its own, a second tap goes back (`programTapWeek()`).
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

## Edge cases (Dec 22 bug hunt)

- Picking exercises for a new workout stays open when you look at another sub-tab;
  only Cancel or Done closes it.
- A workout keeps the date it started on, even past midnight. One left open
  with nothing logged moves to today when reopened
  (`moveUntouchedSessionToToday()`); one with sets keeps its day, shown in the
  header in place of the minutes.
- If a running program's next workout was deleted, its card reads "Deleted
  workout" with Skip instead of Start (`programSkipSession()`). Skipping the
  last one finishes the program.
