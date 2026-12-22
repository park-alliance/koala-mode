// Saved workouts (called plans in the code) and doing one.
const { test, expect, makeAccount, pane, logSet, confirmDialog, undo, ready, settled, TODAY } = require('../helpers');
const { demo, BENCH, PRESS, SQUAT } = require('../demo-data');

async function start(page, id) {
    await pane(page, 'plan');
    await page.locator(`[data-toggle="${id}"]`).click();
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
    const picker = page.locator('#plan-editor-picker');
    await picker.locator('.log-list-row', { hasText: 'Push' }).click();
    await picker.locator('.log-list-row', { hasText: 'Bench Press' }).click();
    // Looking at another page and back doesn't lose it.
    await pane(page, 'log');
    await pane(page, 'plan');
    await expect(page.locator('#plan-name-input')).toHaveValue('Full "Body" Day');
    await picker.locator('.picker-back').click();
    await picker.locator('.log-list-row', { hasText: 'Legs' }).click();
    await picker.locator('.log-list-row', { hasText: 'Squat' }).click();
    await page.locator('#plan-save-btn').click();
    await expect.poll(() => account.saved('plans')).toEqual([...demo().plans,
        expect.objectContaining({ id: expect.any(String), name: 'Full "Body" Day', exerciseIds: [BENCH, SQUAT] })]);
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
