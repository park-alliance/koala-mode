# Sign-in screen and first-run setup

The Account section and Delete account are in `tools.md`.

- Sign-in screen: koala + "Koala Mode", Email / Password boxes with grey
  placeholder text (no labels; `aria-label`s), then two buttons
  (rounded rectangles, `--radius-control`) stacked - Sign In and an outlined "Sign in with
  Google" with the official 4-color Google "G" (inline SVG) - no "or"
  between them, and a lone "Sign up" link at the bottom
  (`#auth-toggle-mode-btn`). That link turns it into the sign-up page:
  "Create Account", the same Google button relabeled "Sign up with Google"
  (one popup call; Google creates the account on first use) and a "Back
  to sign in" link. Tried and dropped: "Need an account? Sign up" above
  "or", and a "New to Koala Mode?" section with side-by-side "Sign up with
  email" / "Sign up with Google" buttons.
  Errors are plain English (`friendlyAuthError()` maps Firebase's
  `auth/...` codes; a Google popup the user closed shows nothing), a
  "Forgot password?" link under the password (sign-in only) sends
  Firebase's reset email to the typed address and answers in a navy note
  (`showAuthMessage(text, true)`), and on sign-up the password placeholder
  reads "Password (8+ characters)" (`MIN_NEW_PASSWORD`; accounts made before
  Dec 22, 2026 may have 6 or 7 and still sign in). Creating an account with an
  email also sends Firebase's confirmation email and says so in a toast that
  names the address. Nothing is locked until it's confirmed.
- **Sign in with Apple** (Dec 2026): a black button under the Google one
  (`#apple-signin-btn`, `OAuthProvider('apple.com')` popup), hidden while
  `APPLE_SIGN_IN_ENABLED` in app.js is false. Turning it on needs the
  Apple Developer account, a Services ID + key, and the Apple provider
  enabled in the Firebase console. Required next to Google sign-in by App
  Review 4.8. In the native app it'll need a native sign-in plugin like
  Google does.
- Home Screen card (Dec 23, 2026): above the sign-in box, in iPhone browsers only
  (`showHomeScreenTip()`), since the Home Screen app needs its own sign-in. Joseph
  moved it from the bottom to the top and cut it to two lines, no "Not Now". From
  iOS 26 it adds the "..." button that Safari puts Share behind.
- First-run setup wizard (Dec 2026, `#setup-wizard`, `renderSetupWizard()`):
  shown on its own while a user has zero categories - `.setup-mode` on
  `#tab-log` hides the sub-tabs and Edit panel around it. Three
  steps with dots: (1) "Welcome to Koala Mode", list rows Push / Pull / Legs,
  Muscle groups, Start empty (each with a muted line listing its
  categories); (2) "Back | Your exercises | Next" with one row per category
  and its count; tap one for its exercises as check-circle rows A to Z
  (all on to start) plus a "More exercises" row that lists the rest of the
  preset library for it, unchecked; (3) optional "About you" - sex, height,
  bodyweight - then Done. Sex also picks which koala lifts on the
  splash (`splash.js`). Sex/height save to `profile` as they change; the
  bodyweight becomes today's weigh-in on Done, so the calorie goal seeds
  from it. Nothing else is written until Done; state is in memory
  (`setupLists` / `setupChecked`), and a re-render only resets it when the
  wizard first appears (`syncSetupWizardVisibility()`). Templates: one Legs
  category (Legs (Anterior) / (Posterior) were dropped), Deadlift only
  under Legs, no Jiu-Jitsu in Cardio. Start empty (`setupSkipped`, per page
  load) leaves the category list showing a one-line hint and a "New
  category" link. Replaced: the wizard living inside the category Edit
  panel (with its "<- Done" and Sign Out), sex/height asked first, white
  template boxes, and one long page of ~60 checkboxes with two "Accept
  Exercise List" buttons. A single long list with circles (option B) was
  mocked and not picked (project files, previews/first-run). A spreadsheet
  import could be a fourth row on step 1 later.
- First-time tour (Dec 2026, option A of previews/refine/5-first-time-tips;
  the inline tip cards of option B were not picked): `tour.js`. Once the
  setup wizard closes with categories made, step 1 spotlights the tab bar
  ("Your 4 tabs"), step 2 the categories; step 3 ("Log a set", on the Log
  Set button) waits for the first non-cardio set log opened from the Log
  tab. Navy bubble, dimmed rest, "N of 3 - Skip tour". Progress lives in
  localStorage `koala-mode-tour` (device-local; '1' / '3' / 'done'), so
  existing users and "Start empty" never see it.
