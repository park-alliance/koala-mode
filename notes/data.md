# Data storage (Firestore)

Read before changing any data shape, stored key, or save/load code. The three
rules for not corrupting real user data are in `CLAUDE.md`.

Auth: Firebase Auth, email/password or Google sign-in popup (`app.js` ~line 1890-1910).

Per-user data lives at `users/{uid}/appData/{key}`, one Firestore doc per key.
Each doc is just `{ value: <data> }`. Keys (`DATA_KEYS` in `app.js`):
`categories`, `exercises`, `logs`, `bodyweight`, `nutrition`, `reviews`,
`reviewQuestions`, `plans`, `activeSession`, `cardioCategory`,
`nutritionGoals`, `profile`, `programs`.

`nutritionGoals` = `{ calorieTarget, protein, fat, carbs, calorieTargetSet? }` (g targets for the
macros; calorieTarget is a manually-set daily calorie goal, editable inline
on the Weight & Nutrition tab). `profile` = `{ sex, heightIn }`, captured
(optionally) in the first-run setup wizard - `heightIn` is total inches
(feet+inches is just the input UI, see `feetInchesToTotalInches()`). Neither
is displayed as its own metric; `computeMaintenanceCalories()` (Mifflin-St
Jeor, assumes a fixed age since the wizard doesn't ask for one) uses
`profile` + the latest bodyweight only to seed a smarter one-time default
for `nutritionGoals.calorieTarget` the first time enough data exists - a
separate visible "maintenance/exercise burned" bar was tried and scrapped
as too confusing, see git history if revisiting this. `calorieTargetSet:
true` means the target was typed by hand, so the estimate never replaces it.

Log ids are never reused while the app is open (`nextLogId()` keeps a high-water
mark), since Undo puts a deleted set back by id. Missing docs read as a fresh
copy of the default (`dataDefault()`), never `DATA_DEFAULTS` itself.

`plans` = `[{ id, name, exerciseIds, favorite?, targets? }]`. `targets`
(optional, only stored when a plan has planned sets) =
`{ [exerciseId]: { unit: 'lb' | 'pct', sets: [{ weight, reps, warmup? }] } }`
- keyed by exercise id (a plan can't hold an exercise twice); `weight` is
lb, or % of the exercise's recent best e1RM when `unit` is `'pct'`;
`weight`/`reps` may be null (decide on the day); `warmup: true` only when
on. Plans without `targets` behave as before. Copy deep-copies it.

`programs` = `[{ id, name, startDate, status: 'saved' | 'active' | 'finished' | 'ended',
phases: [{ type, weeks }], pattern: [planId|null x7, workout order (older records: Mon first)], liftIds,
goals, baseline, final?, done: [{ n, date, sets, prs, skipped? }], pins:
{ [n]: date }, missAck?, perWeek?, finishedAt?, sourceId? }]` - one active at a time.
The builder only saves (`status: 'saved'`: name, phases, pattern, liftIds,
goals, perWeek - no startDate / baseline / done). `skipped: true` in `done`
is a day passed over because its workout was deleted (see plans.md). Start on a saved one
(`programBegin()`) adds a new `'active'` copy with its own id, the chosen
start date, baseline from today's maxes and `sourceId` = the saved one's id;
the saved program stays for next time. Saved ones live in "Your programs"
on the Program home (open in place: weeks strip, week, start date, Start /
Edit / Delete); while one is running, "Your programs" under its overview
shows the same list, and starting another takes a second tap.
Sessions are numbered `n` in order (weeks x the pattern's non-null slots,
in slot order). Since Dec 2026 there are no fixed days: new programs keep
the workout order packed at the front of `pattern`, and `days` / `pins` /
`missAck` on old records are ignored (left in place, never read). Projected
dates come from `done` + `perWeek` + today, never stored (`perWeek` = the
number of workouts since the one-screen builder; older ones may differ). `activeSession.program = { id, n }` (optional) ties a
workout to its program; `programSessionTarget()` swaps in week-type weights
for key lifts only. A Test-week `done` entry also keeps optional `tests`
(`{ [exerciseId]: lb }`), so a lift tested twice in a week keeps the better
result. Test weeks write `baseline` (week 1) / `final` (last)
from the best non-warmup e1RM.

Log entries (`logs`) optionally carry `rpe` (1-5, how hard the set felt).
Sets from before Dec 2026 may have `effort` (`'warmup'` / `'working'` /
`'max'`) instead; it is left as logged, so read both (`isWarmupSet()`).

`cardioCategory` is a pointer (defaults to `'Cardio'`) to whichever category
name currently gets the cardio log form instead of weight/reps - it's kept in
sync automatically when that specific category is renamed (see
`renameCategory()` in `app.js`), so cardio detection survives a rename instead
of breaking on a hardcoded `'Cardio'` string.

Important behaviors:
- `syncWrite(key, value)` does a full `.set({ value })` - **whole-doc overwrite,
  not a merge**. Any write path must include the entire current array/object
  for that key or it will silently drop the rest of that user's data.
- `ensureSeeded()` runs once per user, gated by a `seeded` doc - new
  accounts start empty (the setup wizard fills in exercises). If the
  `seeded` doc is missing but categories/exercises/logs already exist, it
  only restores the marker and never overwrites data.
- `cloudData` is an in-memory cache kept live via Firestore `onSnapshot`
  listeners; `save*()` functions update the cache optimistically then write
  through to Firestore in the background.
- `db.enablePersistence({ synchronizeTabs: true })` in `firebase-init.js`
  gives offline read/write support (queued writes sync once back online);
  `syncWrite()`'s `.catch()` now also calls `showToast()` so a genuine write
  failure (not just offline) is visible instead of only `console.error`.
- `localStorage` (not Firestore) is used for a couple of device-local,
  non-synced bits of UI state: the rest timer (`koala-mode-rest-timer` - an
  end timestamp, not a tick count, so it recovers correctly after the tab is
  backgrounded/closed and reopened - see `saveRestTimerState()`/
  `loadRestTimerState()`; a timer that already ran out comes back at its
  default, 2:00 unless changed in the picker, not 0:00) and the Review tab's one-time gear-icon hint
  banner (`koala-mode-review-gear-hint-dismissed`).
