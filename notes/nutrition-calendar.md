# Weight & Nutrition and Calendar tabs

The charts themselves are described in `history-charts.md`.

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
- Calendar tab (`#tab-calendar`, far right of the nav, `renderCalendar()`):
  a small grey segmented Month / 3 Mo / Year toggle (`#cal-view-tabs`,
  `calView`) between the range label and the arrows (moved out of the top
  sub-tab row Dec 2026; that row now only holds the corner timer), a range label ("December", "Oct - Dec", "2026") with prev/next chevrons
  (or swipe) that move by the view's span (`CAL_VIEW_SPAN`).
  - **Month** (rebuilt Dec 22, 2026: option B of previews/calendar, with parts
    of A and C). Sunday-first grid of short 34px squares. Every day with
    anything logged is solid navy - just worked out or not. Shading by set
    count was tried first and dropped, since set counts aren't comparable
    across workout types. Past rest days are white, future days have no fill,
    today is bold + underlined, the tapped day gets a berry outline.
    - Under the grid (`calMonthListHtml()`): "14 workouts - 4.7 a week", a
      grey pill per category ever trained with its days this month, then the
      month's workouts newest first, with a trophy and the number of
      exercises that hit a PR. Picking a pill (`calCategory`) leaves only that
      category's days navy and shortens the list. In a month with none yet it
      shows the last date it was done.
    - Tapping a day or a row puts that day in the list's place
      (`calOpenDay()`, `renderCalendarDayPanel()`): each exercise with its
      sets on one line, same-weight sets grouped ("185 x 10, 10 - 205 x 6")
      (`calSetsLine()`). The x, or tapping the day again, goes back to the
      list. An exercise name opens its set log on that day. A mini plot per
      exercise was tried and made it too long.
    - A day's names come from `calDayCategories()`: most sets first, warmups
      ignored unless they're all there is, cardio last. Sets don't store a
      workout name, so moving an exercise to another category renames old days.
    - "Log a workout" on an empty past day opens the Log page with that day
      filled in for every exercise opened there (`logForDate`); the set log's
      date chip shows it. In memory only; leaving the Log page, starting a
      planned workout or signing out goes back to today. It does not tick off
      a program workout. A "Logging for Sun, Dec 13 / Done" bar was built and
      crossed out.
    - "Today" shows at the left of the timer row when this month isn't in view.
    - Not picked: names inside the squares (long names like "Shoulders" get
      cut), planning workouts on future days, weight and food in the day.
      Report: https://claude.ai/artifact/AZp8wGGEU2S7TZ278o4FxC
  - **3 Months / Year**: small dot-grid months, 3 across (`calMiniMonthHtml()`),
    each with its workout count; the current month's name is berry. Tap
    one to open it in Month view. Year adds a "Workouts per month" bar
    chart (`calPerMonthChartHtml()`), bars also open their month.
  - 3 Months and Year end with a summary of their range (`calSummaryHtml()`):
    workouts, average per week (counted from the first-ever workout if
    that's later than the range start, so a part year isn't diluted), and
    days per category. A longest-streak stat was tried and removed.
  - **Running program** (Dec 2026): one line above the month row (name, week
    N of M; tap opens Workout > Programs; it was a card that repeated Up next),
    the next projected workout day outlined (`.cal-next`) and other projected
    days with a pale dot (`.cal-plan`), from `programCalendarMarks()` in
    programs.js. Tapping a projected day says "About here: Plan" (other future
    days do nothing). No week strip (it was mocked and crossed out).
  `renderCalendar()` does nothing while the tab is hidden; opening it draws it.
  Nothing is stored - computed from `logs` on each render.
