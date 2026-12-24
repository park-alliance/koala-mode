// Logging, editing and deleting sets.
const { test, expect, makeAccount, openCategory, openExercise, logSet, tab, undo, confirmDialog, ready, pane, TODAY } = require('../helpers');
const { demo, set, BENCH, PRESS, SQUAT, RUN } = require('../demo-data');

const DAY = '2026-12-14';
const openDay = (page, date) => page.locator(`#log-history-list .history-day-head[data-date="${date}"]`).click();
const editRow = page => page.locator('.history-set-editing');
// Sets the account had before the check, exactly as they were.
const untouched = (logs, except = []) => logs.filter(l => l.id < 100 && !except.includes(l.id));

test('a set is saved with everything typed, and nothing else changes', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await openExercise(page, 'Push', 'Bench Press');
    await expect(page.locator('#log-set-label')).toHaveText('Set 1');

    await page.locator('#log-comment-toggle').click();
    await page.locator('#log-comment').fill('felt "easy" & <quick>');
    await page.locator('#log-rpe-row [data-rpe="4"]').click();
    await logSet(page, 187.25, 6);
    await expect(page.locator('#log-set-label')).toHaveText('Set 2');
    await logSet(page, null, 5); // the weight carries over
    await expect(page.locator('#log-set-label')).toHaveText('Set 3');

    await expect.poll(async () => (await account.saved('logs')).length).toBe(9);
    const logs = await account.saved('logs');
    expect(untouched(logs)).toEqual(demo().logs);
    const added = logs.filter(l => l.id > 100).sort((a, b) => a.set - b.set);
    expect(added).toEqual([
        { id: expect.any(Number), date: TODAY, exerciseId: BENCH, set: 1, weight: 187.25, reps: 6, comment: 'felt "easy" & <quick>', rpe: 4 },
        { id: expect.any(Number), date: TODAY, exerciseId: BENCH, set: 2, weight: 187.25, reps: 5, comment: null },
    ]);
    expect(added[0].id).not.toBe(added[1].id);

    // Still there after closing and opening the app.
    await page.reload();
    await ready(page);
    await openExercise(page, 'Push', 'Bench Press');
    // Today's sets are open already, ready to fix.
    await expect(page.locator('.history-day.open')).toContainText('187.25 lb × 6 reps');
    await expect(page.locator('.history-day.open')).toContainText('felt "easy" & <quick>');
});

test('a set without reps is not saved', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await openExercise(page, 'Push', 'Overhead Press');
    await logSet(page, 95, null);
    await expect(page.locator('#toast')).toContainText('Enter your reps');
    await logSet(page, 95, 8); // the same form still works
    await expect.poll(async () => (await account.saved('logs')).length).toBe(8);
});

test('a failed set is kept but never counts as a record', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await openExercise(page, 'Push', 'Bench Press');
    await page.locator('#log-failed-toggle').click();
    await logSet(page, 225, 0);
    await expect.poll(async () => (await account.saved('logs')).find(l => l.weight === 225)).toMatchObject({ failed: true, reps: 0 });
    await expect(page.locator('#toast')).not.toContainText('New PR');

    await logSet(page, 195, 5); // heavier than any set that counted
    await expect(page.locator('#toast')).toContainText('New PR - 195 lb × 5 reps');
});

test('editing a set changes that set only', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await openExercise(page, 'Push', 'Bench Press');
    await openDay(page, '2026-12-07');
    await page.locator('.history-edit-btn[data-id="2"]').click();
    await expect(editRow(page).locator('[data-field="comment"]')).toHaveValue('slow');
    await editRow(page).locator('[data-field="weight"]').fill('182.5');
    await editRow(page).locator('[data-field="reps"]').fill('7');
    await editRow(page).locator('[data-field="comment"]').fill('said "one more"');
    await editRow(page).locator('[data-rpe="5"]').click();
    await editRow(page).locator('.history-edit-save').click();

    const edited = { id: 2, date: '2026-12-07', exerciseId: BENCH, set: 2, weight: 182.5, reps: 7, comment: 'said "one more"', rpe: 5 };
    await expect.poll(async () => (await account.saved('logs')).filter(l => l.id === 2)).toEqual([edited]);
    expect(untouched(await account.saved('logs'), [2])).toEqual(demo().logs.filter(l => l.id !== 2));

    // Opening it again and saving keeps the note whole.
    await page.locator('.history-edit-btn[data-id="2"]').click();
    await expect(editRow(page).locator('[data-field="comment"]')).toHaveValue('said "one more"');
    await editRow(page).locator('[data-field="reps"]').fill('8');
    await editRow(page).locator('.history-edit-save').click();
    await expect.poll(async () => (await account.saved('logs')).filter(l => l.id === 2)).toEqual([{ ...edited, reps: 8 }]);
});

test('editing an old set keeps its old effort tag', async ({ open }) => {
    const data = demo();
    data.logs[0].effort = 'warmup';
    const account = await makeAccount(data);
    const page = await open(account);
    await openExercise(page, 'Push', 'Bench Press');
    await openDay(page, '2026-12-07');
    await page.locator('.history-edit-btn[data-id="1"]').click();
    await editRow(page).locator('[data-field="reps"]').fill('10');
    await editRow(page).locator('.history-edit-save').click();
    await expect.poll(async () => (await account.saved('logs')).find(l => l.id === 1)).toEqual({ ...data.logs[0], reps: 10 });
});

test('deleting a set, or a whole day, can be undone', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    const ids = async () => (await account.saved('logs')).map(l => l.id).sort((a, b) => a - b);
    await openExercise(page, 'Push', 'Bench Press');
    await openDay(page, DAY);

    await page.locator('.history-delete-btn[data-id="6"]').click();
    await expect.poll(ids).toEqual([1, 2, 3, 4, 5, 7]);
    await undo(page);
    await expect.poll(ids).toEqual([1, 2, 3, 4, 5, 6, 7]);

    await page.locator(`.history-day-delete[data-date="${DAY}"]`).click();
    await expect.poll(ids).toEqual([1, 2, 3, 4, 5]);
    await undo(page);
    await expect.poll(ids).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect((await account.saved('logs')).sort((a, b) => a.id - b.id)).toEqual(demo().logs);
});

test('a set logged between a delete and its Undo is kept', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await openExercise(page, 'Push', 'Bench Press');
    await openDay(page, DAY);
    await page.locator('.history-delete-btn[data-id="7"]').click();
    // The toast is still up: log a set, then tap Undo.
    await page.locator('#log-weight').fill('100');
    await page.locator('#log-reps').fill('12');
    await page.locator('#log-reps').press('Enter');
    await undo(page);
    await expect.poll(async () => (await account.saved('logs')).length).toBe(8);
    const logs = await account.saved('logs');
    expect(logs.filter(l => l.id === 7)).toHaveLength(1);
    expect(logs.filter(l => l.weight === 100)).toHaveLength(1);
});

test('cardio saves time, distance and zones', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await openExercise(page, 'Cardio', 'Running');
    await page.locator('#cardio-total-time').fill('32.5');
    await page.locator('#cardio-distance').fill('4.25');
    await page.locator('#cardio-intervals-toggle').click(); // starts with two rows
    const rows = page.locator('#cardio-segments-list .segment-row');
    await rows.nth(0).locator('.segment-time').fill('20');
    await rows.nth(0).locator('[data-zone="Zone 2"]').click();
    await rows.nth(1).locator('.segment-time').fill('12.5');
    await rows.nth(1).locator('[data-zone="Zone 4"]').click();
    await page.locator('#log-cardio-form button[type=submit]').click();
    await expect.poll(async () => (await account.saved('logs')).find(l => l.id > 100)).toEqual({
        id: expect.any(Number), date: TODAY, exerciseId: RUN, totalTime: 32.5, distance: 4.25,
        segments: [{ time: 20, zone: 'Zone 2' }, { time: 12.5, zone: 'Zone 4' }], comment: null,
    });

    await page.locator('#log-cardio-form button[type=submit]').click(); // now empty
    await expect(page.locator('#toast')).toContainText('Enter a time or distance');
    expect((await account.saved('logs')).length).toBe(8);

    // One zone for the whole run, and a note.
    await page.locator('#cardio-total-time').fill('25');
    await page.locator('#cardio-zones [data-zone="Zone 3"]').click();
    await page.locator('#cardio-zones [data-zone="Zone 2"]').click();
    await page.locator('#cardio-note-toggle').click();
    await page.locator('#cardio-comment').fill('easy <one>');
    await page.locator('#log-cardio-form button[type=submit]').click();
    await expect(page.locator('#log-history-list')).toContainText('25 min · Zone 2 easy <one>');
    await expect.poll(async () => (await account.saved('logs')).find(l => l.totalTime === 25 && l.id > 100)).toMatchObject({
        distance: null, segments: [{ time: null, zone: 'Zone 2' }], comment: 'easy <one>',
    });

    // Intervals add up to the total when it's left blank.
    await page.locator('#cardio-intervals-toggle').click();
    await rows.nth(0).locator('.segment-time').fill('5');
    await rows.nth(1).locator('.segment-time').fill('7.5');
    await expect(page.locator('#cardio-total-time')).toHaveAttribute('placeholder', '12.5');
    await rows.nth(1).locator('.segment-remove').click();
    await page.locator('#log-cardio-form button[type=submit]').click();
    await expect.poll(async () => (await account.saved('logs')).find(l => l.totalTime === 5)).toMatchObject({ segments: [{ time: 5, zone: null }] });
});

test('from a past Calendar day, every exercise saves to that day', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await tab(page, 'calendar');
    await page.locator('#tab-calendar [data-date="2026-12-13"]').click();
    await page.locator('.cal-log-link').click();
    for (const [category, name] of [['Push', 'Bench Press'], ['Legs', 'Squat']]) {
        await openCategory(page, category);
        await page.locator('#log-category-list [data-id]', { hasText: name }).click();
        await expect(page.locator('#log-date')).toHaveValue('2026-12-13');
        await logSet(page, 100, 5);
        await page.locator('#log-back-to-exercise').click();
        await expect(page.locator('#log-category-list [data-id]', { hasText: name })).toContainText('1 set');
    }
    await expect.poll(async () => (await account.saved('logs')).filter(l => l.id > 100).map(l => [l.exerciseId, l.date]).sort())
        .toEqual([[SQUAT, '2026-12-13'], [BENCH, '2026-12-13']]);

    // Leaving the Log page ends it: the next set is today's again.
    await tab(page, 'calendar');
    await openExercise(page, 'Push', 'Bench Press');
    await logSet(page, 105, 5);
    await expect.poll(async () => (await account.saved('logs')).find(l => l.weight === 105)?.date).toBe(TODAY);
});

test('renaming, moving and deleting an exercise treat its history right', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    page.evaluate(id => { renameExercise(id); }, BENCH);
    await page.locator('.ios-dialog input').fill('Flat Bench');
    await confirmDialog(page);
    await page.evaluate(id => moveExercise(id, 'Legs'), BENCH);
    await expect.poll(async () => (await account.saved('exercises')).find(e => e.id === BENCH)).toEqual({ id: BENCH, name: 'Flat Bench', category: 'Legs' });
    expect(await account.saved('logs')).toEqual(demo().logs);

    page.evaluate(id => { deleteExercise(id); }, BENCH);
    await expect(page.locator('.ios-dialog')).toContainText('4 logged sets');
    await page.locator('.ios-dialog-cancel').click(); // changed my mind: nothing goes
    expect(await account.saved('logs')).toEqual(demo().logs);
    page.evaluate(id => { deleteExercise(id); }, BENCH);
    await confirmDialog(page);
    await expect.poll(async () => (await account.saved('logs')).map(l => l.id)).toEqual([3, 4, 5]);
    await expect.poll(async () => (await account.saved('plans')).map(p => p.exerciseIds)).toEqual([['push__overhead-press'], [SQUAT]]);
});

test('each set fills in from last time, until you change the weight', async ({ open }) => {
    const data = demo();
    data.logs.push(
        set(8, '2026-12-08', PRESS, 1, 95, 8),
        set(9, '2026-12-15', PRESS, 1, 65, 10, { rpe: 1 }),
        set(10, '2026-12-15', PRESS, 2, 100, 8),
        set(11, '2026-12-15', PRESS, 3, 105, 6, { rpe: 4 }),
        set(12, '2026-12-15', PRESS, 4, 110, 2, { failed: true }),
    );
    const account = await makeAccount(data);
    const page = await open(account);
    const weight = page.locator('#log-weight');
    const reps = page.locator('#log-reps');
    await openExercise(page, 'Push', 'Overhead Press');
    // One tap a set repeats the day, warmup included. Only the warmup's RPE comes back.
    await expect(weight).toHaveValue('65');
    await expect(reps).toHaveAttribute('placeholder', '10');
    await logSet(page, null, null);
    await expect(weight).toHaveValue('100');
    await expect(reps).toHaveAttribute('placeholder', '8');
    await logSet(page, null, null);
    await expect(weight).toHaveValue('105');
    await logSet(page, null, null);
    // The set that failed: its weight, but not its reps.
    await expect(weight).toHaveValue('110');
    await expect(reps).toHaveAttribute('placeholder', 'reps');
    await expect.poll(async () => (await account.saved('logs')).filter(l => l.id > 100).sort((a, b) => a.set - b.set)
        .map(l => [l.set, l.weight, l.reps, l.rpe, l.failed])).toEqual([[1, 65, 10, 1, undefined], [2, 100, 8, undefined, undefined], [3, 105, 6, undefined, undefined]]);

    // Heavier than last time (190 x 5): the new numbers stay.
    await openExercise(page, 'Push', 'Bench Press');
    await expect(weight).toHaveValue('190');
    await expect(reps).toHaveAttribute('placeholder', '5');
    await logSet(page, 200, 4);
    await expect(page.locator('#log-set-label')).toHaveText('Set 2');
    await expect(weight).toHaveValue('200');
    await expect(reps).toHaveValue('4');
});

test('the search on the Log page finds any exercise and survives a save coming back', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    const search = page.locator('#log-category-list .picker-search');
    await search.fill('squ');
    await page.evaluate(() => renderEverything());
    await expect(search).toHaveValue('squ');
    await expect(page.locator('#log-category-list [data-id]')).toHaveCount(1);
    await page.locator('#log-category-list [data-id]').click();
    await expect(page.locator('#log-detail-exercise-name')).toHaveText('Squat');
});

test('a Log search with no match adds it and opens it, or shows the library when that has it', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    const search = page.locator('#log-category-list .picker-search');
    await search.fill('zorp lift');
    await page.locator('#log-category-list .add-searched').click();
    await page.locator('.ios-dialog-action', { hasText: 'Push' }).click();
    await expect(page.locator('#log-detail-exercise-name')).toHaveText('Zorp Lift');
    await expect.poll(async () => (await account.saved('exercises')).at(-1)).toMatchObject({ name: 'Zorp Lift', category: 'Push' });
    await page.locator('#log-back-to-exercise').click();
    await search.fill('hip thr');
    await page.locator('#log-category-list .add-searched').click();
    await page.locator('.ios-dialog-action', { hasText: 'Legs' }).click();
    await page.locator('#add-ex-results [data-name="Hip Thrust"]').click();
    await expect(page.locator('#log-detail-exercise-name')).toHaveText('Hip Thrust');
});

test('the x in the Log search clears it, and only shows while something is typed', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    const search = page.locator('#log-category-list .picker-search');
    const clear = page.locator('#log-category-list .clear-text');
    await expect(clear).toBeHidden();
    await search.fill('squ');
    await clear.click();
    await expect(search).toHaveValue('');
    await expect(search).toBeFocused();
    await expect(clear).toBeHidden();
    await expect(page.locator('#log-category-list .log-cat-row').first()).toBeVisible();
});

test('a half-typed name does not become a new exercise when the library has it', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await openCategory(page, 'Legs');
    await page.locator('#log-add-exercise-btn').click();
    const search = page.locator('#add-ex-search');
    await search.fill('hip thr');
    await expect(page.locator('#add-ex-results button').first()).toHaveAttribute('data-name', 'Hip Thrust');
    await search.press('Enter');
    await page.locator('#add-ex-results [data-name="Hip Thrust"]').click();
    await search.fill('zercher thing');
    await search.press('Enter'); // nothing like it: Return makes it
    await page.locator('#add-ex-done').click();
    await expect(page.locator('#log-category-list [data-id]', { hasText: 'Hip Thrust' })).toBeVisible();
    await expect.poll(async () => (await account.saved('exercises')).slice(4).map(e => [e.name, e.category]))
        .toEqual([['Hip Thrust', 'Legs'], ['Zercher Thing', 'Legs']]);
});

test('% of Max runs light to heavy, like RPE, and fills the weight it shows', async ({ open }) => {
    const page = await open(await makeAccount(demo()));
    await openExercise(page, 'Push', 'Bench Press');
    const chips = page.locator('#log-percent-row .log-percent-chip');
    const values = name => chips.evaluateAll((els, key) => els.map(el => Number(el.dataset[key])), name);
    expect(await values('pct')).toEqual([60, 70, 80, 90, 100]);
    const weights = await values('weight');
    expect(weights).toEqual([...weights].sort((a, b) => a - b));

    await chips.first().click();
    await expect(page.locator('#log-weight')).toHaveValue(String(weights[0]));
    await expect(page.locator('#log-percent-row .selected')).toHaveAttribute('data-pct', '60');
});

test('a starred exercise stays at the top of its category, in the Log and when picking', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await openCategory(page, 'Push');
    const rows = page.locator('#log-category-list .log-cat-open [data-id]');
    await expect(rows.first()).toContainText('Bench Press');
    const star = page.locator('#log-category-list [data-ex-star]');
    await star.last().click();
    const top = await rows.first().textContent();
    expect(top).not.toContain('Bench Press');
    await expect(star.first()).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => (await account.saved('exercises')).filter(e => e.favorite).length).toBe(1);
    await pane(page, 'plan');
    await page.locator('#new-plan-btn').click();
    await page.locator('.ios-dialog-action', { hasText: 'Pick Exercises' }).click();
    const picker = page.locator('#plan-pick');
    await picker.locator('[data-cat="Push"]').click();
    await expect(picker.locator('[data-id]').first()).toContainText(top);
    await picker.locator('[data-ex-star]').first().click();
    await expect(picker.locator('[data-id]').first()).toContainText('Bench Press');
    await expect.poll(() => account.saved('exercises')).toEqual(demo().exercises); // nothing left behind
});

test('a workout in the Calendar list opens in place, one at a time', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await tab(page, 'calendar');
    const rows = page.locator('#cal-summary .cal-row');
    const body = page.locator('#cal-summary .cal-row-body');
    await rows.first().click();
    await expect(body.locator('.cal-ex-line').first()).toBeVisible();
    await expect(page.locator('#cal-day-panel')).toBeHidden(); // no separate view
    await rows.nth(1).click();
    await expect(body).toHaveCount(1);
    await expect(rows.nth(1)).toHaveAttribute('aria-expanded', 'true');
    await rows.nth(1).click();
    await expect(body).toHaveCount(0);
    await rows.first().click();
    await body.locator('.cal-ex-name').first().click();
    await expect(page.locator('#log-date')).toBeVisible();
    await expect.poll(() => account.saved('logs')).toEqual(demo().logs); // looking saves nothing
});

test('a set opened from a past Calendar day keeps the next exercise on that day too', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await tab(page, 'calendar');
    await page.locator('#tab-calendar [data-date="2026-12-14"]').click();
    await page.locator('#cal-day-panel .cal-ex-name', { hasText: 'Bench Press' }).click();
    await expect(page.locator('#log-date')).toHaveValue(DAY);
    await tab(page, 'log'); // already here: nothing to leave
    await page.locator('#log-back-to-exercise').click();
    await openCategory(page, 'Push');
    await page.locator('#log-category-list [data-id]', { hasText: 'Overhead Press' }).click();
    await expect(page.locator('#log-date')).toHaveValue(DAY);
    await logSet(page, 95, 8);
    await expect.poll(async () => (await account.saved('logs')).find(l => l.exerciseId === PRESS)?.date).toBe(DAY);
});

test('a double tap on Log Set saves one set, and typing replaces the number that is there', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await openExercise(page, 'Push', 'Bench Press');
    await expect(page.locator('#log-weight')).toHaveValue('190');
    await page.locator('#log-weight').tap();
    await page.keyboard.type('200');
    await expect(page.locator('#log-weight')).toHaveValue('200');
    await page.locator('#log-reps').fill('6');
    await page.evaluate(() => { const b = document.querySelector('.log-set-btn'); b.click(); setTimeout(() => b.click(), 120); });
    await page.waitForTimeout(300);
    await expect(page.locator('#log-set-label')).toHaveText('Set 2');
    // Two sets typed one right after the other are two sets.
    await logSet(page, 205, 3);
    await logSet(page, 210, 2);
    await expect.poll(async () => (await account.saved('logs')).filter(l => l.id > 100).map(l => [l.set, l.weight, l.reps]))
        .toEqual([[1, 200, 6], [2, 205, 3], [3, 210, 2]]);
});

test('another day or set number fills in again, unless you typed something', async ({ open }) => {
    const data = demo();
    data.logs.push(set(8, '2026-12-01', PRESS, 1, 80, 9), set(9, '2026-12-15', PRESS, 1, 65, 10, { rpe: 1 }), set(10, '2026-12-15', PRESS, 2, 100, 8));
    const page = await open(await makeAccount(data));
    const weight = page.locator('#log-weight'), date = page.locator('#log-date'), reps = page.locator('#log-reps');
    await openExercise(page, 'Push', 'Overhead Press');
    await expect(weight).toHaveValue('65');
    await logSet(page, null, null);
    await expect(weight).toHaveValue('100');
    // The set just logged was a mistake: Set 1 is the warmup again.
    await page.locator('.history-delete-btn').first().click();
    await expect(page.locator('#log-set-label')).toHaveText('Set 1');
    await expect(weight).toHaveValue('65');
    await expect(page.locator('#log-rpe-row [data-rpe="1"]')).toHaveClass(/selected/);
    await date.fill('2026-12-05'); // the day before that was Dec 1
    await expect(weight).toHaveValue('80');
    await expect(reps).toHaveAttribute('placeholder', '9');
    await weight.fill('85');
    await date.fill('2026-12-16');
    await expect(weight).toHaveValue('85');
    // A day that hasn't happened yet isn't taken.
    await date.fill('2026-12-18');
    await expect(date).toHaveValue(TODAY);
});

test('a failed set asks for its reps instead of taking last time\'s', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await openExercise(page, 'Legs', 'Squat');
    const reps = page.locator('#log-reps');
    await expect(reps).toHaveAttribute('placeholder', '5');
    await page.locator('#log-failed-toggle').click();
    await expect(reps).toHaveAttribute('placeholder', 'reps');
    await page.locator('.log-set-btn').click();
    await expect(page.locator('#toast')).toContainText('0 is fine');
    await page.locator('#log-failed-toggle').click(); // an accident: back as it was
    await expect(reps).toHaveAttribute('placeholder', '5');
    await page.locator('#log-failed-toggle').click();
    await logSet(page, 250, 2);
    await expect.poll(async () => (await account.saved('logs')).filter(l => l.id > 100).map(l => [l.weight, l.reps, l.failed])).toEqual([[250, 2, true]]);
});

test('the search finds a name typed without its hyphen or space', async ({ open }) => {
    const data = demo();
    data.exercises.push({ id: 'push__push-ups', name: 'Push-ups', category: 'Push' });
    const page = await open(await makeAccount(data));
    const search = page.locator('#log-category-list .picker-search');
    for (const [typed, name] of [['pushups', 'Push-ups'], ['push up', 'Push-ups'], ['benchpress', 'Bench Press']]) {
        await search.fill(typed);
        await expect(page.locator('#log-category-list [data-id]'), typed).toHaveText([new RegExp(name)]);
    }
});

test('a warmup doesn\'t stand in for the real sets on the Est. 1RM chart, and a PR bursts once', async ({ open }) => {
    const data = demo();
    data.logs.push(set(8, '2026-12-12', PRESS, 1, 60, 8, { rpe: 1 }), set(9, '2026-12-12', PRESS, 2, 100, 12));
    const page = await open(await makeAccount(data));
    expect(await page.evaluate(id => computeExerciseTrendPoints(id).map(p => Math.round(p.value)), PRESS)).toEqual([140]);
    await openExercise(page, 'Push', 'Bench Press');
    await logSet(page, 300, 1);
    await expect(page.locator('#pr-burst')).toHaveClass(/active/);
    await expect(page.locator('#pr-burst')).not.toHaveClass(/active/);
});
