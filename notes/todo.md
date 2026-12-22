# To-do and ideas

App Store and native iOS plans are in `app-store.md`.

- **IMPORTANT: room for more than about 8,000 sets** (Joseph, Dec 22: on the
  list as important, not started). All sets are in one Firestore doc, `logs`,
  which fills up at about 8,000 sets, roughly 2 years at 80 sets a week. Once
  it is full the app says so and new sets don't save. To see how close an
  account is: Tools > Data > Export and count the Set and Cardio rows. Plan (it
  replaces an earlier idea to split the history by year):
  1. Old sets never move. When `logs` is nearly full, new sets go into a second
     doc, `logs-2`, then `logs-3` and so on.
  2. The app reads them all into the same `getLogs()` list, so no screen changes.
  3. An edit or delete goes to the doc that set is already in. `MERGED_LISTS`
     already works out what was added and removed, so this is mostly in
     `syncWrite()`.
  4. Ship the reading part a week or two before the writing part, because a
     phone still on the old version would not show sets in `logs-2`.
  5. Try it past 8,000 made-up sets on a second account, offline and with two
     devices, before it goes near the owner's.
  6. Add `logs-2` and so on to `firestore.rules` and publish them first.
- Weight & Nutrition, next ideas (Dec 22; pictures in project files,
  previews/nutrition): your usual meals greyed in on the day, one tap to confirm
  (B3); a weekly check-in with the average day against the target and the weight
  trend (B5); looking foods up online and scanning barcodes (B6), which fits
  better in the App Store version. An entry takes about 130 bytes, so
  `nutrition` holds about 8,000 foods, 4 or 5 years at 5 a day; the plan above
  for `logs` works for it too
- **Before sharing the app as a public test** (safety check, Dec 22; details,
  console steps and test results in the "Is Koala Mode safe to share as a public
  test?" doc, https://claude.ai/artifact/3aD8pz49m8ee9HUjFVqNYK).
  Before inviting a small group:
  - [ ] Joseph: publish `firestore.rules` in the Firebase console. The copy in
        the repo is tighter than what was there before, and the live ones have
        not been looked at
  - [ ] Joseph: check the Firebase plan. If it's Blaze, set a budget alert
  - [ ] Joseph: pick a private email or form for feedback, then add it to
        `support.html` and `privacy.html` (both only offer public GitHub issues)
  - [ ] Joseph: try Sign in with Google from the Home Screen icon on an iPhone,
        and see if the reset and confirmation emails land in spam
  - [ ] Tell testers it's a test with no backups, and to export now and then
  Before posting the link publicly:
  - [ ] Joseph: decide about the old workout history. The original spreadsheet
        is still in this public repo's first commit. The cleanest fix is a new
        repo without the old history
  - [ ] Turn on Firebase App Check (console setup plus a small code change)
  - [ ] Joseph: in the console, set the minimum password length to 8 and turn on
        email enumeration protection
  - [ ] Saved workouts, programs, exercises and categories: an edit made offline
        overwrites the whole list, so it can erase one added on another device
        (`MERGED_LISTS` in `app.js`; logged sets are safe)
  - [ ] Deleting an account while a second device is open: that device can save
        a set back to the server afterwards
- Spreadsheet import, first pass (shipped Dec 21): Tools > Data (was
  "Export") > "Import from a spreadsheet". Excel or CSV, read in the browser;
  match columns, match exercise names to your list or the library, review,
  import, undo. Screens in project files, previews/import. Next ideas: a
  Google Sheets picker (needs Google's app review), cardio rows, one sheet per
  exercise layouts, JSON backup restore (old code in PR 15's first commit)
- (Shelved, not a to-do: a "last
  time" line + next-weight suggestion on the set log was mocked up Dec 21 and
  shelved: the history plot already covers it. Mockups in project files,
  previews/last-time)
- Retire the Christmas theme after the holidays (no date set); a spring
  theme comes next (keep navy, grey round pills and the hand-drawn icons)
  - Spring look picked Dec 22: BC3 (sun and clouds on the left of the header,
    cherry blossom branch on the right, falling petals, pale blue background,
    pink PR trophies, sky blue sign-in). Not built. Keep the winter theme
    until Joseph says to switch. The koala in it is a stand-in for his own
    drawings. Mockup and the code that draws it are in project files,
    previews/spring (option-BC3.png, source/spring.js)
- Koala art: waiting on Joseph's hand-drawn versions of the reference set (see
  `design.md`), then decide which screens get them
- Muscle map (tabled Dec 21): a cute sketched body, front and back, whose
  muscles turn red based on what was trained. Joseph likes the idea, but the
  drawing needs more work to look right and it might clutter the app. Mocked:
  3 drawing styles (icon sketch, marker scribble, buff koala) and 4 places
  (workout summary, share image, program week, program finish story). None
  picked. Mockups and the drawing code are in project files,
  previews/muscle-map
- Spreadsheet import could also be offered as a fourth row on the setup
  wizard's welcome screen
- Still open from the Dec 21 UI rounds (details in `shipped.md`): Workout home
  "Last 7 days / Up next" (mocked, no decision), dark mode (waits until closer
  to the App Store launch), rest per exercise in plans
- Progress tab (tabled Dec 22): built, then taken out because Joseph doesn't
  want it to replace the Calendar tab yet. Lifts list (est. 1RM, 12-week trend
  and change) plus a page per lift. The code is commit ef9fa36 in PR 60's
  history; screens in project files, previews/refine/built-progress.png
- Import of the app's own export drops RPE, Failed and warmup tags, so a failed
  set can come back as a PR. Needs columns for those in the import
- Text contrast a little under the usual 4.5 to 1: corner timer time, 3 Mo /
  Year when not selected, red Remove / Delete account text, green chart change
  (found Dec 22 with a scan; colors left alone)
- Streamline mockups 5 (tick exercises on one page when building a workout) and
  6 (cardio laid out like the set log): shown Dec 22, not picked yet
  (project files, previews/streamline)
