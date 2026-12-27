# Exercise history and charts

The chart code here is shared by the exercise, Weight, Nutrition and 1RM charts.

- Exercise history (`renderLogHistory()` and helpers): list/plot toggle on the History heading's line (plot icon = the owner's sketch: a zigzag trend line ending in a solid arrowhead, not bars)
  plus a time-range chip (`#log-history-range`, plot view only) at the
  end of the same line: one grey pill that cycles All (default) -> 1Y -> 3M
  -> All, navy while a range is on (`chartRanges`, `cycleChartRange()`,
  `filterToChartRange()`; in memory only, kept across exercises). The
  Weight and Nutrition charts each get the same chip at the right of their
  heading (`.chart-head`, `#bodyweight-range` / `#nutrition-range`), and the
  two move together (`chartRanges.body`). A row
  of 1M / 3M / 1Y / All pills (as its own "Range" row, under the chart or
  on the History line) and a labeled "Weight (lb)" / "Plot" layout with a
  segmented control were previewed first (project files,
  previews/time-range).
  Under it ONE "Weights" chip row (`#log-history-common-chips`, sorted light
  to heavy) merging two sources: the weight typed in the log form's
  weight field and the nearest logged weight below and above it
  (`historyWeightOptions()`, preferring weights with 2+ sets, falling back
  to any logged weight), plus up to 3 of the exercise's most-logged
  weights by set count (`historyCommonWeightOptions()`), de-duplicated,
  each with its set count. These used to be two rows ("Similar weights" /
  "Most logged"). Neither chip row has a label anymore (they were
  "Filter" and "Plot"); the metric chips (Plot) sit UNDER the chart.
  Plots have no caption above them - the selected Plot chip says what's
  charted.
  Chips are multi-select (`historyWeightSel` is an array): tap several to
  filter both the set list and the plot to any of those weights, tap again
  to remove one. Chips update live as
  the weight field changes; the selection resets per exercise. In plot view, metric chips pick
  what's charted per day from that day's non-failed sets
  (`computeExerciseTrendPoints(exerciseId, metric, weightFilter)`):
  Est. 1RM (default, Epley plus RPE via `setOneRepMax()`, see below; caption just
  "Estimated 1 rep max"), Heaviest (hidden while exactly one weight is
  selected, since it'd be a flat line; caption "Heaviest set from
  workout"; its dots use the same rep-band colors and legend as All sets,
  on a lighter line), and All sets
  (`buildAllSetsChartHTML()`: a dot per non-failed set, y = weight, dot
  color = rep band (`repBand()`: 1 berry, 2-4 gold `--rep-gold`, 5-10
  navy, 11+ teal `--rep-teal`, with a legend under the chart; it was
  three shades of navy, which read as one color; size-by-reps,
  size+color, tick-mark, a 3-band (1-3 / 4-7 / 8+) and a shape-per-band
  version were previewed and dropped); tap a day for its full set list; every other day gets a
  faint shaded column so each day's dots read as one group - a
  per-day lightest-to-heaviest range bar was previewed and dropped).
  Point labels: Est. 1RM has none; Heaviest gets a tiny rep count
  ("x3", 8px) above each point while there are 20 or fewer points,
  skipping any that would overlap the previous label. Est.
  1RM ignores >10-rep sets on days that have any <=10-rep set, so a 20-rep
  set can't inflate the line and hide a real heavy single. Warmups are left out
  first when the day has other sets (Dec 23). Bodyweight
  exercises (no weight) only get Most reps. Most reps / Volume plots and a
  weight `<select>` dropdown were tried and dropped as not useful; a "last
  3 sessions" box above the log form and a single "Only <weight>"
  checkbox were dropped in favor of the chips.
- History list = one row per weight (Dec 2026, `renderHistorySetList()` /
  `historyWeightRowsHtml()`): two columns like a spreadsheet, the date on the left ("12/17/26",
  not bold, always two digits ("08/04/26") so the slashes line up, `historyColumnDate()`; "Thu, Dec 17" was tried first; a "4 sets · e1RM 253" summary was dropped as not
  needed) and its sets stacked on the right (`.history-day-sets`), rows kept
  tight, in set order grouped by weight in
  light grey normal-weight text ("205 × 5, 5"; warmups / failed sets are
  their own rows with their tag, PR trophy after the rep, notes in small
  text). Hairlines between days only. Each day has a tiny grey pencil at
  the right (the word "Edit" was tried first); tapping it or anywhere on the day opens that day
  (`historyOpenDate`, one at a time, reset per exercise) as the old one-
  set-per-row list, each set with a pencil and a red x, plus "Delete all N
  sets" under them (2+ sets, hidden while a weight filter hides some);
  the pencil becomes "Done" to close. Opened sets stay in the
  right column; the edit form takes the full width. The day being logged is always open this way, with
  no Done or Delete all (`liveHistoryDate()`, Dec 2026). Deletes are instant with an Undo toast
  (`deleteLogEntries()`). The pencil and the x were added because without them
  deleting took date > pencil > Delete set and nothing showed it was there.
  Previewed: one wrapped line per day (project files, previews/ui-research).
- Logged sets can be edited inline from an opened history day (pencil icon):
  `saveHistoryEdit()`. The edit form mirrors the log form: Weight / Reps
  as two equal fields, a chip row RPE 1-5 / Failed (RPE
  is one-at-a-time with tap-again-to-uncheck, Failed on/off), the note,
  then "Delete set" (red text, left) and Cancel / Save (right).
- Tapping a chart point opens its detail as a panel UNDER the chart
  (`.trend-tooltip`, no longer a dark bubble over the data) and draws a
  dashed guide line at that day (`wireTrendChart()`); tap again or tap the
  chart background to close. The tap also writes weight x reps ("295 × 3") by
  that day's marks in the chart itself (`.tap-rep-label`, removed on
  close; Dec 27, it said only "x3" and the weight was nowhere): every All
  sets dot, beside the dots on the roomier side, with close weights pushed
  apart (`sideLabels`; sets at the same weight share one label,
  "295 × 3, 1"), and over the Heaviest point, in place of its tiny rep
  count. Any mark with `data-rep-date` / `data-rep-label` gets one. Not on Est. 1RM (one estimate per day, not a set; tried and
  dropped). On exercise charts the panel is the date
  (plus the point's summary, e.g. "255 x 3") and a mini plot of that day's
  sets (`buildDaySetsMiniPlot()`: x = set order, y = weight, rep-band
  colors, "x5" above each dot; a plain scatter, no connecting line). The mini plot always shows the whole day,
  every weight; sets outside the current weight filter are faded. All sets
  day columns are one fixed width centered on each day.
- RPE in the estimate (Dec 22, 2026, `setOneRepMax()`): reps left in the tank
  count as done, then Epley. RPE 5 = 0 left, 4 = 1.5, 3 = 3, 2 = 4
  (`RPE_REPS_LEFT`), stopping at 12 reps in all (`RPE_MAX_REPS`). RPE 1
  (warmup), no RPE and the old effort tags add nothing. Every estimate from a
  logged set goes through it: this chart, Tools 1RM, % of Max, planned
  percents, and a program's starting maxes, tests and story. PRs don't use it.
  Nothing extra is stored, except that a program saves its starting and tested
  maxes as before. The point's summary names the RPE ("185 x 5, RPE 3").
- Tapping a set in the day panel's mini plot shows a small navy tag with its
  weight, reps and RPE (`toggleMiniSetTag()`): "295 × 3, RPE 4", with an old tag
  "295 × 3, Warmup", and "295 × 3" when there's no RPE. One
  at a time, tap again to hide.
- `buildTrendChartHTML()` spaces points by real calendar date, not by
  index, for every chart (exercise, bodyweight, nutrition). The y axis is
  on round steps (`niceChartScale()`: 230 / 240 / 250, not 234 / 244 /
  253) and the x axis shows month names at month starts over 50+ days,
  otherwise "Dec 6" dates. `opts.trendSpread` draws the points as small pale
  dots with a navy average line over them (`addTrendValues()`),
  on every line chart: the exercise charts (Est. 1RM, Heaviest - its dots
  keep their rep-band colors - Most reps; on those two the dots stay
  full-strength and the trend line is light grey behind them, `quietTrend`) and the Tools 1RM trend use
  `opts.trendSpread` (`LIFT_TREND_SPREAD`, 21 days, Joseph's pick): a bell-curve average of the
  days on both sides, so one odd day barely moves the line, and
  a past stretch can shift a little as new days come in. Weight and Calories
  do the same over 5 days (`BODY_TREND_SPREAD`, Dec 24, Joseph's ask: the
  trailing 7-day average they had zigzagged between weigh-ins). The numbers over
  the Weight chart are still the trailing 7-day average: a both-sides average
  lags at the newest day and made the weekly change read about half. Every trend line is drawn as a curve (`smoothPath()`).
  Until Dec 22, 2026 the lifts used a trailing 21-day average in straight
  pieces; that average only rounded, and a 10-day spread, were mocked up
  (previews/e1rm-rpe). All sets is a scatter and has none. Est. 1RM / Heaviest / reps charts (and the
  Tools 1RM trend) get a "▲ 19 lb since Oct 12" line above them
  (`chartChangeHtml()`, trend value when there is one); a big "253 lb"
  headline there was previewed and dropped. The Weight chart keeps a
  headline: "TREND WEIGHT 180.1 lb" + "▼ 0.5 lb this week · 3.6 lb since
  Oct 12" (`bodyweightHeadlineHtml()`). Mockups: previews/ui-research.
- `opts.goals` (Dec 24, the strength goals in the program builder): a dashed line
  from the trend's end to a ring on the last of `opts.dates`, labeled "365 × 1".
  A goal for more reps sits at the 1RM it takes. Flat goal lines were tried and
  looked like limits.
- Cardio history (Dec 2026, `renderCardioHistory()` / `cardioEntryText()`):
  same two columns as the lifting history - the date, then one grey
  row per session ("25 min · 3.1 mi · Zone 3", intervals "1 min Zone 3, 1 min
  Zone 4") with a small x to delete it (Undo in the toast). It used to show
  "08/04/2026" dates and "?m @ Zone 2" for a zone with no time.
- "This week" on the Weight chart only shows with a weigh-in 7 to 10 days before
  the latest. A day with no calories entered isn't on the Calories chart (Dec 23).
- Date labels share formatters made once (`HISTORY_DATE`): making one per date was
  most of the time a long chart took. Typing a weight redraws the list and chart
  only when the weight chips change.
- Long ranges label every 2nd / 3rd / 6th month (or just January) so the names
  never overlap, and "since Oct 12, 2025" shows the year when it isn't this one.
