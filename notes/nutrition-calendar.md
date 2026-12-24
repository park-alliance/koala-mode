# Weight & Nutrition and Calendar tabs

The charts themselves are described in `history-charts.md`.

- Weight & Nutrition tab (nav icon is a flame): `#body-view-toggle` splits it
  into Log and History.
  - **Log** is in `nutrition.js` (Dec 22, 2026: option B1 of
    previews/nutrition, after a look at how other food apps do it, report:
    https://claude.ai/artifact/YRdgBrgb8c9s35VugjBQF1). Four pages, one showing
    at a time (`showFoodPage()`):
    - **Day page** (`#food-day`, `renderFoodDay()`): arrows, a swipe or a tap
      on the title change the day; never past today. `foodDay` is null for
      today, so it follows midnight, and coming back to the tab starts on
      today. Weight, bars and foods all belong to the day showing. The weight
      reads as text with a pencil once logged; changing it replaces that
      day's weigh-ins (two in one day used to make the chart take the
      heavier). Then the target bars, the foods in meal order (tap to edit or
      delete) and Add Food.
    - Foods are grouped by meal, each with its calories and protein when there is
      more than one (`foodMealHtml()`, Dec 24).
    - **Usual meals** (Dec 24, 2026: B3 of previews/nutrition): a breakfast, lunch or
      dinner had on two days of the last two weeks waits in grey under the foods, one
      tap to log, or tap it to open it on Add Food (`usualMeals()`). Today and
      yesterday only, once it's time for it, and gone once a later meal is logged.
    - Target bars (`renderNutritionToday()`, `nutritionGoalBarHtml()`, in
      `app.js`): Calories, Protein, Fat, Carbs against `nutritionGoals`, each
      with a dark tick at the goal, filling toward it; past the goal it fills
      to the tick and the extra runs on in a paler navy. "44g left · 196 /
      240g" or "12g over · 182 / 170g". Tap a row to edit that target.
    - **Add Food** (`#food-page`): meal pills, one line to type or speak
      ("wrap 710 cal 50 protein", `parseFood()`), four boxes it fills, what's
      left after this, then "Your dinners": foods logged before, most eaten
      lately first, one tap logs again. Entries from before foods had names
      show by date. A box typed by hand is never changed by the line; all
      three macros and no calories works them out. The meal starts on the
      likely one (`likelyMeal()`: clock, or Whole Day for someone who logs
      whole days). Nothing is focused on opening, so the list isn't under
      the keyboard. Edit Food is the same page.
    - The four boxes and Log only show when needed (`syncFoodBoxes()`, Dec 24): the
      line has numbers, nothing on the list fits, Whole Day, or "Enter numbers".
    - **Common foods** (`food-presets.js`, about 330, USDA numbers): show up
      while typing, for the amount typed ("6 oz chicken", "2 eggs",
      `parseAmount()`), or the usual serving. Come with the app, so they work
      with no signal. Hidden once the line has its own calories. On a tie the food
      that is just what was typed comes first ("almonds" before almond milk).
    - **Several foods on one line** (Dec 23, 2026: option A of
      previews/nutrition/round-2, from the Cronometer research): "2 eggs, 2
      slices wheat toast, 1 tbsp butter" puts a list where the boxes were
      (`#food-items`, `readFoodItems()`), and one Log adds them all, with one
      Undo. Tap an amount to change it, its measure, or which food it is. A
      food it doesn't know says "Add calories", and Log waits for it.
      `splitFoodLine()` decides what is a list: commas, or "and" / a new
      amount ("two eggs two slices of toast") when every piece is a known
      food. Numbers only at the end ("2 eggs and toast 320 calories") are a
      total for one food. "toast" means bread (`FOOD_MEANT`).
    - **Amount on Edit Food** (option D): a common food has an amount and its
      measures, and the name and numbers follow. Read back from the name
      ("6 oz chicken breast, cooked", `loggedCommonFood()`), so nothing new is
      stored and older foods have it too; a renamed one doesn't.
    - Not picked in round 2: tapping several then Log (B), a page to check
      (C), plus and minus on the day (E), a pop-up of likely amounts (F).
    - **Usual / Favorites / My Foods / Recipes** (Dec 23, 2026: tabs over the
      list on Add Food, `#food-tabs`, pictures in previews/nutrition/round-3;
      a Foods sub-tab and one long list were the other options). Usual is
      what's eaten at this meal and always the one it opens on. The plus logs
      right away; tapping the row opens it to pick how much (portions, or a
      number and a measure for a common food or a saved one with a weight) and
      to edit it. The star keeps a food in Favorites; on something only logged
      or a common food it saves it in My Foods, and taking it straight off
      again undoes that. Also at the top of Edit Food.
    - **Copy a meal** (Dec 23, 2026): the first row under Usual is the picked
      meal from the day before, or the last day in two weeks that had two foods
      or more (`mealsToCopy()`). The plus logs it all with the same numbers, one
      Undo. Tapping it opens it to leave foods out, pick another day, or save it
      as a recipe of one portion. What's on this day already, in any amount, is left
      out ("Rest of yesterday's breakfast"), and then there's no plus, only
      opening it, so nothing is logged twice by a slip. Three foods went from 6 taps to 2.
    - A saved food or a recipe offers the amount logged last time (`had`), not
      always one portion.
    - In a line, "chili" that was read as the common one offers "Use Turkey chili"
      when that's saved. An own food named with its number ("3 enchiladas") is
      scaled by it. A measure it can't take ("2 cups") is asked for.
    - Add Food on the day page sticks above the tab bar on a long day.
    - Tapping the line (or a weight in a row) brings it to the top, so the list isn't under the keyboard.
    - **My Foods** (`#own-food-page`, key `foods`): "+ New Food" is a name, a
      serving size and the numbers off the label.
    - **Recipes** (`#recipe-page`, `#ingredient-page`): for meal prep. "+ New
      Recipe" under Recipes: a name, ingredients all on one line ("2 lb
      chicken, 5 cups rice"), each checked and changed like foods on Add Food,
      and how many portions it makes, which is asked for and not guessed. With
      its cooked weight (optional) a portion can be logged in g or oz. Meat
      by weight is taken as raw here (cooked on Add Food), with the other one
      a tap away. A logged portion copies the numbers, so changing or deleting
      a recipe never touches past days.
    - An amount that can't be worked out ("1 jar salsa") is asked for, never
      swapped for a usual serving. Containers prefer the food that has one ("1
      can black beans" is the canned ones, `commonFoodsFor()`).
    - Mocked and not picked: one big line on the day page (B2), a two-number
      page (B4). Later ideas (B3, B5, B6) are in `todo.md`.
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
    The two charts line up (Dec 23, Joseph's ask): `renderBodyCharts()` always
    draws both over the same first and last day (the `dates` option), with one
    time range and a faint line at each date label. Tapping a day in one marks
    it in the other and writes that day's number there too.
    Since Dec 24: Calories / Protein / Fat / Carbs pills (`nutritionMetric`, in memory),
    a 7-day average against the goal, and a dashed goal line. Today is left out until it's
    over, unless it's a whole-day entry. Days with under half the usual calories, and for a
    macro those where over a fifth of the calories came without it, aren't in the average.
    Under it, one sentence from the last four weeks of food and weight says what holds
    your weight (`energyBalance()`). It is hidden rather than wrong: it needs 14 full days
    of food, 6 weigh-ins over the same two weeks or more, a line through them that is sure
    to about 150 cal, and an answer within 35% of the height and weight formula.
- Calendar tab (`#tab-calendar`, far right of the nav, `renderCalendar()`):
  a small grey segmented Month / 3 Mo / Year toggle (`#cal-view-tabs`,
  `calView`) between the range label and the arrows (moved out of the top
  sub-tab row Dec 2026; that row now only holds the corner timer), a range label ("December", "Oct - Dec", "2026") with prev/next chevrons
  (or swipe) that move by the view's span (`CAL_VIEW_SPAN`).
  - **Month** (rebuilt Dec 22, 2026: option B of previews/calendar, with parts
    of A and C). Sunday-first grid of short 34px squares. Every day with
    anything logged has a tiny green check at its top right (`.cal-check`) -
    just worked out or not. The squares were solid navy until Dec 23, when
    Joseph asked for less clutter so the program's week bars lead. Shading by set
    count was tried first and dropped, since set counts aren't comparable
    across workout types. Past rest days are white, future days have no fill,
    today is bold + underlined, the tapped day gets a berry outline.
    - Under the grid (`calMonthListHtml()`): a grey pill per category ever trained with its days this month, then the
      month's workouts newest first, with a trophy and the number of
      exercises that hit a PR. Picking a pill (`calCategory`) leaves the check only on that
      category's days and shortens the list. In a month with none yet it
      shows the last date it was done.
    - A row in the list opens in place to that day's sets, and closes on a second
      tap; one open at a time (Dec 24, Joseph's ask; `calToggleRow()`).
    - Tapping a day in the grid puts that day in the list's place
      (`calOpenDay()`, `renderCalendarDayPanel()`). The x, or tapping the day
      again, goes back to the list. Joseph asked for no plots there (Dec 24).
    - Both show each exercise with its sets on one line, same-weight sets grouped
      ("185 x 10, 10 - 205 x 6") (`calDayExercisesHtml()`, `calSetsLine()`). An
      exercise name opens its set log on that day. A mini plot per
      exercise was tried and made it too long.
    - A day's names come from `calDayCategories()`: most sets first, warmups
      ignored unless they're all there is, cardio last. Sets don't store a
      workout name, so moving an exercise to another category renames old days.
    - "Log a workout" on an empty past day opens the Log page with that day
      filled in for every exercise opened there (`logForDate`); the set log's
      date chip shows it. In memory only; leaving the Log page, starting a
      planned workout or signing out goes back to today. It does not tick off
      a program workout. A "Logging for Sun, Dec 13 / Done" bar was built and
      crossed out. Opening an exercise from a past day keeps that day for the next
      ones too (Dec 23).
    - "Today" shows at the left of the timer row when this month isn't in view.
    - Not picked: names inside the squares (long names like "Shoulders" get
      cut), planning workouts on future days, weight and food in the day.
      Report: https://claude.ai/artifact/AZp8wGGEU2S7TZ278o4FxC
  - **3 Months / Year**: small dot-grid months, 3 across (`calMiniMonthHtml()`),
    a green check on workout days, the program's weeks as bands of color; the
    current month's name is berry. Tap one to open it in Month view.
  - 3 Months and Year end with the days per category (`calSummaryHtml()`).
    Joseph had the workout counts, the average per week and the "Workouts per
    month" bars taken out of every view (Dec 23). Don't bring totals back.
  - **Running program** (Dec 2026): one line above the month row (name, week
    N of M, projected end; tap opens Workout > Programs; it was a card that repeated Up next),
    from `programCalendarMarks()` in programs.js. No single upcoming day is
    marked: Joseph wants workout days flexible, not pinned to a date (Dec 23;
    before that the next one was outlined and the rest had a dot, then a
    hollow check). Future days do nothing when tapped,
    except the flagged last one, which says what the flag is. Under the days, a bar per program week in its type's color
    says "Week 6 Deload" (`programWeekBarHtml()`), and the projected last day has
    a berry flag (`ICON_FLAG`); a tapped past day names its week too. The days themselves
    are tinted too (`.cal-program-day`), in every view, so the program stands out
    more than the checks (Dec 23), with the last day in
    berry and a key above. All of it is worked out on each draw, so it moves when
    a workout is done late or the program is edited.
  `renderCalendar()` does nothing while the tab is hidden; opening it draws it.
  Nothing is stored - computed from `logs` on each render.
