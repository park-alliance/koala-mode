# Koala art and the finish screen: how we got here (Dec 22, 2026)

A short record of the long thread that made these. How the screen works now is
in `workout-finish.md` ("Splash / share screen" and "Finish on the Log"); the art
direction is in `design.md`.

## What was made
- Crayon koala mockups (style reference: Bears Gratitude), then a set Joseph
  approved: "we will use them".
- The finish screen, live (PRs 88, 89 and the Finish button's own): opens after
  a workout or a whole program. A deck of three cards to shuffle, three color
  buttons, one Share button.
- Photo (Dec 23): a picture of yourself, taped onto the third card. A camera
  icon sits in the frame until there is one, never a drawn stand-in person.
- Finish at the top right of the Log, so a workout that wasn't planned gets the
  finish screen too.

## What Joseph decided
- The first two cards: "Workout complete" (high five) first, then your PRs with your own
  koala lifting. The girl for Female in the setup, and always smaller than the guy.
- Colors: dark blue, light blue, pink. Buttons centered above Share.
- One Share button that also copies the link, as Strava does. No header.
- Cards shuffle like stacked photos in iMessage.
- Sets less than 4 hours apart are one workout.
- Paused, not dropped: yellow, eucalyptus green, the group facing the camera.
- Turned down: checkered see-through picture, middle blues, gradient or
  brighter rays (too busy), six cards to swipe, a separate Copy link button.
- Show mockups as plain pictures in the thread, not on the picker page.

## Where things are
- In the app: `splash.js`, `splash/`, checks in `tests/specs/splash.spec.js`.
- Project files: `koala-art/` (`crew-and-splash/final-set/` is the chosen set,
  `source/` draws it), `previews/splash/` (screens and the shuffle video).
- Gallery: https://claude.ai/artifact/Ky2ogwJaewhQvJZg9vBcDN (earlier rounds;
  the final set isn't in it).

## Still open
- Joseph hand-draws the art; the drawings in the app are stand-ins. Save his
  over the files in `splash/` with the same names and sizes.
- Not tried on a real iPhone: Share to Messages and Instagram, taking a
  photo, the copied link, how smooth the shuffle feels.
- A website can't open Instagram Stories directly, only the iPhone's share
  menu. The App Store version could (`app-store.md`).
