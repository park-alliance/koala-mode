# Koala Mode (Workout Tracker)

Personal workout tracking PWA. Local folder is named `workout-tracker-app`; the
app itself, GitHub repo, and Firebase project are all named `koala-mode`.

## Where the notes live

`PROJECT_NOTES.md` has the current status. Everything else is in `notes/`,
one file per topic. Read only the files the task touches, not all of them.

| Read | Before working on |
|---|---|
| `notes/files.md` | Finding which file holds something, or adding or removing a file |
| `notes/design.md` | Anything visual: colors, chips, icons, wording |
| `notes/ui-guide.md` | Adding or changing a screen: a 10-point check for ease of use and not looking vibe coded |
| `notes/data.md` | Stored data, Firestore keys, save/load code |
| `notes/references.md` | Designing or researching something new: saved examples on science, apps, app design, art |
| `notes/todo.md` | Picking what to do next; tabled ideas |
| `notes/app-shell.md` | Tab bar, sub-tabs, pop-ups and Undo, opening screen, date pickers, the hidden Review tab |
| `notes/workout-log.md` | Exercise pickers, Add Exercise, logging sets, effort, PRs |
| `notes/history-charts.md` | Exercise history list and every chart |
| `notes/plans.md` | Saved workouts (Plan Workout) and doing a planned one |
| `notes/share-workout.md` | Sending a saved workout as a link, and saving one someone sent |
| `notes/programs.md` | Programs: builder, weeks, goals, swaps |
| `notes/workout-finish.md` | Workout summary, Finish on the Log, share screen |
| `notes/finish-and-share.md` | The koala art and finish screen: what was decided, turned down, and is still open |
| `notes/tools.md` | 1RM, Plates, export, import, account, rest timer |
| `notes/nutrition-calendar.md` | Weight & Nutrition, Calendar |
| `notes/sign-in-setup.md` | Sign-in, Sign in with Apple, first-run setup |
| `notes/app-store.md` | App Store launch, native iOS features |
| `tests/README.md` | Any code change: the automatic checks that run on every pull request, and how to add one |
| `notes/storage-plan.md` | How sets and food carry on in more records past about 8,000 sets |
| `notes/shipped.md` | Only to look up when or why something shipped |

Keeping them useful: when a feature or decision changes, edit its topic file
in the same PR. Keep this file and `PROJECT_NOTES.md` short, since every
thread reads them. A new topic gets its own file and a row in this table.

## Working with Joseph

- Joseph uses voice-to-text: read for the meaning, not the exact words.
- Mock up options to compare before building a visual change.
- No em dashes in any generated text (UI copy, code, docs); use a hyphen.

## Accounts / Repo

- GitHub: `park-alliance/koala-mode` (https://github.com/park-alliance/koala-mode), branch `master`
- Firebase project: `koala-mode` (Auth + Firestore), config in `firebase-init.js`
- Owner account (real data, treat carefully): the repo owner's own sign-in. No email or personal data is kept in this repo (it's public).
- Local `gh` CLI is authenticated as `park-alliance`

## Structure

Plain HTML/CSS/JS, no build step, no framework. `app.js` is most of the app
in one large file: search it, do not read it whole. `index.html` and
`style.css` sit beside it. What every other file is: `notes/files.md`.

## Data safety (full detail in `notes/data.md`)

Always pass `syncWrite(key, value)` the entire array/object for that key.
Anything left out is deleted from that user's data (some keys overwrite the
whole doc, the lists in `MERGED_LISTS` send what changed).

**Rules of thumb to avoid corrupting real user data:**
1. Adding fields to objects inside stored arrays: fine, but read code must
   tolerate missing fields on old records (`item.newField ?? default`) rather
   than assuming a migration happened.
2. Renaming a `DATA_KEYS` entry or a field name breaks reads for existing
   users until a migration is written - avoid unless necessary.
3. Test structural/destructive-feeling changes against a second, non-owner
   test account rather than the owner's real account.
