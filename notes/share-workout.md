# Sharing a workout (Dec 25, 2026)

Joseph asked for "a share workout feature". Read as sending a saved workout to someone,
who saves a copy of their own. The picture of a finished workout is something else: `workout-finish.md`.

- The share arrow by an open workout's pen (Workouts) opens the phone's share menu with a
  link (`shareWorkout()`), or copies it where there's no share menu.
- The whole workout is in the link after `#w=`: no new saved record, no Firebase rules, nothing
  uploaded, no way to take a link back or see who opened it. The format is at the top of `share-workout.js`.
  Links people sent have to keep working: change the version (last character) rather than the format.
- Sent: the name, exercises with their categories, and planned sets (reps, RPE, % of max, + lb each time,
  rest, supersets). Not sent: planned weights in lb, the star, your history.
- The link opens a full page (`#shared-workout`), signed in or not. Signed out it says "Sign In to
  Save It" and is there again after signing in, since the address keeps it. For someone new,
  saving takes the place of the setup wizard and its tour.
- Saving (`saveSharedWorkout()`): an exercise with the same name is used as it is (capitals, spaces
  and hyphens don't count). The rest are tagged New and added, to the same category, else one of yours
  for that muscle, else a new one. A taken workout name gets a 2. Nothing you have is changed.
- On an iPhone a link opens in Safari, never in the Home Screen app, which has its own
  sign-in. Signed in with the same account it shows up in both. Or copy the link and use
  + New > Paste a Shared Link in the app.
- What's in a link is checked piece by piece (`readSharedWorkout()`): anyone can type one.
- The row of links under the exercises has no room for a fifth word on a phone.
