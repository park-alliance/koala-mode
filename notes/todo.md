# To-do and ideas

App Store and native iOS plans are in `app-store.md`.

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
- **Workout history size limit (needs Joseph's OK, it changes stored data):**
  all sets are in one Firestore doc, which fills up at about 8,000 sets, roughly
  2 years at 80 sets a week. To see how close an account is: Tools > Data >
  Export and count the Set and Cardio rows. Recommended plan:
  1. One doc per year, `logs-2026` and so on, next to `logs`. The app reads them
     all into the same `getLogs()` list, so no screen changes.
  2. `saveLogs()` sorts each change into its year. `MERGED_LISTS` already works
     out what was added and removed, so this is mostly in `syncWrite()`.
  3. Move old sets once per account, online only: write the year docs, read them
     back, compare the count, and only then empty `logs`. Keep a copy in
     `logs-backup` until it has run fine for a month.
  4. Phones still on the old version would show an empty history, so ship the
     reading part first and the move a week or two later.
  5. Try it on a second account with made-up data before the owner's.
- Import of the app's own export drops RPE, Failed and warmup tags, so a failed
  set can come back as a PR. Needs columns for those in the import
- Text contrast a little under the usual 4.5 to 1: corner timer time, 3 Mo /
  Year when not selected, red Remove / Delete account text, green chart change
  (found Dec 22 with a scan; colors left alone)
- Found while writing the checks (Dec 22), not fixed:
  - `manifest.json` is empty, in the repo and live. It should hold the app name,
    icons and full-screen setting. The check for it is marked as a known problem
  - In a planned workout, tapping Next right after the last set (before that
    save has come back) flips to the previous exercise and forward again, and
    clears anything typed: `followRemoteSession()` treats this device's own
    earlier save as a change from another one
