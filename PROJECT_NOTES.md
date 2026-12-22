# Koala Mode project notes (updated Dec 21, 2026)

Current status only. The rest is split by topic in `notes/`, so open just what
the task needs:

- Design direction: `notes/design.md`
- To-do list and tabled ideas: `notes/todo.md`
- App Store and iOS plans: `notes/app-store.md`
- What shipped and when: `notes/shipped.md`
- References to look at first (science, apps, app design, art): `notes/references.md`
- How each feature works: see the table at the top of `CLAUDE.md`

## What it is
A free personal lifting tracker web app (GitHub Pages + Firebase), used mainly
on an iPhone as a home-screen app. Tabs: Workout (Log / Workouts /
Programs),
Weight & Nutrition, Tools (1RM, Data; Plates and Timer hidden), Progress
(Lifts / Calendar).
The rest timer lives as tiny chips in the corner of every tab's sub-tab row.
Review tab hidden.

**Pause point, Dec 21:** every open feature PR (33-38, then 40-44) was merged together and
tested as one app, so `master` / the live app has everything in `notes/shipped.md`. Nothing
is waiting in a branch. Not yet tried on Joseph's own phone: Programs, the
corner timer and Next up.

## Working notes
- Merge PRs one at a time and retest; several PRs often touch the same
  screens and style.css
- Usage: bundle feedback into fewer messages, and start new threads for new topics
