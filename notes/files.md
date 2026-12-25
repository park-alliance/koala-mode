# What each file in the repo is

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
- `splash.js` - share screen after a workout or program is finished (see notes/workout-finish.md); its drawings and lettering are in `splash/`
- `share-workout.js` - sends a saved workout as a link and opens one someone sent (see notes/share-workout.md); its page, `#shared-workout`, is outside the app shell
- `feedback.js` - Tools > Feedback: one box that sends a comment to a Google Form (see notes/tools.md)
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
