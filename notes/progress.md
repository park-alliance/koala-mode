# Progress tab (Lifts, Calendar)

Dec 2026, option A of previews/refine/1-tabs-progress: the Calendar tab became
Progress (`#tab-progress`, `progress.js`), with Lifts first and Calendar one
level down (see `nutrition-calendar.md`). Option B (Progress second, Tools
turned into a "You" tab) was not picked.

- **Lifts** (`renderLiftList()`): category pills (All + categories that have
  lifts), then a row per exercise: name, last date, a small 12-week line,
  estimated 1RM now, and the change over those 12 weeks. Most recently trained
  first. Up is green, down is grey, never red.
- The number is the recent-best 1RM (`recentBestOneRmSet()`: best set of the
  last 30 days, 10 reps or fewer preferred), so it matches Tools > 1RM and the
  set log's % of max. Each point on the small line is that same number as of
  that workout (`bestOneRmSet()`), so a light day doesn't dent it.
- Lifts with nothing in the last 12 weeks sit under "Not lately", without a
  line. Bodyweight exercises (no weight logged) and cardio aren't listed.
- **A lift's page** (`renderLiftPage()`): the 1RM and its change, the set
  log's plots (`renderExerciseChart()`: Est. 1RM / Heaviest / All sets, and
  the All / 1Y / 3M chip), then read-only history, 10 workouts and "Show all".
  "Log or edit sets" opens the set log.
- Tools > 1RM lost its trend chart; a "Bench Press over time" row there opens
  the lift's page.
- Nothing is stored; which page, pill and lift is open is in memory only.
