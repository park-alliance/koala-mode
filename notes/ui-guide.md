# Screen checklist: easy to use, not vibe coded

Run every new or changed screen through this before opening a pull request.
What Joseph has already picked is in `design.md`, and it wins where the two
differ. The full guide, with sources and the list of what to fix, is private:
https://claude.ai/artifact/1B3ZL6QHpucyRHDYiYKvaL

1. Obvious what the screen is for, with one navy button for it (two at most).
2. The main thing works with one thumb, mid-set, without reading.
3. Everything you tap is 44 x 44 px, never under 28 x 28. Use invisible
   padding when it should look smaller (`--tap-l` in `style.css`; the `taps`
   check measures it).
4. Looks right with nothing logged, one entry, and years of entries. An empty
   screen says what will show up there and how to start.
5. Says something useful with no signal or when a save fails.
6. Deletes can be undone. Ask first only when they can't. Delete is never next
   to Save and never the filled button.
7. Reuses the app's buttons, rows, chips, text sizes and wording. A new style
   needs a reason.
8. Text is 11 px or larger, with contrast of at least 4.5 to 1.
9. No line of text that could be removed. Errors say how to fix it ("Enter your
   reps."), not what went wrong.
10. Nothing from a template: gradients, glows, emoji icons, cards inside cards,
    small all-caps labels over everything, doodles made by code.

Tap counts to protect, counting each tap as one and typing a number as one:
7 from opening the app to the first set of a new exercise, 1 to repeat a set.

Feel, for anything you can tap: a pressed look right away (`:active`), motion
under 0.3 seconds, and none of it under reduced motion.
