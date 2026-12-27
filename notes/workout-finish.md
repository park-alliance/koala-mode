# Finishing a workout: summary, Finish on the Log, share screen

What the koala art should be is in `finish-and-share.md`.

- Workout summary: tapping Finish Workout on a planned workout shows a
  summary in place of the session (`finishSession()` /
  `renderWorkoutSummary()`, `#log-session-summary`): plan name and date,
  then time, sets and PR count (an "lb lifted" volume stat was tried and dropped),
  a trophy row per exercise that hit a PR, and each exercise's sets in the
  calendar day panel's format (`calExerciseLinesHtml()`, shared). "Done"
  goes back to the plan list. `activeSession` now carries optional
  `startedAt` (ms) and `logIds` (sets logged during it, via
  `noteSessionLog()`), and `completedAt` (ms per exercise, parallel to
  `completed`, null when not done; set by `setSessionDone()`). The
  session header shows the minutes so far (`renderSessionStartedLine()`)
  and each checked-off cardio exercise's pill its own minutes (lifts show
  their sets, "3/3", since Dec 27) - from the
  previous check-off or the start (`sessionExerciseMinutes()`) - as
  small "11 min" straight away (a navy pill
  "✓ 11 min · 29 total" flashing first was dropped; a sticky always-on
  header clock was previewed and not wanted); a session started before those existed falls back to
  that day's sets of the plan's exercises and shows no time. A duration
  over 5 hours (session left open) is hidden. Nothing is stored for the
  summary itself. Exit still ends a session with no summary.
  Workouts logged straight from the Log tab (no plan) get the same summary
  from a "Today" row under the category list (was "Today's workout" until Dec 2026)
  (`todaysWorkoutRowHtml()` / `openDirectWorkoutSummary()`; today's sets
  not in the active session, `directWorkoutLogs()`), titled by its
  categories ("Push + Legs"), no time, plus a "Save as plan" link (inline
  name field prefilled with that label, `saveWorkoutAsPlan()`) that saves
  the exercises in the order they were done. Once a plan with exactly
  those exercises in that order exists, the link is replaced by "Saved as
  plan ..." (checked live, nothing stored). The row stays all day and always
  shows the latest sets. The summary
  after Finish shows only the sets of that workout.
- Finish on the Log (`syncLogFinish()`, Dec 22, Joseph's ask): the same
  "Finish" as in a planned workout, at the right end of the search line and of
  an open exercise's title line. It shows from the first set, opens the splash
  and goes away; another set brings it back. It collects the sets logged less
  than 4 hours apart (`currentWorkoutLogs()`, by when they were logged, which is
  the set's id), so two workouts in one day stay apart, one past midnight
  stays whole, and sets typed in for another day are left out. After 4 hours
  without a set it's gone. Which sets were finished is kept on that phone only
  (`koala-mode-finished-sets` in localStorage). Hidden while a planned workout
  is running. It replaced a big "Finish workout" button under "Today".
- Splash / share screen (Dec 22, `splash.js`, `#splash`): opens by itself when
  a workout (planned, or Finish on the Log) or a whole program is finished, nowhere else. Swipe between three
  cards (or tap the one behind), pick a color, Share; Done goes to the summary. The summary's "Share
  Image" button opens it again (also from the "Today" row).
  - Three color buttons under the cards: dark blue, light blue, pink. The last
    one picked is kept in localStorage (`koalaSplashColor`), on that phone only.
  - First card: the high five. Second: your own koala lifting, the girl for "Female" in the setup, else the guy
    (also when setup was skipped; there's no other place to set it yet).
  - Workout: "Workout complete" with time, sets, PRs. With PRs the lifting
    card shows them instead: one PR has its weight big; more make a list (3,
    then "+ N more"), heaviest PR per exercise.
  - Program: "Program complete" on both. The last workout shows only this
    one, then the finish story from its second card.
  - The cards are 1080x1920 canvases and are shared exactly as shown, file only
    (a title or text can hide iOS "Save Image"); download where sharing files
    isn't supported. The crayon look is done pixel by pixel
    (`splashCrayon()`), since Safari has no canvas filters.
  - The cards are a deck: the one behind sticks out, slightly tilted, and a
    swipe slides the front one out and in behind it, like stacked photos in
    iMessage (Joseph's ask). It follows the finger (`syncSplashPage()`); with
    reduced motion on they just change places.
  - Photo (Dec 23, Joseph's ask): the third card has a print taped to it, with
    the high five under it and a round badge for the workout (the photo frame he
    approved, see `design.md`). A camera sits in it until you take or pick a
    photo. No camera button on the other cards (Joseph's ask): on the empty frame
    the main button says "Add photo", so it's never shared empty, and once there
    is a photo a small Photo button next to Share swaps it. The frame follows the
    photo's shape, from 4:5 to 6:5. The photo stays on the phone, isn't saved,
    and is gone after Done. The phone's own menu offers the camera or the
    library (`accept="image/*"`, no `capture`; Android also gets `android/allowCamera`, a
    known workaround, since Chrome on Android 14+ leaves the camera out).
  - Colors centered above a full-width Share (Joseph's pick over colors on the
    left and Share on the right), Done at the top, no heading. One button, since the phone's own menu already has
    Instagram, Messages, Save Image and Copy.
  - A picture can't be tapped, so Share also copies the website's address to
    paste in a text or Instagram's link sticker, as Strava does.
  - Drawings are `splash/*.webp`, see-through, drawn at their own size:
    replace a file to replace the art. Lettering is Darumadrop One (SIL OFL).
  - Replaced the navy share image with one row per exercise. Paused: yellow
    and eucalyptus green backgrounds, the group looking at the camera, the
    see-through picture. Turned down: middle blues, gradient or brighter rays
    on dark blue. Six cards to swipe, one per color and drawing, was too many.
