# Workout > Log: pickers, exercise management, logging sets

The charts and set list under the log form are in `history-charts.md`.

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
  ("Set 3", `#log-set-label`) as the first of a row of matching small outlined chips - Set N, date, "+ Note", "Failed" (`.log-set-meta-row`); tapping it swaps in a small number input
  (`#log-set-number`) for a manual change. A 1-4 chip row + pencil was
  replaced by this.
- Set-log layout (Dec 2026, option A of previews/refine/4-set-log-buttons):
  one column, no row labels, `.log-actions` as a plain flex column: Weight /
  Reps, % of max pills, RPE pills, the square Set N / date / Note / Failed
  chips, the note field when open (under the chip that opened it), then a
  full-width 50px Log Set. The one label left is a small "RPE" in front of
  the RPE pills, since bare 1-5 says nothing. This replaced a 3-column grid
  ("% of Max" / "Attributes" labels, a 36px Log Set at the end of the
  Attributes row) and the JS that sized its chips. Option B, % of Max tucked
  behind a pill by Weight, was not picked.
- % of max pills (`#log-percent-row`, `renderLogPercentRow()`): "1 - 255",
  ".9 - 230"... = 100 / 90 / 80 / 70 / 60% (`ONERM_PERCENTS`, shared with the
  Tools table) of the exercise's recent best estimated 1RM
  (`recentBestOneRmSet()`, same as the Tools 1RM tab), rounded to 5 lb. Tap
  one to fill the weight field and suggest reps with the expected count at
  that % (`presetRepsForPercent()`; tapping a Tools table row does the same).
  The suggested reps show as grey placeholder text, not a typed value
  (`setLogRepsSuggestion()`, kept in `#log-reps`'s `data-suggested`); logging
  with the field empty uses it. Tapping the selected chip again unchecks it,
  clearing the weight and suggested reps (restoring the earlier values was
  tried and dropped). Hidden for exercises with no weighted sets. (A 25-100%
  grid drawn on the Est. 1RM plot itself was tried first and moved here.)
- Note and Failed toggle: tap again to back out (Note clears its text; turning
  Failed off closes the note it auto-opened if still empty).
- The Log tab's category and exercise pickers are a one-column plain list
  (`.log-list` / `.log-list-row`: 44px rows straight on the page, hairlines
  between, a chevron at the right, no card), followed by small italic "New" and
  "Edit" text links, no icons (`.log-list-links`; "+ New" / gear "Edit" came first). This replaced a 2-column tile
  grid; a grouped card list, stacked row cards, a list with last-set detail
  and left-aligned tile text were previewed and not picked.
- A category's exercise list on the Log tab has the same search box as the
  pickers below (`searchExercises()`, `wireExerciseSearch()`): it searches
  every category, and "New" carries the text over (Dec 2026).
- Exercise pickers elsewhere (plan editor's "Add exercise", a planned
  workout's "+ Add exercise" / Swap) use the same flow and rows as the Log
  tab: a `.log-list` of categories with chevrons, tap one for a
  "<- Categories  Push" nav row and its exercises A to Z with a "+" at the
  right (`renderExercisePickerButtons()`, open category kept per picker in
  `pickerOpenCategory`). The plan editor stays in the category after a
  pick. A search box on top finds any of your exercises (the open category's
  first, others with their category beside the name), and a dashed
  "+ New Exercise" chip under a category's list opens the Add Exercise page
  (search text carried over); Done comes back with the new ones already in
  the workout, and Swap takes the first one. This replaced
  collapsible category labels over a 2-column grid of big tile buttons.
  The plan's own exercises in the editor are the same hairline rows with
  small up / down / x icons,; a planned workout's exercises are round pills
  that wrap (see notes/plans.md).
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
- RPE, how hard a set felt (Dec 2026, replaced the Effort row's Warmup /
  Working / Max): a row of five pills 1-5 (`#log-rpe-row`, under
  the % of max pills) with only a small "RPE" in front. The only explanation is "RPE is rate of perceived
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
- Failed sets: a "Failed" chip next to "+ Note" stores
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
  (`triggerPRBurst()`, `#pr-burst`, lines spread around the button's edge) at the moment it's logged.
- Log Set "pop" (`popLogSetButton()`): on each logged set the button
  bounces and reads "Logged" with a check for ~0.9s (width pinned, no
  motion under reduced motion), so you can tell it saved with the keypad
  covering History. A confirm line + Undo under the form was mocked and
  not picked (project files, previews/ux-research).
