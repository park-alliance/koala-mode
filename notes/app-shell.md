# App shell: tabs, navigation, dialogs, opening screen, dates, Review

Nav tabs, shown as an iOS-style bottom tab bar: Workout Log,
Weight & Nutrition, Tools, Calendar (plus Review, hidden). The Review tab's nav button is currently hidden
(`.hidden` on its `.tab-btn` in `index.html`) because it isn't in use - its
code, data and settings are untouched, so removing that class restores it. The bar is a normal flex child at the
bottom of a full-height flex column (`#app-shell { display:flex;
flex-direction:column; height:100dvh }`, `main { flex:1; overflow-y:auto }`),
**not** `position:fixed` - iOS Safari's fixed positioning jitters/floats
during scroll and toolbar show/hide as a home-screen PWA, so the fix was to
sidestep it structurally rather than patch around it. All tabs share that
one scroller, so `switchTab()` remembers each tab's place (`tabScroll`). `env(safe-area-inset-
bottom)` padding on the nav still handles the home indicator; viewport meta
tag has `viewport-fit=cover` for that to resolve correctly. Exercise/category
management and plan management were folded into the Log tab rather than
living on their own tabs.

No tab has a header row at all - no page title, no app name, no koala
(the bottom bar already says where you are; the Santa-cap koala is the app
icon and is on the sign-in screen). Each tab starts straight with its
sub-page tabs. A page title, a koala-only header, koala + name, "Koala
Mode" alone, and a full-width navy header band were all previewed and
dropped. Every tab has `.subtabs` underline tabs (selected label and underline in
the accent, hairline under the row; left-aligned at their own width with a
24px gap - they used to split the row into equal halves) for the tab's
sub-pages: Workout = Log / Plan Workout / Program (`#workout-subtabs`,
`showWorkoutPane()`), Weight & Nutrition = Log / History
(`#body-view-toggle`), Tools = 1RM / Data, Plates and Timer hidden (`#tools-subtabs`). Deeper
levels inside a sub-page (a category's exercises, an exercise's log form,
the plan editor, an active session) use a "<- Back" link plus a plain h2;
for a category's exercises and an exercise's log form the two share one
`.step-nav-row` ("<- Categories  Push", "<- Exercises  Bench Press")
instead of stacking. On the set-log page a thick rule (`.history-divider`)
separates the log form from History. The underline tabs are only
for switching sub-pages; outlined `.bg-option` chips are for in-page
filters and options.

- Review tab (labeled "Review" in the nav, `#tab-review` internally):
  customizable questions (activity, workout quality, water intake by
  default) - see `DEFAULT_REVIEW_QUESTIONS` in `app.js`. Grid is the only
  history view (List was removed - the grid's `<table class="habit-grid">`
  gained a trailing delete-icon column per row to keep that capability).
  Each question's answer chips render in a shared CSS grid
  (`renderReviewFormFields()`) with per-question `grid-column` offsets so
  every question's rightmost (best) option lines up in the same column,
  regardless of how many options that question has - a good day is
  tapping straight down the rightmost column. A dismissible one-time hint
  (`#review-gear-hint`, `initReviewGearHint()`) points at the settings gear
  icon until dismissed or used once.
- Offline support via service worker (network-first)
- Dialogs (Dec 2026): no browser `alert()` / `confirm()` / `prompt()`
  anywhere. `openDialog()` draws the iPhone versions: `showAlert()` (centered,
  OK), `askName()` (centered with a name field, Cancel / Save) and
  `confirmSheet()` (bottom action sheet, red action + Cancel; tapping outside
  cancels). They're async, so re-read stored data after the `await`. Deletes
  that can be put back (a set, cardio / nutrition entry, plan, saved program, empty category,
  exercise with no sets, review) skip the question and show an Undo toast
  (`deleteWithUndo()` / `showUndoToast()`); an exercise with logged sets
  still asks. Ending a program, or starting one over a running one, asks in a
  `confirmSheet()` (was "Tap again" on the button). A missing field shakes and gets a toast (`flagField()`).
- Opening screen (Dec 2026, `#boot-screen`, `setBootScreen()`): navy with the
  koala, up until sign-in is known and the data has loaded, so the sign-in
  page and empty lists don't flash. If loading fails it stays up with "Try
  again" - an empty-looking app could be saved over real data.
- No persistent top header bar (removed to save vertical space on phones).
  Sign Out lives in Tools > Data > Account (and the hidden Review tab's
  settings). It was also at the bottom of the Log tab's two Edit panels
  until Dec 2026, when it was removed there.
- Sideways-scrolling rows (a workout's exercise pills, the Add Exercise
  pills) can be dragged with a mouse too: `initMouseDragScroll()`.
- Date picker buttons: `initDatePickerButtons()` wraps each button + its `<input type="date">` in a `.date-picker-wrap` and lays the input invisibly over the button (`.date-overlay-input`, opacity 0.011, 16px font), so a tap lands on the real input and opens the native picker. Calling `showPicker()` on a hidden input from the button's click did nothing on iPhones (iOS Safari) and was replaced. The input's click still calls `showPicker()` for desktop Chrome; where that's blocked (the preview's cross-origin iframe) the field shows in place until a date is picked (`.date-fallback-input`).
- Every date picker button shows the selected date next to its calendar
  icon ("Today", "Yesterday", "Dec 9"), accent-colored when it isn't today
  (`syncDateLabel()`; set dates in code via `setDateValue()` so the label
  stays in sync). `handleDayRollover()` runs when the app returns to the
  foreground and moves any date still on the old "today" to the new day,
  since iOS keeps the PWA alive overnight.
- Date fields no longer show a "Date" label anywhere (the date picker
  itself makes that obvious) - just the bare `<input type="date">`, usually
  paired with that form's submit button via `.log-submit-row`.
- Shared link preview (Dec 22): `link-preview.png` plus the `og:` tags in
  `index.html` `<head>`. Plain koala without the Santa cap so it lasts past the
  holidays; option A of 3 built as the default (winter koala and koala + app
  screen were the others). Mockups and `make.js`, which draws them, are in project files,
  previews/link-preview. To change it, save the new picture under a new file name
  and update the tag, since chat apps keep the old picture for a while.

Leaving a text box (Dec 23): a tap anywhere outside it puts the keyboard away
and saves what the box saves on leaving, on every screen (`LEAVING A TEXT BOX`
in `app.js`). iPhones only did that for a tap on something that can be tapped.
A button gets its tap first; scrolling doesn't count. New text boxes need
nothing extra: save on `change` or `blur`, not only on Return. The clear x
(`.clear-text`, right after its input, hidden while the placeholder shows) is
one shared button for every box that searches: exercise search, Add Exercise,
Add Food, Add Ingredients.

Focus ring (Dec 23): only shows for keyboard use. Safari drew its blue ring on
the category, star or dialog button the app focuses after a tap, until a text
box had been used. A tap or click now sets `by-touch` on `<html>`, a key press
takes it off (`FOCUS RING` in `app.js`, matching rule in `style.css`). Keep
calling `.focus()` after a redraw: VoiceOver and keyboards need it.
