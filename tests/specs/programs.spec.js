// Multi-week programs: building, running, finishing.
const { test, expect, makeAccount, pane, logSet, confirmDialog, tab, ready, settled, TODAY } = require('../helpers');
const { demo, SQUAT } = require('../demo-data');

// A running two-week program (Work, then Test) of Push Day and Leg Day.
const running = (more = {}) => ({
    id: 'prog-run', name: 'Two weeks', startDate: '2026-12-10', status: 'active', perWeek: 2,
    phases: [{ type: 'work', weeks: 1 }, { type: 'test', weeks: 1 }],
    pattern: ['plan-a', 'plan-b', null, null, null, null, null],
    liftIds: [SQUAT], goals: { [SQUAT]: 315 }, baseline: { [SQUAT]: 290 }, done: [], ...more,
});
const withProgram = more => ({ ...demo(), programs: [running(more)] });
const program = async (account, id = 'prog-run') => (await account.saved('programs')).find(p => p.id === id);

async function finishWorkout(page) {
    await settled(page);
    await page.locator('#session-finish-link').click();
    // Asks only when exercises are left unchecked.
    await expect(page.locator('.ios-dialog-action, #log-session-summary:not(.hidden)').first()).toBeVisible();
    if (await page.locator('.ios-dialog-action').isVisible()) await confirmDialog(page);
    await expect(page.locator('#log-session-summary')).toBeVisible();
}

test('building a program saves it, and starting it keeps the saved one', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await pane(page, 'program');
    await page.locator('[data-prog-new]').click();
    await page.locator('[data-prog-template="simple10"]').click();
    await page.locator('#prog-name').fill('My "ten" weeks');
    await page.locator('[data-prog-create]').click();
    await expect.poll(() => account.saved('programs')).toEqual([{
        id: expect.any(String), name: 'My "ten" weeks', status: 'saved', perWeek: 2, liftIds: [], goals: {},
        phases: [{ type: 'work', weeks: 5 }, { type: 'off', weeks: 1 }, { type: 'work', weeks: 3 }, { type: 'test', weeks: 1 }],
        pattern: ['plan-a', 'plan-b', null, null, null, null, null],
    }]);
    const [saved] = await account.saved('programs');

    await page.locator(`[data-prog-begin="${saved.id}"]`).click();
    await expect.poll(async () => (await account.saved('programs')).length).toBe(2);
    const [first, active] = await account.saved('programs');
    expect(first).toEqual(saved);
    expect(active).toMatchObject({ status: 'active', sourceId: saved.id, startDate: TODAY, name: saved.name, pattern: saved.pattern, phases: saved.phases, done: [] });
    expect(active.id).not.toBe(saved.id);
});

test('starting another program ends the running one, but not on one tap', async ({ open }) => {
    const data = withProgram({ done: [{ n: 0, date: '2026-12-11', sets: 3, prs: 0 }] });
    data.programs.push({ id: 'prog-saved', name: 'Next one', status: 'saved', perWeek: 1, phases: [{ type: 'work', weeks: 2 }], pattern: ['plan-b', null, null, null, null, null, null], liftIds: [SQUAT], goals: {} });
    const account = await makeAccount(data);
    const page = await open(account);
    await pane(page, 'program');
    await page.locator('[data-prog-open="prog-saved"]').click();
    await page.locator('[data-prog-begin="prog-saved"]').click();
    // It asks first, with a pop-up or by turning the button into "Tap again".
    const again = page.locator('.ios-dialog-action, [data-prog-begin="prog-saved"]:has-text("Tap again")').first();
    await expect(again).toBeVisible();
    expect(await account.saved('programs')).toEqual(data.programs);
    await again.click();
    await expect.poll(async () => (await account.saved('programs')).map(p => p.status)).toEqual(['ended', 'saved', 'active']);
    expect(await program(account)).toEqual({ ...data.programs[0], status: 'ended' }); // its history stays
    // Squat's best is 250 x 5, about 292.
    expect((await account.saved('programs'))[2].baseline).toEqual({ [SQUAT]: 292 });
});

test('doing the next workout moves the program on, and reopening keeps its place', async ({ open }) => {
    const account = await makeAccount(withProgram());
    const page = await open(account);
    await expect(page.locator('#program-up-next')).toContainText('Push Day');
    await page.locator('#program-up-next [data-prog-start="0"]').click();
    await settled(page);
    await logSet(page, 185, 5);
    await expect.poll(async () => (await account.saved('activeSession'))?.logIds.length).toBe(1);
    expect((await account.saved('activeSession')).program).toEqual({ id: 'prog-run', n: 0 });
    await page.reload();
    await ready(page);
    await expect(page.locator('#log-session-title')).toHaveText('Push Day');
    await finishWorkout(page);
    await expect.poll(async () => (await program(account)).done).toEqual([{ n: 0, date: TODAY, sets: 1, prs: 0 }]);
    expect((await program(account)).status).toBe('active');

    await page.locator('#session-summary-done').click();
    await pane(page, 'log');
    await expect(page.locator('#program-up-next')).toContainText('Leg Day');
    await tab(page, 'calendar');
    await expect(page.locator('#cal-program')).toBeVisible();
});

test('the last workout finishes the program and keeps the tested max', async ({ open }) => {
    const done = [0, 1, 2].map(n => ({ n, date: `2026-12-1${n + 1}`, sets: 3, prs: 0 }));
    const account = await makeAccount(withProgram({ done }));
    const page = await open(account);
    await page.locator('#program-up-next [data-prog-start="3"]').click();
    await settled(page);
    await expect(page.locator('#log-weight')).toHaveValue('130'); // test week: 45% of 290
    // The planned warmup ladder up to the old max, then a single at the goal.
    for (let n = 1; n <= 6; n++) {
        await expect(page.locator('#log-set-label')).toHaveText(`Set ${n}`);
        await logSet(page, null, null);
    }
    await expect(page.locator('#log-weight')).toHaveValue('315');
    await logSet(page, 305, 1);
    await finishWorkout(page);
    await expect.poll(async () => (await program(account)).status).toBe('finished');
    const p = await program(account);
    expect(p.finishedAt).toBe(TODAY);
    expect(p.done).toHaveLength(4);
    expect(p.final).toEqual({ [SQUAT]: 305 });
    expect(p.baseline).toEqual({ [SQUAT]: 290 });
    await expect(page.locator('#program-up-next [data-prog-start]')).toHaveCount(0);
});

test('a program whose workout was deleted can skip it and still finish', async ({ open }) => {
    const data = withProgram({ done: [0, 1, 2].map(n => ({ n, date: `2026-12-1${n + 1}`, sets: 3, prs: 0 })) });
    data.plans = data.plans.filter(p => p.id !== 'plan-b');
    const account = await makeAccount(data);
    const page = await open(account);
    await page.locator('#program-up-next [data-prog-skip="3"]').click();
    await expect.poll(async () => (await program(account)).status).toBe('finished');
    expect((await program(account)).done[3]).toEqual({ n: 3, date: TODAY, skipped: true });
});

test('week types give the right weights', async ({ open }) => {
    const page = await open(await makeAccount(demo()));
    const weights = await page.evaluate(() => {
        const target = (type, i, goal) => programWeekTarget(type, i, true, 300, null, goal).sets.map(s => `${s.weight}x${s.reps}${s.warmup ? 'w' : ''}`);
        return { work1: target('work', 0), work3: target('work', 2), push1: target('push', 0), peak: target('peak', 0), off: target('off', 0), test: target('test', 0, 315) };
    });
    expect(weights).toEqual({
        work1: ['150x5w', '210x5', '210x5', '210x5'],
        work3: ['150x5w', '225x5', '225x5', '225x5'],
        push1: ['150x5w', '240x4', '240x4', '240x4', '240x4'],
        peak: ['150x5w', '270x2', '270x2', '270x2'],
        off: ['180x5', '180x5'],
        test: ['135x5w', '180x3w', '225x2w', '255x1w', '280x1', '300x1', '315x1'],
    });
    // After a deload, Work picks up at the last block's top week.
    const steps = await page.evaluate(() => programWeeks({ phases: [{ type: 'work', weeks: 3 }, { type: 'off', weeks: 1 }, { type: 'work', weeks: 2 }] }).map(w => `${w.type}${w.i}`));
    expect(steps).toEqual(['work0', 'work1', 'work2', 'off0', 'work2', 'work3']);
});
