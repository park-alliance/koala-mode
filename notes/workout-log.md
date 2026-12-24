# Workout > Log: pickers, exercise management, logging sets

The charts and set list under the log form are in `history-charts.md`.

- Exercises are always listed A to Z (`byExerciseName()`, applied at
  render time - the stored array order is unchanged). Categories keep
  their own order.
- Workout tab opens on Log, or on Plan Workout if a planned
  workout is in progress (`resumeSessionIfAny()`). An active session
  survives switching to Log and back; only Exit/Finish ends it (or starting
  another workout, which asks first).
- The set log acts as part of that workout only when opened from it
  (`detailInSession()`): hidden date chip, planned sets, exercise check-off.
  Opened straight from Log it is a plain set log with its own date.
- Under 360px wide the four Attributes chips take two rows of two, so they
  don't run into each other.
- Cardio form (Dec 2026, previews/streamline 6): laid out like the set log.
  Time and distance, zone pills 1-5 (one tap, stored as a segment with no
  time), then date / + Note / Intervals chips beside Log Cardio. Intervals
  swaps the pills for rows of minutes + zone; a blank total time takes
  their sum. Replaced a stack of full-width boxes with a zone dropdown.
- An empty cardio entry isn't saved ("Enter a time or distance.").
  There are no gear buttons at the top of the Workout pages anymore.
- Session-based workout logging: start a session, log sets (weight/reps),
  finish/save.
- Sets fill in from last time (Dec 2026, `fillLogFormForSet()`,
  previews/streamline 1): Set N opens with the weight and grey reps of Set N
  on the exercise's last day (`lastTimeSets()`), warmup and its RPE 1
  included, so repeating a day is one tap a set. Log a different weight than
  last time's matching set and the form keeps your numbers instead (coming
  off a warmup, only a weight past the working one counts as different). A
  set that failed gives its weight but no reps; other RPEs aren't copied.
  A saved workout's planned numbers win, its blanks fill from last time.
- Changing the set number or the date, or deleting a set, fills the form in again
  unless something was typed (`logFormTouched`, `refillLogForm()`, Dec 23). A
  second tap on Log Set within half a second with nothing typed is ignored. Tapping
  a weight or reps box selects what's in it. Days after today aren't taken.
- Past last time's sets, or with none, the weight field pre-fills from the
  most recent logged set - "most recent" is by workout date then set number
  (`mostRecentLoggedWeight()`), not by log id, since a backdated entry gets a
  higher id than same-day entries logged earlier. The field also carries
  over (not cleared) after logging a set, since most sets of an exercise use
  the same weight. The set number auto-advances and shows as plain text
  ("Set 3", `#log-set-label`) as the first of a row of matching small outlined chips - Set N, date, "+ Note", "Failed" - with Log Set at the right of the same row (`.log-set-meta-row`); tapping it swaps in a small number input
  (`#log-set-number`) for a manual change. A 1-4 chip row + pencil was
  replaced by this.
- Under the weight/reps fields, a "% of 1RM" chip row (`#log-percent-row`,
  `renderLogPercentRow()`), labeled "% of Max", items ".6 - 180lb", ".7 - 210lb"... as the same outlined pills as the row below, left-aligned, sitting right above the Set/Today/Note/Failed row: 60% / 70% / 80% / 90% / 100%, light to heavy so it runs the same way as RPE (`PERCENT_CHIPS`; the Tools table, `ONERM_PERCENTS`, stays heaviest first) of the
  exercise's recent best estimated 1RM (`recentBestOneRmSet()`, same as the
  Tools 1RM tab), rounded to 5 lb; tap one to fill the weight field and suggest reps with the expected count at that % (`presetRepsForPercent()`, same as the Tools table's ~reps; tapping a Tools table row does the same). The suggested reps show as grey placeholder text, not a typed value (`setLogRepsSuggestion()`, kept in `#log-reps`'s `data-suggested`); logging with the field empty uses it. Tapping the selected % chip again unchecks it, clearing the weight and suggested reps (restoring the earlier values was tried and dropped). Log Set is 36px tall, a touch taller than the 32px chips, and bottom-aligned with them (`align-self: end`) so it only sticks up. Pills read ".6 - 180lb", ".7 - 210lb"... (on phones ".9 - 270", no lb; stacking ".9" over "270" on two lines, and a squashed ".9 270", were dropped). Spacing is an even 20px: fields to % of Max, to Attributes, to the History rule. Layout is one 3-column grid (`.log-actions`: row label | pills | Log Set): "% of Max" / "Attributes" labels (`.log-row-label`) in the left column, the % pills are the same size and spacing as the RPE chips, both rows running on under the Log Set column (`syncLogChipWidths()` sets the width, shrinking the chips only as far as needed to fit). Stopping them at the Log Set column squashed them on phones, and Log Set sits on the Attributes row at the same 32px height as the chips. The % of Max and RPE chips are grey round pills (see Style); the Attributes chips are small rounded rectangles (6px radius). Note and Failed toggle: tap again to back out (Note clears its text; turning Failed off closes the note it auto-opened if still empty). Hidden
  for exercises with no weighted sets. (A 25-100% grid drawn on the Est.
  1RM plot itself was tried first and moved here.)
- The Log page (Dec 2026, previews/streamline 2A): a search box over every
  exercise, then the categories as a one-column plain list (`.log-list` /
  `.log-list-row`: 44px rows straight on the page, hairlines, a chevron, no
  card) that open in place, one at a time, to their exercises
  (`renderLogListBody()`, `logOpenCategory`, not stored). Small italic "New" /
  "Edit" links are for whatever is open: that category's exercises, or the
  categories when none is. An exercise done today shows "3 sets" (cardio
  "Done"). Going back from a set log keeps the category open and the scroll
  place. A small grey x in the search box clears it (every exercise search
  has it). While searching, "New in Push" carries the text to the Add Exercise
  page. This replaced a second page per category; categories as pills (2B),
  a 2-column tile grid, a grouped card list, stacked row cards and a list
  with last-set detail were previewed and not picked.
- Every place that picks exercises uses the pick page (`openPickPage()`): a
  running workout, the workout builder and a program day. Your categories are pills
  on top and one is always open (Dec 24, Joseph's "yess"; they opened in place
  before): the swapped exercise's, else the one the workout has most of. What's
  not in the workout comes first, each with its last set, then "Already in it". The
  search box finds any of your exercises, in every category.
- A search with no match offers `+ Add "Zercher Squat"` (`addSearchedExercise()`),
  on the Log page and the pick page. It asks for the category unless one is
  open. When the exercise library has something like it, that page opens
  instead, so half a name doesn't become an exercise.
- A tiny star in front of an exercise (`favorite: true`, only stored when on)
  keeps it at the top of its category; the rest stay A to Z
  (`byFavoriteThenName()`), in the Log and the pick page.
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
  'Create "..."' row under the matches (on top, a half-typed name got created
  by mistake) for anything not in the library (all-lowercase
  input is title-cased, `tidyExerciseName()`; Return = Create only when nothing matches). Done keeps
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
  "Legs") opens a page (`openExerciseManager()`, closed by "<- Done") where
  individual exercises get renamed, deleted, or moved to another category (pencil / arrow+select / x, all on one row
  per exercise) - `renderExerciseListManagerPanel()` in `app.js`. 
- RPE, how hard a set felt (Dec 2026, replaced the Effort row's Warmup /
  Working / Max): a row of five pills 1-5 (`#log-rpe-row`, row 2 of the
  set-log actions, same size as the % of Max pills, `syncLogChipWidths()`)
  with no other text. The only explanation is "RPE is rate of perceived
  exertion, 1 to 5." in the first-time tour's Log a set step: a line under
  the pills saying what each number means was built and dropped, by the
  owner's choice. 1-5 is the owner's choice over the usual 1-10. Optional:
  nothing selected by default, tap again to uncheck, cleared after each
  logged set. Stored as `rpe` on the log entry. RPE 1 behaves as Warmup did:
  plotted, but left out of PRs and the recent-best 1RM
  (`countsTowardStats()` / `isWarmupSet()`); a planned warmup set pre-marks
  it. History shows "RPE 4" tags in an opened day (closed days only tag
  RPE 1), and the inline edit has the same five pills.
- Old effort tags: sets logged before RPE keep `effort` (`'warmup'`,
  `'working'`, `'max'`) and still show it; they are never converted to a
  number. The edit form shows an "Old tag" pill for them, kept on save
  unless it's tapped off or an RPE is picked. Import still writes
  `effort: 'warmup'` for warmup rows. Tried and dropped back then: a single
  cycling chip, Working as an always-selected default, and effort styling
  on plot dots.
- Exercise search ignores hyphens and spaces once four letters are typed:
  "pushups" finds "Push-ups" (`nameHasWords()`, Dec 23).
- Turning Failed on takes away the grey reps, since they're last time's, not what
  the failed set got; turning it off brings them back (Dec 23).
- Failed sets: a "Failed" chip next to "+ Note" in the Log Set row stores
  `failed: true` on that log entry (field only present when true, so old
  sets read as not failed). Turning it on opens the note field. Failed sets
  show a "Failed" tag in history but are excluded from PRs
  (`computeExercisePRIds()`) and the trend plot
  (`computeExerciseTrendPoints()`). Reps are required to log a set (0 is
  fine for a failed set).
- Personal records: `computeExercisePRIds()` flags a logged set as a PR if
  it beats the heaviest weight ever logged for that exercise, or matches a
  previously-used weight with more reps than ever logged at that exact
  weight - evaluated in (date, set) order against only earlier sets, so
  history reflects what was actually a PR at the time. Shows as a trophy
  badge (`ICON_TROPHY`) next to that set in history, plus a one-time toast
  and a radiating-lines CSS burst around the Log Set button
  (`triggerPRBurst()`, `#pr-burst`) at the moment it's logged.
- Log Set "pop" (`popLogSetButton()`): on each logged set the button
  bounces and reads "Logged" with a check for ~0.9s (width pinned, no
  motion under reduced motion), so you can tell it saved with the keypad
  covering History. A confirm line + Undo under the form was mocked and
  not picked (project files, previews/ux-research).
- A note that stays on an exercise ("Seat 4, feet high") was mocked and turned down
  (Dec 23, previews/overnight-improve/4-kept-note): Joseph likes notes on single sets as they are.
