# Workouts (saved plans) and doing a planned workout

Summary and share screen: `workout-finish.md`. Programs: `programs.md`.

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
  - The share arrow by its pen sends it as a link: `share-workout.md`.
  - **+ New** asks Pick Exercises, Copy one of the last 3 days or Paste a Shared Link (`planNew()`), and the workout lands in the list with its name ready to type (`planAdd()`).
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
    done = solid navy with a check and its sets ("3/3"; only cardio shows its
    minutes, Dec 27: on a lift "1 min" read as a timed exercise), others "2/4" sets;
    "+ Add" is the last pill. Tapping another pill moves on;
    the one you leave is checked off once it has 1 set, so the rest are
    skipped (`checkOffMovedOnFrom()`, Dec 27, Joseph's ask). It keeps its real
    count ("2/3"), and you can go back and log more. A superset is left as a
    pair; going between its two checks off neither early. Then the current exercise's own
    heading (`renderSessionExerciseHead()`, `#session-ex-head`): name,
    the swap arrows, gear (a bottom sheet: Add / Remove Exercise, `chooseSheet()`), and "1w + 3 x 5 @ 200 · set 3 of 4" with one dot
    per planned set (small = warmup, filled = logged; sets done (small = warmup, filled = logged; sets done =
    that exercise's logs on the workout date, same count as Set N). The
    log form fills the planned set matching Set N
    (`fillLogFormForSet()`): weight (% resolved to lb, rounded to
    5), reps as the grey suggestion, RPE 1 marked for warmup sets. With
    planned sets the exercise checks itself off only once all are logged.
    With none planned it aims for last time's sets the same way (dots, 0/4,
    "set 1 of 4", `fromLast` in `sessionTargetFor()`, Dec 2026); an
    exercise never done before aims for 3 blank sets (0/3, `NEW_EXERCISE_SETS`,
    Dec 27, Joseph's ask; it had no count and one set checked it off). In a program,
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

- Bugs from the overnight audit (Dec 23):
  - A workout counts its own sets (`logIds`), not the day's. Start takes along sets
    already logged on the Log in the same go (`takeLoggedSets()`), and a second
    workout the same day starts from nothing.
  - Moving on after one set didn't check an exercise off, so going back and forth
    between two worked. Turned around Dec 27 (see the pills above); a superset
    still goes back and forth.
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
