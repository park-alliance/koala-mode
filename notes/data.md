# Data storage (Firestore)

Read before changing any data shape, stored key, or save/load code. The three
rules for not corrupting real user data are in `CLAUDE.md`.

Auth: Firebase Auth, email/password or Google sign-in popup (`app.js` ~line 1890-1910).

Per-user data lives at `users/{uid}/appData/{key}`, one Firestore doc per key.
Each doc is just `{ value: <data> }` (four lists also have `order`, see below). Keys (`DATA_KEYS` in `app.js`):
`categories`, `exercises`, `logs`, `bodyweight`, `nutrition`, `reviews`,
`reviewQuestions`, `plans`, `activeSession`, `cardioCategory`,
`nutritionGoals`, `profile`, `programs`, `recipes`, `foods`.

`logs` and `nutrition` can carry on in `logs-2` to `logs-15` when one doc is nearly
full (see `storage-plan.md`). The app joins them: always go
through `getLogs()` / `saveLogs()`, never one doc.

`backup` and `backup-<record>` are the automatic backup of a long account, made and checked by
the app (see `storage-plan.md`). They aren't in `DATA_KEYS`. A new key is backed up by itself, but
needs its `backup-` name in `firestore.rules` too.

A new key also has to go in the list in `firestore.rules`: the checks run with that
file, which refuses other names. So do the live rules since Dec 23, 2026, so Joseph
has to publish the new list before a change with a new key is merged.

Outside `users/`: `feedback/{uid}-{1 to 200}` = `{ uid, text, at, done, email? }` (Dec 25, 2026), a
comment from Tools > Feedback. The number caps how many one account can store. Deleting the account
deletes them. `feedbackReaders/{uid}` (any content) marks who may read them all; the app never writes it.

`nutritionGoals` = `{ calorieTarget, protein, fat, carbs, calorieTargetSet?, estimated? }` (g targets for the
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
`estimated: true` means all four goals are still the app's estimate (macros scaled to
add up to the calories, `estimatedGoals()`): the Log page says so, and a change on
Tools > Data > About you recalculates them. Typing any goal removes it. Accounts whose
goals were set before Dec 23, 2026 don't have it and are left alone.

`nutrition` = `[{ id, date, meal, calories, protein, fat, carbs, name?, portions?,
amount?, recipeId? }]`. `meal` is null for a whole day; each number may be null (not
entered). The numbers are always what was eaten: for a recipe that's all the
`portions` together. The last four are only there since Dec 22, 2026, when known. `amount`
is the words for `portions` when they aren't just "2 portions": "2 bars", "250 g"
(`portionsAs()`); a weight in it is what Edit Food changes.

`recipes` = `[{ id, name, portions, ingredients: [{ name, amount, calories,
protein, fat, carbs }], cookedWeight? }]` - `cookedWeight` is as typed ("1850 g", "4 lb",
`readWeight()`), for logging it in grams; numbers are for the `amount` that went in ("2 lb",
only a label; may be empty). `recipeId` on a nutrition entry is just for the
list on Add Food; the recipe may be changed or gone. `favorite: true` only when starred. The common foods list is
not stored.

`foods` (Dec 23, 2026) = `[{ id, name, serving?, calories, protein, fat, carbs, favorite? }]`:
My Foods, numbers for one portion. `serving` is what the label says ("1 bar", "170 g",
"1 scoop (43 g)"); a weight in it lets the food be logged in grams. Matched to logged
foods by name, and its numbers win over the last logged ones; changing or deleting one
never touches past days. Two with the same name (two phones offline): the highest id
counts, and the other goes on the next save (`foodsWith()`).

Log ids come from `nextLogId()`: clock-based (ms) since Dec 22, 2026, 1, 2, 3...
before that. Never reused while the app is open, since Undo puts a deleted set
back by id, and two devices logging at once don't pick the same one. Missing docs read as a fresh
copy of the default (`dataDefault()`), never `DATA_DEFAULTS` itself.

`exercises` = `[{ id, name, category, favorite?, timed? }]`; `favorite: true` only when starred.
`timed: true` (Dec 24): it counts seconds, so `reps` of its sets are seconds. The sets themselves don't change.

`plans` = `[{ id, name, exerciseIds, favorite?, place?, targets? }]`. `place` (a number) is
your own order on the Workouts page, there once one has been dragged. `targets`
(optional, only stored when a plan has planned sets) =
`{ [exerciseId]: { unit: 'lb' | 'pct', sets: [{ weight, reps, warmup? }] } }`
- keyed by exercise id (a plan can't hold an exercise twice); `weight` is
lb, or % of the exercise's recent best e1RM when `unit` is `'pct'`;
`weight`/`reps` may be null (decide on the day); `warmup: true` only when
on. Plans without `targets` behave as before. Copy deep-copies it.
Sets typed in a program (Dec 24) have `rpe` (1-5, as in the log) and maybe `repsMax`
(`reps` to `repsMax`) with `weight: null`; the weight is worked out on the day, never stored there.
From "More tools" (Dec 24), each left out when not used: `add` (lb more each time every set is hit; no `rpe` then),
`rest` (seconds) and `with` (the exercise it's a superset with, on the first of the two) on the target, `amrap: true` or
`drop: true` (no reps) on a set. With only `rest` or `with` on sets that aren't planned, `sets` is `[]`: read those with
`planTargetRaw()`, `planTargetFor()` gives null as before. `unit: 'pct'` can be in a program too.
`byWeek: true` on such a target: only its reps were typed, so the program's RPE for the week is used in place of the stored one.

`programs` = `[{ id, name, startDate, status: 'saved' | 'active' | 'finished' | 'ended',
phases: [{ type, weeks }], pattern: [planId|null x7, workout order (older records: Mon first)], liftIds,
goals, goalReps?, moreGoals?, baseline, final?, done: [{ n, date, sets, prs, skipped? }], pins:
{ [n]: date }, missAck?, perWeek?, finishedAt?, sourceId?, dayNames?, dayPlans?, weekPlans?, weekOrder?, style? }]` - one active at a time.
`style` ('strength' | 'size' | 'hybrid', Dec 24) gives reps and RPE to exercises with none typed.
`goals` = `{ [exerciseId]: lb }` with `goalReps` = `{ [exerciseId]: reps }` (Dec 23): 225 lb for 5. No
reps (older programs) means a single. `moreGoals` = `{ [exerciseId]: [{ weight, reps }] }`
(Dec 24) has a lift's goals after its first; read them all with `programGoals()`. `baseline`, `final` and `tests` stay estimated 1RMs.
`dayNames` (name|null x7, same slots as `pattern`) is a day's own name.
`dayPlans` ({ exerciseIds, targets?, style? }|null x7; `style` is the workout's own flag, left out when it's the program's, also in `weekPlans` and `done`, Dec 24) is a day planned inside the
program, used in place of its saved workout every week.
`weekPlans` = `{ 'week-slot': { exerciseIds, planId?, targets?, only?, name?, today?, off?, turn? } }` (week from 0; `off: true`, with no exercises and `only`, is a week without that workout; `turn: 1 | 2` is the 2nd or 3rd of a workout that goes over 3 weeks, Dec 24)
(`today`: `[{ id, was }]`, exercises there that week only; the weeks after have `was` instead, or nothing when it's null)
is a day changed for that week and the ones after it, or just that week with
`only: true`. A planned set list in it may have `week` (from 0): typed for that very Deload week, so it isn't halved there. `name` is there only when it was typed. `weekOrder` = `{ [week]: [slot] }` is a week that does its days in another
order (`programWeekSlots()`); the slots themselves don't change, so goals,
names and later weeks still follow the day. `extended?` = `{ [week]: 'YYYY-MM-DD' }` (a running or past program only) is
a week given more days, and its new last day (Dec 23). A `done` entry gets `exerciseIds` (and `planId?`, `targets?`, `name?`) only when the
workout ended up different from what was suggested, `next` (exercise ids the weeks after start
from) when part of that was just for the day, and `logId` (its first set) when it was
counted without being started from the program. `programDay()` works out
each day from these; all are left out when unused, so older programs read as before.
The builder only saves (`status: 'saved'`: name, phases, pattern, liftIds,
goals, perWeek - no startDate / baseline / done). `skipped: true` in `done`
is a day passed over because its workout was deleted (see plans.md). Start on a saved one
(`programBegin()`) adds a new `'active'` copy with its own id, the chosen
start date, baseline from today's maxes and `sourceId` = the saved one's id;
the saved program stays for next time. Editing a running one rewrites its
`pattern`, `phases`, `weekPlans`, `weekOrder` and the `n` of each `done` entry together; no
new fields. Saved ones live in "Your programs"
on the Program home (open in place: weeks strip, week, start date, Start /
Edit / Delete); while one is running, "Your programs" under its overview
shows the same list, and starting another takes a second tap.
Sessions are numbered `n` in order (weeks x the pattern's non-null slots,
in slot order, or the week's own `weekOrder`). Since Dec 2026 there are no fixed days: new programs keep
the workout order packed at the front of `pattern`, and `days` / `pins` /
`missAck` on old records are ignored (left in place, never read). Projected
dates come from `done` + `perWeek` + today, never stored (`perWeek` = the
number of workouts since the one-screen builder; older ones may differ). `activeSession.today = [{ id, was }]` (optional) is what was
swapped just for today. `activeSession.program = { id, n }` (optional) ties a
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
- `syncWrite(key, value)` always takes the **entire** current array/object for
  that key. What it writes depends on the key:
  - `logs`, `bodyweight`, `nutrition`, `categories`, `exercises`, `plans`,
    `programs`, `recipes`, `foods` (`MERGED_LISTS`, Dec 22, 2026): it compares the list with the
    last synced one and sends only the items added or removed (`arrayUnion` /
    `arrayRemove`; an edit is both). So a phone that was offline no longer wipes
    out sets logged on another device. Leaving an item out of the array still
    deletes it.
  - An edited item lands at the end of the saved list, so `categories`,
    `exercises`, `plans` and `programs`, where order matters, also save `order`
    in the same doc (`{ value, order? }`): the ids, or category names, in the
    order to show them. Only there once needed; anything not in it goes last.
    `value` alone is still the whole list, so an older version of the app reads
    it fine, just in another order.
  - Exact copies of an item (same id, every field the same) are shown and saved as
    one (`withoutCopies()`, Dec 23). They used to make every save send the whole
    list, which could wipe out sets logged on another device.
  - The same item changed on two devices at once is saved as both versions
    (same id). In those four lists the app shows the one that arrived last and
    clears the other on the next save (`oneOfEach()`); the two edits aren't
    combined. If two devices each started a program, only the newest is active.
  - `getCategories()` also lists a category that's gone but still has exercises
    (renamed on one device while another added to it).
  - Everything else is a whole-doc overwrite, not a merge.
- Size limit: Firestore holds 1 MiB per doc, about 8,000 sets. `logs` and `nutrition`
  carry on in the next doc before that, up to 15 (about 90,000 sets). Any other
  full doc: the save is turned down and the app says so (`saveErrorText()`). An import that
  doesn't fit, or can't make the docs it needs, is refused up front (`makeRoomFor()`).
- Opening offline needs every doc in Firestore's local copy. Docs that don't
  exist yet (`programs`, `activeSession`) can't be told apart from "not on this
  device", so the ones the server said are missing are kept in localStorage
  (`koala-mode-missing-<uid>`) and read as their default. A new key added to an
  app people already use goes in `LATER_DOCS`, or a phone that updates and is
  then opened with no signal won't open. Only safe for keys in `MERGED_LISTS`.
- `activeSession` follows other devices (`followRemoteSession()`): a workout
  finished on one closes on the other. This device's own earlier saves also
  come back through there; `sessionSaves` tells them apart, so they're ignored.
- Signing out reloads the page (Dec 23), so nothing half-built or half-typed is
  there for the next account on that phone. Not after deleting an account, which
  has a message to show, or with no signal and no saved copy of the app.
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
  banner (`koala-mode-review-gear-hint-dismissed`), and which recent
  sets were finished (`koala-mode-finished-sets`).
