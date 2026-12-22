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
  - **Month**: Sunday-first grid. Every day with anything logged is filled
    solid navy (`.cal-worked`) - just worked out or not. Shading by set
    count in 4 levels with a legend was tried first and dropped, since set
    counts aren't comparable across workout types. Past rest days are
    plain white squares, future days have no fill, today's number is bold
    + underlined, the tapped day gets a berry outline. Tapping a day opens
    a panel under the grid (same look as the chart day panels): each
    exercise that day with its sets on one line, same-weight sets grouped
    ("185 x 10, 10 - 205 x 6") (`calSetsLine()`); tapping an exercise name
    opens its set log. A mini plot per exercise was tried and made the
    panel too long.
  - **3 Months / Year**: small dot-grid months, 3 across (`calMiniMonthHtml()`),
    each with its workout count; the current month's name is berry. Tap
    one to open it in Month view. Year adds a "Workouts per month" bar
    chart (`calPerMonthChartHtml()`), bars also open their month.
  - Every view ends with a summary of its range (`calSummaryHtml()`):
    workouts, average per week (counted from the first-ever workout if
    that's later than the range start, so a part year isn't diluted), and
    days per category. A longest-streak stat was tried and removed.
  - **Running program** (Dec 2026): a card above the month row (name, week
    N of M and type, next workout, workouts left, ends ~date; tap opens
    Workout > Program), the next projected workout day outlined
    (`.cal-next`) and other projected days with a pale dot (`.cal-plan`),
    from `programCalendarMarks()` in programs.js. Tapping a projected day
    says "About here: Plan" (other future days do nothing). No week strip (it was mocked and crossed out).
  Nothing is stored - computed from `logs` on each render.
