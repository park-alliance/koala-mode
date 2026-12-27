// Saved workouts (called plans in the code) and doing one.
const { test, expect, makeAccount, pane, openExercise, logSet, confirmDialog, undo, ready, settled, TODAY } = require('../helpers');
const { demo, set, BENCH, PRESS, SQUAT, RUN } = require('../demo-data');

async function start(page, id) {
    await pane(page, 'plan');
    await page.locator(`[data-start="${id}"]`).click();
    await expect(page.locator('#log-session-view')).toBeVisible();
    await settled(page);
}

// A name in the Workouts list, changed with its pen. Tapping away keeps it.
async function rename(page, key, name) {
    await page.locator(`#plan-list [data-prog-pen="saved,${key}"]`).click();
    await page.locator('#plan-list .prog-name-box').fill(name);
    await page.locator('#plan-list .prog-name-box').press('Enter');
}

test('building a workout saves it next to the others', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await pane(page, 'plan');
    await page.locator('#new-plan-btn').click();
    await choose(page, 'Pick Exercises');
    const picker = page.locator('#plan-pick');
    await expect(picker.locator('[data-cat="Push"]')).toHaveAttribute('aria-pressed', 'true'); // one category is open already
    await picker.locator('[data-id]', { hasText: 'Overhead Press' }).click();
    await picker.locator('[data-id]', { hasText: 'Bench Press' }).click();
    await picker.locator('[data-id]', { hasText: 'Overhead Press' }).click(); // changed my mind
    // Looking at another page and back doesn't lose it.
    await pane(page, 'log');
    await pane(page, 'plan');
    await expect(picker.locator('.pick-done')).toHaveText('Done (1)');
    await picker.locator('.pick-done').click();
    // It opens in the list, with its name ready to type.
    const name = page.locator('#plan-list .prog-name-box');
    await expect(name).toBeFocused();
    await expect(name).toHaveValue('Push');
    await name.fill('Full "Body" Day');
    await name.press('Enter');
    await page.locator('#plan-list [data-prog-exadd]').click();
    await picker.locator('[data-cat="Legs"]').click();
    await picker.locator('[data-id]', { hasText: 'Squat' }).click();
    await picker.locator('.pick-done').click();
    // Cancel puts it back as it was.
    await page.locator('#plan-list [data-prog-exadd]').click();
    await picker.locator('[data-cat="Push"]').click();
    await picker.locator('[data-id]', { hasText: 'Overhead Press' }).click();
    await picker.locator('.pick-cancel').click();
    await expect(page.locator('#plan-list .prog-ex')).toHaveCount(2);
    await expect.poll(() => account.saved('plans')).toEqual([...demo().plans,
        { id: expect.any(String), name: 'Full "Body" Day', exerciseIds: [BENCH, SQUAT] }]);
});

test('the category chips filter the workouts, even with only a few saved', async ({ open }) => {
    const page = await open(await makeAccount(demo()));
    await pane(page, 'plan');
    await expect(page.locator('#new-plan-btn')).toHaveText('+ New');
    const chip = cat => page.locator(`#plan-filter-chips [data-cat="${cat}"]`);
    const push = page.locator('[data-start="plan-a"]');
    const legs = page.locator('[data-start="plan-b"]');
    await chip('Legs').click();
    await expect(legs).toBeVisible();
    await expect(push).toHaveCount(0);
    // A second chip adds to the list; tapping one again turns it off.
    await chip('Push').click();
    await expect(push).toBeVisible();
    await expect(legs).toBeVisible();
    await chip('Legs').click();
    await expect(legs).toHaveCount(0);
    await chip('Push').click();
    await expect(legs).toBeVisible();
});

test('renaming a workout keeps its star and planned sets; deleting can be undone', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await pane(page, 'plan');
    await page.locator('[data-toggle="plan-a"]').click();
    await rename(page, 'plan-a', 'Heavy Push');
    const [first, second] = demo().plans;
    await expect.poll(() => account.saved('plans')).toEqual([{ ...first, name: 'Heavy Push' }, second]);

    await page.locator('[data-delete="plan-a"]').click();
    await expect.poll(() => account.saved('plans')).toEqual([second]);
    await undo(page);
    await expect.poll(() => account.saved('plans')).toEqual([{ ...first, name: 'Heavy Push' }, second]);
});

test('a workout follows its planned sets, survives closing the app, and finishes', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await start(page, 'plan-a');
    // Planned: 135 x 5 warmup, then 185 x 5.
    await expect(page.locator('#log-weight')).toHaveValue('135');
    await logSet(page, null, null);
    await expect(page.locator('#log-weight')).toHaveValue('185');
    await expect.poll(async () => (await account.saved('activeSession'))?.logIds.length).toBe(1);

    await page.reload();
    await ready(page);
    await expect(page.locator('#log-session-title')).toHaveText('Push Day');
    await expect(page.locator('#log-set-label')).toHaveText('Set 2');
    await logSet(page, null, null);
    await settled(page);
    await page.locator('#session-next-btn').click();
    await settled(page);
    await expect(page.locator('#session-ex-head')).toContainText('Overhead Press');
    await logSet(page, 95, 8);
    await settled(page);

    await page.locator('#session-finish-link').click();
    await expect(page.locator('#session-summary-body')).toContainText('Push Day');
    await expect(page.locator('.cal-stat', { hasText: 'sets' })).toContainText('3');
    await expect.poll(() => account.saved('activeSession')).toBeNull();
    const added = (await account.saved('logs')).filter(l => l.id > 100).sort((a, b) => a.id - b.id);
    expect(added.map(l => [l.date, l.exerciseId, l.set, l.weight, l.reps, l.rpe])).toEqual([
        [TODAY, BENCH, 1, 135, 5, 1], [TODAY, BENCH, 2, 185, 5, undefined], [TODAY, PRESS, 1, 95, 8, undefined],
    ]);
    expect((await account.saved('logs')).filter(l => l.id < 100)).toEqual(demo().logs);
});

test('starting a second workout asks first, and exiting keeps the sets', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await start(page, 'plan-b');
    await logSet(page, 260, 5);
    await settled(page);
    await page.evaluate(() => { startSessionFromPlan('plan-a'); });
    await expect(page.locator('.ios-dialog')).toContainText('Leg Day is still in progress');
    await page.locator('.ios-dialog-cancel').click();
    await expect.poll(async () => (await account.saved('activeSession'))?.planName).toBe('Leg Day');

    await page.locator('#log-session-exit').click();
    await page.locator('.ios-dialog-action', { hasText: 'Finish Workout' }).click();
    await expect.poll(() => account.saved('activeSession')).toBeNull();
    expect((await account.saved('logs')).filter(l => l.weight === 260)).toHaveLength(1);
});

const choose = (page, label) => page.locator('.ios-dialog-action', { hasText: label }).click();

test('sets logged on the Log before Start are part of the workout', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await openExercise(page, 'Push', 'Bench Press');
    await logSet(page, 135, 5);
    await logSet(page, 185, 5);
    await settled(page);
    await start(page, 'plan-a');
    // Bench Press is done already, so it opens on the next one.
    await expect(page.locator('.session-ex-pill.done')).toContainText('Bench Press');
    await expect(page.locator('#session-ex-head')).toContainText('Overhead Press');
    await logSet(page, 95, 8);
    await settled(page);
    await page.locator('#session-finish-link').click();
    await expect(page.locator('#log-session-summary')).toBeVisible();
    await expect(page.locator('.cal-stat', { hasText: 'sets' })).toContainText('3');
    // A second one the same day starts from nothing.
    await page.locator('#splash-done').click();
    await page.locator('#session-summary-done').click();
    await start(page, 'plan-a');
    await expect(page.locator('#session-ex-head')).toContainText('set 1 of 2');
    await expect(page.locator('#log-set-label')).toHaveText('Set 3');
    await expect(page.locator('#log-weight')).toHaveValue('135'); // its first planned set
});

test('Finish Later keeps the workout, with a card for it on the Log', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await start(page, 'plan-a');
    await logSet(page, null, null);
    await settled(page);
    await page.locator('#log-session-exit').click();
    await expect(page.locator('.ios-dialog')).toContainText("Overhead Press isn't done.");
    await choose(page, 'Finish Later');
    const card = page.locator('#program-up-next');
    await expect(card).toContainText('Push Day');
    await expect(card).toContainText('Next: Bench Press, 185 \u00d7 5');
    await card.locator('[data-session-continue]').click();
    await expect(page.locator('#session-ex-head')).toContainText('set 2 of 2');
    // Moving on after a set skips the rest of them.
    await page.locator('.session-ex-pill', { hasText: 'Overhead Press' }).click();
    await expect.poll(async () => (await account.saved('activeSession')).currentIndex).toBe(1);
    expect((await account.saved('activeSession')).completed).toEqual([true, false]);
    const bench = page.locator('.session-ex-pill', { hasText: 'Bench Press' });
    await expect(bench).toHaveClass(/done/);
    await expect(bench).toContainText('1/2');
    // Not one with no sets, and going back still takes the set that was skipped.
    await bench.click();
    await expect.poll(async () => (await account.saved('activeSession')).currentIndex).toBe(0);
    expect((await account.saved('activeSession')).completed).toEqual([true, false]);
    await logSet(page, null, null);
    await expect(bench).toContainText('2/2');
    await expect(page.locator('#session-next-btn')).toContainText('Next: Overhead Press');
});

test('a superset is skipped as a pair, not when going between its two', async ({ open }) => {
    const data = demo();
    const sets = [1, 2, 3].map(() => ({ weight: 100, reps: 5 }));
    data.plans.push({ id: 'plan-s', name: 'Pairs', exerciseIds: [BENCH, PRESS, SQUAT],
        targets: { [BENCH]: { unit: 'lb', sets, with: PRESS }, [PRESS]: { unit: 'lb', sets }, [SQUAT]: { unit: 'lb', sets } } });
    const account = await makeAccount(data);
    const page = await open(account);
    await start(page, 'plan-s');
    const pill = name => page.locator('.session-ex-pill', { hasText: name });
    const saved = async () => { const s = await account.saved('activeSession'); return [s.currentIndex, s.completed]; };
    await logSet(page, null, null); // on to Overhead Press by itself
    await expect.poll(saved).toEqual([1, [false, false, false]]);
    await settled(page);
    await logSet(page, null, null);
    await expect.poll(saved).toEqual([0, [false, false, false]]);
    await pill('Overhead Press').click();
    await expect.poll(saved).toEqual([1, [false, false, false]]);
    await pill('Squat').click();
    await expect.poll(saved).toEqual([2, [true, true, false]]);
});

test('leaving the exercise picker of a new workout makes nothing', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await pane(page, 'plan');
    await page.locator('#new-plan-btn').click();
    await choose(page, 'Pick Exercises');
    await page.locator('#plan-pick .pick-cancel').click();
    await expect(page.locator('#plan-list [data-plan-row]')).toHaveCount(2);
    await settled(page);
    expect(await account.saved('plans')).toEqual(demo().plans);
});

test('a saved workout is changed in the list: swap, add, remove and undo', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await pane(page, 'plan');
    await page.locator('[data-toggle="plan-a"]').click();
    const ids = async () => (await account.saved('plans'))[0].exerciseIds;
    await page.locator(`[data-saved-exremove="saved,plan-a,${PRESS}"]`).click();
    await expect.poll(ids).toEqual([BENCH]);
    await expect(page.locator('[data-saved-exremove]')).toHaveCount(0); // the last one stays
    await undo(page);
    await expect.poll(ids).toEqual([BENCH, PRESS]);
    await page.locator('[data-prog-exadd]').click();
    await page.locator('#plan-pick [data-cat="Legs"]').click();
    await page.locator('#plan-pick [data-id]', { hasText: 'Squat' }).click();
    await page.locator('#plan-pick .pick-done').click();
    await expect.poll(ids).toEqual([BENCH, PRESS, SQUAT]);
    await expect(page.locator('.prog-scope')).toHaveCount(0); // no program uses it
    // Tapping the name closes it.
    await page.locator('[data-toggle="plan-a"]').click();
    await expect(page.locator('#plan-list .prog-ex')).toHaveCount(0);
});

test('a saved workout has rep ranges and RPEs, and gives the weight on the day', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await pane(page, 'plan');
    await page.locator('[data-toggle="plan-b"]').click();
    const row = page.locator(`#plan-list [data-prog-exsets="saved,plan-b,${SQUAT}"]`);
    await row.click();
    const box = (field, at) => page.locator(`#plan-list .plan-set-input[data-field="${field}"]`).nth(at);
    await expect(box('weight', 0)).toHaveCount(0); // only asked for with "+ Weight"
    await box('reps', 1).fill('6');
    await box('repsMax', 0).fill('8');
    await box('rpe', 0).fill('4');
    await box('rpe', 0).press('Tab');
    const sets = async () => (await account.saved('plans'))[1].targets?.[SQUAT].sets;
    await expect.poll(async () => (await sets())?.[1]).toEqual({ weight: null, reps: 6, repsMax: 8, rpe: 4 });
    await row.click();
    await expect(row).toContainText('6-8 @ RPE 4');
    // The whole workout at once, and back.
    await page.locator('#plan-list [data-prog-setall]').click();
    await page.locator('#plan-list [data-prog-all="reps"]').fill('10');
    await page.locator('#plan-list [data-prog-all="rpe"]').fill('3');
    await page.locator('#plan-list [data-prog-setallgo]').click();
    await expect.poll(async () => (await sets())[1]).toEqual({ weight: null, reps: 10, rpe: 3 });
    await undo(page);
    await expect.poll(async () => (await sets())[1]).toEqual({ weight: null, reps: 6, repsMax: 8, rpe: 4 });
    const weight = await page.evaluate(id => recommendedWeight({ sets: [{ rpe: 4 }] }, { reps: 6, repsMax: 8, rpe: 4 }, id), SQUAT);
    await start(page, 'plan-b');
    await logSet(page, 135, 5);
    await expect(page.locator('#log-weight')).toHaveValue(String(weight));
});

test('the suggested weight goes up once you reach the top of a long rep range', async ({ open }) => {
    const page = await open(await makeAccount(demo()));
    const next = (set, reps, rpe) => page.evaluate(([id, set, reps, rpe]) => {
        const all = getLogs;
        window.getLogs = () => [{ id: 'one', exerciseId: id, date: todayStr(), weight: 100, reps, rpe, timestamp: 1 }];
        const w = recommendedWeight({ sets: [set] }, set, id);
        window.getLogs = all;
        return w;
    }, [BENCH, set, reps, rpe]);
    expect(await next({ reps: 8, repsMax: 12, rpe: 3 }, 12, 3)).toBe(105);
    expect(await next({ reps: 8, repsMax: 12, rpe: 3 }, 10, 3)).toBe(100);
    expect(await next({ reps: 10, repsMax: 15, rpe: 3 }, 15, 3)).toBe(105);
    // A long set still says little about a heavy one: it counts as 12 reps at most.
    expect(await next({ reps: 5, rpe: 5 }, 15, 2)).toBe(130);
});

test('workouts and their exercises are dragged into your own order', async ({ open }) => {
    const data = demo();
    data.plans.push({ id: 'plan-c', name: 'Arms', exerciseIds: [PRESS] });
    const account = await makeAccount(data);
    const page = await open(account);
    await pane(page, 'plan');
    const names = () => page.locator('.plan-item [data-start]').evaluateAll(els => els.map(el => el.dataset.start));
    expect(await names()).toEqual(['plan-a', 'plan-b', 'plan-c']); // the star, then by category
    const drag = async (from, to) => {
        const a = await from.boundingBox(), b = await to.boundingBox();
        await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
        await page.mouse.down();
        await page.mouse.move(b.x + b.width / 2, b.y + b.height - 4, { steps: 6 });
        await page.mouse.up();
    };
    const handle = id => page.locator(`[data-plan-row="${id}"] .plan-item-head .drag-handle`);
    await drag(handle('plan-a'), handle('plan-c'));
    await expect.poll(names).toEqual(['plan-b', 'plan-c', 'plan-a']);
    await expect.poll(async () => (await account.saved('plans')).map(p => [p.id, p.place])).toEqual([['plan-a', 2], ['plan-b', 0], ['plan-c', 1]]);
    // A new star goes to the top.
    await page.locator('[data-fav="plan-c"]').click();
    await expect.poll(names).toEqual(['plan-c', 'plan-b', 'plan-a']);
    // The exercises of an open one, with its sets kept.
    await page.locator('[data-toggle="plan-a"]').click();
    const row = name => page.locator('#plan-list .prog-ex', { hasText: name }).locator('.drag-handle');
    await row('Bench Press').press('ArrowDown');
    await expect(row('Bench Press')).toBeFocused();
    await expect.poll(async () => (await account.saved('plans'))[0]).toEqual({ ...demo().plans[0], place: 2, exerciseIds: [PRESS, BENCH] });
});

test('a workout logged on the Log can be saved as a new one', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await openExercise(page, 'Legs', 'Squat');
    await logSet(page, 255, 5);
    await openExercise(page, 'Push', 'Bench Press');
    await logSet(page, 185, 5);
    await settled(page);
    await page.locator('#log-step-detail .log-finish').click();
    await page.locator('#splash-done').click();
    await page.locator('#summary-save-plan-btn').click();
    await page.locator('.ios-dialog input').fill('Squat and Bench');
    await confirmDialog(page);
    await expect(page.locator('#session-summary-body')).toContainText('Saved to Workouts as "Squat and Bench"');
    await expect.poll(async () => (await account.saved('plans'))[2]).toEqual({ id: expect.any(String), name: 'Squat and Bench', exerciseIds: [SQUAT, BENCH] });
});

test('tapping Next right after a set stays on the next exercise', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await start(page, 'plan-a');
    await logSet(page, null, null);
    await settled(page);
    await page.waitForTimeout(500); // or the next tap is taken for a double tap
    // In one go, faster than the saves can come back.
    const seen = await page.evaluate(async () => {
        const shown = [];
        const real = populateDetailView;
        populateDetailView = (...args) => { shown.push(args[0]); real(...args); };
        document.querySelector('.log-set-btn').click();
        await new Promise(r => setTimeout(r, 15));
        document.getElementById('session-next-btn').click();
        document.getElementById('log-weight').value = '95';
        await new Promise(r => setTimeout(r, 1500));
        return shown;
    });
    expect(seen).toEqual([PRESS]);
    await expect(page.locator('#log-weight')).toHaveValue('95');
    await expect.poll(async () => (await account.saved('activeSession')).currentIndex).toBe(1);
    expect((await account.saved('activeSession')).logIds).toHaveLength(2);
});

test('a workout with no planned sets aims for last time, and is done after the last one', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await start(page, 'plan-b'); // Squat, last time 250 x 5 twice
    await expect(page.locator('#session-ex-head')).toContainText('set 1 of 2');
    const top = () => page.locator('#log-weight').evaluate(el => el.getBoundingClientRect().top);
    const before = await top();
    await logSet(page, null, null);
    await settled(page);
    expect(await top()).toBe(before); // nothing pushes the boxes down
    await expect(page.locator('#session-finish-row')).toBeHidden();
    await expect.poll(async () => (await account.saved('activeSession')).completed).toEqual([false]);
    await logSet(page, null, null);
    await expect(page.locator('#session-next-btn')).toHaveText('Finish Workout');
    await expect.poll(async () => (await account.saved('activeSession')).completed).toEqual([true]);
    await page.locator('#session-next-another').click();
    await expect(page.locator('#session-finish-row')).toBeVisible();
    await page.locator('#session-finish-btn').click();
    await expect(page.locator('#log-session-summary')).toBeVisible();
    expect((await account.saved('logs')).filter(l => l.id > 100).map(l => [l.weight, l.reps])).toEqual([[250, 5], [250, 5]]);
});

test('adding, swapping and removing during a workout only change that workout', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await start(page, 'plan-b');
    const ids = async () => (await account.saved('activeSession')).exerciseIds;
    const sheet = async label => {
        await page.locator('#session-current-gear').click();
        await page.locator('.ios-dialog-action', { hasText: label }).click();
    };
    await page.locator('#session-add-btn').click();
    await expect(page.locator('#log-set-form')).toBeHidden();
    await page.locator('#session-picker-panel .pick-cancel').click();
    await expect(page.locator('#log-set-form')).toBeVisible();

    await page.locator('#session-add-btn').click();
    await page.locator('#session-picker-panel [data-cat="Push"]').click();
    await page.locator('#session-picker-panel [data-id]', { hasText: 'Bench Press' }).click();
    await expect(page.locator('#toast')).toContainText('Bench Press, just for today');
    await expect(page.locator('#session-ex-head')).toContainText('Squat');
    await expect.poll(ids).toEqual([SQUAT, BENCH]);
    await page.locator('#session-current-swap').click();
    await page.locator('#session-picker-panel .picker-search').fill('over');
    await page.locator('#session-picker-panel [data-id]').click();
    await expect.poll(ids).toEqual([PRESS, BENCH]);
    // A new exercise made on the way.
    await sheet('Add Exercise');
    await page.locator('#session-picker-panel [data-cat="Legs"]').click();
    await page.locator('#session-picker-panel .pick-new').click();
    await page.locator('#add-ex-results [data-name]').first().click();
    await page.locator('#add-ex-done').click();
    await expect(page.locator('#log-set-form')).toBeVisible();
    await expect.poll(async () => (await ids()).length).toBe(3);
    await sheet('Remove Exercise');
    await confirmDialog(page);
    await expect.poll(async () => (await ids())[0]).toBe(BENCH);
    expect(await account.saved('plans')).toEqual(demo().plans);
});

test('only the numbers you type into a workout are saved', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await pane(page, 'plan');
    await page.locator('[data-toggle="plan-b"]').click();
    const row = page.locator(`#plan-list [data-prog-exsets="saved,plan-b,${SQUAT}"]`);
    await expect(row).toContainText('Same as last time');
    // Opening it suggests 1 warmup and 3 working sets in grey; that alone saves nothing.
    await row.click();
    await page.locator('[data-prog-weights]').click();
    const weights = page.locator('.plan-set-input[data-field="weight"]');
    await expect(weights).toHaveCount(4);
    expect(await weights.evaluateAll(els => els.map(el => [el.value, Number(el.placeholder) > 0]))).toEqual(Array(4).fill(['', true]));
    await row.click();
    await settled(page);
    expect(await account.saved('plans')).toEqual(demo().plans);

    await row.click();
    await page.locator('[data-prog-weights]').click();
    await weights.nth(1).fill('255');
    await row.click();
    await expect.poll(async () => (await account.saved('plans'))[1].targets?.[SQUAT].sets.map(s => [s.weight, s.rpe ?? null])).toEqual([[null, null], ...Array(3).fill([255, null])]);
    await expect(row).toContainText('255');
    await row.click(); // it has weights now, so they show
    await expect(weights.nth(1)).toHaveValue('255');
    // On the day: a blank warmup or its suggestion, then the planned weight.
    await start(page, 'plan-b');
    await logSet(page, 135, 5);
    await expect(page.locator('#log-weight')).toHaveValue('255');
});

test('a search with no match offers to add it, right where you are', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await pane(page, 'plan');
    await page.locator('#new-plan-btn').click();
    await choose(page, 'Pick Exercises');
    const picker = page.locator('#plan-pick');
    await picker.locator('.picker-search').fill('zorp lift');
    await picker.locator('.add-searched').click();
    await page.locator('.ios-dialog-action', { hasText: 'Legs' }).click();
    await expect(picker.locator('.pick-done')).toHaveText('Done (1)');
    await picker.locator('.pick-done').click();
    await expect.poll(async () => (await account.saved('exercises')).at(-1)).toMatchObject({ name: 'Zorp Lift', category: 'Legs' });
    const made = (await account.saved('exercises')).at(-1).id;
    await expect.poll(async () => (await account.saved('plans')).at(-1).exerciseIds).toEqual([made]);
});

test('a new workout can start from a day you already did', async ({ open }) => {
    const account = await makeAccount({ ...demo(), plans: [], logs: [
        ...[[1, SQUAT], [2, BENCH], [3, SQUAT]].map(([id, ex]) => set(id, '2026-12-14', ex, 1, 100, 5)),
        set(4, '2026-12-16', BENCH, 1, 100, 5), set(5, '2026-12-16', PRESS, 1, 60, 5),
    ] });
    const page = await open(account);
    await pane(page, 'plan');
    await expect(page.locator('[data-past-day]')).toHaveCount(2);
    await page.locator('[data-past-day="2026-12-14"]').click();
    const name = page.locator('#plan-list .prog-name-box');
    await expect(name).toHaveValue('Legs + Push');
    await name.fill('Monday');
    await name.press('Enter');
    await expect.poll(() => account.saved('plans')).toEqual([{ id: expect.any(String), name: 'Monday', exerciseIds: [SQUAT, BENCH] }]);
    await expect(page.locator('[data-plan-row]')).toContainText('Last done Dec 14');
    // The same list is there when making another.
    await page.locator('#new-plan-btn').click();
    await choose(page, 'Copy Today');
    await expect(page.locator('#plan-list .prog-ex')).toHaveCount(2);
});

// "More tools" on the open exercise: each word is a tap in its sheets.
async function tools(page, ...words) {
    await page.locator('#plan-list [data-prog-tools]').click();
    for (const word of words) await page.locator('.ios-sheet button').filter({ hasText: word }).first().click();
    await expect(page.locator('.ios-sheet')).toHaveCount(0);
}

test('More tools: a weight that goes up, a 5+ and a drop set, rest and a superset', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await pane(page, 'plan');
    await page.locator('[data-toggle="plan-a"]').click();
    const row = page.locator(`#plan-list [data-prog-exsets="saved,plan-a,${BENCH}"]`);
    await row.click();
    await expect(page.locator('#plan-list .plan-set-head').filter({ hasText: 'RPE' })).toHaveCount(1);
    await tools(page, 'How the Weight Goes Up', '+5 lb Each Time');
    await expect(page.locator('#plan-list .plan-set-head').filter({ hasText: 'RPE' })).toHaveCount(0);
    await tools(page, '5+ and Drop Sets', 'on the Last Set');
    await tools(page, '5+ and Drop Sets', 'Drop Set at the End');
    await tools(page, 'Rest Time', '3:00');
    await tools(page, 'Superset', /./);
    const plan = async () => (await account.saved('plans')).find(p => p.id === 'plan-a');
    await expect.poll(async () => (await plan()).targets[BENCH].with).toBeTruthy();
    const t = (await plan()).targets[BENCH], pair = t.with;
    expect(t).toMatchObject({ unit: 'lb', add: 5, rest: 180 });
    expect(t.sets.every(s => s.weight == null && s.rpe == null)).toBe(true);
    expect(t.sets.slice(-2)).toEqual([{ weight: null, reps: 5, amrap: true }, { weight: null, reps: null, drop: true }]);
    await expect(row).toContainText('+5 lb, rest 3:00, superset with');
    // On the day: the timer is at its rest, and the two go back and forth.
    await start(page, 'plan-a');
    const head = page.locator('#session-ex-head');
    await expect(head).toContainText('Superset with');
    await expect(page.locator('#corner-timer .ct-time')).toContainText('3:00');
    await expect(page.locator('#corner-timer .run')).toHaveCount(0); // it never starts by itself
    const at = () => page.evaluate(() => activeSession.exerciseIds[activeSession.currentIndex]);
    await logSet(page, 45, 5);
    expect(await at()).toBe(pair);
    await expect(page.locator('#corner-timer .ct-time')).toContainText('2:00');
    await logSet(page, 20, 8);
    expect(await at()).toBe(BENCH);
    // Off again: nothing of it stays.
    await page.evaluate(() => exitSessionMode());
    await pane(page, 'plan');
    if (!await row.isVisible()) await page.locator('[data-toggle="plan-a"]').click();
    await row.click();
    await tools(page, 'Superset', 'No Superset');
    await expect.poll(async () => (await plan()).targets[BENCH].with).toBe(undefined);
});

test('a rest time leaves sets that are "same as last time" alone', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await pane(page, 'plan');
    await page.evaluate(id => planChange('plan-b', day => { delete day.targets[id]; }), SQUAT);
    await page.locator('[data-toggle="plan-b"]').click();
    const row = page.locator(`#plan-list [data-prog-exsets="saved,plan-b,${SQUAT}"]`);
    await expect(row).toContainText('Same as last time');
    await row.click();
    await tools(page, 'Rest Time', '4:00');
    await expect.poll(async () => (await account.saved('plans')).find(p => p.id === 'plan-b').targets).toEqual({ [SQUAT]: { unit: 'lb', sets: [], rest: 240 } });
    await row.click();
    await expect(row).toContainText('Same as last time, rest 4:00');
    await start(page, 'plan-b');
    expect(await page.evaluate(id => sessionTargetFor(id).fromLast, SQUAT)).toBe(true);
});

test('+5 lb each time: up when every set is hit, 10% off after 3 misses, a light day on its own', async ({ open }) => {
    const page = await open(await makeAccount(demo()));
    const next = days => page.evaluate(([id, days]) => {
        const all = getLogs;
        window.getLogs = () => days.flatMap(([weight, reps], d) => reps.map((r, i) => ({ id: `${d}-${i}`, exerciseId: id, date: `2026-11-${10 + d}`, set: i + 1, weight, reps: r })));
        const t = { unit: 'lb', add: 5, sets: [{ reps: 5, warmup: true }, { reps: 5 }, { reps: 5 }, { reps: 5, amrap: true }, { drop: true }] };
        const out = t.sets.map(s => resolvePlannedWeight(t, s, id));
        window.getLogs = all;
        return out;
    }, [BENCH, days]);
    expect(await next([[200, [5, 5, 8]]])).toEqual([105, 205, 205, 205, 165]);
    expect((await next([[200, [5, 5, 4]]]))[1]).toBe(200);
    expect((await next([[200, [5, 5]]]))[1]).toBe(200); // a set short
    expect((await next([[200, [5, 4, 3]], [200, [5, 5, 4]], [200, [5, 5, 4]]]))[1]).toBe(180);
    expect((await next([[200, [5, 5, 5]], [140, [12, 12, 12]]]))[1]).toBe(205); // sets of 12 in between
});

test('an exercise can count seconds, in its sets, the log and the history', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await pane(page, 'plan');
    await page.locator('[data-toggle="plan-b"]').click();
    await page.locator(`#plan-list [data-prog-exsets="saved,plan-b,${SQUAT}"]`).click();
    await tools(page, 'Count Seconds');
    await expect(page.locator('#plan-list .plan-set-head').filter({ hasText: 'Seconds' })).toHaveCount(1);
    await expect.poll(async () => (await account.saved('exercises')).find(e => e.id === SQUAT).timed).toBe(true);
    await start(page, 'plan-b');
    await expect(page.locator('#log-reps-word')).toHaveText('Seconds');
    await logSet(page, 25, 45);
    await expect(page.locator('#log-history-list')).toContainText('25 lb \u00d7 45 sec');
});

test('an exercise never done before aims for 3 sets, and finished lifts show sets, not minutes', async ({ open }) => {
    const data = demo();
    data.exercises.push({ id: 'legs__stiff', name: 'Deadlift (stiff leg)', category: 'Legs' });
    data.plans[1].exerciseIds = [SQUAT, 'legs__stiff', RUN];
    const account = await makeAccount(data);
    const page = await open(account);
    await start(page, 'plan-b');
    const pill = n => page.locator(`#log-session-strip [data-idx="${n}"]`);
    await expect(pill(0).locator('small')).toHaveText('0/2'); // last time's sets
    await expect(pill(1).locator('small')).toHaveText('0/3');
    await expect(pill(2).locator('small')).toHaveCount(0); // cardio has no sets
    await pill(1).click();
    await expect(page.locator('#session-ex-head')).toContainText('set 1 of 3');
    await logSet(page, 185, 8);
    await expect(pill(1).locator('small')).toHaveText('1/3');
    await expect(page.locator('#log-weight')).toHaveValue('185'); // carries over
    await logSet(page, 185, 8);
    await expect(pill(1)).not.toHaveClass(/done/);
    await logSet(page, 185, 8);
    await expect(pill(1)).toHaveClass(/done/);
    await expect(pill(1).locator('small')).toHaveText('3/3');
    await expect(page.locator('#session-next-up')).toBeVisible();
    expect(await account.saved('plans')).toEqual(data.plans);
});
