# Koala Mode (Workout Tracker)

Personal workout tracking PWA. Local folder is named `workout-tracker-app`; the
app itself, GitHub repo, and Firebase project are all named `koala-mode`.

## Where the notes live

`PROJECT_NOTES.md` has the current status. Everything else is in `notes/`,
one file per topic. Read only the files the task touches, not all of them.

| Read | Before working on |
|---|---|
| `notes/design.md` | Anything visual: colors, chips, icons, wording |
| `notes/ui-guide.md` | Adding or changing a screen: a 10-point check for ease of use and not looking vibe coded |
| `notes/data.md` | Stored data, Firestore keys, save/load code |
| `notes/references.md` | Designing or researching something new: saved examples on science, apps, app design, art |
| `notes/todo.md` | Picking what to do next; tabled ideas |
| `notes/app-shell.md` | Tab bar, sub-tabs, pop-ups and Undo, opening screen, date pickers, the hidden Review tab |
| `notes/workout-log.md` | Exercise pickers, Add Exercise, logging sets, effort, PRs |
| `notes/history-charts.md` | Exercise history list and every chart |
| `notes/plans.md` | Plan Workout, planned sessions, summary, share image, Programs |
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

Everything is plain HTML/CSS/JS, no build step, no framework:
- `index.html` - markup/shell
- `style.css` - styles
- `app.js` - all app logic (~300KB, single file - search it, do not read it whole)
- `firebase-init.js` - Firebase config + `auth`/`db` init
- `nutrition.js` - Weight & Nutrition > Log: the day page, Add Food, recipes (see notes/nutrition-calendar.md); loaded after `app.js`
- `food-presets.js` - about 330 common foods with USDA numbers per 100 g (`COMMON_FOODS`); loaded before `app.js`, never stored
- `import-layouts.js` - turns the different ways people lay out workouts, and typed notes, into one plain table for the import; loaded before `spreadsheet-import.js`
- `spreadsheet-import.js` - Tools > Data spreadsheet import (loaded after `nutrition.js`, see notes/tools.md)
- `programs.js` - Workout > Program sub-tab: multi-week programs (builder, schedule, Up next, finish story + share image); loaded after `spreadsheet-import.js`, uses app.js globals and the share-image canvas helpers
- `splash.js` - share screen after a workout or program is finished (see notes/plans.md); its drawings and lettering are in `splash/`
- `tour.js` - first-time 3-step tour after the setup wizard (see notes/sign-in-setup.md); loaded last
- `exercise-presets.js` - preset exercise library (`PRESET_EXERCISE_GROUPS`, ~200 names in 12 muscle groups) + `presetGroupsForCategory()`; loaded before `app.js`, never stored
- `sw.js` - service worker (network-first, saved copy when offline or after 5s; also caches the Firebase scripts, so keep their version in step with `index.html`)
- `manifest.json` - PWA manifest ("Koala Mode")
- `icon-192.png` / `icon-512.png` - app icons
- `link-preview.png` - the picture shown when the app's link is texted or posted (1200x630, `og:` tags in `index.html`)
- `widget/` - the koala, fox and wombat pictures for Joseph's projects Home Screen widget (see its README); not used by the app
- `icon-toolbox.png` - the Tools tab icon: the owner's own toolbox sketch (red fill, black outline, trimmed of spill), the only nav icon that's a PNG
- `scripts/generate_icon.py` - one-off local helper script
- `firestore.rules` / `firebase.json` - copy of the Firestore security rules (each user can only read/write `users/{their uid}/...`). The live rules are the ones Joseph published in the Firebase console on Dec 23, 2026, the same as this file. A new record name must be published there before it's merged (see `PROJECT_NOTES.md`).
- The original spreadsheet, its import script, and `data-seed.js` (the owner's real history) were removed from the repo since it's public - they're still in git history before that commit.
- `privacy.html` / `support.html` - standalone public pages (privacy policy and help, linked from Tools > Data > Account and needed for the App Store listing); support goes through GitHub issues until there's a dedicated email
- `tests/` + `.github/workflows/checks.yml` - automatic checks (made-up data, local Firebase); not loaded by the app
- `.claude/skills/modern-web-guidance/` - Google Chrome's web best-practices skill (Dec 22, 2026), installed with `npx modern-web-guidance@latest install`; don't hand-edit it. `skills-lock.json` records the version, `.mwgrc` turns off its usage reporting. Notes in `notes/` win where its advice differs
- `.gitignore` ignores `server.log` (local dev server log, not committed)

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
