# Design direction and style

Read before changing anything visual.

## Direction

- Prompts and deletes work the way most iPhone apps do
- Consistent flow across tabs; plain list rows over big tiles or cards
- Round grey pills for choices/filters (plan filters, meals, 1RM lifts, timer
  presets, % of Max, RPE, Filter/Plot, edit-set RPE,
  a saved workout's % of Max, setup wizard)
- Pills are only for chips you pick from. Every action button is a rounded
  rectangle, sign-in included (option B of 3, Dec 22, previews/button-shapes)
- Square chips for annotations/labels: set-log Attributes (Set, date, Note,
  Failed), history tags
- Navy main color; hand-drawn icon style (black outline, red fill);
  winter/Christmas theme with the original light header (keep it)
- Prefers mockups to compare before building; keep things simple and
  uncluttered; dislikes "or" dividers and extra labels
- Set log keeps its row labels (% of Max, RPE, Attributes) and the small Log
  Set at the end of the Attributes row. A version with no labels and a big
  full-width Log Set was built and turned down (Dec 22, commit 8b46687 in PR
  60's history)
- Koala art direction (Dec 22): crayon texture, no outlines, light flat
  backgrounds, a different koala for each moment (finish, PR, rest day,
  opening, empty lists...). Joseph is keeping the reference set and will
  hand-draw the same images; use his drawings in the app, not the reference
  ones. Don't build it in until he says so. One exception: the splash after a
  workout or program uses reference drawings as stand-ins until his are ready
  (Dec 22), in light blue, dark blue and pink; the girl
  koala is always smaller than the guy. Gallery:
  https://claude.ai/artifact/Ky2ogwJaewhQvJZg9vBcDN, files in project files,
  koala-art. Replaces the earlier mascot redesign, which was dropped
- Koala's crew (Dec 22): girl koala (smaller, big ears, teal bandana, gum
  leaf), fox, wombat, echidna and the bird. Joseph approved the characters,
  the year-end cards and four workout complete splashes: the pile, weight
  counted in koalas, high five, and New best with a sunburst (the favorite).
  New best comes in yellow and navy. Also approved: a taped-on photo frame
  for the user's own gym photo, with a koala drawing when there is none, and
  a clear-background sticker.
  Grainy crayon is the material, on a navy background too (keep the
  characters clean, no dark-paper specks); loose strokes, oil pastel, cut paper and colored pencil were turned down. Reference images
  only, same rule as above. Files and marks: project files,
  koala-art/crew-and-splash (approved ones in keepers/)

## Style details

- Text colors that sit on grey or tints pass 4.5 to 1 (Dec 23): `--muted` #5e6a76,
  `--danger` #d32d25, green chart change #2a7f51.

- Corners come from three variables in `:root`: `--radius-control` (10px,
  buttons and fields), `--radius-panel` (14px, cards and pop-ups),
  `--radius-compact` (8px, square chips, icon buttons, small inline fields).
  Use these, not new numbers; only tiny tags, bars and calendar cells keep
  their own. Pills everywhere and softer 14px buttons were not picked.
- Winter theme (Dec 2026): snow-white cool-grey base (`--bg #f3f6f8`),
  navy accent (`--accent #1e3a64`, also the theme color and icon
  background; an evergreen version was previewed first and swapped for navy) and cranberry (`--berry #c8364b`) used sparingly - the
  koala's Santa cap, PR trophies and half the PR-burst lines. Was purple
  (`#6c5ce7` / `#4e3ec9` / `#f1efff`) before; the `:root` block in
  `style.css` notes how to go back. Charts and plates read `var(--accent)`
  etc. instead of hardcoded hex, so the palette lives in one place. The
  koala mascot is an inline SVG (`.koala-mark`) on the sign-in screen and, small (`.koala-in-btn`), inside the Log Set button (`.log-set-btn`; it sat at the right of the set-log nav row briefly first) (the sign-in screen also gets a gentle CSS snowfall,
  `.auth-snow`, off under reduced motion); `scripts/generate_icon.py`
  draws the same cap on the app icon. Christmas lights along the top of the
  bottom tab bar were tried and removed. A Christmas header now runs
  across the top of every tab instead (`.xmas-deco` as the first child of
  `main`): a repeating string of small red / gold / blue / green bulbs
  (an SVG data-URI tile, `.xmas-lights`) and a dozen faint snowflakes
  drifting down behind the sub-tabs (`.xmas-snow`, still under reduced
  motion). No koala in it - koala-only, koala + snow, koala + trees and
  koala + lights headers were previewed. Remove the div + its CSS block
  after the season. "Over
  target" states (e.g. a macro bar past its goal) use `--accent-dark`
  (`#11233f`, a darker shade of the same navy), never red - tried red
  first and it read as an alarming error state rather than "you went a bit
  over," which isn't actually bad. Same reasoning killed an earlier
  red/orange/green multi-segment calorie bar entirely: matching real
  nutrition apps (MyFitnessPal, Cronometer), calories now render as one
  plain bar like every other target, not a special-cased mini dashboard -
  numbers over colors when something needs to convey more than "how full."
- Few layers: forms, the 1RM tool, the nutrition day and the plan list sit
  straight on the page (no card around them); sections are split by
  spacing or a hairline, and plan groups are a plain muted label, not a
  tinted bar. `.primary-btn` is solid accent so each screen's main
  action (Log Set, Log, Add Food, Start) is the one strong thing;
  plan rows have one Start button with Edit/Copy as quiet text.
- Icons are inline SVGs, not emoji. Most are monochrome line icons
  (`stroke="currentColor"`, no fill). The owner sketched replacements
  (Dec 2026) and these follow the sketches in a hand-drawn style: the
  Workout (red barbell: straight bar, big plates and collars, option C of
  previews/refine/7-barbell-icon, Dec 2026, so it no longer reads as an H), Weight & Nutrition (red flame, navy shadow),
  Tools (the sketch itself, `icon-toolbox.png`) and Calendar (red with
  white day squares) tab icons are full-color - black outline, red fill -
  and stay in color on inactive tabs (the bold label marks the active one - drawn with
  `-webkit-text-stroke`, not font-weight, and every label is
  `white-space: nowrap` at `min(11px, 2.65vw)`, so "Weight & Nutrition"
  never wraps and the bar never changes height). The plot toggle (arrowhead zigzag), `ICON_PENCIL` (a real pencil
  with a squiggle) and `ICON_GEAR` (blocky hand-drawn teeth; also
  `SESSION_GEAR_ICON` and the Review gear) are the sketches in
  `currentColor`. A full catalog with the old stock icons and the mockups
  is in the project files under previews/icons. A koala-with-garland
  Christmas header was mocked from a sketch too and not picked. Shared row-action icons
  (`ICON_PENCIL` = rename, `ICON_X` = delete, `ICON_TROPHY` = personal
  record) are defined once near `escapeHtml()` in `app.js` and reused
  everywhere; delete buttons use `.icon-btn.danger-btn` (transparent, soft
  red) instead of the old solid `.danger-btn` "Delete" text button. On a
  workout's rows (Workouts and Programs) the pen, swap, x and drag icons are all
  `--muted` with the same thin 1.25px line (Dec 24, Joseph: "smaller lineweight and grey", "even the x doesnt need to be
  red"). Moving
  an exercise to another category uses a plain `<select>`, not an icon.
- Round grey pills (Dec 2026): the Plan Workout filters, the meal
  picker, the 1RM lift chips and the timer presets are 34px pills with a
  grey fill (`--chip-grey`), no outline, and solid navy with white text
  when selected (one CSS block at the end of `style.css`). Every other
  chip keeps the outlined 6px-radius look with a tinted selected state.
  On the set log, % of Max, RPE, the History list/plot toggle, Filter
  and Plot are the same grey pills, while Attributes (Set N / date / Note
  / Failed) stay square. The edit-set form's RPE 1-5, the
  setup wizard's Female / Male are grey
  pills too (edit-set Failed stays square). The list/plot toggle sits on the History line
  (`.history-head`); moving the Filter weights up there too, as a
  sideways-scrolling row, was previewed and not picked. Previewed and not picked: tinted /
  soft-blue / outline-only pills, lighter and blue-grey fills, a
  checkmark on selected, a raised selected chip and a hairline-edged grey
  pill (project files, previews/round-chips).
- Placeholders never look like real numbers: the set log shows "lb" /
  "reps" (the reps field still shows a grey suggested count when there is
  one), the food boxes and the setup wizard's fields show "-". A
  first-time set log hides the list/plot toggle and says "Your sets show up
  here. After a few, the chart and % of Max fill in."
- No number input in the app shows the browser's up/down spinner arrows
  (global `input[type="number"]` rule at the end of `style.css`; older
  per-class copies of it are redundant) - typing the exact
  value beats nudging it by 1 with tiny arrows, especially on mobile.
- Wording and small controls (consistency pass, Dec 22):
  - Buttons and "+ New" chips are Title Case ("Share Image", "+ New
    Exercise"); headings, links and list rows are sentence case ("Sign out").
  - Toasts that tell you to do something end with a period ("Enter your
    reps."); ones that say what happened don't ("Push Day deleted").
  - The text on a set or cardio entry is a "Note" (stored as `comment`).
  - Days read "Thu, Dec 17" (`formatHistoryDate()`), not 12/17/2026. The one
    exception is the exercise history list's date column: "12/17/26".
  - New things start from the dashed "+ New ..." chip (`.add-chip`); any small
    Start button is solid navy (`.small-btn.primary-btn`); order is changed by
    dragging `ICON_DRAG` (three lines, `dragHandleHtml()` + `initDragRows()`).
- No em dashes in any generated text (UI copy, code strings, docs) - use a
  regular hyphen.
- No build tooling - edit `app.js`/`style.css`/`index.html` directly and
  reload
