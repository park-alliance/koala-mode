// Saving to the account: two devices, no signal, and who can see what.
const { test, expect, makeAccount, signIn, ready, settled, openExercise, logSet, tab, pane } = require('../helpers');
const { demo, BENCH, SQUAT } = require('../demo-data');

const weights = async account => (await account.saved('logs')).filter(l => l.id > 100).map(l => l.weight).sort((a, b) => a - b);
const seen = page => page.evaluate(() => getLogs().filter(l => l.id > 100).map(l => l.weight).sort((a, b) => a - b));

test('sets logged on two devices both stay, even if one was offline', async ({ open }) => {
    const account = await makeAccount(demo());
    const [phone, tablet] = await Promise.all([open(account), open(account)]);
    await Promise.all([openExercise(phone, 'Push', 'Bench Press'), openExercise(tablet, 'Legs', 'Squat')]);

    await phone.context().setOffline(true);
    await logSet(phone, 201, 5);
    await logSet(phone, 202, 5);
    await phone.locator('#log-history-list .history-day-head[data-date="2026-12-07"]').click();
    await phone.locator('.history-delete-btn[data-id="1"]').click();

    await logSet(tablet, 301, 5);
    await expect.poll(() => weights(account)).toEqual([301]);

    await phone.context().setOffline(false);
    await expect.poll(() => weights(account), { timeout: 20000 }).toEqual([201, 202, 301]);
    // The delete was the last thing done offline, so it's sent last.
    await expect.poll(async () => (await account.saved('logs')).some(l => l.id === 1)).toBe(false);
    const logs = await account.saved('logs');
    expect(logs.filter(l => l.id < 100).sort((a, b) => a.id - b.id)).toEqual(demo().logs.filter(l => l.id !== 1));
    expect(new Set(logs.map(l => l.id)).size).toBe(logs.length);
    // And both screens catch up.
    await expect.poll(() => seen(phone)).toEqual([201, 202, 301]);
    await expect.poll(() => seen(tablet)).toEqual([201, 202, 301]);
});

test('weigh-ins, food, exercises and workouts added on two devices both stay', async ({ open }) => {
    const account = await makeAccount(demo());
    const [a, b] = await Promise.all([open(account), open(account)]);
    await a.context().setOffline(true);
    const add = (page, n) => page.evaluate(n => {
        saveBodyweight([...getBodyweight(), { id: 1000 + n, date: '2026-12-16', weight: 180 + n, comment: null }]);
        saveNutrition([...getNutrition(), { id: 1000 + n, date: '2026-12-16', meal: null, calories: n, protein: null, fat: null, carbs: null }]);
        saveCategories([...getCategories(), `Category ${n}`]);
        saveExercises([...getExercises(), { id: `x-${n}`, name: `Exercise ${n}`, category: 'Push' }]);
        savePlans([...getPlans(), { id: `plan-${n}`, name: `Plan ${n}`, exerciseIds: [`x-${n}`] }]);
    }, n);
    await add(a, 1);
    await add(b, 2);
    await expect.poll(async () => (await account.saved('plans')).length).toBe(3);
    await a.context().setOffline(false);
    const start = demo();
    for (const key of ['bodyweight', 'nutrition', 'categories', 'exercises', 'plans']) {
        await expect.poll(async () => (await account.saved(key)).length, { message: key, timeout: 20000 }).toBe(start[key].length + 2);
        expect((await account.saved(key)).slice(0, start[key].length), key).toEqual(start[key]);
    }
});

const program = (id, more = {}) => ({ id, name: id, status: 'saved', phases: [{ type: 'work', weeks: 2 }], pattern: ['plan-a', null, null, null, null, null, null], ...more });

test('changes made offline keep what another device added or changed', async ({ open }) => {
    const account = await makeAccount({ ...demo(), programs: [program('prog-1'), program('prog-2')] });
    const [phone, tablet] = await Promise.all([open(account), open(account)]);
    await phone.context().setOffline(true);
    // Rename and star a workout, and rename a category, an exercise and a program.
    await pane(phone, 'plan');
    await phone.evaluate(() => {
        savePlans(getPlans().map(p => (p.id === 'plan-a' ? { ...p, name: 'Chest Day' } : p)));
        toggleFavoritePlan('plan-a');
        saveCategories(getCategories().map(c => (c === 'Push' ? 'Press' : c)));
        saveExercises(getExercises().map(e => (e.category === 'Push' ? { ...e, category: 'Press' } : e)));
        savePrograms(getPrograms().map(p => (p.id === 'prog-1' ? { ...p, name: 'Renamed' } : p)));
    });
    await tablet.evaluate(() => {
        savePlans([...getPlans().map(p => (p.id === 'plan-b' ? { ...p, name: 'Squat Day' } : p)), { id: 'plan-c', name: 'New', exerciseIds: ['push__dips'] }]);
        saveCategories([...getCategories(), 'Pull']);
        saveExercises([...getExercises(), { id: 'push__dips', name: 'Dips', category: 'Push' }]);
        savePrograms([...getPrograms(), { ...getPrograms()[1], id: 'prog-3', name: 'Third' }]);
    });
    await expect.poll(async () => (await account.saved('programs')).length).toBe(3);
    await phone.context().setOffline(false);

    const [a, b] = demo().plans;
    delete a.favorite;
    const [bench, press, squat, run] = demo().exercises;
    const expected = {
        plans: [{ ...a, name: 'Chest Day' }, { ...b, name: 'Squat Day' }, { id: 'plan-c', name: 'New', exerciseIds: ['push__dips'] }],
        // "Push" is still there for the exercise the tablet put in it.
        categories: ['Press', 'Legs', 'Cardio', 'Pull', 'Push'],
        exercises: [{ ...bench, category: 'Press' }, { ...press, category: 'Press' }, squat, run, { id: 'push__dips', name: 'Dips', category: 'Push' }],
        programs: [program('prog-1', { name: 'Renamed' }), program('prog-2'), program('prog-3', { name: 'Third' })],
    };
    const lists = page => page.evaluate(() => ({ plans: getPlans(), categories: getCategories(), exercises: getExercises(), programs: getPrograms() }));
    await expect.poll(() => lists(tablet), { timeout: 20000 }).toEqual(expected);
    await expect.poll(() => lists(phone)).toEqual(expected);
    for (const key of ['plans', 'exercises', 'programs']) expect((await account.saved(key)).length, key).toBe(expected[key].length);
    // Same again after closing and opening the app.
    await phone.reload();
    await ready(phone);
    expect(await lists(phone)).toEqual(expected);
});

test('the same workout changed on two devices stays one workout', async ({ open }) => {
    const account = await makeAccount({ ...demo(), programs: [program('prog-1')] });
    const [phone, tablet] = await Promise.all([open(account), open(account)]);
    const rename = (page, name) => page.evaluate(name => savePlans(getPlans().map(p => (p.id === 'plan-a' ? { ...p, name } : p))), name);
    const start = (page, id) => page.evaluate(id => savePrograms([...getPrograms(), { ...getPrograms()[0], id, status: 'active' }]), id);
    const names = page => page.evaluate(() => getPlans().map(p => p.name));
    const active = page => page.evaluate(() => getPrograms().filter(p => p.status === 'active').map(p => p.id));
    await phone.context().setOffline(true);
    await rename(phone, 'From phone');
    await start(phone, 'prog-2000');
    await rename(tablet, 'From tablet');
    await start(tablet, 'prog-3000');
    await expect.poll(async () => (await account.saved('programs')).length).toBe(2);
    await phone.context().setOffline(false);
    // The last one to arrive is shown, and only one program is running.
    for (const page of [phone, tablet]) {
        await expect.poll(() => names(page), { timeout: 20000 }).toEqual(['From phone', 'Leg Day']);
        await expect.poll(() => active(page), { timeout: 20000 }).toEqual(['prog-3000']);
    }
    await rename(tablet, 'Final');
    await expect.poll(async () => (await account.saved('plans')).map(p => p.name).sort()).toEqual(['Final', 'Leg Day']);
    await expect.poll(() => names(phone)).toEqual(['Final', 'Leg Day']);
    // Deleting it takes out every version.
    await phone.evaluate(() => savePlans(getPlans().filter(p => p.id !== 'plan-a')));
    await expect.poll(async () => (await account.saved('plans')).map(p => p.name)).toEqual(['Leg Day']);
});

test('a workout finished on one device ends on the other', async ({ open }) => {
    const account = await makeAccount(demo());
    const [phone, tablet] = await Promise.all([open(account), open(account)]);
    await pane(phone, 'plan');
    await phone.locator('[data-toggle="plan-b"]').click();
    await phone.locator('[data-start="plan-b"]').click();
    await settled(phone);
    await logSet(phone, 255, 5);
    await expect.poll(() => tablet.evaluate(() => activeSession && activeSession.logIds.length)).toBe(1);
    await pane(tablet, 'plan');
    await expect(tablet.locator('#log-session-title')).toHaveText('Leg Day');

    await settled(phone);
    await phone.locator('#session-finish-link').click();
    await expect(phone.locator('#log-session-summary')).toBeVisible();
    await expect(tablet.locator('#log-session-view')).toBeHidden();
    await expect(tablet.locator('#toast')).toContainText('ended on another device');
    expect(await account.saved('activeSession')).toBeNull();
    expect((await account.saved('logs')).filter(l => l.weight === 255)).toHaveLength(1);
});

test('the app opens with no signal, and sets logged then are sent later', async ({ open }) => {
    // No programs or activeSession saved yet, like most accounts.
    const account = await makeAccount(demo());
    const page = await open(account, { serviceWorkers: 'allow' });
    await page.evaluate(async () => {
        await navigator.serviceWorker.ready;
        while (!navigator.serviceWorker.controller) await new Promise(r => setTimeout(r, 50));
    });
    await page.context().setOffline(true);
    await page.reload();
    await ready(page);
    await openExercise(page, 'Push', 'Bench Press');
    await logSet(page, 205, 3);
    await page.waitForTimeout(500); // the phone writes it to its own storage
    await page.reload(); // closed and opened again, still no signal
    await ready(page);
    expect(await seen(page)).toEqual([205]);
    expect(await weights(account)).toEqual([]);

    await page.context().setOffline(false);
    await expect.poll(() => weights(account), { timeout: 20000 }).toEqual([205]);
    expect((await account.saved('logs')).filter(l => l.id < 100)).toEqual(demo().logs);
});

test('opening the app and looking at every page changes nothing', async ({ open }) => {
    // Records as older versions of the app saved them, with fields missing.
    const data = demo();
    data.logs.push(
        { id: 8, date: '2026-06-01', exerciseId: BENCH, weight: 150, reps: 8 },
        { id: 9, date: '2026-06-01', exerciseId: 'gone__exercise', set: 1, weight: 50, reps: 10, comment: null, effort: 'max' },
        { id: 10, date: '2026-06-02', exerciseId: 'cardio__running', totalTime: 20 },
    );
    data.plans.push({ id: 'plan-old', name: 'Old', exerciseIds: ['gone__exercise', SQUAT] });
    data.programs = [{ id: 'prog-old', name: 'Old program', startDate: '2026-12-01', status: 'active', phases: [{ type: 'work', weeks: 2 }], pattern: ['plan-a', null, 'plan-b', null, null, null, null], done: [{ n: 0, date: '2026-12-02' }], pins: { 1: '2026-12-04' }, missAck: 1 }];
    delete data.profile;
    delete data.reviews;
    const account = await makeAccount(data);
    const before = await account.everything();
    const page = await open(account);
    for (const p of ['plan', 'program', 'log']) await pane(page, p);
    await page.locator('#workout-subtabs [data-pane="plan"]').click();
    await page.locator('[data-toggle="plan-old"]').click();
    await openExercise(page, 'Push', 'Bench Press');
    await page.locator('#log-history-toggle [data-view="plot"]').click();
    await tab(page, 'body');
    await page.locator('#body-view-toggle [data-view="history"]').click();
    await tab(page, 'tools');
    await page.locator('#tools-subtabs [data-tool="data"]').click();
    await tab(page, 'calendar');
    for (const view of ['quarter', 'year', 'month']) await page.locator(`[data-cal-view="${view}"]`).click();
    await page.reload();
    await ready(page);
    await page.evaluate(() => db.waitForPendingWrites());
    expect(await account.everything()).toEqual(before);
});

const signOut = async page => {
    await tab(page, 'tools');
    await page.locator('#tools-subtabs [data-tool="data"]').click();
    await page.locator('#account-sign-out').click();
    await expect(page.locator('#auth-screen')).toBeVisible();
};

test('signing out leaves nothing behind for the next account', async ({ open }) => {
    const [first, second] = await Promise.all([makeAccount(demo()), makeAccount({ ...demo(), logs: [], plans: [] })]);
    const before = await second.everything();
    const page = await open(first);
    await openExercise(page, 'Push', 'Bench Press');
    await logSet(page, 111, 5);
    await signOut(page);
    await signIn(page, second);
    expect(await page.evaluate(() => [getLogs(), getPlans()])).toEqual([[], []]);
    await openExercise(page, 'Push', 'Bench Press');
    await logSet(page, 112, 5);
    await expect.poll(() => weights(second)).toEqual([112]);
    expect({ ...(await second.everything()), logs: [] }).toEqual(before);
    // Signing out right after a set can beat the save. It waits on the device
    // and goes out when that account is back, so nothing is lost.
    await signOut(page);
    await signIn(page, first);
    await expect.poll(() => weights(first)).toEqual([111]);
    expect(await weights(second)).toEqual([112]);
});

test('only the owner can read or change their data', async ({ open }) => {
    const [owner, stranger] = await Promise.all([makeAccount(demo()), makeAccount(demo())]);
    const attempt = uid => page => page.evaluate(async uid => {
        const doc = db.collection('users').doc(uid).collection('appData').doc('logs');
        const result = p => p.then(() => 'allowed', err => err.code);
        return [await result(doc.get()), await result(doc.set({ value: [] })), await result(doc.delete())];
    }, uid);
    const denied = ['permission-denied', 'permission-denied', 'permission-denied'];
    expect(await attempt(owner.uid)(await open(stranger))).toEqual(denied);
    expect(await attempt(owner.uid)(await open(null))).toEqual(denied);
    expect(await owner.saved('logs')).toEqual(demo().logs);
    // The same calls work on your own data, so the refusals above mean something.
    expect(await attempt(owner.uid)(await open(owner))).toEqual(['allowed', 'allowed', 'allowed']);
});

test('an account can only save the records the app uses', async ({ open }) => {
    const page = await open(await makeAccount(demo()));
    const { allowed, others } = await page.evaluate(async () => {
        const mine = db.collection('users').doc(currentUser.uid);
        const save = ref => ref.set({ value: 1 }).then(() => 'allowed', err => err.code);
        return {
            // Real values: the app is watching these records.
            allowed: await Promise.all(DATA_KEYS.map(key => userDoc(key).set({ value: cloudData[key] }).then(() => 'allowed', err => `${key}: ${err.code}`))),
            others: [await save(mine), await save(mine.collection('appData').doc('junk')), await save(mine.collection('junk').doc('logs'))],
        };
    });
    expect(new Set(allowed)).toEqual(new Set(['allowed']));
    expect(others).toEqual(['permission-denied', 'permission-denied', 'permission-denied']);
});

test('a save the server turns down is shown, not hidden', async ({ open }) => {
    const account = await makeAccount(demo());
    const page = await open(account);
    await page.evaluate(() => saveProfile({ note: 'x'.repeat(1100000) })); // over Firestore's limit for one record
    await expect(page.locator('#toast')).toContainText('Not saved');
    expect(await account.saved('profile')).toEqual(demo().profile);
});

test('a set edited on two devices until it matches again doesn\'t wipe out later sets', async ({ open }) => {
    const account = await makeAccount(demo());
    const [phone, tablet] = await Promise.all([open(account), open(account)]);
    const edit = (page, weight) => page.evaluate(w => { const logs = getLogs(); logs.filter(l => l.id === 1).pop().weight = w; saveLogs(logs); }, weight);
    const first = async () => (await account.saved('logs')).filter(l => l.id === 1).map(l => l.weight).sort();
    await phone.context().setOffline(true);
    await edit(phone, 195);
    await edit(tablet, 200);
    await expect.poll(first).toEqual([200]);
    await phone.context().setOffline(false);
    await expect.poll(first, { timeout: 20000 }).toEqual([195, 200]);
    await expect.poll(() => phone.evaluate(() => getLogs().filter(l => l.id === 1).length)).toBe(2);
    await phone.evaluate(() => { const logs = getLogs(); logs.filter(l => l.id === 1).forEach(l => { l.weight = 195; }); saveLogs(logs); });
    await expect.poll(first).toEqual([195]);

    await openExercise(phone, 'Legs', 'Squat');
    await phone.context().setOffline(true);
    await logSet(phone, 260, 3);
    await openExercise(tablet, 'Push', 'Bench Press');
    await logSet(tablet, 222, 2);
    await expect.poll(() => weights(account)).toEqual([222]);
    await phone.context().setOffline(false);
    await expect.poll(() => weights(account), { timeout: 20000 }).toEqual([222, 260]);
});

test('copies of a set already in the saved list are shown once and can be edited', async ({ open }) => {
    const data = demo();
    data.logs.push({ ...data.logs[0] });
    const account = await makeAccount(data);
    const page = await open(account);
    expect(await page.evaluate(() => getLogs().filter(l => l.id === 1).length)).toBe(1);
    await openExercise(page, 'Push', 'Bench Press');
    await logSet(page, 200, 3);
    await expect.poll(() => weights(account)).toEqual([200]);
    expect((await account.saved('logs')).filter(l => l.id > 1 && l.id < 100)).toEqual(demo().logs.slice(1));
});

test('a program or setup left half done isn\'t there for the next person', async ({ open }) => {
    const [first, second] = await Promise.all([makeAccount(demo()), makeAccount({})]);
    const page = await open(first);
    await pane(page, 'program');
    await page.evaluate(() => { programDraft = { name: 'Private' }; programView = 'build'; });
    await page.evaluate(() => { document.getElementById('setup-profile-weight').value = '212'; });
    await signOut(page);
    await expect(page.locator('#auth-submit-btn')).toHaveText('Sign In');
    await signIn(page, second);
    expect(await page.evaluate(() => [programDraft, document.getElementById('setup-profile-weight').value])).toEqual([null, '']);
});
