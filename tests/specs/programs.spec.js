// Multi-week programs: building, running, finishing.
const { test, expect, makeAccount, pane, openExercise, logSet, confirmDialog, undo, tab, ready, settled, TODAY } = require('../helpers');
const { demo, set, BENCH, PRESS, SQUAT } = require('../demo-data');

// A running two-week program (Work, then Test) of Push Day and Leg Day.
const running = (more = {}) => ({
    id: 'prog-run', name: 'Two weeks', startDate: '2026-12-10', status: 'active', perWeek: 2,
    phases: [{ type: 'work', weeks: 1 }, { type: 'test', weeks: 1 }],
    pattern: ['plan-a', 'plan-b', null, null, null, null, null],
    liftIds: [SQUAT], goals: { [SQUAT]: 315 }, baseline: { [SQUAT]: 290 }, done: [], ...more,
});
const withProgram = more => ({ ...demo(), programs: [running(more)] });
const program = async (account, id = 'prog-run') => (await account.saved('programs')).find(p => p.id === id);

// In the builder: opens workout `slot` for every week, or for one week. It's changed right there.
async function editInBuilder(page, slot, wk = 'every') {
    const card = page.locator(`[data-draft-open="${wk},${slot}"]`);
    if (await card.getAttribute('aria-expanded') !== 'true') await card.click();
}
// The name of an open workout, typed in place.
async function rename(page, key, name) {
    await page.locator(`[data-prog-pen="${key}"]`).click();
    await expect(page.locator(`[data-prog-namebox="${key}"]`)).toBeFocused();
    await page.locator(`[data-prog-namebox="${key}"]`).fill(name);
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-prog-namebox]')).toHaveCount(0);
}
// Adds an exercise from the list, found by typing.
async function addTo(page, key, words, id) {
    await page.locator(`[data-prog-exadd="${key}"]`).click();
    await page.locator('#prog-day-pick .picker-search').fill(words);
    await page.locator(`#prog-day-pick [data-id="${id}"]`).click();
    await page.locator('#prog-day-pick .pick-done').click();
}
const swapFor = (page, name) => page.locator('.ios-sheet button').filter({ hasText: name }).first().click();
// Saves the program and answers "Add ... to your workouts?", which only comes up for changed ones.
async function saveAndAnswer(page, answer = 'Only in This Program') {
    await page.locator('[data-prog-create]').click();
    await page.locator('.ios-sheet button, .ios-dialog button').filter({ hasText: answer }).click();
}

async function finishWorkout(page) {
    await settled(page);
    await page.locator('#session-finish-link').click();
    // Asks only when exercises are left unchecked.
    await expect(page.locator('.ios-dialog-action, #log-session-summary:not(.hidden)').first()).toBeVisible();
    if (await page.locator('.ios-dialog-action').isVisible()) await confirmDialog(page);
    await expect(page.locator('#log-session-summary')).toBeVisible();
    await page.locator('#splash-done').click(); // the share screen is on top
}

test('building a program saves it, and starting it keeps the saved one', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await pane(page, 'program'); // none yet: the starting points show right away
    // Its length as bars, a number on the longer ones.
    await expect(page.locator('[data-prog-template="weeks12"] .prog-phase-bars i')).toHaveText(['5', '', '5', '']);
    await page.locator('[data-prog-template="weeks12"]').click();
    await page.locator('#prog-name').fill('My "twelve" weeks');
    await page.locator('[data-prog-create]').click();
    await expect.poll(() => account.saved('programs')).toEqual([{
        id: expect.any(String), name: 'My "twelve" weeks', style: 'strength', status: 'saved', perWeek: 2, liftIds: [], goals: {},
        phases: [{ type: 'work', weeks: 5 }, { type: 'off', weeks: 1 }, { type: 'work', weeks: 5 }, { type: 'test', weeks: 1 }],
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
    await page.locator('[data-prog-library="1"]').click();
    await page.locator('[data-prog-open="prog-saved"]').click();
    await page.locator('[data-prog-begin="prog-saved"]').click();
    // It asks first, with a pop-up or by turning the button into "Tap again".
    const again = page.locator('.ios-dialog-action, [data-prog-begin="prog-saved"]:has-text("Tap again")').first();
    await expect(again).toBeVisible();
    expect(await account.saved('programs')).toEqual(data.programs);
    await again.click();
    await expect.poll(async () => (await account.saved('programs')).map(p => p.status)).toEqual(['ended', 'saved', 'active']);
    expect(await program(account)).toEqual({ ...data.programs[0], status: 'ended' }); // its history stays
    // Squat's best is 250 x 5 at RPE 3, read as 250 x 8: about 317.
    expect((await account.saved('programs'))[2].baseline).toEqual({ [SQUAT]: 317 });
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

test('a strength goal is a weight and reps, tested and tracked for those reps', async ({ open }) => {
    const account = await makeAccount({ ...demo(), programs: [running({ status: 'saved', liftIds: [], goals: {}, baseline: {}, phases: [{ type: 'work', weeks: 1 }, { type: 'test', weeks: 1 }] })] });
    const page = await open(account);
    await pane(page, 'program');
    await page.locator('[data-prog-open="prog-run"]').click();
    await page.locator('[data-prog-edit="prog-run"]').click();
    await page.locator('[data-prog-liftsopen]').click();
    await page.locator(`.prog-pick-row[data-prog-lift="${SQUAT}"]`).click();
    const now = page.locator(`[data-prog-goalnow="${SQUAT}"]`);
    await expect(now).toContainText('\u00d7 5');
    await page.locator(`[data-prog-goalreps="${SQUAT}"]`).fill('3');
    await expect(now).toContainText('\u00d7 3');
    await page.locator(`[data-prog-goal="${SQUAT}"]`).fill('300');
    await page.locator('[data-prog-create]').click();
    await expect.poll(async () => (await program(account)).goalReps).toEqual({ [SQUAT]: 3 });
    expect((await program(account)).goals).toEqual({ [SQUAT]: 300 });

    // Started: the page tracks it for 3 reps, and the Test week asks for it.
    await page.evaluate(() => programBegin('prog-run'));
    await expect.poll(async () => (await account.saved('programs')).length).toBe(2);
    expect((await account.saved('programs'))[1]).toMatchObject({ goals: { [SQUAT]: 300 }, goalReps: { [SQUAT]: 3 } });
    await pane(page, 'program');
    await expect(page.locator('.prog-goal').first()).toContainText('/ 300 lb \u00d7 3');
    const last = await page.evaluate(id => { const p = activeProgram(), s = programSessions(p).find(x => x.type === 'test'); return programDayTarget(p, s, id, null).sets.pop(); }, SQUAT);
    expect(last).toEqual({ weight: 300, reps: 3 });
});

test('one exercise can have several strength goals', async ({ open }) => {
    const account = await makeAccount({ ...demo(), programs: [running({ status: 'saved', goals: { [SQUAT]: 315 }, goalReps: { [SQUAT]: 5 }, baseline: {}, phases: [{ type: 'work', weeks: 1 }, { type: 'test', weeks: 1 }] })] });
    const page = await open(account);
    await pane(page, 'program');
    const lines = page.locator(`[data-prog-goalline="${SQUAT}"]`);
    const values = () => lines.locator('input').evaluateAll(all => all.map(i => i.value).join(' '));
    await page.locator('[data-prog-open="prog-run"]').click();
    await page.locator('[data-prog-edit="prog-run"]').click();
    await page.locator(`[data-prog-goaladd="${SQUAT}"]`).click();
    await expect(lines).toHaveCount(2);
    await expect(lines.nth(1).locator('[data-prog-goalnow]')).toContainText('\u00d7 1'); // the next one is a single
    await lines.nth(1).locator('[data-prog-goal]').fill('405');
    await page.locator(`[data-prog-goaladd="${SQUAT}"]`).click(); // what was typed stays
    expect(await values()).toMatch(/^315 5 405 1 \d+ 3$/);
    await lines.nth(2).locator('[data-prog-goalgone]').click();
    await expect(lines).toHaveCount(2);
    await page.locator('[data-prog-create]').click();
    // Fewest reps first; what older versions of the app read is still one goal.
    await expect.poll(async () => (await program(account)).moreGoals).toEqual({ [SQUAT]: [{ weight: 315, reps: 5 }] });
    expect(await program(account)).toMatchObject({ goals: { [SQUAT]: 405 }, goalReps: { [SQUAT]: 1 } });

    // Started: both are tracked, and the Test week asks for both.
    await page.evaluate(() => programBegin('prog-run'));
    await expect.poll(async () => (await account.saved('programs')).length).toBe(2);
    expect((await account.saved('programs'))[1]).toMatchObject({ goals: { [SQUAT]: 405 }, moreGoals: { [SQUAT]: [{ weight: 315, reps: 5 }] } });
    await pane(page, 'program');
    await expect(page.locator('.prog-goal').first()).toContainText('/ 405 lb \u00d7 1');
    await expect(page.locator('.prog-goal').first()).toContainText('/ 315 lb \u00d7 5');
    const last = await page.evaluate(id => { const p = activeProgram(), s = programSessions(p).find(x => x.type === 'test'); return programDayTarget(p, s, id, null).sets.slice(-2); }, SQUAT);
    expect(last).toEqual([{ weight: 405, reps: 1 }, { weight: 315, reps: 5 }]);
    expect(await page.evaluate(id => programGoalEnd(activeProgram(), { id, after: 380 }), SQUAT)).toMatch(/405 lb \u00d7 1<.*315 lb \u00d7 5, reached</);
});

test('the graph next to a strength goal shows the way to it, and follows what is typed', async ({ open }) => {
    const account = await makeAccount({ ...demo(), programs: [running({ status: 'saved', goalReps: { [SQUAT]: 1 }, moreGoals: { [SQUAT]: [{ weight: 300, reps: 5 }] } })] });
    const page = await open(account);
    await pane(page, 'program');
    await page.locator('[data-prog-open="prog-run"]').click();
    await page.locator('[data-prog-edit="prog-run"]').click();
    const plot = page.locator(`[data-prog-goalplot="${SQUAT}"]`), button = page.locator('[data-prog-goalplotbtn]');
    await expect(plot).toHaveCount(0);
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await expect(plot.locator('.trend-goal-label')).toHaveText(['300 \u00d7 5', '315 \u00d7 1']); // 300 for 5 takes a 350 max
    await plot.locator('.trend-point').last().click();
    await expect(plot.locator('.trend-tooltip')).toHaveClass(/visible/);
    // All of the history, and a chip for less of it.
    const range = plot.locator('[data-prog-goalrange]'), shown = await plot.locator('.trend-point').count();
    expect(shown).toBe(await page.evaluate(id => computeExerciseTrendPoints(id).length, SQUAT));
    for (const text of ['1Y', '3M', 'All']) { await range.click(); await expect(range).toHaveText(text); }
    await expect(plot.locator('.trend-point')).toHaveCount(shown);
    await page.locator('[data-prog-goal]').first().fill('365');
    await expect(plot.locator('.trend-goal-label')).toHaveText(['365 \u00d7 1', '300 \u00d7 5']);
    await expect(page.locator('[data-prog-goal]').first()).toBeFocused();
    await button.click();
    await expect(plot).toHaveCount(0);
    await expect(page.locator('[data-prog-goal]').first()).toHaveValue('365');
});

test('opening a program with several goals changes nothing, and the last goal removed frees the lift', async ({ open }) => {
    const mine = running({ id: 'mine', status: 'saved', goalReps: { [SQUAT]: 1 }, moreGoals: { [SQUAT]: [{ weight: 275, reps: 5 }] } });
    const account = await makeAccount({ ...demo(), programs: [mine] });
    const page = await open(account);
    await pane(page, 'program');
    await page.locator('[data-prog-open="mine"]').click();
    await page.locator('[data-prog-edit="mine"]').click();
    await page.locator('[data-prog-home]').click(); // no "Leave without saving?", and its card is still open
    await page.locator('[data-prog-edit="mine"]').click();
    await page.locator('[data-prog-goalgone]').first().click();
    await page.locator('[data-prog-goalgone]').click();
    await expect(page.locator('[data-prog-liftsopen]')).toHaveText('+ Set a strength goal');
    await page.locator('[data-prog-create]').click();
    await expect.poll(async () => (await program(account, 'mine')).liftIds).toEqual([]);
    expect((await program(account, 'mine')).goals).toEqual({});
    expect((await program(account, 'mine')).moreGoals).toBeUndefined();
});

test('a goal from before reps is a single, and opening it changes nothing', async ({ open }) => {
    const old = running({ status: 'finished', startDate: '2026-11-01', finishedAt: '2026-12-12', final: { [SQUAT]: 320 }, done: [{ n: 0, date: '2026-12-12', sets: 3, prs: 1 }] });
    const account = await makeAccount({ ...demo(), programs: [old, running({ id: 'mine', status: 'saved' })] });
    const page = await open(account);
    await pane(page, 'program');
    await page.locator('[data-prog-open="mine"]').click();
    await page.locator('[data-prog-edit="mine"]').click();
    await expect(page.locator(`[data-prog-goal="${SQUAT}"]`)).toHaveValue('315');
    await expect(page.locator(`[data-prog-goalreps="${SQUAT}"]`)).toHaveValue('1');
    await page.locator('[data-prog-home]').click(); // no "Leave without saving?"
    await page.locator('[data-prog-past="prog-run"]').click();
    await expect(page.locator('.prog-past-max')).toContainText('Goal 315 lb \u00d7 1, reached');
    expect((await account.saved('programs'))[0]).toEqual(old);
});

test('week types give the right weights', async ({ open }) => {
    const page = await open(await makeAccount(demo()));
    const weights = await page.evaluate(() => {
        const target = (type, i, goals) => programWeekTarget(type, i, true, 300, null, goals).sets.map(s => `${s.weight}x${s.reps}${s.warmup ? 'w' : ''}`);
        return { work1: target('work', 0), work3: target('work', 2), push1: target('push', 0), peak: target('peak', 0), off: target('off', 0), test: target('test', 0, [{ weight: 315, reps: 1 }]),
            reps: target('test', 0, [{ weight: 275, reps: 5 }]), easy: target('test', 0, [{ weight: 200, reps: 5 }]),
            both: target('test', 0, [{ weight: 275, reps: 5 }, { weight: 315, reps: 1 }]), two: target('test', 0, [{ weight: 275, reps: 5 }, { weight: 290, reps: 3 }]) };
    });
    expect(weights).toEqual({
        work1: ['150x5w', '210x5', '210x5', '210x5'],
        work3: ['150x5w', '225x5', '225x5', '225x5'],
        push1: ['150x5w', '240x4', '240x4', '240x4', '240x4'],
        peak: ['150x5w', '270x2', '270x2', '270x2'],
        off: ['180x5', '180x5'],
        test: ['135x5w', '180x3w', '225x2w', '255x1w', '280x1', '300x1', '315x1'],
        reps: ['140x5w', '195x3w', '235x1w', '275x5'],
        easy: ['130x5w', '180x3w', '215x1w', '255x5'], // 300 is about 257 for 5 already
        both: ['135x5w', '180x3w', '225x2w', '255x1w', '280x1', '300x1', '315x1', '275x5'],
        two: ['145x5w', '205x3w', '245x1w', '290x3', '275x5'],
    });
    // After a deload, Work picks up at the last block's top week.
    const steps = await page.evaluate(() => programWeeks({ phases: [{ type: 'work', weeks: 3 }, { type: 'off', weeks: 1 }, { type: 'work', weeks: 2 }] }).map(w => `${w.type}${w.i}`));
    expect(steps).toEqual(['work0', 'work1', 'work2', 'off0', 'work2', 'work3']);
});

// Taps weeks in the builder until just this one is open.
async function onlyWeek(page, n) {
    const open = await page.evaluate(() => programOpenWeeks());
    for (const k of open.filter(x => x !== n).concat(open.includes(n) ? [] : n)) await page.locator(`[data-prog-week="${k}"]`).click();
}

// ---- days that differ from week to week ----
const DIPS = 'push__dips';
// Four weeks of one Push day, bench with a goal; dips are a spare exercise.
const pushOnly = (more = {}) => {
    const data = demo();
    data.exercises.push({ id: DIPS, name: 'Dips', category: 'Push' });
    data.programs = [running({
        name: 'Push weeks', perWeek: 1, phases: [{ type: 'work', weeks: 4 }], pattern: ['plan-a', null, null, null, null, null, null],
        dayNames: ['Push', null, null, null, null, null, null], liftIds: [BENCH], goals: { [BENCH]: 240 }, baseline: { [BENCH]: 220 }, ...more,
    })];
    return data;
};
// Drags a row by its three lines onto another one's place.
async function dragRow(page, list, from, to) {
    await settled(page);
    const handles = page.locator(`${list} [data-drag-handle]:visible`);
    const a = await handles.nth(from).boundingBox(), b = await handles.nth(to).boundingBox();
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2 + (to > from ? 6 : -6), { steps: 6 });
    await page.mouse.up();
    await expect(page.locator('.dragging-row')).toHaveCount(0);
}
const dayIds = (page, wk) => page.evaluate(w => programDay(activeProgram(), w, 0).exerciseIds, wk);

test('changing the exercises carries into the next weeks', async ({ open }) => {
    const account = await makeAccount(pushOnly());
    const page = await open(account);
    const card = page.locator('#program-up-next');
    await expect(card).toContainText('Push');
    await expect(card).toContainText('Bench Press, Overhead Press');
    await card.locator('[data-prog-day]').click(); // that workout, open on the program's page
    await page.locator(`[data-prog-exremove="0,0,${PRESS}"]`).click();
    await addTo(page, '0,0', 'dips', DIPS);
    await page.locator('#program-pane [data-prog-start="0"]').click();
    await settled(page);
    await expect(page.locator('#log-session-title')).toHaveText('Push');
    await expect.poll(async () => (await account.saved('activeSession'))?.exerciseIds).toEqual([BENCH, DIPS]);
    await logSet(page, 155, 5);
    await finishWorkout(page);
    await expect.poll(async () => (await program(account)).done).toEqual([{ n: 0, date: TODAY, sets: 1, prs: 0 }]);
    expect((await program(account)).weekPlans).toEqual({ '0-0': { exerciseIds: [BENCH, DIPS] } });
    expect((await account.saved('plans')).find(p => p.id === 'plan-a').exerciseIds).toEqual([BENCH, PRESS]);
    await page.locator('#session-summary-done').click();
    await pane(page, 'log');
    await expect(card).toContainText('Same as last time');
    await expect(card).toContainText('Bench Press, Dips');
});

test('an exercise swapped during the workout comes back next week', async ({ open }) => {
    const account = await makeAccount(pushOnly());
    const page = await open(account);
    await page.locator('#program-up-next [data-prog-start="0"]').click();
    await settled(page);
    await page.evaluate(id => { activeSession.exerciseIds[1] = id; saveActiveSession(activeSession); }, DIPS);
    await logSet(page, 155, 5);
    await finishWorkout(page);
    await expect.poll(async () => (await program(account)).done).toEqual([{ n: 0, date: TODAY, sets: 1, prs: 0, exerciseIds: [BENCH, DIPS] }]);
    expect(await dayIds(page, 1)).toEqual([BENCH, DIPS]);
});

test('a goal lift swapped during the workout is back next week, in its place', async ({ open }) => {
    const data = pushOnly();
    data.programs[0].liftIds = [BENCH];
    data.programs[0].baseline = { [BENCH]: 220 };
    const account = await makeAccount(data);
    const page = await open(account);
    await page.locator('#program-up-next [data-prog-start="0"]').click();
    await settled(page);
    await page.locator('#session-current-swap').click();
    await expect(page.locator('#session-picker-panel .pick-note')).toContainText('just for today');
    await page.locator('#session-picker-panel .picker-search').fill('dips');
    await page.locator('#session-picker-panel [data-id]').first().click();
    await expect(page.locator('#toast')).toContainText('just for today');
    await logSet(page, 25, 8);
    await finishWorkout(page);
    await expect.poll(async () => (await program(account)).done[0]).toEqual({ n: 0, date: TODAY, sets: 1, prs: 0, exerciseIds: [DIPS, PRESS], next: [BENCH, PRESS] });
    expect(await dayIds(page, 0)).toEqual([DIPS, PRESS]);
    expect(await dayIds(page, 1)).toEqual([BENCH, PRESS]);
});

test('swaps suggested are your own, from the same category', async ({ open }) => {
    const account = await makeAccount(withProgram({ liftIds: [], goals: {}, baseline: {} }));
    const page = await open(account);
    await pane(page, 'program');
    const names = page.locator('#prog-day-pick [data-id]');
    await page.evaluate(() => saveExercises(getExercises().concat({ id: 'push__dips', name: 'Dips', category: 'Push' }, { id: 'push__arnold-press', name: 'Arnold Press', category: 'Push' }, { id: 'legs__leg-press', name: 'Leg Press', category: 'Legs' })));
    await page.locator(`[data-prog-exswap$=",${PRESS}"]`).first().click();
    await expect(page.locator('#prog-day-pick [data-cat="Push"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(names.first()).toContainText('Arnold Press'); // the other press first
    await expect(page.locator('#prog-day-pick')).toContainText('Dips');
    await expect(page.locator('#prog-day-pick')).not.toContainText('Leg Press');
    await expect(page.locator(`#prog-day-pick [data-id="${BENCH}"], #prog-day-pick [data-id="${PRESS}"]`)).toHaveCount(0); // in the workout already
    // Another category is one tap away.
    await page.locator('#prog-day-pick [data-cat="Legs"]').click();
    await expect(page.locator('#prog-day-pick')).toContainText('Leg Press');
});

test('a swap during the workout goes on after it, unless it is just for today', async ({ open }) => {
    const data = pushOnly({ liftIds: [], goals: {}, baseline: {} }), id = 'push__incline-bench-press';
    data.exercises.push({ id, name: 'Incline Bench Press', category: 'Push' });
    const account = await makeAccount(data);
    const page = await open(account);
    await page.locator('#program-up-next [data-prog-start="0"]').click();
    await settled(page);
    await page.locator('#session-current-swap').click();
    await page.locator('#session-picker-panel [data-id]', { hasText: 'Incline Bench Press' }).click();
    await expect(page.locator('#toast')).toContainText('Incline Bench Press from now on');
    await expect.poll(async () => (await account.saved('activeSession')).exerciseIds[0]).toBe(id);
    await page.locator('#toast button', { hasText: 'Just Today' }).click();
    await expect.poll(async () => (await account.saved('activeSession')).today).toEqual([{ id, was: BENCH }]);
    await logSet(page, 135, 8);
    await finishWorkout(page);
    await expect.poll(async () => (await program(account)).done[0]).toMatchObject({ exerciseIds: [id, PRESS], next: [BENCH, PRESS] });
    expect(await dayIds(page, 1)).toEqual([BENCH, PRESS]);
});

test('this week can be changed from its own page', async ({ open }) => {
    const data = pushOnly({ liftIds: [], goals: {}, baseline: {} }), id = 'push__seated-dumbbell-press';
    data.exercises.push({ id, name: 'Seated Dumbbell Press', category: 'Push' });
    const account = await makeAccount(data);
    const page = await open(account);
    await pane(page, 'program');
    const plans = async () => (await program(account)).weekPlans, toast = page.locator('#toast');
    // A swap goes on after it, or just for this week.
    await page.locator(`[data-prog-exswap="0,0,${PRESS}"]`).click();
    await page.locator('#prog-day-pick [data-id]', { hasText: 'Seated Dumbbell Press' }).click();
    await expect(toast).toContainText('Seated Dumbbell Press from week 1 on');
    await expect.poll(plans).toBeTruthy();
    expect((await plans())['0-0'].exerciseIds[1]).toBe(id);
    expect(await dayIds(page, 1)).toEqual([BENCH, id]);
    await toast.locator('button').click();
    await expect.poll(plans).toEqual({ '0-0': { exerciseIds: [BENCH, id], today: [{ id, was: PRESS }] } });
    expect(await dayIds(page, 0)).toEqual([BENCH, id]);
    expect(await dayIds(page, 1)).toEqual([BENCH, PRESS]);
    // Back to the usual leaves nothing behind.
    await page.locator(`[data-prog-exswap="0,0,${id}"]`).click();
    await page.locator('#prog-day-pick [data-id]', { hasText: 'Overhead Press' }).click();
    await expect.poll(plans).toBeUndefined();
    // Dragged into another order.
    await page.locator('.prog-ex [data-drag-handle]').first().press('ArrowDown');
    await expect.poll(plans).toEqual({ '0-0': { exerciseIds: [PRESS, BENCH] } });
    // Removed, and put back.
    await page.locator(`[data-prog-exremove="0,0,${BENCH}"]`).click();
    await expect.poll(plans).toEqual({ '0-0': { exerciseIds: [PRESS] } });
    await undo(page);
    await expect.poll(plans).toEqual({ '0-0': { exerciseIds: [PRESS, BENCH] } });
    // One added just for this week.
    await page.locator('[data-prog-exadd="0,0"]').click();
    await page.locator('#prog-day-pick .picker-search').fill('squat');
    await page.locator('#prog-day-pick [data-id]').first().click();
    await page.locator('#prog-day-pick .pick-done').click();
    await toast.locator('button', { hasText: 'Just Week 1' }).click();
    await expect.poll(plans).toEqual({ '0-0': { exerciseIds: [PRESS, BENCH, SQUAT], today: [{ id: SQUAT, was: null }] } });
    expect(await dayIds(page, 1)).toEqual([PRESS, BENCH]);
    // Started, it stays just for that day.
    await page.locator('#program-pane [data-prog-start="0"]').click();
    await logSet(page, 95, 8);
    await finishWorkout(page);
    await expect.poll(async () => (await program(account)).done.length).toBe(1);
    expect(await dayIds(page, 0)).toEqual([PRESS, BENCH, SQUAT]);
    expect(await dayIds(page, 1)).toEqual([PRESS, BENCH]);
});

test('a strength goal never puts its exercise in a workout', async ({ open }) => {
    // Bench was taken out from week 1 on; the saved workout behind it still has it.
    const data = pushOnly({ liftIds: [], goals: {}, baseline: {}, weekPlans: { '0-0': { exerciseIds: [PRESS, DIPS] } } });
    data.programs[0].weekPlans['2-0'] = { exerciseIds: [BENCH, PRESS] };
    const account = await makeAccount(data);
    const page = await open(account);
    const weeks = () => page.evaluate(() => [0, 1, 2, 3].map(wk => programDay(activeProgram(), wk, 0).exerciseIds));
    const before = [[PRESS, DIPS], [PRESS, DIPS], [BENCH, PRESS], [BENCH, PRESS]];
    expect(await weeks()).toEqual(before);
    await pane(page, 'program');
    await page.locator('[data-prog-edit="prog-run"]').click();
    await page.locator('[data-prog-liftsopen]').click();
    await page.locator(`.prog-pick-row[data-prog-lift="${BENCH}"]`).click();
    await page.locator('[data-prog-create]').click();
    await expect.poll(async () => (await program(account)).liftIds).toEqual([BENCH]);
    expect(await weeks()).toEqual(before);
    expect((await program(account)).weekPlans).toEqual(data.programs[0].weekPlans);

    // Nor does it keep it there, or offer one that's in no workout to come.
    await page.evaluate(() => { const p = activeProgram(); p.weekPlans = { '0-0': p.weekPlans['0-0'] }; saveProgram(p); });
    expect(await weeks()).toEqual(Array(4).fill([PRESS, DIPS]));
    await page.evaluate(() => { const p = activeProgram(); p.liftIds = []; p.goals = {}; saveProgram(p); renderProgramViews(); });
    await page.locator('[data-prog-edit="prog-run"]').click();
    const opens = page.locator('[data-prog-liftsopen]');
    if (await opens.count()) await opens.click();
    await expect(page.locator(`.prog-pick-row[data-prog-lift="${BENCH}"]`)).toHaveCount(0);
});

test('an exercise with a goal can be removed, from that week on', async ({ open }) => {
    const account = await makeAccount(pushOnly());
    const page = await open(account);
    await pane(page, 'program');
    await page.locator(`[data-prog-exremove="0,0,${BENCH}"]`).click();
    await expect.poll(async () => (await program(account)).weekPlans).toEqual({ '0-0': { exerciseIds: [PRESS] } });
    expect(await dayIds(page, 3)).toEqual([PRESS]);
    expect((await program(account)).goals).toEqual({ [BENCH]: 240 });
});

test('the x on an exercise takes it out of the workout, with Undo', async ({ open }) => {
    const account = await makeAccount(pushOnly());
    const page = await open(account);
    await pane(page, 'program');
    await page.locator(`[data-prog-exremove="0,0,${PRESS}"]`).click();
    await expect.poll(async () => (await program(account)).weekPlans).toEqual({ '0-0': { exerciseIds: [BENCH] } });
    await expect(page.locator('[data-prog-exremove]')).toHaveCount(0); // the last one stays
    await undo(page);
    await expect.poll(async () => (await program(account)).weekPlans).toBeUndefined();

    // The same while editing: every week, or just the one open.
    await page.locator('[data-prog-edit="prog-run"]').click();
    const ids = () => page.evaluate(() => [0, 1, 2].map(wk => programDay(programDraft, wk, 0).exerciseIds.length));
    await page.locator('[data-draft-open="every,0"]').click();
    await page.locator(`[data-draft-exremove="every,0,${PRESS}"]`).click();
    expect(await ids()).toEqual([1, 1, 1]);
    await undo(page);
    expect(await ids()).toEqual([2, 2, 2]);
    await page.locator('[data-prog-week="1"]').click();
    if (!await page.locator('[data-draft-exremove]').count()) await page.locator('[data-draft-open="1,0"]').click();
    await page.locator(`[data-draft-exremove="1,0,${PRESS}"]`).click();
    expect(await ids()).toEqual([2, 1, 2]);
    expect((await account.saved('plans')).find(p => p.id === 'plan-a').exerciseIds).toEqual([BENCH, PRESS]);
});

test('a goal lift is swapped for one week, and comes back', async ({ open }) => {
    const data = pushOnly();
    data.programs[0].liftIds = [BENCH];
    data.programs[0].baseline = { [BENCH]: 220 };
    const account = await makeAccount(data);
    const page = await open(account);
    await pane(page, 'program');
    await page.locator(`[data-prog-exswap="0,0,${BENCH}"]`).click();
    await expect(page.locator('#prog-day-pick .pick-note')).toContainText('just for week 1');
    await page.locator('#prog-day-pick .picker-search').fill('dips');
    await page.locator('#prog-day-pick [data-id]').first().click();
    await expect.poll(async () => (await program(account)).weekPlans).toEqual({ '0-0': { exerciseIds: [DIPS, PRESS], today: [{ id: DIPS, was: BENCH }] } });
    expect(await dayIds(page, 0)).toEqual([DIPS, PRESS]);
    expect(await dayIds(page, 1)).toEqual([BENCH, PRESS]);
});

test('the circle marks a workout done, skips it, or brings it back', async ({ open }) => {
    const account = await makeAccount(pushOnly());
    const page = await open(account);
    await pane(page, 'program');
    const done = async () => (await program(account)).done, pick = text => page.locator('.ios-dialog-action', { hasText: text }).click();
    await page.locator('[data-prog-mark="0"]').click();
    await pick('Mark as Done');
    await expect.poll(done).toEqual([{ n: 0, date: TODAY, sets: 0, prs: 0 }]);
    await undo(page);
    await expect.poll(done).toEqual([]);
    await page.locator('[data-prog-mark="0"]').click();
    await pick('Skip This Week');
    await expect.poll(done).toEqual([{ n: 0, date: TODAY, skipped: true }]);
    await page.locator('[data-prog-wk="0"]').first().click(); // week 2 is up next
    await page.locator('[data-prog-mark="0"]').click();
    await pick('Bring It Back');
    await expect.poll(done).toEqual([]);
    // Or right into it.
    await page.locator('[data-prog-mark="0"]').click();
    await pick('Start Workout');
    await expect.poll(async () => (await account.saved('activeSession') || {}).program).toEqual({ id: 'prog-run', n: 0 });
    await expect(page.locator('#log-set-form')).toBeVisible();
});

test('a saved workout counts for the program, and the summary can take that back', async ({ open }) => {
    const account = await makeAccount(withProgram());
    const page = await open(account);
    await pane(page, 'plan');
    await page.locator('[data-start="plan-b"]').click();
    await settled(page);
    await logSet(page, 250, 5);
    await finishWorkout(page);
    await expect.poll(async () => (await program(account)).done).toEqual([{ n: 1, date: TODAY, sets: 1, prs: 0, logId: expect.any(Number) }]);
    const check = page.locator('#summary-count-btn');
    await expect(page.locator('#session-summary-body')).toContainText('Counts for Two weeks');
    await check.click();
    await expect(check).toHaveAttribute('aria-checked', 'false');
    await expect.poll(async () => (await program(account)).done).toEqual([]);
    await check.click();
    await expect.poll(async () => (await program(account)).done.length).toBe(1);
});

test('one logged on the Log is only counted when asked', async ({ open }) => {
    const account = await makeAccount(withProgram());
    const page = await open(account);
    await openExercise(page, 'Legs', 'Squat');
    await logSet(page, 250, 5);
    await settled(page);
    await page.locator('#log-step-detail .log-finish').click();
    await page.locator('#splash-done').click();
    await expect(page.locator('#session-summary-body')).toContainText('Count it for Two weeks');
    expect((await program(account)).done).toEqual([]);
    await page.locator('#summary-count-btn').click();
    await expect.poll(async () => (await program(account)).done.map(d => d.n)).toEqual([1]);
});

test('a program workout with nothing logged only counts when you say so', async ({ open }) => {
    const account = await makeAccount(withProgram());
    const page = await open(account);
    await page.locator('#program-up-next [data-prog-start="0"]').click();
    await settled(page);
    await page.locator('#session-finish-link').click();
    await page.locator('.ios-dialog-action', { hasText: 'End Without Counting It' }).click();
    await expect.poll(() => account.saved('activeSession')).toBeNull();
    expect((await program(account)).done).toEqual([]);
});

test('ending a program with nothing done and no saved copy keeps it as a saved one', async ({ open }) => {
    const account = await makeAccount(withProgram());
    const page = await open(account);
    await pane(page, 'program');
    await page.locator('[data-prog-end]').click();
    await confirmDialog(page);
    await expect(page.locator('[data-prog-open="prog-run"]')).toBeVisible();
    const { startDate, baseline, done, ...kept } = running();
    await expect.poll(() => program(account)).toEqual({ ...kept, status: 'saved' });
});

test('a running program keeps a saved workout that is deleted, or changed just there', async ({ open }) => {
    const account = await makeAccount(withProgram());
    const page = await open(account);
    await pane(page, 'plan');
    await page.locator('[data-toggle="plan-a"]').click();
    await page.locator('[data-saved-exremove]').nth(1).click();
    const here = page.locator('#plan-list [data-plan-scope="here"]');
    await expect(here).toHaveAttribute('aria-pressed', 'false'); // the program has it too, until you say
    await here.click();
    const { exerciseIds, targets } = demo().plans[0];
    await expect.poll(async () => (await program(account)).dayPlans?.[0]).toEqual({ exerciseIds, targets });
    await expect.poll(async () => (await account.saved('plans'))[0].exerciseIds).toEqual([BENCH]);

    await page.locator('[data-toggle="plan-b"]').click();
    await page.locator('[data-delete="plan-b"]').click();
    await expect.poll(async () => (await program(account)).dayPlans[1]).toEqual({ exerciseIds: [SQUAT] });
    expect((await program(account)).dayNames).toEqual(['Push Day', 'Leg Day', null, null, null, null, null]);
    await undo(page);
    await expect.poll(async () => (await program(account)).dayPlans[1]).toBeNull();
});

test('a change for just one week is passed over by the next', async ({ open }) => {
    const account = await makeAccount(pushOnly());
    const page = await open(account);
    await pane(page, 'program');
    await page.locator('[data-prog-wk="1"]').click();
    await page.locator(`[data-prog-exremove="1,0,${PRESS}"]`).click();
    await page.locator('[data-prog-scope="1,0,1"]').click();
    await expect(page.locator('[data-prog-scope="1,0,1"]')).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => (await program(account)).weekPlans).toEqual({ '1-0': { exerciseIds: [BENCH], only: true } });
    await expect(page.locator('[data-prog-card="1,0"]')).not.toContainText('Overhead Press');
    expect(await dayIds(page, 1)).toEqual([BENCH]);
    expect(await dayIds(page, 2)).toEqual([BENCH, PRESS]);
    // Until-changed instead reaches the weeks after it.
    await page.locator('[data-prog-scope="1,0,0"]').click();
    expect(await dayIds(page, 3)).toEqual([BENCH]);
    // Back to the usual leaves nothing behind.
    await page.locator('[data-prog-dayswap="1,0"]').click();
    await swapFor(page, 'The usual');
    await expect(page.locator('[data-prog-scope]')).toHaveCount(0);
    await expect.poll(async () => 'weekPlans' in (await program(account))).toBe(false);
});

test('day names and planned weeks follow a day when it is moved, and start with the program', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await pane(page, 'program'); // none yet: the starting points show right away
    await page.locator('[data-prog-template="weeks12"]').click();
    await editInBuilder(page, 0);
    await rename(page, 'every,0', 'Push');
    await page.locator('[data-prog-week="3"]').click();
    await page.locator('[data-draft-swap="3,0"]').click();
    await swapFor(page, 'Leg Day');
    await page.locator('[data-prog-week="3"]').click(); // closes it
    await page.locator('[data-draft-open="every,0"]').click();
    await dragRow(page, '#program-pane', 0, 1);
    await expect(page.locator('[data-draft-open="every,1"]')).toContainText('Push');
    await saveAndAnswer(page);
    await expect.poll(async () => (await account.saved('programs'))?.length).toBe(1);
    const [saved] = await account.saved('programs');
    expect(saved).toMatchObject({
        pattern: ['plan-b', 'plan-a', null, null, null, null, null], dayNames: [null, 'Push', null, null, null, null, null],
        weekPlans: { '3-1': { exerciseIds: [SQUAT], planId: 'plan-b', only: true } },
    });
    await page.locator(`[data-prog-begin="${saved.id}"]`).click();
    await expect.poll(async () => (await account.saved('programs')).length).toBe(2);
    expect((await account.saved('programs'))[1]).toMatchObject({ status: 'active', dayNames: saved.dayNames, weekPlans: saved.weekPlans });
});

test('exercises with nothing planned follow last time, but not a deload', async ({ open }) => {
    const data = demo();
    data.logs.push(...[1, 2, 3, 4].map(n => set(10 + n, '2026-12-08', PRESS, n, 100, 8)), set(20, '2026-12-13', PRESS, 1, 60, 8));
    const prog = running({ phases: [{ type: 'work', weeks: 1 }, { type: 'off', weeks: 1 }, { type: 'work', weeks: 1 }], pattern: ['plan-a', null, null, null, null, null, null], perWeek: 1,
        done: [{ n: 0, date: '2026-12-08', sets: 4, prs: 0 }] });
    const account = await makeAccount({ ...data, programs: [prog] });
    const page = await open(account);
    const target = done => page.evaluate(([n, id]) => {
        activeSession = { planId: 'plan-a', planName: 'x', exerciseIds: [id], completed: [false], currentIndex: 0, date: todayStr(), program: { id: 'prog-run', n } };
        const t = sessionTargetFor(id);
        activeSession = null;
        return t.sets.map(s => s.weight);
    }, [done, PRESS]);
    // Without the deload marked done, Dec 13 is simply the last time.
    expect(await target(2)).toEqual([60]);
    await page.evaluate(() => { const p = findProgram('prog-run'); p.done.push({ n: 1, date: '2026-12-13', sets: 1, prs: 0 }); });
    expect(await target(2)).toEqual([100, 100, 100, 100]);
    expect(await target(1)).toEqual([100, 100]); // a deload is half of them
});

test('a workout planned inside a program keeps its sets, and the saved workout stays as it was', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    const before = await account.saved('plans');
    await pane(page, 'program');
    await page.locator('[data-prog-template="weeks12"]').click();
    // Every week: Push Day is bench at 200 only.
    await editInBuilder(page, 0);
    await page.locator(`[data-draft-exremove="every,0,${PRESS}"]`).click();
    await page.locator(`[data-prog-exsets="every,0,${BENCH}"]`).click();
    const boxes = page.locator('.prog-ex-sets .plan-set-input'); // the warmup's reps, then reps, up to, RPE of each set
    await boxes.nth(1).fill('5');
    await boxes.nth(3).fill('3');
    // Just week 2: one more set.
    await page.locator('[data-prog-week="1"]').click();
    await editInBuilder(page, 0, 1);
    await page.locator(`[data-prog-exsets="1,0,${BENCH}"]`).click();
    await page.locator('.prog-ex-sets [data-add-set]').click();
    // Leaving asks first, since it isn't saved yet.
    await page.locator('#program-pane [data-prog-home]').click();
    await expect(page.locator('.ios-dialog-action')).toBeVisible();
    await page.locator('.ios-dialog-cancel').click();
    await saveAndAnswer(page);
    await expect.poll(async () => (await account.saved('programs'))?.length).toBe(1);
    const [saved] = await account.saved('programs');
    const warm = { weight: null, reps: 5, warmup: true }, work = { weight: null, reps: 5, rpe: 3 }; // no weights in a program
    expect(saved.dayPlans[0]).toEqual({ exerciseIds: [BENCH], targets: { [BENCH]: { unit: 'lb', sets: [warm, work, work, work] } } });
    expect(saved.dayPlans[1]).toBe(null);
    expect(saved.weekPlans).toEqual({ '1-0': { exerciseIds: [BENCH], targets: { [BENCH]: { unit: 'lb', sets: [warm, work, work, work, work] } }, only: true } });
    expect(await account.saved('plans')).toEqual(before);

    // Running it uses those sets.
    await page.locator(`[data-prog-begin="${saved.id}"]`).click();
    await expect.poll(async () => (await account.saved('programs')).length).toBe(2);
    await pane(page, 'log');
    await page.locator('#program-up-next [data-prog-start="0"]').click();
    await settled(page);
    // The weights come now: half the max to warm up, then one for 5 reps with 3 left over.
    const max = await page.evaluate(id => exerciseOneRm(id), BENCH), round = lb => Math.round(lb / 5) * 5;
    await expect(page.locator('#log-weight')).toHaveValue(String(round(max / 2)));
    expect(await page.evaluate(id => { const t = sessionTargetFor(id); return resolvePlannedWeight(t, t.sets[1], id); }, BENCH)).toBe(round(max / (1 + 8 / 30)));
    expect(await page.evaluate(() => activeSession.exerciseIds)).toEqual([BENCH]);
    expect(await page.evaluate(id => [0, 2].map(n => programSessionTarget({ id: activeProgram().id, n }, id, null).sets.length), BENCH)).toEqual([4, 5]);
});

test("a day's name goes along with its exercises until one is typed", async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await pane(page, 'program');
    await page.locator('[data-prog-template="weeks12"]').click();
    // Every week: plan-b (Leg Day) with Bench Press in place of Squat.
    const legs = page.locator('[data-draft-open="every,1"]');
    await editInBuilder(page, 1);
    const was = await page.evaluate(() => programDayName(programDraft, 1));
    await addTo(page, 'every,1', 'bench', BENCH);
    await expect(legs).toContainText(was);
    await page.locator(`[data-draft-exremove="every,1,${SQUAT}"]`).click();
    await expect(legs).not.toContainText(was);
    // Just week 3: another saved workout brings its own name, and a typed one stays.
    const push = page.locator('[data-draft-open="2,0"]');
    await page.locator('[data-prog-week="2"]').click();
    await page.locator('[data-draft-swap="2,0"]').click();
    await swapFor(page, was);
    await expect(push).toContainText(was);
    await editInBuilder(page, 0, 2);
    await rename(page, '2,0', 'Deadlift party');
    await expect(push).toContainText('Deadlift party');
    await page.locator('[data-prog-create]').click();
    await expect.poll(async () => (await account.saved('programs'))?.[0]?.weekPlans?.['2-0']?.name).toBe('Deadlift party');
});

test('swapping an exercise swaps it in the name', async ({ open }) => {
    const page = await open(await makeAccount(demo()));
    const names = await page.evaluate(([bench, press, squat]) => [
        programAutoName('Bench Press Day', [bench], [press]),
        programAutoName('Bench + Squat', [bench, squat], [press, squat]),
        programAutoName('Bench Press + Squat', [bench, squat, press], [squat, press]),
        programAutoName('Push', [bench], [squat]),
        programAutoName('Friday', [bench, squat], [press, squat]),
        programAutoName('Friday', [bench, squat], [squat, bench]),
    ], [BENCH, PRESS, SQUAT]);
    expect(names.slice(0, 3)).toEqual(['Overhead Press Day', 'Overhead Press + Squat', 'Squat']);
    expect(names.slice(4)).toEqual(['Friday', 'Friday']);
    expect(names[3]).not.toBe('Push');
});

test('exercises are dragged into another order, for every week or one', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await pane(page, 'program');
    await page.locator('[data-prog-template="weeks12"]').click();
    await editInBuilder(page, 0);
    await dragRow(page, '.prog-draft-open', 1, 0);
    await expect(page.locator('[data-prog-exsets]').first()).toContainText('Overhead Press');
    // The arrow keys do the same.
    await page.locator('.prog-draft-open [data-drag-handle]').first().press('ArrowDown');
    await expect(page.locator('[data-prog-exsets]').first()).toContainText('Bench Press');
    await expect(page.locator('.prog-draft-open [data-drag-handle]').nth(1)).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await page.locator('[data-prog-week="1"]').click();
    await editInBuilder(page, 0, 1);
    await dragRow(page, '.prog-draft-open', 0, 1);
    const push = page.locator('[data-draft-open="1,0"]');
    await push.click(); // closed, it lists them
    await expect(push).toContainText('Bench Press, Overhead Press');
    await page.locator('[data-prog-create]').click();
    await expect.poll(async () => (await account.saved('programs'))?.length).toBe(1);
    const [saved] = await account.saved('programs');
    expect(saved.dayPlans[0].exerciseIds).toEqual([PRESS, BENCH]);
    expect(saved.weekPlans['1-0'].exerciseIds).toEqual([BENCH, PRESS]);
});

test('a day of a program is saved to my workouts under a new name', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await pane(page, 'program');
    await page.locator('[data-prog-template="weeks12"]').click();
    await editInBuilder(page, 0);
    await dragRow(page, '.prog-draft-open', 1, 0);
    await page.locator('[data-prog-savecopy="every,0"]').click();
    const save = page.locator('.ios-dialog-action');
    await save.click(); // still the old name
    await expect(page.locator('.ios-dialog')).toContainText('already used');
    await save.click();
    await page.locator('.ios-dialog input').fill('Press first');
    await save.click();
    await expect(page.locator('[data-draft-open="every,0"]')).toContainText('Press first');
    await expect.poll(() => account.saved('plans')).toEqual([...demo().plans,
        expect.objectContaining({ id: expect.any(String), name: 'Press first', exerciseIds: [PRESS, BENCH] })]);
});

test('removing a day from a program can be undone', async ({ open }) => {
    const page = await open(await makeAccount(demo()));
    await pane(page, 'program');
    await page.locator('[data-prog-template="weeks12"]').click();
    await page.locator('[data-prog-removing]').click();
    await page.locator('[data-prog-dayx="0"]').click();
    await expect(page.locator('[data-prog-dayx]')).toHaveCount(1);
    await page.locator('.toast-undo-btn').click();
    await expect(page.locator('[data-prog-dayx]')).toHaveCount(2);
});

test('two test weeks in a row are one test: the better one counts', async ({ open }) => {
    const account = await makeAccount(withProgram({
        phases: [{ type: 'work', weeks: 1 }, { type: 'test', weeks: 2 }], pattern: ['plan-b', null, null, null, null, null, null], perWeek: 1,
        done: [{ n: 0, date: '2026-12-11', sets: 3, prs: 0 }, { n: 1, date: '2026-12-13', sets: 1, prs: 0, tests: { [SQUAT]: 330 } }], final: { [SQUAT]: 330 },
    }));
    const page = await open(account);
    await page.locator('#program-up-next [data-prog-start="2"]').click();
    await settled(page);
    for (let n = 1; n <= 4; n++) {
        await expect(page.locator('#log-set-label')).toHaveText(`Set ${n}`);
        await logSet(page, null, null); // the warmups
    }
    await logSet(page, 305, 1);
    await finishWorkout(page);
    await expect.poll(async () => (await program(account)).status).toBe('finished');
    const p = await program(account);
    expect(p.done[2].tests).toEqual({ [SQUAT]: 305 });
    expect(p.final).toEqual({ [SQUAT]: 330 });
});

test('a finger drags a row, even when the browser loses the pointer', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    // As iPhone Safari can: the pointer events stop once the finger moves.
    await page.evaluate(() => window.addEventListener('pointermove', e => { if (e.pointerType === 'touch') e.stopImmediatePropagation(); }, true));
    const touch = await page.context().newCDPSession(page);
    const swipe = async (from, to, end = 'touchEnd') => {
        await settled(page);
        const boxes = await page.locator('[data-drag-handle]:visible').evaluateAll(all => all.map(h => { const b = h.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }));
        const { x, y } = boxes[from], last = boxes[to].y + (to > from ? 6 : -6);
        await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
        for (let i = 1; i <= 6; i++) await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + (last - y) * i / 6 }] });
        await touch.send('Input.dispatchTouchEvent', { type: end, touchPoints: [] });
        await expect(page.locator('.dragging-row')).toHaveCount(0);
    };
    await pane(page, 'plan');
    await page.locator('[data-toggle="plan-a"]').click();
    await page.locator('[data-toggle="plan-b"]').waitFor();
    const first = page.locator('#plan-list .prog-ex-main').first();
    await expect(first).toContainText('Bench Press');
    await swipe(1, 2, 'touchCancel'); // a call comes in: nothing moves
    await expect(first).toContainText('Bench Press');
    await swipe(1, 2); // the first handle is the workout's own
    await expect(first).toContainText('Overhead Press');
    await expect.poll(async () => (await account.saved('plans')).find(p => p.id === 'plan-a').exerciseIds).toEqual([PRESS, BENCH]);

    await pane(page, 'program');
    await page.locator('[data-prog-template="weeks12"]').click();
    const days = page.locator('#program-pane .prog-order-name'), before = await days.first().textContent();
    await swipe(0, 1);
    await expect(days.nth(1)).toHaveText(before);
});

test('workouts are dragged into another order for one week', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await pane(page, 'program');
    await page.locator('[data-prog-template="weeks6"]').click();
    const days = page.locator('#program-pane .prog-order-name');
    const week = n => page.locator(`[data-prog-week="${n}"]`).click();
    await week(1);
    await dragRow(page, '#program-pane', 1, 0);
    await expect(days).toContainText(['Leg Day', 'Push Day']);
    await onlyWeek(page, 2);
    await expect(days).toContainText(['Push Day', 'Leg Day']);
    // Every week turned around: week 2 keeps the order it was given.
    await onlyWeek(page, 1);
    await expect(days).toContainText(['Leg Day', 'Push Day']);
    await week(1); // tapped again: every week
    await dragRow(page, '#program-pane', 1, 0);
    await expect(days).toContainText(['Leg Day', 'Push Day']);
    await dragRow(page, '#program-pane', 1, 0);
    await page.locator('[data-prog-create]').click();
    await expect.poll(async () => (await account.saved('programs'))?.[0]?.weekOrder).toEqual({ 1: [1, 0] });
    const [saved] = await account.saved('programs');
    expect(saved.pattern.slice(0, 2)).toEqual(['plan-a', 'plan-b']);
    await page.locator(`[data-prog-begin="${saved.id}"]`).click();
    await expect.poll(async () => (await account.saved('programs'))[1]?.weekOrder).toEqual({ 1: [1, 0] });
});

test('moving a workout within a running week keeps what was done with its workout', async ({ open }) => {
    const done = [...midway().done, { n: 2, date: '2026-12-15', sets: 5, prs: 0 }]; // week 2: Push Day done, Leg Day next
    const account = await makeAccount({ ...demo(), programs: [running({ phases: [{ type: 'work', weeks: 3 }], done })] });
    const page = await open(account);
    await pane(page, 'program');
    await expect(page.locator('[data-prog-wk="1"]')).toHaveAttribute('aria-pressed', 'true'); // opens on this week
    const days = page.locator('.prog-day-name');
    await expect(days).toContainText(['Push Day', 'Leg Day']);
    await page.locator('.prog-day-head [data-drag-handle]').press('ArrowUp');
    await expect(days).toContainText(['Leg Day', 'Push Day']);
    await expect.poll(async () => (await program(account)).weekOrder).toEqual({ 1: [1, 0] });
    expect((await program(account)).done.map(d => [d.n, d.sets])).toEqual([[0, 3], [1, 4], [3, 5]]);
    const at = () => page.evaluate(() => [0, 1].map(slot => !!programDoneRecord(activeProgram(), 1, slot)));
    expect(await at()).toEqual([true, false]);

    // Editing the program afterwards, with its days turned around, keeps it too.
    await page.locator('[data-prog-edit="prog-run"]').click();
    await dragRow(page, '#program-pane', 1, 0);
    await page.locator('[data-prog-create]').click();
    await expect.poll(async () => (await program(account)).pattern.slice(0, 2)).toEqual(['plan-b', 'plan-a']);
    expect(await page.evaluate(() => activeProgram().done.map(d => { const s = programSessions(activeProgram())[d.n]; return [s.wk, s.planId, d.sets]; })
        .sort((a, b) => a[2] - b[2]))).toEqual([[0, 'plan-a', 3], [0, 'plan-b', 4], [1, 'plan-a', 5]]);
});

test('tapping a week opens what it can change, tapping it again closes', async ({ open }) => {
    const account = await makeAccount({ ...demo(), programs: [{ ...midway(), status: 'saved', done: [], startDate: null }] });
    const page = await open(account);
    await pane(page, 'program');
    const types = page.locator('.prog-type-pills'), week = n => page.locator(`[data-prog-week="${n}"]`);
    await page.locator('[data-prog-open="prog-run"]').click();
    await page.locator('[data-prog-editweek="prog-run,2"]').click();
    await expect(types.locator('.selected')).toHaveText('Test');
    await onlyWeek(page, 0);
    await expect(types.locator('.selected')).toHaveText('Work');
    await week(0).click();
    await expect(types).toHaveCount(0);
    await week(2).click();
    await page.locator('[data-prog-type="off"]').click();
    await page.locator('[data-prog-create]').click();
    await expect.poll(async () => (await program(account)).phases).toEqual([{ type: 'work', weeks: 2 }, { type: 'off', weeks: 1 }]);
});

test('a week is added after any week, changed, and taken out again', async ({ open }) => {
    const own = { exerciseIds: [BENCH, DIPS] }, later = { exerciseIds: [DIPS], only: true };
    const data = pushOnly({ phases: [{ type: 'work', weeks: 5 }, { type: 'test', weeks: 1 }], weekPlans: { '1-0': own, '3-0': later }, liftIds: [], goals: {}, baseline: {},
        done: [{ n: 0, date: '2026-12-10', sets: 3, prs: 0 }] });
    const account = await makeAccount(data);
    const page = await open(account);
    await pane(page, 'program');
    await page.locator('[data-prog-edit="prog-run"]').click();
    // A deload in the middle: three taps.
    await page.locator('[data-prog-week="2"]').click();
    await page.locator('[data-prog-weekadd="2"]').click();
    await page.locator('[data-prog-type="off"]').click();
    const draft = () => page.evaluate(() => [programDraft.phases.map(p => `${p.type} ${p.weeks}`).join(), Object.keys(programDraft.weekPlans).sort().join(), programDraft.done.map(d => d.n).join()]);
    expect(await draft()).toEqual(['work 3,off 1,work 2,test 1', '1-0,4-0', '0']); // week 4's change is week 5's now
    await page.locator('[data-prog-create]').click();
    await expect.poll(async () => (await program(account)).weekPlans).toEqual({ '1-0': own, '4-0': later });

    // Taking week 2 out leaves its change to the weeks after it; Undo brings it all back.
    await page.locator('[data-prog-edit="prog-run"]').click();
    await page.locator('[data-prog-week="1"]').click();
    await page.locator('[data-prog-weekgone="1"]').click();
    expect(await draft()).toEqual(['work 2,off 1,work 2,test 1', '1-0,3-0', '0']);
    await undo(page);
    expect(await draft()).toEqual(['work 3,off 1,work 2,test 1', '1-0,4-0', '0']);
    // Without the deload the work weeks are one block again.
    await onlyWeek(page, 3);
    await page.locator('[data-prog-weekgone="3"]').click();
    expect((await draft())[0]).toBe('work 5,test 1');
});

test('a stretch of weeks gets longer and shorter, and the workouts stay in place', async ({ open }) => {
    const later = { exerciseIds: [DIPS], only: true };
    const data = pushOnly({ phases: [{ type: 'work', weeks: 3 }, { type: 'off', weeks: 1 }, { type: 'work', weeks: 2 }, { type: 'test', weeks: 1 }], weekPlans: { '4-0': later }, liftIds: [], goals: {}, baseline: {},
        done: [{ n: 0, date: '2026-12-10', sets: 3, prs: 0 }] });
    const account = await makeAccount(data);
    const page = await open(account);
    await pane(page, 'program');
    await page.locator('[data-prog-edit="prog-run"]').click();
    const by = (pi, n) => page.locator(`[data-prog-len="${pi},${n}"]`);
    const draft = () => page.evaluate(() => [programDraft.phases.map(p => `${p.type} ${p.weeks}`).join(), Object.keys(programDraft.weekPlans).join(), programEditWeek]);
    const top = () => page.locator('.prog-week-days').evaluate(el => el.getBoundingClientRect().top);
    const before = await top();
    await page.locator('[data-prog-week="4"]').click();
    expect(await top()).toBe(before);
    await by(1, 1).click(); // a second Deload week: the open week and its change move along
    expect(await draft()).toEqual(['work 3,off 2,work 2,test 1', '5-0', 5]);
    await by(1, -1).click();
    await by(1, -1).click(); // no Deload left: the work weeks are one stretch
    expect(await draft()).toEqual(['work 5,test 1', '3-0', 3]);
    await undo(page);
    expect((await draft()).slice(0, 2)).toEqual(['work 3,off 1,work 2,test 1', '4-0']);
    // Down to the week that already started, and no further.
    await by(0, -1).click();
    await by(0, -1).click();
    await expect(by(0, -1)).toBeDisabled();
    await page.locator('[data-prog-create]').click();
    await expect.poll(async () => (await program(account)).phases).toEqual([{ type: 'work', weeks: 1 }, { type: 'off', weeks: 1 }, { type: 'work', weeks: 2 }, { type: 'test', weeks: 1 }]);
    expect((await program(account)).weekPlans).toEqual({ '2-0': later });
});

// Drags a week with a finger, held first, or moved right away with hold: 0.
async function fingerWeek(page, from, to, { hold = 200, dy = 0, end = 'touchEnd' } = {}) {
    await settled(page);
    const touch = await page.context().newCDPSession(page);
    const at = async k => { const b = await page.locator(`[data-prog-week="${k}"]`).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
    const a = await at(from), b = await at(to);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [a] });
    if (hold) await page.waitForTimeout(hold);
    if (from !== to || dy) for (let i = 1; i <= 6; i++) await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: a.x + (b.x - a.x) * i / 6, y: a.y + (b.y + dy - a.y) * i / 6 }] });
    await touch.send('Input.dispatchTouchEvent', { type: end, touchPoints: [] });
    await expect(page.locator('.dragging-row')).toHaveCount(0);
    await touch.detach();
}
const weekTypes = page => page.evaluate(() => programDraft.phases.map(p => `${p.type} ${p.weeks}`).join());

test('a week is held and dragged to another place, and a tap still opens it', async ({ open }) => {
    const page = await open(await makeAccount(demo()));
    await pane(page, 'program');
    await page.locator('[data-prog-template="weeks6"]').click();
    const head = page.locator('.prog-week-head h3'), rows = page.locator('.prog-phase-row');
    await expect(rows).toHaveCount(2);
    await fingerWeek(page, 5, 2); // the test goes to the middle
    expect(await weekTypes(page)).toBe('work 2,test 1,work 3');
    await expect(rows).toHaveCount(3);
    await expect(page.locator('[data-prog-week]')).toHaveText(['1', '2', '3', '4', '5', '6']);
    await expect(head).toHaveText('Every week'); // letting go isn't a tap
    await undo(page);
    expect(await weekTypes(page)).toBe('work 5,test 1');
    await fingerWeek(page, 5, 0, { hold: 0 }); // sideways right away
    expect(await weekTypes(page)).toBe('test 1,work 5');
    await fingerWeek(page, 0, 3, { end: 'touchCancel' }); // a call comes in
    await fingerWeek(page, 0, 0, { hold: 0, dy: -60 }); // scrolling
    expect(await weekTypes(page)).toBe('test 1,work 5');
    await expect(head).toHaveText('Every week');
    await fingerWeek(page, 0, 0); // a slow tap
    await expect(head).toHaveText('Week 1 Test');
    // The open week stays open where it goes, and a tap closes it.
    await fingerWeek(page, 0, 3);
    await expect(head).toHaveText('Week 4 Test');
    await page.locator('[data-prog-week="3"]').tap();
    await expect(head).toHaveText('Every week');
    // Mouse and arrow keys.
    const a = await page.locator('[data-prog-week="3"]').boundingBox(), b = await page.locator('[data-prog-week="5"]').boundingBox();
    await page.mouse.move(a.x + 20, a.y + 15);
    await page.mouse.down();
    await page.mouse.move(b.x + 20, b.y + 15, { steps: 5 });
    await page.mouse.up();
    await expect.poll(() => weekTypes(page)).toBe('work 5,test 1');
    await expect(head).toHaveText('Every week');
    await page.locator('[data-prog-week="5"]').press('ArrowLeft');
    expect(await weekTypes(page)).toBe('work 4,test 1,work 1');
    await expect(page.locator('[data-prog-week="4"]')).toBeFocused();
});

test('a dragged week keeps its own workouts, and so do the others', async ({ open }) => {
    // Week 2 changed for the weeks after it too, week 4 just for itself.
    const data = pushOnly({ phases: [{ type: 'work', weeks: 5 }, { type: 'test', weeks: 1 }], liftIds: [], goals: {}, baseline: {},
        weekPlans: { '1-0': { exerciseIds: [BENCH, DIPS] }, '3-0': { exerciseIds: [DIPS], only: true } }, done: [{ n: 0, date: '2026-12-10', sets: 3, prs: 0 }] });
    const account = await makeAccount(data);
    const page = await open(account);
    await pane(page, 'program');
    await page.locator('[data-prog-edit="prog-run"]').click();
    const days = () => page.evaluate(() => programWeeks(programDraft).map((_, wk) => programDay(programDraft, wk, 0).exerciseIds.join('+')));
    const [a, b, c, d, e, f] = await days();
    expect([b, c, d]).toEqual([`${BENCH}+${DIPS}`, b, DIPS]);
    await fingerWeek(page, 3, 1);
    expect(await days()).toEqual([a, d, b, c, e, f]);
    await fingerWeek(page, 2, 5);
    expect(await days()).toEqual([a, d, c, e, f, b]);
    expect(await weekTypes(page)).toBe('work 4,test 1,work 1');
    // Week 1 has started: it stays, and nothing goes before it.
    await fingerWeek(page, 0, 3);
    await expect(page.locator('#toast')).toContainText('already started');
    await fingerWeek(page, 4, 0);
    expect(await weekTypes(page)).toBe('work 1,test 1,work 4');
    expect(await days()).toEqual([a, f, d, c, e, b]);
    await page.locator('[data-prog-create]').click();
    await expect.poll(async () => (await program(account)).phases).toEqual([{ type: 'work', weeks: 1 }, { type: 'test', weeks: 1 }, { type: 'work', weeks: 4 }]);
    expect(await page.evaluate(() => programWeeks(activeProgram()).map((_, wk) => programDay(activeProgram(), wk, 0).exerciseIds.join('+')))).toEqual([a, f, d, c, e, b]);
    expect((await program(account)).done).toEqual([{ n: 0, date: '2026-12-10', sets: 3, prs: 0 }]);
});

test('a workout changed for some weeks is no longer an every-week one', async ({ open }) => {
    const account = await makeAccount({ ...demo(), programs: [{ ...running({ phases: [{ type: 'work', weeks: 4 }], liftIds: [], goals: {}, baseline: {}, weekPlans: { '2-0': { exerciseIds: [SQUAT], only: true } } }), status: 'saved' }] });
    const page = await open(account);
    await pane(page, 'program');
    await page.locator('[data-prog-open="prog-run"]').click();
    await page.locator('[data-prog-edit="prog-run"]').click();
    const ids = () => page.evaluate(() => [0, 1, 2, 3].map(wk => programDay(programDraft, wk, 0).exerciseIds));
    await expect(page.locator('.prog-week-head h3')).toHaveText('All weeks');
    const tag = page.locator('[data-prog-repeat]');
    await expect(tag).toHaveText(['Varies', 'Weekly']);
    await editInBuilder(page, 0);
    // Its weeks are outlined, and a change goes to them.
    const title = page.locator('.prog-week-head h3'), lit = page.locator('.prog-week-strip .sel');
    await expect(title).toHaveText('Weeks 1, 2, 4');
    await expect(lit).toHaveText(['1', '2', '4']);
    await page.locator(`[data-draft-exremove="every,0,${PRESS}"]`).click();
    expect(await ids()).toEqual([[BENCH], [BENCH], [SQUAT], [BENCH]]);
    await page.locator('[data-prog-week="2"]').click();
    await expect(title).toHaveText('Week 3 Work');
    await addTo(page, '2,0', 'overhead press', PRESS);
    expect(await ids()).toEqual([[BENCH], [BENCH], [SQUAT, PRESS], [BENCH]]);
    // A second tap lets a week go.
    await page.locator('[data-prog-week="2"]').click();
    await expect(title).toHaveText('Weeks 1, 2, 4');
    await page.locator('[data-prog-week="1"]').click();
    await expect(title).toHaveText('Week 2 Work');
    await page.locator('[data-prog-week="1"]').click();
    await expect(title).toHaveText('Weeks 1, 2, 4');
    // One version for every week again, with Undo.
    await page.locator('[data-prog-week="2"]').click();
    await tag.first().click();
    await sheetPick(page, 'Every Week');
    expect(await ids()).toEqual([[SQUAT, PRESS], [SQUAT, PRESS], [SQUAT, PRESS], [SQUAT, PRESS]]);
    await expect(title).toHaveText('Every week');
    await undo(page);
    expect(await ids()).toEqual([[BENCH], [BENCH], [SQUAT, PRESS], [BENCH]]);
});

const sheetPick = (page, text) => page.locator('.ios-dialog-action', { hasText: text }).click();
const turning = { phases: [{ type: 'work', weeks: 4 }], liftIds: [], goals: {}, baseline: {}, pattern: ['plan-a', 'plan-b', null, null, null, null, null] };
// What each week of a program holds: its workouts' first exercises, '-' for one that's off.
const weeksOf = (page, which) => page.evaluate(w => { const p = w === 'draft' ? programDraft : activeProgram(); return programWeeks(p).map((_, wk) => programSlots(p).map(slot => programIsOff(p, wk, slot) ? '-' : programDay(p, wk, slot).exerciseIds[0]).join(' ')); }, which);

test('two workouts take turns, week by week', async ({ open }) => {
    const data = demo();
    data.plans.push({ id: 'plan-c', name: 'Press Day', exerciseIds: [PRESS] });
    const account = await makeAccount({ ...data, programs: [{ ...running(turning), status: 'saved' }] });
    const page = await open(account);
    await pane(page, 'program');
    await page.locator('[data-prog-open="prog-run"]').click();
    await page.locator('[data-prog-edit="prog-run"]').click();
    await page.locator('[data-prog-repeat]').first().click();
    await sheetPick(page, 'Every Other Week');
    await sheetPick(page, 'Another Workout');
    await expect(page.locator('.ios-dialog')).toContainText('Which one takes turns with Push Day?');
    await sheetPick(page, 'Press Day');
    const a = `${BENCH} ${SQUAT}`, b = `${PRESS} ${SQUAT}`;
    expect(await weeksOf(page, 'draft')).toEqual([a, b, a, b]);
    const tabs = page.locator('.prog-turns button'), lit = page.locator('.prog-week-strip .sel');
    await expect(tabs).toHaveText(['Push DayWeeks 1, 3', 'Press DayWeeks 2, 4']);
    await expect(lit).toHaveText(['1', '3']);
    // A slide goes to the other one.
    const touch = await page.context().newCDPSession(page), box = await page.locator('.prog-draft-open').boundingBox();
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + 200, y: box.y + 25 }] });
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: box.x + 90, y: box.y + 27 }] });
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(tabs.nth(1)).toHaveAttribute('aria-pressed', 'true');
    await expect(lit).toHaveText(['2', '4']);
    // A change goes to all of its weeks.
    await addTo(page, '1,0', 'squat', SQUAT);
    expect(await page.evaluate(() => [0, 1, 2, 3].map(wk => programDay(programDraft, wk, 0).exerciseIds.length))).toEqual([2, 2, 2, 2]);
    await page.locator(`[data-draft-exremove="1,0,${PRESS}"]`).click();
    expect(await weeksOf(page, 'draft')).toEqual([a, `${SQUAT} ${SQUAT}`, a, `${SQUAT} ${SQUAT}`]);
    await undo(page);
    // Another workout in its place, for all of its weeks.
    await rename(page, '1,0', 'Press B');
    await expect(tabs).toHaveText(['Push DayWeeks 1, 3', 'Press BWeeks 2, 4']);
    // They go on taking turns when weeks are added or taken out.
    await page.locator('[data-prog-len="0,1"]').click();
    expect(await weeksOf(page, 'draft')).toEqual([a, b, a, b, a]);
    await page.locator('[data-prog-week="1"]').click(); // just week 2
    await page.locator('[data-prog-weekgone]').click();
    expect(await weeksOf(page, 'draft')).toEqual([a, b, a, b]);
    await page.locator('[data-draft-open="every,0"]').click();
    await expect(page.locator('[data-draft-open="every,0"]')).toContainText('Push Day / Press B');
    await page.locator('[data-prog-create]').click();
    await expect.poll(async () => Object.keys((await program(account)).weekPlans || {})).toEqual(['1-0', '3-0']);
});

test('a workout over 3 weeks: the same exercises, each week its own sets', async ({ open }) => {
    const phases = [{ type: 'work', weeks: 5 }, { type: 'off', weeks: 1 }, { type: 'work', weeks: 3 }];
    const account = await makeAccount({ ...demo(), programs: [{ ...running(turning), phases, status: 'saved' }] });
    const page = await open(account);
    await pane(page, 'program');
    await page.locator('[data-prog-open="prog-run"]').click();
    await page.locator('[data-prog-edit="prog-run"]').click();
    await page.locator('[data-prog-repeat]').first().click();
    await sheetPick(page, 'Every 3 Weeks');
    const tabs = page.locator('.prog-turns button'), lit = page.locator('.prog-week-strip .sel');
    await expect(tabs).toHaveText(['Week 11, 4...', 'Week 22, 5...', 'Week 33, 7']);
    await expect(lit).toHaveText(['1', '4', '6', '8']); // the Deload goes with the first
    const reps = () => page.evaluate(id => programWeeks(programDraft).map((_, wk) => { const t = programPlannedSets(programDraft, 0, programDay(programDraft, wk, 0), id); return t ? t.sets.find(x => !x.warmup).reps : '-'; }).join(' '), BENCH);
    const was = (await reps()).split(' ')[0];
    await tabs.nth(2).click();
    await expect(lit).toHaveText(['3', '7']);
    await page.locator(`[data-prog-exsets="2,0,${BENCH}"]`).click();
    await page.locator('.prog-ex-sets [data-field="reps"]').nth(1).fill('1');
    await page.locator('.prog-ex-sets [data-field="reps"]').nth(1).blur();
    expect(await reps()).toBe([was, was, 1, was, was, was, 1, was, was].join(' '));
    // An exercise added to one is in all three.
    await addTo(page, '2,0', 'squat', SQUAT);
    expect(await page.evaluate(() => programWeeks(programDraft).map((_, wk) => programDay(programDraft, wk, 0).exerciseIds.length).join(''))).toBe('333333333');
    expect(await reps()).toBe([was, was, 1, was, was, was, 1, was, was].join(' '));
    // The turns go on when a week is added.
    await page.locator('[data-prog-len="0,1"]').click();
    expect(await reps()).toBe([was, was, 1, was, was, 1, was, was, was, 1].join(' '));
    await page.locator('[data-prog-create]').click();
    await expect.poll(async () => Object.entries((await program(account)).weekPlans || {}).map(([key, set]) => `${key}:${set.turn}`)).toEqual(['1-0:1', '2-0:2', '4-0:1', '5-0:2', '8-0:1', '9-0:2']);
    // Back to one workout, every week.
    await page.locator('.ios-dialog-cancel').click(); // Push Day with one more exercise isn't added to Workouts
    await page.locator('[data-prog-edit="prog-run"]').click();
    await page.locator('[data-prog-repeat]').first().click();
    await sheetPick(page, 'Every Week');
    expect(await page.evaluate(() => programDraft.weekPlans || {})).toEqual({});
});

test('a week is copied onto others, with Undo', async ({ open }) => {
    const account = await makeAccount({ ...demo(), programs: [{ ...running(turning), phases: [{ type: 'work', weeks: 5 }], status: 'saved' }] });
    const page = await open(account);
    await pane(page, 'program');
    await page.locator('[data-prog-open="prog-run"]').click();
    await page.locator('[data-prog-edit="prog-run"]').click();
    await editInBuilder(page, 0);
    const week = n => page.locator(`[data-prog-week="${n}"]`), lit = page.locator('.prog-week-strip .sel');
    await week(1).click();
    await addTo(page, '1,0', 'squat', SQUAT);
    const counts = () => page.evaluate(() => programWeeks(programDraft).map((_, wk) => programDay(programDraft, wk, 0).exerciseIds.length).join(''));
    expect(await counts()).toBe('23222');
    await page.locator('[data-prog-copyweek]').click();
    await expect(page.locator('[data-prog-copygo]')).toBeDisabled();
    await week(1).click(); // itself: nothing
    await week(3).click();
    await week(4).click();
    await week(4).click();
    await week(2).click();
    await expect(lit).toHaveText(['3', '4']);
    await expect(page.locator('[data-prog-copygo]')).toHaveText('Copy to 2');
    await page.locator('[data-prog-copygo]').click();
    expect(await counts()).toBe('23332');
    await undo(page);
    expect(await counts()).toBe('23222');
    // Cancel changes nothing, and the week is still open.
    await page.locator('[data-prog-copyweek]').click();
    await week(0).click();
    await page.locator('[data-prog-copycancel]').click();
    expect(await counts()).toBe('23222');
    await expect(lit).toHaveText(['2']);
});

test('several weeks are tapped and changed together', async ({ open }) => {
    const data = demo();
    data.exercises.push({ id: DIPS, name: 'Dips', category: 'Push' });
    // Week 3's change goes on after it: the weeks that aren't open keep it.
    const program0 = { ...running(turning), phases: [{ type: 'work', weeks: 6 }], status: 'saved', weekPlans: { '2-0': { exerciseIds: [BENCH, PRESS, SQUAT] } } };
    const account = await makeAccount({ ...data, programs: [program0] });
    const page = await open(account);
    await pane(page, 'program');
    await page.locator('[data-prog-open="prog-run"]').click();
    await page.locator('[data-prog-edit="prog-run"]').click();
    const week = n => page.locator(`[data-prog-week="${n}"]`).click(), title = page.locator('.prog-week-head h3');
    const ids = () => page.evaluate(() => programWeeks(programDraft).map((_, wk) => programDay(programDraft, wk, 0).exerciseIds.map(id => id.split('__')[1][0]).join('')).join(' '));
    expect(await ids()).toBe('bo bo bos bos bos bos');
    await week(3);
    await week(1);
    await expect(title).toHaveText('Weeks 2, 4 Work');
    await expect(page.locator('.prog-week-strip .sel')).toHaveText(['2', '4']);
    await page.locator('[data-draft-open="1,0"]').click();
    await expect(page.locator('.prog-group-note')).toContainText("not the same in week 4");
    // Swap, add and remove: each week keeps what else it has.
    await page.locator(`[data-draft-exswap="1,0,${PRESS}"]`).click();
    await page.locator(`#prog-day-pick [data-id="${DIPS}"]`).click();
    await expect(page.locator('#toast')).toContainText('Dips, weeks 2, 4');
    expect(await ids()).toBe('bo bd bos bds bos bos');
    await page.locator(`[data-draft-exremove="1,0,${BENCH}"]`).click();
    expect(await ids()).toBe('bo d bos ds bos bos');
    await undo(page);
    expect(await ids()).toBe('bo bd bos bds bos bos');
    // Reps for the whole workout.
    await page.locator('[data-prog-setall="1,0"]').click();
    await page.locator('[data-prog-all="reps"]').fill('12');
    await page.locator('[data-prog-setallgo]').click();
    const reps = () => page.evaluate(id => programWeeks(programDraft).map((w, wk) => { const x = programDay(programDraft, wk, 0), t = programPlannedSets(programDraft, 0, x, id); return t ? t.sets.at(-1).reps : '-'; }).join(' '), BENCH);
    expect((await reps()).split(' ').map(x => x === '12')).toEqual([false, true, false, true, false, false]);
    // Their type, one let go, and both taken out.
    await page.locator('[data-prog-type="off"]').click();
    expect(await page.evaluate(() => programWeeks(programDraft).map(w => w.type).join())).toBe('work,off,work,off,work,work');
    await week(1);
    await expect(title).toHaveText('Week 4 Deload');
    await week(1);
    await page.locator('[data-prog-weekgone]').click();
    await expect(page.locator('#toast')).toContainText('Weeks 2, 4 removed');
    expect(await ids()).toBe('bo bos bos bos');
    await undo(page);
    expect(await ids()).toBe('bo bd bos bds bos bos');
    await page.locator('[data-prog-create]').click();
    await expect.poll(async () => (await program(account)).phases.map(p => `${p.type} ${p.weeks}`).join()).toBe('work 1,off 1,work 1,off 1,work 2');
});

test('a week changed back to match is weekly again', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await pane(page, 'program');
    await page.locator('[data-prog-template="size6"], [data-prog-template="weeks6"]').first().click();
    await page.locator('[data-prog-week="1"]').click();
    await page.locator('[data-draft-open="1,0"]').click();
    const tag = page.locator('[data-prog-repeat]').first(), own = () => page.evaluate(() => Object.keys(programDraft.weekPlans || {}).join());
    const back = async () => { await expect(tag).toHaveText('Weekly'); expect(await own()).toBe(''); };
    // Typed, then the numbers it had.
    const boxes = page.locator('.prog-ex-sets .plan-set-input'), leave = () => page.evaluate(() => document.activeElement.blur());
    await page.locator(`[data-prog-exsets="1,0,${PRESS}"]`).click();
    const grey = await boxes.evaluateAll(els => els.map(el => el.placeholder));
    await boxes.nth(1).fill('12');
    await leave();
    await expect(tag).toHaveText('Varies');
    await boxes.nth(1).fill(grey[1]);
    await boxes.nth(2).fill(grey[2]);
    await leave();
    await back();
    // What it's for.
    for (const name of ['Hybrid', 'Strength']) {
        await page.locator('[data-prog-flag="1,0"]').click();
        await page.locator('.ios-dialog-action', { hasText: name }).first().click();
        await expect(tag).toHaveText(name === 'Hybrid' ? 'Varies' : 'Weekly');
    }
    await back();
    // An exercise taken out and added again.
    await page.locator(`[data-draft-exremove="1,0,${BENCH}"]`).click();
    await expect(tag).toHaveText('Varies');
    await page.locator('[data-prog-exadd="1,0"]').click();
    await page.locator(`#prog-day-pick [data-id="${BENCH}"]`).click();
    await page.locator('#prog-day-pick .pick-done').click();
    await back();
});

test('a workout every other week, with nothing on the others', async ({ open }) => {
    const account = await makeAccount({ ...demo(), programs: [running(turning)] });
    const page = await open(account);
    await pane(page, 'program');
    await page.locator('[data-prog-edit="prog-run"]').click();
    await page.locator('[data-prog-repeat]').nth(1).click();
    await sheetPick(page, 'Every Other Week');
    await sheetPick(page, 'Nothing');
    const both = `${BENCH} ${SQUAT}`, one = `${BENCH} -`;
    expect(await weeksOf(page, 'draft')).toEqual([both, one, both, one]);
    await undo(page);
    expect(await weeksOf(page, 'draft')).toEqual([both, both, both, both]);
    await page.locator('[data-prog-repeat]').nth(1).click();
    await sheetPick(page, 'Every Other Week');
    await sheetPick(page, 'Nothing');
    await page.locator('.prog-turns button').nth(1).click();
    await expect(page.locator('.prog-off-note')).toContainText('1 instead of 2');
    await page.locator('[data-prog-create]').click();
    await expect.poll(async () => (await program(account)).weekPlans).toEqual({ '1-1': { exerciseIds: [], off: true, only: true }, '3-1': { exerciseIds: [], off: true, only: true } });
    // Six workouts, not eight, and an off one never comes up.
    await expect(page.locator('.prog-note')).toContainText('0 of 6 workouts');
    expect(await page.evaluate(() => programSchedule(activeProgram()).filter(s => !s.status).map(s => `${s.wk}-${s.slot}`))).toEqual(['0-0', '0-1', '1-0', '2-0', '2-1', '3-0']);
    await page.locator('[data-prog-wk="1"]').click();
    await expect(page.locator('.prog-day-off')).toContainText('Off this week');
    // Back to a workout on those weeks.
    await page.locator('[data-prog-edit="prog-run"]').click();
    await page.locator('[data-draft-open="every,1"]').click();
    await page.locator('.prog-turns button').nth(1).click();
    await page.locator('[data-draft-swap="1,1"]').click();
    await sheetPick(page, 'Push Day');
    expect(await weeksOf(page, 'draft')).toEqual([both, `${BENCH} ${BENCH}`, both, `${BENCH} ${BENCH}`]);
});

// Week 1 done (Push Day, Leg Day), week 2 of 3 up next.
const midway = () => running({
    phases: [{ type: 'work', weeks: 2 }, { type: 'test', weeks: 1 }],
    done: [{ n: 0, date: '2026-12-10', sets: 3, prs: 0 }, { n: 1, date: '2026-12-12', sets: 4, prs: 0 }],
});

test('editing a running program keeps what was done, on the right day', async ({ open }) => {
    const account = await makeAccount({ ...demo(), programs: [midway()] });
    const page = await open(account);
    await pane(page, 'program');
    await page.locator('[data-prog-edit="prog-run"]').click();

    // A week that already started keeps its type.
    await page.locator('[data-prog-week="0"]').click();
    await expect(page.locator('#program-pane')).toContainText('already started');
    await expect(page.locator('[data-prog-type], [data-prog-weekgone]')).toHaveCount(0);
    await page.locator('[data-prog-week="0"]').click();

    // A changed workout counts from the next week on.
    await editInBuilder(page, 0);
    await dragRow(page, '.prog-draft-open', 1, 0);
    await page.locator('[data-prog-addwk]').click();
    await page.locator('[data-prog-addpick="plan-a"]').click();
    await page.locator('[data-prog-create]').click();
    await expect(page.locator('[data-prog-edit="prog-run"]')).toBeVisible();

    await expect.poll(async () => (await program(account)).perWeek).toBe(3);
    const p = await program(account);
    expect(p).toMatchObject({ status: 'active', startDate: '2026-12-10', phases: midway().phases, baseline: { [SQUAT]: 290 } });
    expect(p.pattern.slice(0, 3)).toEqual(['plan-a', 'plan-b', 'plan-a']);
    expect(p.done.find(d => d.n === 0)).toMatchObject({ date: '2026-12-10', sets: 3 });
    expect(p.done.find(d => d.n === 1)).toMatchObject({ date: '2026-12-12', sets: 4 });
    expect(p.done.find(d => d.n === 2)).toMatchObject({ skipped: true }); // added after week 1
    const order = await page.evaluate(() => [0, 1].map(wk => programDay(findProgram('prog-run'), wk, 0).exerciseIds));
    expect(order).toEqual([[BENCH, PRESS], [PRESS, BENCH]]);
    expect(await account.saved('plans')).toEqual(demo().plans);
});

test('a completed program shows how it went and can be run again', async ({ open }) => {
    const old = running({
        status: 'finished', startDate: '2026-11-01', finishedAt: '2026-12-12', final: { [SQUAT]: 320 },
        done: [0, 1, 2, 3].map(n => ({ n, date: '2026-12-12', sets: 3, prs: n ? 0 : 1 })),
    });
    const account = await makeAccount({ ...demo(), programs: [old] });
    const page = await open(account);
    await pane(page, 'program');
    await page.locator('[data-prog-past="prog-run"]').click();
    const shown = page.locator('#program-pane');
    await expect(shown).toContainText('4 of 4');
    await expect(shown).toContainText('290 to 320 lb');
    await page.locator('[data-prog-begin="prog-run"]').click();
    await expect.poll(async () => (await account.saved('programs')).length).toBe(2);
    const [first, again] = await account.saved('programs');
    expect(first).toEqual(old);
    expect(again).toMatchObject({ status: 'active', startDate: TODAY, done: [], pattern: old.pattern, phases: old.phases });
    expect(again.final).toBeUndefined();
    expect(again.goals[SQUAT]).toBeGreaterThan(again.baseline[SQUAT]); // the old goal was reached
});

test('the Calendar names each program week and flags the projected finish', async ({ open }) => {
    const page = await open(await makeAccount({ ...demo(), programs: [midway()] }));
    await tab(page, 'calendar');
    await expect(page.locator('#cal-program')).toContainText('week 2 of 3 - ends ~');
    await expect(page.locator('.cal-week-bar').first()).toBeVisible();
    await expect(page.locator('.cal-future .cal-check')).toHaveCount(0); // no upcoming day is marked
    const end = await page.evaluate(() => programCalendarMarks().end);
    await page.evaluate(iso => { calMonth = iso.slice(0, 7); renderCalendar(); }, end);
    const last = page.locator(`.cal-cell[data-date="${end}"]`);
    await expect(last.locator('.cal-flag')).toBeVisible();
    await expect(last).toHaveAttribute('aria-label', /Week 3 of 3 \(Test\), projected finish/);
    await last.click();
    await expect(page.locator('.cal-day-week')).toHaveText('Week 3 of 3 (Test) - projected finish');
});

test('a week shows its workouts in the same place as every week, and swaps are just for it', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await pane(page, 'program');
    await page.locator('[data-prog-template="weeks6"]').click();
    const rows = page.locator('[data-prog-weekdays] .prog-order-name');
    const spots = () => rows.evaluateAll(els => els.map(el => Math.round(el.getBoundingClientRect().top)));
    const goals = page.locator('.prog-sec', { hasText: 'Strength goals' }), before = [await spots(), (await goals.boundingBox()).y];
    await page.locator('[data-prog-week="1"]').click();
    await expect(page.locator('.prog-week-head h3')).toHaveText('Week 2 Work');
    expect([await spots(), (await goals.boundingBox()).y]).toEqual(before);

    // An open workout stays open from week to week.
    await page.locator('[data-draft-open="1,0"]').click();
    await onlyWeek(page, 2);
    await expect(page.locator('[data-draft-open="2,0"]')).toHaveAttribute('aria-expanded', 'true');
    // An exercise swapped in week 3 only, a workout swapped in week 2 only.
    await page.locator(`[data-draft-exswap="2,0,${PRESS}"]`).click();
    await page.locator('#prog-day-pick [data-cat="Legs"]').click();
    await page.locator(`#prog-day-pick [data-id="${SQUAT}"]`).click();
    await expect(page.locator(`[data-prog-exsets="2,0,${SQUAT}"]`)).toBeVisible();
    await onlyWeek(page, 1);
    await page.locator('[data-draft-swap="1,0"]').click();
    await page.locator('.ios-sheet button', { hasText: 'Leg Day' }).click();
    await expect(rows).toContainText(['Leg Day', 'Leg Day']);
    // Tapping the week again is every week, as it was.
    await page.locator('[data-prog-week="1"]').click();
    await expect(rows).toContainText(['Push Day', 'Leg Day']);
    const draft = await page.evaluate(() => [programDraft.pattern.slice(0, 2), programDraft.dayPlans || null, programDraft.weekPlans]);
    expect(draft).toEqual([['plan-a', 'plan-b'], null, { '2-0': expect.objectContaining({ exerciseIds: [BENCH, SQUAT], only: true }), '1-0': { exerciseIds: [SQUAT], planId: 'plan-b', only: true } }]);
    // For every week, the swap changes the program itself.
    await page.locator('[data-draft-swap="every,1"]').click();
    await page.locator('.ios-sheet button', { hasText: 'Push Day' }).click();
    await expect.poll(() => page.evaluate(() => programDraft.pattern.slice(0, 2))).toEqual(['plan-a', 'plan-a']);
});

test('a workout changed or renamed in a program can be added to the workouts', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    const sheet = page.locator('.ios-sheet');
    await pane(page, 'program');
    await page.locator('[data-prog-template="weeks6"]').click();
    await editInBuilder(page, 0);
    await rename(page, 'every,0', 'Press only');
    await page.locator(`[data-draft-exremove="every,0,${BENCH}"]`).click();
    await saveAndAnswer(page, 'Add as a New Workout');
    await expect.poll(() => account.saved('plans')).toEqual([...demo().plans, { id: expect.any(String), name: 'Press only', exerciseIds: [PRESS] }]);
    const [saved] = await account.saved('programs');

    // Saved again as it is, or after a change that was turned down before: no question.
    const edit = () => page.locator(`[data-prog-edit="${saved.id}"]`).click();
    await edit();
    await page.locator('[data-prog-create]').click();
    await expect(page.locator(`[data-prog-edit="${saved.id}"]`)).toBeVisible();
    await expect(sheet).toHaveCount(0);
    await edit();
    await page.locator('[data-prog-week="2"]').click();
    await editInBuilder(page, 1, 2);
    await rename(page, '2,1', 'Squat party');
    await saveAndAnswer(page);
    await edit();
    await page.locator('[data-prog-create]').click();
    await expect(page.locator(`[data-prog-edit="${saved.id}"]`)).toBeVisible();
    await expect(sheet).toHaveCount(0);
    expect((await account.saved('plans')).length).toBe(3);
});

test('sets start as 1 warmup and 3 working sets, with suggestions that fit the week', async ({ open }) => {
    const account = await makeAccount({ ...demo(), programs: [{ ...running({ phases: ['work', 'off', 'test'].map(type => ({ type, weeks: 1 })), liftIds: [], goals: {}, baseline: {} }), status: 'saved' }] });
    const page = await open(account);
    await pane(page, 'program');
    await page.locator('[data-prog-open="prog-run"]').click();
    await page.locator('[data-prog-edit="prog-run"]').click();
    const boxes = page.locator('.prog-ex-sets .plan-set-input');
    const open3 = async wk => {
        await onlyWeek(page, wk);
        const card = page.locator(`[data-draft-open="${wk},1"]`);
        if (await card.getAttribute('aria-expanded') !== 'true') await card.click();
        await page.locator(`[data-prog-exsets="${wk},1,${SQUAT}"]`).click();
        await expect(page.locator('.prog-ex-sets .plan-set-wtag')).toHaveCount(1);
        await expect(boxes).toHaveCount(10); // reps, then reps, up to and RPE
        expect(await boxes.evaluateAll(els => els.map(el => el.value).join(''))).toBe('');
        return boxes.evaluateAll(els => els.map(el => el.placeholder));
    };
        expect(await open3(0)).toEqual(['5', '5', '', '4', '5', '', '4', '5', '', '4']);
    // Only looked at: nothing is kept.
    await onlyWeek(page, 1);
    expect(await page.evaluate(() => Object.keys(programDraft.weekPlans || {}))).toEqual([]);
    expect(await open3(2)).toEqual(['3', '2', '', '3', '1', '', '4', '1', '', '5']);
    expect(await open3(1)).toEqual(['5', '5', '', '2', '5', '', '2', '5', '', '2']);
    // Typed for the deload itself, they aren't halved.
    await boxes.nth(1).fill('6');
    await boxes.nth(3).fill('3');
    await page.locator(`[data-prog-exsets="1,1,${SQUAT}"]`).click();
    await expect(page.locator(`[data-prog-exsets="1,1,${SQUAT}"]`)).toContainText('3 \u00d7 6 @ RPE 3');
    await page.locator('[data-prog-create]').click();
    await expect.poll(async () => (await program(account)).weekPlans?.['1-1'].targets[SQUAT].week).toBe(1);
});

test('a workout of a running program is swapped for a week, or from then on', async ({ open }) => {
    const account = await makeAccount({ ...demo(), programs: [running({ phases: [{ type: 'work', weeks: 3 }], liftIds: [], goals: {}, baseline: {} })] });
    const page = await open(account);
    await pane(page, 'program');
    const week = async () => (await program(account)).weekPlans;
    await page.locator('[data-prog-dayswap="0,0"]').click();
    await page.locator('.ios-sheet button', { hasText: 'Leg Day' }).click();
    await expect.poll(week).toEqual({ '0-0': { exerciseIds: [SQUAT], planId: 'plan-b', only: true } });
    await expect(page.locator('.prog-day-name').first()).toHaveText('Leg Day');
    await page.locator('.toast-undo-btn', { hasText: 'From Week 1 On' }).click();
    await expect.poll(week).toEqual({ '0-0': { exerciseIds: [SQUAT], planId: 'plan-b' } });
    expect((await program(account)).pattern.slice(0, 2)).toEqual(['plan-a', 'plan-b']);
});

test('every Calendar view has the program as a band and checks on workout days, with no totals', async ({ open }) => {
    const page = await open(await makeAccount({ ...demo(), programs: [midway()] }));
    await tab(page, 'calendar');
    const month = page.locator('#cal-grid'), small = page.locator('#cal-multi'), worked = await page.evaluate(() => Object.keys(calDaySummaries()).filter(d => d.startsWith('2026-12')).length);
    await expect(month.locator('.cal-check')).toHaveCount(worked);
    await expect(month.locator('[data-date="2026-12-10"]')).toHaveClass(/cal-program-day/);
    await expect(month.locator('[data-date="2026-12-09"]')).not.toHaveClass(/cal-program-day/);
    for (const view of ['quarter', 'year']) {
        await page.locator(`[data-cal-view="${view}"]`).click();
        const december = small.locator('[data-month="2026-12"]');
        await expect(december.locator('.cal-check')).toHaveCount(worked);
        await expect(december.locator('.p').first()).toBeVisible();
        await expect(page.locator('#tab-calendar')).not.toContainText(/per week|per month|a week/);
    }
});

// Week 1 began Dec 10 with one of its two workouts done; the tests' today is past its 7 days.
const late = more => running({ phases: [{ type: 'work', weeks: 3 }], liftIds: [], goals: {}, baseline: {}, startDate: '2026-12-01', done: [{ n: 0, date: '2026-12-02', sets: 3, prs: 0 }], ...more });

test('a week that runs over stays, in gold, until its workouts are done or skipped', async ({ open }) => {
    const account = await makeAccount({ ...demo(), programs: [late()] });
    const page = await open(account);
    const ask = page.locator('#program-up-next .prog-late');
    await expect(ask).toContainText('Week 1 is extended. Leg Day is left.');
    await tab(page, 'calendar');
    await expect(page.locator('.cal-week-bar', { hasText: 'Week 1 Work, extended' }).first()).toBeVisible();
    await tab(page, 'log');
    await pane(page, 'program');
    const over = page.locator('.prog-week-strip .over'), title = page.locator('.prog-week-head h3');
    await expect(over).toHaveText('1');
    await expect(title).toHaveText('Week 1 extended');
    // The weeks after it haven't begun, and move along.
    expect(await page.evaluate(() => programSchedule(activeProgram()).filter(s => !s.status).every(s => s.date >= todayStr()))).toBe(true);
    expect((await program(account)).extended).toBeUndefined(); // nothing is stored for it
    await page.locator('#program-pane [data-prog-lateskip]').click();
    await expect.poll(async () => (await program(account)).done).toEqual([{ n: 0, date: '2026-12-02', sets: 3, prs: 0 }, { n: 1, date: TODAY, skipped: true }]);
    await expect(over).toHaveCount(0);
    await expect(title).toHaveText('Week 2');
    await undo(page);
    await expect(title).toHaveText('Week 1 extended');
    // Done late: week 2 starts fresh.
    await page.locator('[data-prog-mark="1"]').click();
    await page.locator('.ios-dialog-action', { hasText: 'Mark as Done' }).click();
    await expect(title).toHaveText('Week 2');
    await expect(over).toHaveCount(0);
});

test('when a week counts as running over', async ({ open }) => {
    const page = await open(await makeAccount({ ...demo(), programs: [late()] }));
    // done: [n, days ago]; two workouts a week.
    const is = (start, done, extended) => page.evaluate(([start, done, extended]) => {
        const ago = n => progAddDays(todayStr(), -n);
        const w = programWeekNow({ ...activeProgram(), startDate: ago(start), done: done.map(([n, d]) => ({ n, date: ago(d), sets: 3, prs: 0 })), ...(extended ? { extended: { [extended[0]]: ago(extended[1]) } } : {}) });
        return w && `${w.wk + 1} ${w.late}`;
    }, [start, done, extended]);
    expect(await is(-2, [])).toBe(null); // not begun yet
    expect(await is(6, [])).toBe('1 false');
    expect(await is(7, [])).toBe('1 true');
    expect(await is(6, [[0, 6]])).toBe('1 false');
    expect(await is(7, [[0, 7]])).toBe('1 true');
    expect(await is(10, [[0, 10], [1, 8]])).toBe('2 false'); // week 2 is due from 3 days ago
    expect(await is(14, [[0, 14], [1, 12]])).toBe('2 true'); // nobody touched it, its 7 days are up
    expect(await is(14, [[0, 14], [1, 12], [2, 1]])).toBe('2 false'); // started in its 7 days
    expect(await is(20, [[0, 20], [1, 18], [2, 1]])).toBe('2 true'); // started after them: until it's done
    expect(await is(20, [[0, 20], [1, 3]])).toBe('2 false'); // week 1 ran over, week 2 gets its own 7 days
    expect(await is(12, [[0, 12]], [0, -2])).toBe('1 false'); // extended by hand, still going
    expect(await is(12, [[0, 12]], [0, 2])).toBe('1 true');
});

test('a week is extended ahead of time, in the calendar too', async ({ open }) => {
    const from = '2026-12-14';
    const account = await makeAccount({ ...demo(), programs: [late({ startDate: from, done: [{ n: 0, date: from, sets: 3, prs: 0 }] })] });
    const page = await open(account);
    await pane(page, 'program');
    await expect(page.locator('.prog-late')).toHaveCount(0);
    await page.locator('[data-prog-extend]').click();
    await expect.poll(async () => (await program(account)).extended).toEqual({ 0: '2026-12-27' });
    await expect(page.locator('.prog-week-head h3')).toContainText('extended to');
    // Week 2 starts the day after, and the calendar says the week was extended.
    expect(await page.evaluate(() => programCalendarMarks().weeks.slice(0, 2).map(w => [w.from, w.to]))).toEqual([[from, '2026-12-27'], ['2026-12-28', expect.any(String)]]);
    await tab(page, 'calendar');
    await expect(page.locator('.cal-week-bar', { hasText: 'Week 1 Work, extended' }).first()).toBeVisible();
    await tab(page, 'log');
    await pane(page, 'program');
    await page.locator('[data-prog-unextend]').click();
    await expect.poll(async () => (await program(account)).extended).toBeUndefined();
});

test('an extended week keeps its days when weeks are added or the program is run again', async ({ open }) => {
    const account = await makeAccount({ ...demo(), programs: [late({ extended: { 1: '2026-12-28' }, done: [{ n: 0, date: '2026-12-02', sets: 3, prs: 0 }, { n: 1, date: '2026-12-04', sets: 3, prs: 0 }] })] });
    const page = await open(account);
    await pane(page, 'program');
    await page.locator('[data-prog-edit="prog-run"]').click();
    await page.locator('[data-prog-week="1"]').click();
    await page.locator('[data-prog-weekgone="1"]').click();
    await page.locator('[data-prog-create]').click();
    await expect.poll(async () => (await program(account)).extended).toBeUndefined(); // the week is gone
    await page.evaluate(() => saveProgram({ ...activeProgram(), extended: { 1: '2026-12-28' } }));
    await page.locator('[data-prog-edit="prog-run"]').click();
    await page.locator('[data-prog-weekadd]').first().waitFor();
    await page.locator('[data-prog-week="0"]').click();
    await page.locator('[data-prog-weekadd="0"]').click();
    await page.locator('[data-prog-create]').click();
    await expect.poll(async () => (await program(account)).extended).toEqual({ 2: '2026-12-28' });
    await page.evaluate(() => { programBegin('prog-run'); });
    await expect.poll(async () => (await account.saved('programs')).length).toBe(2);
    expect((await account.saved('programs'))[1].extended).toBeUndefined();
});

test('programs are deleted from their lists, and their sets stay', async ({ open }) => {
    const done = [{ n: 0, date: '2026-12-10', sets: 3, prs: 0 }];
    const data = { ...demo(), programs: [running({ id: 'old', name: 'Old one', status: 'ended', done }), running({ id: 'old2', name: 'Older one', status: 'finished', finishedAt: '2026-12-12', done }), running({ id: 'mine', name: 'Mine', status: 'saved' })] };
    const account = await makeAccount(data);
    const page = await open(account);
    await pane(page, 'program');
    const ids = async () => (await account.saved('programs')).map(p => p.id);
    await page.locator('[data-prog-deleting="past"]').click();
    await page.locator('[data-prog-delete="old"]').click();
    await expect.poll(ids).toEqual(['old2', 'mine']);
    await expect(page.locator('#toast')).toContainText('your sets stay');
    await undo(page);
    await expect.poll(ids).toEqual(['old', 'old2', 'mine']);
    await page.locator('[data-prog-deleting="past"]').click(); // Done
    await page.locator('[data-prog-past="old2"]').click();
    await page.locator('[data-prog-delete="old2"]').click();
    await expect.poll(ids).toEqual(['old', 'mine']);
    await page.locator('[data-prog-deleting="saved"]').click();
    await page.locator('[data-prog-delete="mine"]').click();
    await expect.poll(ids).toEqual(['old']);
    expect(await account.saved('logs')).toEqual(data.logs);
});

test('a workout of a running program is changed right on its page: sets, names, a copy', async ({ open }) => {
    const account = await makeAccount(pushOnly());
    const page = await open(account);
    await pane(page, 'program');
    await expect(page.locator('#program-pane')).not.toContainText('Edit workout');
    const press = page.locator(`[data-prog-exsets="0,0,${PRESS}"]`), boxes = page.locator('.prog-ex-sets .plan-set-input');
    await press.click();
    await boxes.nth(1).fill('6');
    await boxes.nth(3).click(); // on to the RPE: the page isn't drawn again under the keyboard
    await expect(boxes.nth(3)).toBeFocused();
    await page.keyboard.type('3');
    await expect.poll(async () => (await program(account)).weekPlans?.['0-0']?.targets?.[PRESS].sets[1]).toEqual({ weight: null, reps: 6, rpe: 3 });
    await expect(boxes.nth(3)).toBeFocused();
    await press.click();
    await expect(boxes).toHaveCount(0);
    await expect(press).toContainText('6 @ RPE 3');
    // A goal lift says where its sets come from.
    await page.locator(`[data-prog-exsets="0,0,${BENCH}"]`).click();
    await expect(page.locator('.prog-ex-sets')).toContainText('strength goal sets these');
    // Both kinds of names, in place.
    await rename(page, '0,0', 'Big push');
    await page.locator(`[data-prog-pen="0,0,${PRESS}"]`).click();
    await page.locator(`[data-prog-exname="${PRESS}"]`).fill('Military Press');
    await page.locator('.prog-week-head').first().click(); // tapping away keeps it
    await expect(page.locator('[data-prog-card="0,0"]')).toContainText('Military Press');
    await expect(page.locator('.prog-day-name').first()).toHaveText('Big push');
    await expect.poll(async () => (await account.saved('exercises')).find(e => e.id === PRESS).name).toBe('Military Press');
    expect((await program(account)).weekPlans['0-0'].name).toBe('Big push');
    await page.locator('[data-prog-savecopy]').click();
    await page.locator('.ios-dialog-action').click();
    await expect.poll(async () => (await account.saved('plans')).at(-1)).toMatchObject({ name: 'Big push', exerciseIds: [BENCH, PRESS] });
});

test('sets typed for a deload stay in that week, and closing the app keeps them', async ({ open }) => {
    const account = await makeAccount(pushOnly({ phases: [{ type: 'off', weeks: 1 }, { type: 'work', weeks: 2 }] }));
    const page = await open(account);
    await pane(page, 'program');
    await page.locator(`[data-prog-exsets="0,0,${PRESS}"]`).click();
    await page.locator('.prog-ex-sets .plan-set-input').nth(3).fill('5');
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect.poll(async () => (await program(account)).weekPlans?.['0-0']).toMatchObject({ only: true, targets: { [PRESS]: { week: 0 } } });
    await page.locator(`[data-prog-exsets="0,0,${PRESS}"]`).click();
    await expect(page.locator('[data-prog-scope="0,0,1"]')).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(id => programDay(activeProgram(), 1, 0).targets?.[id] || null, PRESS)).toBe(null);
});

test('someone new gets ready-made workouts for the days they pick, saved with the program', async ({ open }) => {
    const account = await makeAccount({ ...demo(), plans: [], logs: [], programs: [] });
    const page = await open(account);
    await page.evaluate(() => { startSetupTemplate('muscle'); confirmSetupWizard(); });
    await pane(page, 'program');
    await page.locator('[data-prog-template="weeks12"]').click();
    const names = () => page.evaluate(() => programSlots(programDraft).map(slot => programDayName(programDraft, slot)));
    const ready = n => page.locator(`[data-prog-ready="${n}"]`);
    await expect(ready(3)).toHaveAttribute('aria-pressed', 'true');
    expect(await names()).toEqual(['Full Body A', 'Full Body B', 'Full Body C']);
    for (const [n, want] of [[2, ['Full Body A', 'Full Body B']], [5, ['Upper', 'Lower', 'Push', 'Pull', 'Legs']],
        [6, ['Push A', 'Pull A', 'Legs A', 'Push B', 'Pull B', 'Legs B']], [4, ['Upper A', 'Lower A', 'Upper B', 'Lower B']]]) {
        await ready(n).click();
        expect(await names()).toEqual(want);
        expect(await page.evaluate(() => programSlots(programDraft).every(slot => programDraftDay(programDraft, null, slot).exerciseIds.length === 5))).toBe(true);
    }
    // Leaving without saving keeps nothing.
    expect(await page.evaluate(() => getPlans())).toEqual([]);
    // A change here goes into the saved workout, and nothing asks about it.
    await editInBuilder(page, 0);
    const first = await page.evaluate(() => programDraftDay(programDraft, null, 0).exerciseIds);
    await page.locator(`[data-draft-exremove="every,0,${first[4]}"]`).click();
    // Another ready-made one can take turns with it.
    await page.evaluate(() => { programSetTurns(programDraft, 1, 'every,1', [1, 3, 5, 7, 9, 11], programPlans().find(p => p.name === 'Lower B'), 'Lower A'); renderProgramPane(); });
    await page.locator('[data-prog-create]').click();
    await expect.poll(async () => (await account.saved('plans')).map(p => p.name)).toEqual(['Upper A', 'Lower A', 'Upper B', 'Lower B']);
    await expect.poll(async () => (await account.saved('programs')).length).toBe(1); // saved right after the workouts
    await expect(page.locator('.ios-dialog')).toHaveCount(0);
    const plans = await account.saved('plans'), prog = (await account.saved('programs'))[0];
    expect(plans[0].exerciseIds).toEqual(first.slice(0, 4));
    expect(Object.keys(plans[0]).sort()).toEqual(['exerciseIds', 'id', 'name']);
    expect(prog.pattern.filter(Boolean)).toEqual(plans.map(p => p.id));
    expect(prog.perWeek).toBe(4);
    expect(JSON.stringify(prog)).not.toContain('ready');
    expect(prog.weekPlans['1-1'].planId).toBe(plans[3].id);
});

test('ready-made workouts add the exercises you lack, and Undo brings your own workouts back', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    const before = await page.evaluate(() => [getPlans().map(p => p.name), getExercises().length]);
    await pane(page, 'program');
    await page.locator('[data-prog-template="weeks12"]').click();
    const names = () => page.evaluate(() => programSlots(programDraft).map(slot => programDayName(programDraft, slot)));
    const own = await names();
    // With workouts of your own it's out of the way, one of the ways to add one.
    await expect(page.locator('[data-prog-ready]')).toHaveCount(0);
    await page.locator('[data-prog-addwk]').click();
    await expect(page.locator('[data-prog-addpick="plan-a"]')).toBeVisible();
    await page.locator('[data-prog-readyopen]').click();
    await expect(page.locator('[data-prog-ready][aria-pressed="true"]')).toHaveCount(0);
    await page.locator('[data-prog-ready="4"]').click();
    expect(await names()).toEqual(['Upper A', 'Lower A', 'Upper B', 'Lower B']);
    await expect(page.locator('#toast')).toContainText('added to your list');
    const list = await account.saved('exercises').then(() => page.evaluate(() => [getExercises(), getCategories()]));
    expect(list[0].length).toBeGreaterThan(before[1]);
    expect(new Set(list[0].map(e => e.id)).size).toBe(list[0].length);
    expect(new Set(list[0].map(e => e.name.toLowerCase())).size).toBe(list[0].length); // none twice
    expect(list[0].every(e => list[1].includes(e.category))).toBe(true);
    await page.locator('#toast').getByText('Undo').click();
    expect(await names()).toEqual(own);
    expect(await page.evaluate(() => getPlans().map(p => p.name))).toEqual(before[0]);
});

test('a new program starts right from its own page, asking first when one is running', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await pane(page, 'program');
    await page.locator('[data-prog-template="weeks12"]').click();
    await page.locator('[data-prog-createstart]').click();
    await expect.poll(async () => (await account.saved('programs') || []).map(p => p.status)).toEqual(['saved', 'active']);
    const [saved, active] = await account.saved('programs');
    expect(active).toMatchObject({ sourceId: saved.id, name: '12-week strength', startDate: TODAY, pattern: saved.pattern, done: [] });
    await expect(page.locator('[data-prog-edit]')).toBeVisible();
    await expect(page.locator('[data-prog-start]').first()).toBeVisible();
    // Another one: Cancel goes back to the page with nothing saved.
    await page.evaluate(() => { programOpenBuilder(programNewDraft('size6')); renderProgramPane(); });
    await page.locator('[data-prog-createstart]').click();
    await expect(page.locator('.ios-dialog')).toContainText('12-week strength is still running');
    await page.locator('.ios-dialog-cancel').click();
    await expect(page.locator('[data-prog-createstart]')).toBeVisible();
    expect(await page.evaluate(() => getPrograms().length)).toBe(2);
    await page.locator('[data-prog-createstart]').click();
    await confirmDialog(page);
    await expect.poll(async () => (await account.saved('programs')).filter(p => p.status === 'active').map(p => p.name)).toEqual(['6-week hypertrophy']);
    // Changing one that exists still says Save.
    await page.evaluate(() => { programOpenBuilder(programDraftFrom(activeProgram())); renderProgramPane(); });
    await expect(page.locator('[data-prog-create]')).toHaveText('Save');
    await expect(page.locator('[data-prog-createstart]')).toHaveCount(0);
});

test('workouts done outside a running program use its reps, until you type your own', async ({ open }) => {
    const account = await makeAccount({ ...demo(), programs: [{ ...midway(), style: 'strength' }] });
    const page = await open(account);
    const [plan, id, typed] = await page.evaluate(() => {
        const cardio = getCardioCategory(), all = getExercises(), ids = all.filter(e => e.category !== cardio && !PROGRAM_SMALL_LIFT.test(e.name)).slice(0, 2).map(e => e.id);
        savePlans(getPlans().concat({ id: 'plan-x', name: 'Extra', exerciseIds: ids, targets: { [ids[1]]: { unit: 'lb', sets: [{ weight: 100, reps: 9 }] } } }));
        return ['plan-x', ...ids];
    });
    await pane(page, 'plan');
    await page.locator(`#plan-list [data-toggle="${plan}"]`).click();
    const row = x => page.locator(`#plan-list [data-prog-exsets="saved,${plan},${x}"]`);
    await expect(row(id)).toContainText('3 \u00d7 3-5 @ RPE 3-4');
    await expect(row(typed)).toContainText('1 \u00d7 9 @ 100');
    // Looking at them saves nothing.
    await row(id).click();
    await row(id).click();
    expect(await page.evaluate(() => Object.keys(getPlans().find(p => p.id === 'plan-x').targets).length)).toBe(1);
    await page.locator(`#plan-list [data-start="${plan}"]`).click();
    const work = x => page.evaluate(ex => sessionTargetFor(ex).sets.filter(s => !s.warmup).map(s => [s.reps, s.repsMax ?? null, s.weight]), x);
    const got = await work(id);
    expect(got.length).toBeGreaterThan(1);
    expect(got.every(([low, high, weight]) => low === 3 && high === 5 && weight == null)).toBe(true);
    expect(await work(typed)).toEqual([[9, null, 100]]);
});

test('one ready-made workout can be added next to your own, also in a running program', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await pane(page, 'program');
    await page.locator('[data-prog-template="weeks12"]').click();
    const names = () => page.evaluate(() => programSlots(programDraft).map(slot => programDayName(programDraft, slot)));
    const own = await names(), saved = await page.evaluate(() => getPlans().map(p => p.name));
    const add = async key => {
        await page.locator('[data-prog-addwk]').click();
        await page.locator('[data-prog-readyopen]').click();
        await page.locator(`[data-prog-readyone="${key}"]`).click();
    };
    await add('legs-a');
    expect(await names()).toEqual([...own, 'Legs A']);
    await add('upper-b');
    expect(await names()).toEqual([...own, 'Legs A', 'Upper B']);
    const ids = await page.evaluate(() => getExercises().map(e => e.id));
    await page.locator('[data-prog-create]').click();
    await expect.poll(async () => (await account.saved('programs') || []).length).toBe(1);
    const plans = await account.saved('plans'), prog = (await account.saved('programs'))[0];
    expect(plans.map(p => p.name)).toEqual([...saved, 'Legs A', 'Upper B']);
    expect(plans.slice(-2).every(p => p.exerciseIds.length >= 4 && p.exerciseIds.every(id => ids.includes(id)))).toBe(true);
    expect(prog.pattern.filter(Boolean).slice(-2)).toEqual(plans.slice(-2).map(p => p.id));
    expect(JSON.stringify(prog)).not.toContain('ready');
    // Editing it: one at a time only, the week isn't replaced.
    await page.evaluate(() => { programOpenBuilder(programDraftFrom(getPrograms()[0])); renderProgramPane(); });
    await page.locator('[data-prog-addwk]').click();
    await page.locator('[data-prog-readyopen]').click();
    await expect(page.locator('[data-prog-ready]')).toHaveCount(0);
    await page.locator('[data-prog-readyone="push-b"]').click();
    expect((await names()).slice(-1)).toEqual(['Push B']);
});

test('a workout is added to a running program on its own page, for one week or from then on', async ({ open }) => {
    const done = [{ n: 0, date: '2026-12-15', sets: 6, prs: 0 }];
    const account = await makeAccount(pushOnly({ liftIds: [], goals: {}, baseline: {}, done }));
    const page = await open(account);
    await pane(page, 'program');
    const prog = () => program(account), add = page.locator('[data-prog-addwk]'), was = await prog();
    await page.locator('[data-prog-wk]').nth(0).click();
    await expect(add).toHaveCount(0); // that week is over
    await page.locator('[data-prog-wk]').nth(1).click();
    await add.click();
    await expect(page.locator('[data-prog-edit="prog-run"]')).toBeVisible(); // still the same page
    await page.locator('[data-prog-addpick="plan-b"]').click();
    await expect(page.locator('#toast')).toContainText('added to week 2');
    await expect.poll(async () => (await prog()).pattern[1]).toBe('plan-b');
    const p = await prog();
    expect(p).toMatchObject({ perWeek: 1, status: 'active', startDate: was.startDate, phases: was.phases });
    expect(p.done).toEqual(done.map(d => ({ ...d, n: 0 })));
    expect(Object.keys(p.weekPlans).sort()).toEqual(['0-1', '2-1', '3-1']);
    // The other weeks look like before, and end when they did.
    await expect(page.locator('.prog-day-card:visible')).toHaveCount(2);
    await page.locator('[data-prog-wk]').nth(2).click();
    await expect(page.locator('.prog-day-card:visible')).toHaveCount(1);
    const last = () => page.evaluate(() => programSchedule(activeProgram()).filter(s => !s.status && s.wk === 3 && s.slot === 0)[0].date);
    const end = await last();
    await page.locator('[data-prog-wk]').nth(1).click();
    await page.locator('[data-prog-addscope$=",0"]').click();
    await expect.poll(async () => (await prog()).weekPlans).toEqual({ '0-1': { exerciseIds: [], off: true, only: true } });
    expect((await prog()).perWeek).toBe(2);
    await page.locator('[data-prog-wk]').nth(2).click();
    await expect(page.locator('.prog-day-card:visible')).toHaveCount(2);
    await page.locator('[data-prog-wk]').nth(1).click();
    await page.locator('[data-prog-addscope$=",1"]').click();
    await expect.poll(async () => (await prog()).perWeek).toBe(1);
    expect(await last()).toBe(end);
    // Undo, for a ready-made one, takes the new workout back out too.
    const plans = (await account.saved('plans')).length;
    await add.click();
    await page.locator('[data-prog-readyopen]').click();
    await page.locator('[data-prog-readyone="push-b"]').click();
    await expect.poll(async () => (await account.saved('plans')).length).toBe(plans + 1);
    await undo(page);
    await expect.poll(async () => (await account.saved('plans')).length).toBe(plans);
    await expect.poll(async () => (await prog()).pattern.filter(Boolean)).toEqual(['plan-a', 'plan-b']);
});

test('nine starting programs: reps and RPE by type, and the weight on the day', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await pane(page, 'program');
    await expect(page.locator('[data-prog-template]')).toHaveCount(4); // three lengths, and one from scratch
    await page.locator('[data-prog-typical]').click(); // the known ones are out of the way
    await expect(page.locator('[data-prog-template]')).toHaveCount(9);
    await page.locator('[data-prog-newstyle="size"]').click();
    await expect(page.locator('#program-pane')).toContainText('Sets of 6-10, then sets of 10-15');
    await page.locator('[data-prog-template="size6"]').click();
    await editInBuilder(page, 0);
    // Not the weights in the saved workout.
    const bench = wk => page.locator(`[data-prog-exsets="${wk},0,${BENCH}"]`);
    await expect(bench('every')).toContainText('1w + 3 \u00d7 6-10 @ RPE 3-4');
    await page.locator('[data-prog-week="4"]').click();
    await expect(bench(4)).toContainText('6-10 @ RPE 4');
    await onlyWeek(page, 5);
    await expect(bench(5)).toContainText('2 \u00d7 6-10 @ RPE 2'); // deload
    await page.locator('[data-prog-create]').click();
    await expect.poll(async () => (await account.saved('programs'))?.[0]).toMatchObject({ name: '6-week hypertrophy', style: 'size', phases: [{ type: 'work', weeks: 5 }, { type: 'off', weeks: 1 }] });
    await page.locator('[data-prog-begin]').click();
    await pane(page, 'log');
    await page.locator('#program-up-next [data-prog-start="0"]').click();
    await settled(page);
    await expect(page.locator('#session-ex-head')).toContainText('6-10 @ RPE 3');
    const [max, got] = await page.evaluate(id => { const t = sessionTargetFor(id); return [exerciseOneRm(id), t.sets.map(x => resolvePlannedWeight(t, x, id))]; }, BENCH);
    const round = lb => Math.round(lb / 5) * 5, work = round(max / (1 + 11 / 30)); // 8 reps with 3 left over
    expect(got).toEqual([round(max / 2), work, work, work]);
    await page.locator('#log-reps').fill('8');
    await page.locator('.log-set-btn').click();
    await expect(page.locator('#log-weight')).toHaveValue(String(work));
});

test('reps and RPE for a whole workout at once, and for one exercise', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await pane(page, 'program');
    await page.locator('[data-prog-newstyle="hybrid"]').click();
    await page.locator('[data-prog-template="hybrid6"]').click();
    await editInBuilder(page, 0);
    const bench = wk => page.locator(`[data-prog-exsets="${wk},0,${BENCH}"]`), press = wk => page.locator(`[data-prog-exsets="${wk},0,${PRESS}"]`);
    const all = field => page.locator(`[data-prog-all="${field}"]`);
    // Lower reps on this one. With no RPE typed it stays the program's, week by week.
    await page.locator('[data-prog-setall="every,0"]').click();
    await all('sets').fill('4');
    await all('reps').fill('2');
    await all('repsMax').fill('4');
    await page.locator('[data-prog-setallgo]').click();
    await expect(bench('every')).toContainText('1w + 4 \u00d7 2-4 @ RPE 3-4');
    await expect(press('every')).toContainText('1w + 4 \u00d7 2-4 @ RPE 3-4');
    // Undo puts the program's own back.
    await page.locator('#toast').getByText('Undo').click();
    await expect(bench('every')).toContainText('1w + 3 \u00d7 3-5 @ RPE 3-4');
    await page.locator('[data-prog-setall="every,0"]').click();
    await all('reps').fill('2');
    await all('repsMax').fill('4');
    await page.keyboard.press('Enter');
    // Then one exercise on its own, reps only.
    await press('every').click();
    const boxes = page.locator('.prog-ex-sets .plan-set-input');
    await expect(boxes.nth(3)).toHaveValue('');
    await expect(boxes.nth(3)).toHaveAttribute('placeholder', '3-4');
    await boxes.nth(1).fill('12');
    await boxes.nth(2).fill('15');
    await press('every').click();
    await expect(press('every')).toContainText('1w + 3 \u00d7 12-15 @ RPE 3-4');
    await expect(bench('every')).toContainText('1w + 3 \u00d7 2-4 @ RPE 3-4');
    await page.locator('[data-prog-week="0"]').click();
    await expect(bench(0)).toContainText('2-4 @ RPE 3');
    await onlyWeek(page, 4);
    await expect(bench(4)).toContainText('2-4 @ RPE 4');
    await page.locator('[data-prog-create]').click();
    await expect.poll(async () => (await account.saved('programs'))?.[0]?.dayPlans?.[0]?.targets?.[BENCH]).toMatchObject({ byWeek: true, sets: [{ warmup: true }, { weight: null, reps: 2, repsMax: 4 }, {}, {}] });
    // Running: week 1 with an RPE of its own, for the whole workout.
    await page.locator('[data-prog-begin]').click();
    await expect(bench(0)).toContainText('2-4 @ RPE 3');
    await page.locator('[data-prog-setall="0,0"]').click();
    await all('rpe').fill('2');
    await page.locator('[data-prog-setallgo]').click();
    await expect(bench(0)).toContainText('2-4 @ RPE 2');
    await expect(press(0)).toContainText('12-15 @ RPE 2');
    const live = async () => (await account.saved('programs')).find(p => p.status === 'active');
    await expect.poll(async () => (await live()).weekPlans?.['0-0']?.targets?.[PRESS].sets[1]).toEqual({ weight: null, reps: 12, repsMax: 15, rpe: 2 });
    await page.locator('#toast').getByText('Undo').click();
    await expect(bench(0)).toContainText('2-4 @ RPE 3');
    await expect.poll(async () => (await live()).weekPlans ?? {}).toEqual({});
});

test('typical programs come with their workouts, sets and weights, and are saved with the program', async ({ open }) => {
    const account = await makeAccount({ ...demo(), plans: [], logs: [], programs: [] });
    const page = await open(account);
    await page.evaluate(() => { startSetupTemplate('muscle'); confirmSetupWizard(); });
    await pane(page, 'program');
    const turns = () => page.evaluate(() => programSlots(programDraft).map(slot => programTurns(programDraft, programVersions(programDraft, slot))));
    const exercises = () => page.evaluate(() => getExercises().length), had = await exercises();
    for (const [id, want] of [['ppl', [0, 0, 0, 0, 0, 0]], ['upperlower', [0, 0, 0, 0]], ['tiers', [0, 0, 0, 0]], ['waves', [3, 3, 3, 3]], ['five', [2, 2, 2]]]) {
        await page.evaluate(id => { programOpenBuilder(programNewDraft(id)); renderProgramPane(); }, id);
        expect(await turns()).toEqual(want);
        // Polled: when two saves come close together, the echo of the first one hides what the second added for a moment.
        await expect.poll(() => page.evaluate(() => programSlots(programDraft).every(slot => programDraftDay(programDraft, null, slot).exerciseIds.length === Object.keys(programPlans().find(p => p.id === programDraft.pattern[slot]).targets).length))).toBe(true);
        if (id === 'five') continue;
        await page.locator('#program-pane .back-btn').click();
    }
    await expect.poll(exercises, { timeout: 9000 }).toBe(had); // what the others added goes again
    await editInBuilder(page, 0);
    await expect(page.locator('.prog-draft-open .prog-ex').first()).toContainText('2w + 5 \u00d7 5, +5 lb');
    await page.locator('[data-prog-create]').click();
    await expect.poll(async () => (await account.saved('programs')).length).toBe(1);
    const plans = await account.saved('plans'), prog = (await account.saved('programs'))[0];
    expect(plans.map(p => p.name)).toEqual(['Workout A', 'Workout B']);
    expect(plans[0].targets[plans[0].exerciseIds[0]]).toMatchObject({ add: 5, unit: 'lb' });
    expect(prog.pattern.slice(0, 3)).toEqual([plans[0].id, plans[1].id, plans[0].id]);
    expect(prog.weekPlans['1-0'].planId).toBe(plans[1].id);
    expect(JSON.stringify(prog)).not.toMatch(/ready|typical|fresh/);
    // Started: what's typed the first time goes up by 5 the next.
    await page.locator('[data-prog-begin]').click();
    await pane(page, 'log');
    await page.locator('#program-up-next [data-prog-start="0"]').click();
    await settled(page);
    for (const [weight, reps] of [[45, 5], [65, 3], [95, 5], [95, 5], [95, 5], [95, 5], [95, 5]]) await logSet(page, weight, reps);
    expect(await page.evaluate(id => {
        activeSession = null;
        return addedWeight(planTargetFor(getPlans()[1], id), { reps: 5 }, id);
    }, plans[0].exerciseIds[0])).toBe(100);
});

test('% of max by week: the weeks of a 3-week wave each have their own', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await pane(page, 'program');
    await page.locator('[data-prog-typical]').click();
    await page.locator('[data-prog-template="waves"]').click();
    await editInBuilder(page, 3);
    const squat = page.locator('.prog-draft-open .prog-ex').first();
    await expect(squat).toContainText('60%\u00d75, 70%\u00d75, 75%\u00d75+');
    await page.locator('.prog-turns button').nth(2).click();
    await expect(squat).toContainText('70%\u00d75, 75%\u00d73, 85%\u00d71+');
    // A set's % is typed like its reps; the weight stays out of the program.
    await squat.locator('.prog-ex-main').click();
    await page.locator('.prog-draft-open .plan-set-input[data-field="weight"]').nth(2).fill('72');
    await page.locator('.prog-draft-open .plan-set-input[data-field="weight"]').nth(2).press('Tab');
    await expect(page.locator('.prog-draft-open [data-prog-sets]')).not.toContainText('lb');
    await squat.locator('.prog-ex-main').click();
    await expect(squat).toContainText('72%\u00d75, 75%\u00d73, 85%\u00d71+');
    const got = await page.evaluate(id => {
        const d = programDraft, day = programDay(d, 2, 3), t = programPlannedSets(d, 3, day, id);
        return [exerciseOneRm(id), resolvePlannedWeight(t, t.sets[2], id), programWeekTarget('off', 0, false, null, t).sets.length];
    }, SQUAT);
    expect(got[1]).toBe(Math.round(got[0] * 0.72 / 5) * 5);
    expect(got[2]).toBe(3); // a deload has half the sets
});

test('a flag on each workout: a strength program with one day of more reps', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await pane(page, 'program');
    await page.locator('[data-prog-template="weeks12"]').click();
    await editInBuilder(page, 0);
    const sheet = words => page.locator('.ios-sheet button').filter({ hasText: words }).first().click();
    const bench = key => page.locator(`[data-prog-exsets="${key},0,${BENCH}"]`);
    const flag = key => page.locator(`[data-prog-flag="${key},0"]`);
    await expect(flag('every')).toHaveText('Strength');
    await expect(bench('every')).toContainText('3-5 @ RPE 3-4');
    // Reps typed before make room for the flag's; a rest time stays.
    await bench('every').click();
    await page.locator('.prog-draft-open .plan-set-input[data-field="reps"]').nth(1).fill('4');
    await page.locator('.prog-draft-open [data-prog-tools]').click();
    await sheet('Rest Time');
    await sheet('3:00');
    await bench('every').click();
    await expect(bench('every')).toContainText('3 \u00d7 4 @');
    await flag('every').click();
    await sheet('Hypertrophy');
    await expect(flag('every')).toHaveText('Hypertrophy');
    await expect(bench('every')).toContainText('6-10 @ RPE 3-4, rest 3:00');
    await undo(page);
    await expect(flag('every')).toHaveText('Strength');
    await expect(bench('every')).toContainText('3 \u00d7 4 @');
    await flag('every').click();
    await sheet('Hypertrophy');
    // One week can differ.
    await page.locator('[data-prog-week="1"]').click();
    await flag(1).click();
    await sheet('Hybrid');
    await expect(bench(1)).toContainText('3-5 @ RPE 3');
    await page.locator('[data-prog-week="1"]').click();
    await expect(page.locator('[data-prog-flag="every,1"]')).toHaveText('Strength'); // the others keep theirs
    await page.locator('[data-prog-create]').click();
    await expect.poll(async () => (await account.saved('programs'))?.[0]).toMatchObject({ style: 'strength', weekPlans: { '1-0': { style: 'hybrid' } } });
    expect((await account.saved('programs'))[0].dayPlans[0]).toMatchObject({ style: 'size', targets: { [BENCH]: { rest: 180, sets: [] } } });
    await expect(page.locator('.ios-sheet')).toHaveCount(0); // nothing to ask: its exercises are the same
});

test('the flag in a running program goes on from that week, and Undo takes it back', async ({ open }) => {
    const account = await makeAccount({ ...demo(), programs: [{ ...running({ liftIds: [], goals: {}, baseline: {} }), style: 'strength', phases: [{ type: 'work', weeks: 3 }] }] });
    const page = await open(account);
    await pane(page, 'program');
    const flag = page.locator('[data-prog-flag="0,0"]'), bench = page.locator(`[data-prog-exsets="0,0,${BENCH}"]`);
    await expect(flag).toHaveText('Strength');
    await flag.click();
    await page.locator('.ios-sheet button').filter({ hasText: 'Hypertrophy' }).click();
    await expect(bench).toContainText('6-10 @ RPE 3');
    await expect.poll(async () => (await program(account)).weekPlans?.['0-0']?.style).toBe('size');
    expect(await page.evaluate(() => [1, 2].map(wk => programDay(activeProgram(), wk, 0).style))).toEqual(['size', 'size']);
    await undo(page);
    await expect(flag).toHaveText('Strength');
    await expect.poll(async () => (await program(account)).weekPlans || {}).toEqual({});
});
