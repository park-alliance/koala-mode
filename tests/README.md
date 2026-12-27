# Automatic checks

They open the real app in a phone-size browser, use it like a person would, and
read back what was saved. They run on every pull request and on `master`
(`.github/workflows/checks.yml`). The app never loads anything in this folder.

Only made-up data: each check makes its own account on a local copy of Firebase
(project `demo-koala-mode`). Any other address the app tries to reach is
blocked and fails the check.

| File in `specs/` | Covers |
|---|---|
| `logging` | Log, edit, delete and undo sets, cardio, records, past days, renaming / deleting exercises |
| `workouts` | Saved workouts, doing one, finishing, closing the app halfway |
| `programs` | Building, starting, moving on, finishing, skipping, week weights |
| `splash` | The share screen after a workout or program: which cards, colors, the picture, the link |
| `share` | Sending a saved workout as a link, opening one signed in, signed out and new, broken links, pasting one |
| `parts` | A history or food list too long for one record: the next one, two devices, imports, no signal |
| `backup` | The automatic backup of a long account, the check after it, putting missing sets back |
| `sync` | Two devices, no signal, sign-out, the security rules, old records |
| `account` | Sign-up and setup, weight and food, deleting an account |
| `nutrition` | The day page, typed and spoken lines, several foods on one line, amounts, the common foods, saved foods, favorites, recipes and portions |
| `tools` | 1RM: the answer from your log, trying other numbers, opening the set log |
| `charts` | Tapping a dot on the exercise plots: weight x reps, readable and inside the chart |
| `data` | CSV export, CSV / Excel import, duplicates, undo |
| `import-samples` | About 50 made-up files in `import-samples.js`: the ways people keep workouts, and other apps' exports |
| `taps` | The rest timer and the small links in Workouts answer a tap about 44px tall; no focus ring after a tap |
| `feedback` | What Send posts to the form, and keeping the text when it can't be reached |
| `files` | What `index.html` and `sw.js` load exists and matches |

## Running them

Needs Node 22 and Java 21.

    cd tests
    npm ci
    npx playwright install chromium
    npm test

Quicker while writing one: `npm run emulators` in one window, then
`npx playwright test logging` in another.

## Writing one

- Start from `demo()` in `demo-data.js` and compare the whole saved list, not
  only the new entry, so a change that touches old history is caught.
- `account.saved('logs')` reads the server, not the screen. Use `expect.poll`,
  since saves arrive a moment later.
- In the app it is always Wednesday, Dec 16, 2026, 5:30 pm.
- `test.fail(...)` marks a known problem: it counts as passing while the
  problem is there, and fails once it is fixed, so the line gets removed.
- If a check fails because the app was meant to change, update the check in the
  same pull request.
- Not covered: how things look, real iPhones, Safari.
