// Saved workouts (called plans in the code) and doing one.
const { test, expect, makeAccount, pane, logSet, confirmDialog, undo, ready, settled, TODAY } = require('../helpers');
const { demo, BENCH, PRESS, SQUAT } = require('../demo-data');

async function start(page, id) {
    await pane(page, 'plan');
    await page.locator(`[data-start="${id}"]`).click();
    await expect(page.locator('#log-session-view')).toBeVisible();
    await settled(page);
}

test('building a workout saves it next to the others', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await pane(page, 'plan');
    await page.locator('#new-plan-btn').click();
    await page.locator('#plan-name-input').fill('Full "Body" Day');
    const picker = page.locator('#plan-editor-pick');
    await page.locator('#plan-editor-add').click();
    await expect(picker.locator('[data-id]')).toHaveCount(0); // the categories first
    await picker.locator('[data-cat="Push"]').click();
    await picker.locator('[data-id]', { hasText: 'Overhead Press' }).click();
    await picker.locator('[data-id]', { hasText: 'Bench Press' }).click();
    await picker.locator('[data-id]', { hasText: 'Overhead Press' }).click(); // changed my mind
    // Looking at another page and back doesn't lose it.
    await pane(page, 'log');
    await pane(page, 'plan');
    await expect(picker.locator('.pick-done')).toHaveText('Done (1)');
    await picker.locator('[data-cat="Legs"]').click();
    await picker.locator('[data-id]', { hasText: 'Squat' }).click();
    await picker.locator('.pick-done').click();
    await expect(page.locator('#plan-name-input')).toHaveValue('Full "Body" Day');
    // Cancel puts it back as it was.
    await page.locator('#plan-editor-add').click();
    await picker.locator('[data-cat="Legs"]').click();
    await picker.locator('[data-id]', { hasText: 'Squat' }).click();
    await picker.locator('.pick-cancel').click();
    await expect(page.locator('#plan-editor-exercise-list')).toContainText('Squat');
    await page.locator('#plan-save-btn').click();
    await expect.poll(() => account.saved('plans')).toEqual([...demo().plans,
        expect.objectContaining({ id: expect.any(String), name: 'Full "Body" Day', exerciseIds: [BENCH, SQUAT] })]);
    expect((await account.saved('plans'))[2]).not.toHaveProperty('targets');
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
    await page.locator('[data-edit="plan-a"]').click();
    await page.locator('#plan-name-input').fill('Heavy Push');
    await page.locator('#plan-save-btn').click();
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
    await confirmDialog(page);
    await expect.poll(() => account.saved('activeSession')).toBeNull();
    expect((await account.saved('logs')).filter(l => l.weight === 260)).toHaveLength(1);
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
    await expect(page.locator('#toast')).toContainText('Bench Press added');
    await expect(page.locator('#session-ex-head')).toContainText('Squat');
    await expect.poll(ids).toEqual([SQUAT, BENCH]);
    await sheet('Swap Exercise');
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
    await page.locator('[data-edit="plan-b"]').click();
    const row = page.locator(`#plan-editor-exercise-list [data-open="${SQUAT}"]`);
    await expect(row).toContainText('same as last time');
    // Opening it shows last time in grey; that alone saves nothing.
    await row.click();
    const weights = page.locator('.plan-set-input[data-field="weight"]');
    await expect(weights).toHaveCount(2);
    await expect(weights.first()).toHaveAttribute('placeholder', '250');
    await page.locator('#plan-save-btn').click();
    await settled(page);
    expect(await account.saved('plans')).toEqual(demo().plans);

    await page.locator('[data-edit="plan-b"]').click();
    await row.click();
    await weights.first().fill('255');
    await page.locator('#plan-save-btn').click();
    await expect.poll(async () => (await account.saved('plans'))[1].targets)
        .toEqual({ [SQUAT]: { unit: 'lb', sets: [{ weight: 255, reps: null }, { weight: 255, reps: null }] } });
    // On the day: the planned weight, and last time's reps.
    await start(page, 'plan-b');
    await expect(page.locator('#log-weight')).toHaveValue('255');
    await expect(page.locator('#log-reps')).toHaveAttribute('placeholder', '5');
});

test('a search with no match offers to add it, right where you are', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await pane(page, 'plan');
    await page.locator('#new-plan-btn').click();
    await page.locator('#plan-name-input').fill('Odd lifts');
    await page.locator('#plan-editor-add').click();
    const picker = page.locator('#plan-editor-pick');
    await picker.locator('.picker-search').fill('zorp lift');
    await picker.locator('.add-searched').click();
    await page.locator('.ios-dialog-action', { hasText: 'Legs' }).click();
    await expect(picker.locator('.pick-done')).toHaveText('Done (1)');
    await picker.locator('.pick-done').click();
    await page.locator('#plan-save-btn').click();
    await expect.poll(async () => (await account.saved('exercises')).at(-1)).toMatchObject({ name: 'Zorp Lift', category: 'Legs' });
    const made = (await account.saved('exercises')).at(-1).id;
    await expect.poll(async () => (await account.saved('plans')).at(-1).exerciseIds).toEqual([made]);
});
