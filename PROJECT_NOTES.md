# Koala Mode project notes (updated Dec 23, 2026)

Current status only. Everything else is in `notes/`, one file per topic: the
table at the top of `CLAUDE.md` says which to open for what. Start with
`notes/design.md` for design direction, `notes/todo.md` for the to-do list and
`notes/shipped.md` for what shipped.

## What it is
A free personal lifting tracker web app (GitHub Pages + Firebase), used mainly
on an iPhone as a home-screen app. Tabs: Workout (Log / Workouts /
Programs),
Weight & Nutrition, Tools (1RM, Data; Plates and Timer hidden), Calendar.
The rest timer lives as tiny chips in the corner of every tab's sub-tab row.
Review tab hidden.

**Pause point, Dec 21:** every open feature PR (33-38, then 40-44) was merged together and
tested as one app, so `master` / the live app has everything in `notes/shipped.md`. Nothing
is waiting in a branch. Not yet tried on Joseph's own phone: Programs, the
corner timer and Next up.

## Before adding a new saved record
The strict Firebase rules went live Dec 23, 2026 (same as `firestore.rules`). The live
app can only save under the record names listed there. **Before merging a change that
adds a name** (a new `DATA_KEYS` entry, a `backup-` copy, more parts of a list): add it to
`firestore.rules` in that PR, and have Joseph publish that file in the Firebase console.
Otherwise it won't save. The checks can't catch this: they use the repo's copy, not the
live rules. New fields inside existing records are fine.

## Working notes
- Merge PRs one at a time and retest; several PRs often touch the same
  screens and style.css
- Usage: bundle feedback into fewer messages, and start new threads for new topics
